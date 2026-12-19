import {
  deleteOutboxItem,
  enqueueOutbox,
  getCachedJson,
  getCachedSession,
  getOutbox,
  kvGet,
  kvSet,
  saveOfflineCredential,
  setCachedJson,
  setCachedSession,
  updateOutboxItem,
  verifyOfflineCredential,
  type OfflineUser,
  type OutboxItem,
} from './offlineDb';
import type { Product } from '../types';

export interface SyncStatus {
  online: boolean;
  syncing: boolean;
  pendingCount: number;
  needsReauth: boolean;
  lastSyncedAt: number | null;
  failedItems: OutboxItem[];
}

type Listener = (status: SyncStatus) => void;

const listeners = new Set<Listener>();
let installed = false;
let rawFetch: typeof window.fetch = window.fetch.bind(window);
let syncing = false;
let needsReauth = false;
let lastSyncedAt: number | null = null;
let syncPromise: Promise<void> | null = null;

function isNetworkError(err: unknown): boolean {
  return err instanceof TypeError || (err instanceof DOMException && err.name === 'NetworkError');
}

function jsonResponse(status: number, data: unknown): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json', 'X-Offline-Cache': '1' },
  });
}

function normalizeApiPath(input: RequestInfo | URL): string | null {
  const raw = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
  try {
    const u = new URL(raw, window.location.origin);
    if (u.origin !== window.location.origin || !u.pathname.startsWith('/api/')) return null;
    return `${u.pathname}${u.search}`;
  } catch {
    return null;
  }
}

export async function getSyncStatus(): Promise<SyncStatus> {
  const user = await getCachedSession();
  const allItems = await getOutbox();
  const items = user ? allItems.filter((i) => i.userId === user.id) : [];
  return {
    online: navigator.onLine,
    syncing,
    pendingCount: items.length,
    needsReauth,
    lastSyncedAt,
    failedItems: items.filter((i) => Boolean(i.error)),
  };
}

async function emitStatus() {
  const s = await getSyncStatus();
  for (const fn of listeners) fn(s);
}

export function subscribeSyncStatus(fn: Listener): () => void {
  listeners.add(fn);
  void getSyncStatus().then(fn);
  return () => {
    listeners.delete(fn);
  };
}

/** Downloads a fresh copy of the user's database snapshot into IndexedDB. */
export async function warmOfflineCache(user: OfflineUser): Promise<void> {
  if (!navigator.onLine) return;
  const urls =
    user.role === 'admin'
      ? ['/api/shops', '/api/analytics', '/api/profit-trend?days=30', '/api/profit-trend?days=14']
      : [
          '/api/products',
          '/api/sales',
          '/api/restock',
          '/api/purchases',
          '/api/opening-cash',
          '/api/analytics',
          '/api/profit-split',
          '/api/profit-trend?days=30',
          '/api/profit-trend?days=14',
        ];

  await Promise.all(
    urls.map(async (u) => {
      try {
        const res = await rawFetch(u);
        if (res.ok) {
          const data = await res.json();
          await setCachedJson(user, u, data);
        }
      } catch {
        /* ignore single background prefetch error */
      }
    }),
  );
  lastSyncedAt = Date.now();
  await kvSet('last_synced_at', lastSyncedAt);
  await emitStatus();
}

function mapUrlId(url: string, idMap: Map<number, number>): string {
  return url.replace(/([?&]id=)(-\d+)/, (_, prefix, idStr) => {
    const mapped = idMap.get(Number(idStr));
    return `${prefix}${mapped ?? idStr}`;
  });
}

function mapBodyIds(body: unknown, idMap: Map<number, number>): unknown {
  if (!body || typeof body !== 'object') return body;
  const clone = structuredClone(body) as Record<string, unknown>;
  if (typeof clone.id === 'number' && idMap.has(clone.id)) clone.id = idMap.get(clone.id);
  if (typeof clone.shopId === 'number' && idMap.has(clone.shopId)) clone.shopId = idMap.get(clone.shopId);
  if (typeof clone.productId === 'number' && idMap.has(clone.productId)) clone.productId = idMap.get(clone.productId);
  if (Array.isArray(clone.items)) {
    clone.items = clone.items.map((item) => {
      if (item && typeof item === 'object' && typeof (item as { productId?: unknown }).productId === 'number') {
        const pid = (item as { productId: number }).productId;
        if (idMap.has(pid)) return { ...item, productId: idMap.get(pid) };
      }
      return item;
    });
  }
  return clone;
}

/** Replays queued offline mutations against the server in FIFO order. */
export async function syncOutbox(force = false): Promise<void> {
  if (!navigator.onLine) return;
  if (syncPromise) return syncPromise;

  syncPromise = (async () => {
    const user = await getCachedSession();
    if (!user) {
      await emitStatus();
      return;
    }
    const items = (await getOutbox()).filter((i) => i.userId === user.id);
    if (!items.length) {
      needsReauth = false;
      await emitStatus();
      return;
    }

    syncing = true;
    await emitStatus();

    const idMap = new Map<number, number>();
    let syncedAny = false;

    for (const item of items) {
      if (item.error && !force) continue;

      const targetUrl = mapUrlId(item.url, idMap);
      const targetBody = mapBodyIds(item.body, idMap);

      try {
        const res = await rawFetch(targetUrl, {
          method: item.method,
          headers: targetBody !== undefined ? { 'Content-Type': 'application/json' } : undefined,
          body: targetBody !== undefined ? JSON.stringify(targetBody) : undefined,
        });

        if (res.status === 401) {
          needsReauth = true;
          break;
        }

        if (!res.ok) {
          const errJson = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
          await updateOutboxItem({ ...item, error: String((errJson as { error?: string }).error ?? 'Sync failed') });
          continue;
        }

        const resData = await res.json().catch(() => ({}));
        if (item.tempId != null && resData && typeof (resData as { id?: unknown }).id === 'number') {
          idMap.set(item.tempId, (resData as { id: number }).id);
        }
        if (item.id != null) await deleteOutboxItem(item.id);
        syncedAny = true;
        needsReauth = false;
      } catch (err) {
        if (isNetworkError(err)) break;
        await updateOutboxItem({ ...item, error: (err as Error).message });
      }
    }

    syncing = false;
    if (syncedAny && user) {
      await warmOfflineCache(user);
      window.dispatchEvent(new CustomEvent('mxl-synced'));
    } else {
      await emitStatus();
    }
  })().finally(() => {
    syncPromise = null;
  });

  return syncPromise;
}

export async function discardOutboxItem(id: number): Promise<void> {
  await deleteOutboxItem(id);
  const user = await getCachedSession();
  if (user && navigator.onLine) await warmOfflineCache(user);
  else await emitStatus();
}

/* ── Optimistic local updates when offline ── */
async function applyOfflineMutation(
  user: OfflineUser,
  method: 'POST' | 'PUT' | 'PATCH' | 'DELETE',
  urlPath: string,
  body: unknown,
): Promise<{ status: number; data: unknown; tempId?: number }> {
  const u = new URL(urlPath, window.location.origin);
  const path = u.pathname;
  const tempId = -Date.now() - Math.floor(Math.random() * 1000);
  const b = (body ?? {}) as Record<string, unknown>;

  // 1) Products
  if (path === '/api/products') {
    const list = (await getCachedJson<Product[]>(user, '/api/products')) ?? [];
    if (method === 'POST') {
      const created: Product = {
        id: tempId,
        name: String(b.name ?? ''),
        category: String(b.category ?? ''),
        buyingPrice: Number(b.buyingPrice ?? 0),
        sellingPrice: Number(b.sellingPrice ?? 0),
        initialQuantity: Number(b.initialQuantity ?? 0),
        currentQuantity: Number(b.currentQuantity ?? 0),
        dateAdded: String(b.dateAdded ?? new Date().toISOString().slice(0, 10)),
        isSample: false,
      };
      await setCachedJson(user, '/api/products', [created, ...list]);
      return { status: 201, data: created, tempId };
    }
    const id = Number(u.searchParams.get('id'));
    if (method === 'PUT') {
      let updated: Product | null = null;
      const next = list.map((p) => {
        if (p.id !== id) return p;
        updated = {
          ...p,
          name: String(b.name ?? p.name),
          category: String(b.category ?? p.category),
          buyingPrice: Number(b.buyingPrice ?? p.buyingPrice),
          sellingPrice: Number(b.sellingPrice ?? p.sellingPrice),
          initialQuantity: Number(b.initialQuantity ?? p.initialQuantity),
          currentQuantity: Number(b.currentQuantity ?? p.currentQuantity),
          dateAdded: String(b.dateAdded ?? p.dateAdded),
        };
        return updated;
      });
      await setCachedJson(user, '/api/products', next);
      return { status: 200, data: updated ?? {} };
    }
    if (method === 'DELETE') {
      await setCachedJson(user, '/api/products', list.filter((p) => p.id !== id));
      return { status: 200, data: { ok: true } };
    }
  }

  // 2) Sales
  if (path === '/api/sales' && method === 'POST') {
    const items = (b.items as { productId: number; qty: number; unitPrice: number }[]) ?? [];
    const products = (await getCachedJson<Product[]>(user, '/api/products')) ?? [];
    const prodMap = new Map(products.map((p) => [p.id, p]));

    let totalRwf = 0;
    let profit = 0;
    let totalQty = 0;
    const updatedProducts = products.map((p) => {
      const line = items.find((i) => i.productId === p.id);
      if (!line) return p;
      return { ...p, currentQuantity: Math.max(0, p.currentQuantity - line.qty) };
    });
    await setCachedJson(user, '/api/products', updatedProducts);

    const saleItems = items.map((i) => {
      const p = prodMap.get(i.productId);
      const sub = i.unitPrice * i.qty;
      totalRwf += sub;
      totalQty += i.qty;
      profit += (i.unitPrice - (p?.buyingPrice ?? 0)) * i.qty;
      return {
        productId: i.productId,
        name: p?.name ?? '—',
        qty: i.qty,
        unitPrice: i.unitPrice,
        subtotal: sub,
      };
    });

    const soldAt = new Date().toISOString();
    const sales = (await getCachedJson<unknown[]>(user, '/api/sales')) ?? [];
    await setCachedJson(user, '/api/sales', [{ id: tempId, soldAt, totalRwf, note: b.note ?? null, items: saleItems }, ...sales]);

    // Update cached profit-split
    const split = await getCachedJson<Record<string, unknown>>(user, '/api/profit-split');
    let reservedDelta = 0;
    if (split && split.pct) {
      const pct = split.pct as { seller: number; mxl: number; shop: number };
      const base = Math.max(profit, 0);
      const sellerShare = Math.round((base * pct.seller) / 100);
      const mxlShare = Math.round((base * pct.mxl) / 100);
      const shopShare = profit - sellerShare - mxlShare;
      reservedDelta = sellerShare + mxlShare;
      const seller = split.seller as { earned: number; withdrawn: number; balance: number };
      const mxl = split.mxl as { earned: number; confirmed: number; pending: number; toDeposit: number };
      const shop = split.shop as { earned: number };
      seller.earned += sellerShare;
      seller.balance += sellerShare;
      mxl.earned += mxlShare;
      mxl.toDeposit += mxlShare;
      shop.earned += shopShare;
      await setCachedJson(user, '/api/profit-split', split);
    }

    // Update cached analytics
    const analytics = await getCachedJson<Record<string, unknown>>(user, '/api/analytics');
    if (analytics) {
      analytics.cashBalance = Number(analytics.cashBalance ?? 0) + totalRwf - reservedDelta;
      const sa = analytics.sales as { salesCount: number; totalRevenue: number; totalItemsSold: number; grossProfit: number };
      sa.salesCount += 1;
      sa.totalRevenue += totalRwf;
      sa.totalItemsSold += totalQty;
      sa.grossProfit += profit;
      await setCachedJson(user, '/api/analytics', analytics);
    }

    return { status: 201, data: { id: tempId, soldAt, totalRwf, items: saleItems }, tempId };
  }

  // 3) Restock (Kurangura)
  if (path === '/api/restock') {
    interface RestockRow {
      id: number; productId: number | null; name: string; category: string;
      sellingPrice: number | null; qty: number; buyPrice: number; checked: boolean; createdAt: string;
    }
    const list = (await getCachedJson<RestockRow[]>(user, '/api/restock')) ?? [];
    const action = u.searchParams.get('action');

    if (method === 'POST' && action === 'complete') {
      const ticked = list.filter((r) => r.checked);
      const totalRwf = ticked.reduce((s, r) => s + r.buyPrice * r.qty, 0);
      const extraCash = Number(b.extraCash ?? 0);
      await setCachedJson(user, '/api/restock', list.filter((r) => !r.checked));

      const products = (await getCachedJson<Product[]>(user, '/api/products')) ?? [];
      const nextProducts = [...products];
      for (const r of ticked) {
        if (r.productId) {
          const idx = nextProducts.findIndex((p) => p.id === r.productId);
          if (idx >= 0) {
            nextProducts[idx] = {
              ...nextProducts[idx],
              currentQuantity: nextProducts[idx].currentQuantity + r.qty,
              initialQuantity: nextProducts[idx].initialQuantity + r.qty,
            };
          }
        } else {
          nextProducts.unshift({
            id: tempId - nextProducts.length,
            name: r.name,
            category: r.category,
            buyingPrice: r.buyPrice,
            sellingPrice: r.sellingPrice ?? r.buyPrice,
            initialQuantity: r.qty,
            currentQuantity: r.qty,
            dateAdded: new Date().toISOString().slice(0, 10),
            isSample: false,
          });
        }
      }
      await setCachedJson(user, '/api/products', nextProducts);

      const analytics = await getCachedJson<Record<string, unknown>>(user, '/api/analytics');
      if (analytics) {
        analytics.cashBalance = Number(analytics.cashBalance ?? 0) + extraCash - totalRwf;
        await setCachedJson(user, '/api/analytics', analytics);
      }
      return { status: 201, data: { purchaseId: tempId, totalRwf, extraCash } };
    }

    if (method === 'POST') {
      const row: RestockRow = {
        id: tempId,
        productId: (b.productId as number | null | undefined) ?? null,
        name: String(b.name ?? ''),
        category: String(b.category ?? ''),
        sellingPrice: (b.sellingPrice as number | null | undefined) ?? null,
        qty: Number(b.qty ?? 1),
        buyPrice: Number(b.buyPrice ?? 0),
        checked: false,
        createdAt: new Date().toISOString(),
      };
      await setCachedJson(user, '/api/restock', [...list, row]);
      return { status: 201, data: row, tempId };
    }

    const id = Number(u.searchParams.get('id'));
    if (method === 'PATCH') {
      let updated: RestockRow | null = null;
      const next = list.map((r) => {
        if (r.id !== id) return r;
        updated = {
          ...r,
          qty: b.qty !== undefined ? Number(b.qty) : r.qty,
          buyPrice: b.buyPrice !== undefined ? Number(b.buyPrice) : r.buyPrice,
          checked: b.checked !== undefined ? Boolean(b.checked) : r.checked,
        };
        return updated;
      });
      await setCachedJson(user, '/api/restock', next);
      return { status: 200, data: updated ?? {} };
    }

    if (method === 'DELETE') {
      await setCachedJson(user, '/api/restock', list.filter((r) => r.id !== id));
      return { status: 200, data: { ok: true } };
    }
  }

  // 4) Profit Split
  if (path === '/api/profit-split') {
    const split = await getCachedJson<Record<string, unknown>>(user, '/api/profit-split');
    if (method === 'POST' && split) {
      const amount = Math.round(Number(b.amount ?? 0));
      if (b.action === 'deposit') {
        const mxl = split.mxl as { pending: number; toDeposit: number };
        mxl.pending += amount;
        mxl.toDeposit = Math.max(0, mxl.toDeposit - amount);
        const deposits = (split.deposits as unknown[]) ?? [];
        deposits.unshift({ id: tempId, amount, bankRef: String(b.bankRef ?? ''), status: 'pending', createdAt: new Date().toISOString() });
        await setCachedJson(user, '/api/profit-split', split);
      } else if (b.action === 'withdraw') {
        const seller = split.seller as { withdrawn: number; balance: number };
        seller.withdrawn += amount;
        seller.balance = Math.max(0, seller.balance - amount);
        const withdrawals = (split.withdrawals as unknown[]) ?? [];
        withdrawals.unshift({ id: tempId, amount, note: String(b.note ?? ''), createdAt: new Date().toISOString() });
        await setCachedJson(user, '/api/profit-split', split);
      }
      return { status: 201, data: { ok: true } };
    }
    if (method === 'PATCH') {
      const overview = await getCachedJson<Record<string, unknown>>(user, '/api/shops');
      if (overview && Array.isArray(overview.deposits)) {
        const depId = Number(b.id);
        const status = String(b.status);
        overview.deposits = (overview.deposits as { id: number; status: string }[]).map((d) =>
          d.id === depId ? { ...d, status } : d,
        );
        await setCachedJson(user, '/api/shops', overview);
      }
      return { status: 200, data: { ok: true } };
    }
  }

  // 5) Opening Cash
  if (path === '/api/opening-cash' && method === 'PUT') {
    const openingCash = Number(b.openingCash ?? 0);
    await setCachedJson(user, '/api/opening-cash', { openingCash });
    const analytics = await getCachedJson<Record<string, unknown>>(user, '/api/analytics');
    if (analytics) {
      const prev = Number(analytics.openingCash ?? 0);
      analytics.openingCash = openingCash;
      analytics.cashBalance = Number(analytics.cashBalance ?? 0) + (openingCash - prev);
      await setCachedJson(user, '/api/analytics', analytics);
    }
    return { status: 200, data: { openingCash } };
  }

  // 6) Admin Shops
  if (path === '/api/shops') {
    const overview = await getCachedJson<Record<string, unknown>>(user, '/api/shops');
    if (method === 'POST' && u.searchParams.get('action') !== 'add-seller') {
      const name = String(b.name ?? 'New Shop');
      if (overview && Array.isArray(overview.shops)) {
        overview.shops.push({
          id: tempId,
          name,
          location: String(b.location ?? ''),
          openingCash: Number(b.openingCash ?? 0),
          pct: { seller: Number(b.sellerPct ?? 25), mxl: Number(b.mxlPct ?? 25), shop: Number(b.shopPct ?? 50) },
          createdAt: new Date().toISOString(),
          sellers: b.sellerUsername
            ? [{ id: tempId - 1, username: String(b.sellerUsername), displayName: String(b.sellerName ?? b.sellerUsername) }]
            : [],
          stats: {
            productCount: 0, stockCostValue: 0, salesCount: 0, totalRevenue: 0, grossProfit: 0,
            cashBalance: Number(b.openingCash ?? 0), sellerBalance: 0, mxlEarned: 0, mxlConfirmed: 0,
            mxlPending: 0, mxlToDeposit: 0, shopEarned: 0,
          },
        });
        await setCachedJson(user, '/api/shops', overview);
      }
      return { status: 201, data: { id: tempId, name }, tempId };
    }
    if (method === 'PUT' && overview && Array.isArray(overview.shops)) {
      const shopId = Number(b.id);
      overview.shops = (overview.shops as Record<string, unknown>[]).map((s) =>
        s.id === shopId
          ? {
              ...s,
              name: b.name ?? s.name,
              location: b.location ?? s.location,
              openingCash: Number(b.openingCash ?? s.openingCash),
              pct: { seller: Number(b.sellerPct), mxl: Number(b.mxlPct), shop: Number(b.shopPct) },
            }
          : s,
      );
      await setCachedJson(user, '/api/shops', overview);
      return { status: 200, data: { ok: true } };
    }
    return { status: 200, data: { ok: true } };
  }

  return { status: 200, data: { ok: true } };
}

/** Installs the offline-first fetch interceptor and online/offline listeners once. */
export function initOfflineEngine(onUnauthorized: () => void) {
  if (installed) return;
  installed = true;
  rawFetch = window.fetch.bind(window);
  void kvGet<number>('last_synced_at').then((v) => {
    if (v) lastSyncedAt = v;
  });

  window.addEventListener('online', () => {
    void emitStatus();
    void syncOutbox();
  });
  window.addEventListener('offline', () => {
    void emitStatus();
  });

  window.fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const urlPath = normalizeApiPath(input);
    if (!urlPath) return rawFetch(input, init);

    const method = (init?.method ?? (input instanceof Request ? input.method : 'GET')).toUpperCase();

    // ── Auth endpoints ──
    if (urlPath === '/api/auth') {
      if (method === 'DELETE') {
        await setCachedSession(null);
        needsReauth = false;
        void emitStatus();
        if (navigator.onLine) {
          try {
            return await rawFetch(input, init);
          } catch {
            /* ignore offline signout */
          }
        }
        return jsonResponse(200, { ok: true });
      }

      if (method === 'GET') {
        if (navigator.onLine) {
          try {
            const res = await rawFetch(input, init);
            if (res.ok) {
              const data = (await res.clone().json()) as { user: OfflineUser };
              await setCachedSession(data.user);
              needsReauth = false;
              void warmOfflineCache(data.user);
              void syncOutbox();
              return res;
            }
            if (res.status === 401) {
              await setCachedSession(null);
              return res;
            }
            return res;
          } catch (err) {
            if (!isNetworkError(err)) throw err;
          }
        }
        const cached = await getCachedSession();
        return cached ? jsonResponse(200, { user: cached, offline: true }) : jsonResponse(401, { error: 'Not signed in.' });
      }

      if (method === 'POST') {
        const bodyObj = init?.body ? (JSON.parse(String(init.body)) as { username?: string; password?: string }) : {};
        const username = bodyObj.username ?? '';
        const password = bodyObj.password ?? '';

        if (navigator.onLine) {
          try {
            const res = await rawFetch(input, init);
            if (res.ok) {
              const data = (await res.clone().json()) as { user: OfflineUser };
              await saveOfflineCredential(username, password, data.user);
              await setCachedSession(data.user);
              needsReauth = false;
              void syncOutbox().then(() => warmOfflineCache(data.user));
              return res;
            }
            return res;
          } catch (err) {
            if (!isNetworkError(err)) throw err;
          }
        }

        // Offline login via locally cached PBKDF2 credential hash
        const offlineUser = await verifyOfflineCredential(username, password);
        if (offlineUser) {
          await setCachedSession(offlineUser);
          void emitStatus();
          return jsonResponse(200, { user: offlineUser, offline: true });
        }
        return jsonResponse(401, {
          error: 'Offline login failed. Wrong credentials, or sign in online once on this device first.',
        });
      }
    }

    const user = await getCachedSession();

    // ── GET endpoints: network-first (unless queued outbox items exist), fallback to IndexedDB clone ──
    if (method === 'GET') {
      const pending = user ? (await getOutbox()).filter((i) => i.userId === user.id) : [];
      if (pending.length > 0 && user) {
        const cached = await getCachedJson(user, urlPath);
        if (cached !== null) return jsonResponse(200, cached);
      }

      if (navigator.onLine) {
        try {
          const res = await rawFetch(input, init);
          if (res.status === 401) {
            await setCachedSession(null);
            onUnauthorized();
            return res;
          }
          if (res.ok && user) {
            const data = await res.clone().json();
            await setCachedJson(user, urlPath, data);
          }
          return res;
        } catch (err) {
          if (!isNetworkError(err)) throw err;
        }
      }

      if (user) {
        const cached = await getCachedJson(user, urlPath);
        if (cached !== null) return jsonResponse(200, cached);
      }
      return jsonResponse(503, { error: 'Offline and no cached data available for this page yet.' });
    }

    // ── Mutations (POST / PUT / PATCH / DELETE) ──
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;

    if (navigator.onLine) {
      try {
        const res = await rawFetch(input, init);
        if (res.status === 401) {
          await setCachedSession(null);
          onUnauthorized();
        } else if (res.ok && user) {
          void warmOfflineCache(user);
        }
        return res;
      } catch (err) {
        if (!isNetworkError(err)) throw err;
      }
    }

    if (!user) return jsonResponse(401, { error: 'Please sign in.' });

    const m = method as 'POST' | 'PUT' | 'PATCH' | 'DELETE';
    const local = await applyOfflineMutation(user, m, urlPath, body);
    await enqueueOutbox({
      userId: user.id,
      role: user.role,
      shopId: user.shopId,
      method: m,
      url: urlPath,
      body,
      tempId: local.tempId,
      createdAt: Date.now(),
    });
    await emitStatus();
    return jsonResponse(local.status, local.data);
  };
}
