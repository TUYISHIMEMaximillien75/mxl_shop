export interface OfflineUser {
  id: number;
  username: string;
  name: string;
  role: 'admin' | 'seller';
  shopId: number | null;
  shopName?: string | null;
}

export interface StoredCredential {
  usernameLower: string;
  saltHex: string;
  hashHex: string;
  user: OfflineUser;
  updatedAt: number;
}

export interface OutboxItem {
  id?: number;
  userId: number;
  role: 'admin' | 'seller';
  shopId: number | null;
  method: 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  url: string;
  body?: unknown;
  tempId?: number;
  createdAt: number;
  error?: string;
}

const DB_NAME = 'mxl_shops_offline_v1';
const DB_VERSION = 1;

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv', { keyPath: 'key' });
        if (!db.objectStoreNames.contains('credentials')) db.createObjectStore('credentials', { keyPath: 'usernameLower' });
        if (!db.objectStoreNames.contains('outbox')) db.createObjectStore('outbox', { keyPath: 'id', autoIncrement: true });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => {
        dbPromise = null;
        reject(req.error);
      };
    });
  }
  return dbPromise;
}

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

function reqPromise<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

/* ── KV store ── */
export async function kvGet<T>(key: string): Promise<T | null> {
  const db = await openDb();
  const tx = db.transaction('kv', 'readonly');
  const row = await reqPromise<{ key: string; value: T } | undefined>(tx.objectStore('kv').get(key));
  return row ? row.value : null;
}

export async function kvSet<T>(key: string, value: T): Promise<void> {
  const db = await openDb();
  const tx = db.transaction('kv', 'readwrite');
  tx.objectStore('kv').put({ key, value, updatedAt: Date.now() });
  await txDone(tx);
}

export async function kvDelete(key: string): Promise<void> {
  const db = await openDb();
  const tx = db.transaction('kv', 'readwrite');
  tx.objectStore('kv').delete(key);
  await txDone(tx);
}

export function scopePrefix(user: Pick<OfflineUser, 'id' | 'role' | 'shopId'>): string {
  return `cache:${user.id}:${user.role}:${user.shopId ?? 'all'}:`;
}

export async function getCachedJson<T>(user: OfflineUser, urlPath: string): Promise<T | null> {
  return kvGet<T>(`${scopePrefix(user)}${urlPath}`);
}

export async function setCachedJson<T>(user: OfflineUser, urlPath: string, value: T): Promise<void> {
  await kvSet(`${scopePrefix(user)}${urlPath}`, value);
}

/* ── Session & Offline Credentials (PBKDF2-SHA256) ── */
const SESSION_KEY = 'active_session';

export async function getCachedSession(): Promise<OfflineUser | null> {
  return kvGet<OfflineUser>(SESSION_KEY);
}

export async function setCachedSession(user: OfflineUser | null): Promise<void> {
  if (user) await kvSet(SESSION_KEY, user);
  else await kvDelete(SESSION_KEY);
}

function toHex(buf: Uint8Array): string {
  return Array.from(buf, (b) => b.toString(16).padStart(2, '0')).join('');
}

function fromHex(hex: string): Uint8Array {
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < bytes.length; i++) bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return bytes;
}

async function deriveHash(password: string, salt: Uint8Array): Promise<string> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt: salt as BufferSource, iterations: 100_000, hash: 'SHA-256' },
    key,
    256,
  );
  return toHex(new Uint8Array(bits));
}

export async function saveOfflineCredential(username: string, password: string, user: OfflineUser): Promise<void> {
  if (!crypto?.subtle) return;
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const hashHex = await deriveHash(password, salt);
  const record: StoredCredential = {
    usernameLower: username.trim().toLowerCase(),
    saltHex: toHex(salt),
    hashHex,
    user,
    updatedAt: Date.now(),
  };
  const db = await openDb();
  const tx = db.transaction('credentials', 'readwrite');
  tx.objectStore('credentials').put(record);
  await txDone(tx);
}

export async function verifyOfflineCredential(username: string, password: string): Promise<OfflineUser | null> {
  if (!crypto?.subtle) return null;
  const db = await openDb();
  const tx = db.transaction('credentials', 'readonly');
  const rec = await reqPromise<StoredCredential | undefined>(
    tx.objectStore('credentials').get(username.trim().toLowerCase()),
  );
  if (!rec) return null;
  const hashHex = await deriveHash(password, fromHex(rec.saltHex));
  return hashHex === rec.hashHex ? rec.user : null;
}

/* ── Outbox (FIFO sync queue) ── */
export async function enqueueOutbox(item: Omit<OutboxItem, 'id'>): Promise<number> {
  const db = await openDb();
  const tx = db.transaction('outbox', 'readwrite');
  const id = await reqPromise<IDBValidKey>(tx.objectStore('outbox').add(item));
  await txDone(tx);
  return Number(id);
}

export async function getOutbox(): Promise<OutboxItem[]> {
  const db = await openDb();
  const tx = db.transaction('outbox', 'readonly');
  const items = await reqPromise<OutboxItem[]>(tx.objectStore('outbox').getAll());
  return items.sort((a, b) => (a.id ?? 0) - (b.id ?? 0));
}

export async function updateOutboxItem(item: OutboxItem): Promise<void> {
  const db = await openDb();
  const tx = db.transaction('outbox', 'readwrite');
  tx.objectStore('outbox').put(item);
  await txDone(tx);
}

export async function deleteOutboxItem(id: number): Promise<void> {
  const db = await openDb();
  const tx = db.transaction('outbox', 'readwrite');
  tx.objectStore('outbox').delete(id);
  await txDone(tx);
}
