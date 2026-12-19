import { createHmac, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import type { VercelRequest, VercelResponse } from '@vercel/node';

export type Role = 'admin' | 'seller';
export interface SessionUser {
  id: number;
  username: string;
  name: string;
  role: Role;
  shopId: number | null;
  shopName?: string | null;
}

const COOKIE = 'mxl_session';
const MAX_AGE = 60 * 60 * 24 * 7; // 7 days

/** Signing secret. AUTH_SECRET is required in production; falls back in local dev only. */
function secret(): string {
  if (process.env.AUTH_SECRET) return process.env.AUTH_SECRET;
  if (process.env.NODE_ENV === 'production') {
    throw new Error('AUTH_SECRET is not set. Configure AUTH_SECRET in production.');
  }
  return `mxl-shops-dev::${process.env.DATABASE_URL ?? 'local'}`;
}

/* ── Passwords (scrypt, per-user salt) ── */
export function hashPassword(password: string): string {
  const salt = randomBytes(16).toString('hex');
  const hash = scryptSync(password, salt, 64).toString('hex');
  return `scrypt$${salt}$${hash}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const [scheme, salt, hash] = stored.split('$');
  if (scheme !== 'scrypt' || !salt || !hash) return false;
  const a = Buffer.from(hash, 'hex');
  const b = scryptSync(password, salt, 64);
  return a.length === b.length && timingSafeEqual(a, b);
}

/* ── Signed session tokens ── */
function sign(payload: string): string {
  return createHmac('sha256', secret()).update(payload).digest('base64url');
}

export function createToken(user: SessionUser): string {
  const payload = Buffer.from(JSON.stringify({ ...user, exp: Date.now() + MAX_AGE * 1000 })).toString('base64url');
  return `${payload}.${sign(payload)}`;
}

function readToken(token: string): SessionUser | null {
  const [payload, sig] = token.split('.');
  if (!payload || !sig) return null;
  const expected = sign(payload);
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (typeof data.exp !== 'number' || data.exp < Date.now()) return null;
    if (data.role !== 'admin' && data.role !== 'seller') return null;
    if (data.role === 'seller' && typeof data.shopId !== 'number') return null;
    return {
      id: Number(data.id),
      username: String(data.username),
      name: String(data.name),
      role: data.role,
      shopId: data.shopId != null ? Number(data.shopId) : null,
      shopName: data.shopName ? String(data.shopName) : null,
    };
  } catch {
    return null;
  }
}

function readCookie(req: VercelRequest, name: string): string | null {
  const header = req.headers.cookie;
  if (!header) return null;
  for (const part of header.split(';')) {
    const [k, ...rest] = part.trim().split('=');
    if (k === name) return decodeURIComponent(rest.join('='));
  }
  return null;
}

export function getSessionUser(req: VercelRequest): SessionUser | null {
  const token = readCookie(req, COOKIE);
  return token ? readToken(token) : null;
}

function isSecure(req: VercelRequest): boolean {
  const proto = String(req.headers['x-forwarded-proto'] ?? '').split(',')[0].trim().toLowerCase();
  return proto === 'https' || String(req.headers['x-forwarded-ssl'] ?? '').toLowerCase() === 'on';
}

export function setSessionCookie(req: VercelRequest, res: VercelResponse, user: SessionUser) {
  const parts = [`${COOKIE}=${createToken(user)}`, 'Path=/', 'HttpOnly', 'SameSite=Lax', `Max-Age=${MAX_AGE}`];
  if (isSecure(req)) parts.push('Secure');
  res.setHeader('Set-Cookie', parts.join('; '));
}

export function clearSessionCookie(req: VercelRequest, res: VercelResponse) {
  const parts = [`${COOKIE}=`, 'Path=/', 'HttpOnly', 'SameSite=Lax', 'Max-Age=0'];
  if (isSecure(req)) parts.push('Secure');
  res.setHeader('Set-Cookie', parts.join('; '));
}

/**
 * Guard for API handlers. Returns the user, or sends 401/403 and returns null.
 *   const user = requireUser(req, res, ['admin']); if (!user) return;
 */
export function requireUser(req: VercelRequest, res: VercelResponse, roles?: Role[]): SessionUser | null {
  const user = getSessionUser(req);
  if (!user) {
    res.status(401).json({ error: 'Please sign in.' });
    return null;
  }
  if (roles && !roles.includes(user.role)) {
    res.status(403).json({ error: roles[0] === 'admin' ? 'Only an admin can do this.' : 'Only a seller can do this.' });
    return null;
  }
  return user;
}

/** Resolves the target shopId for a seller (their assigned shop) or admin (?shopId=N). */
export function resolveShopId(req: VercelRequest, res: VercelResponse, user: SessionUser): number | null {
  if (user.role === 'seller') {
    if (!user.shopId) {
      res.status(403).json({ error: 'No shop assigned to this account.' });
      return null;
    }
    return user.shopId;
  }
  const q = Number(req.query.shopId ?? (req.body as { shopId?: unknown } | undefined)?.shopId);
  if (Number.isInteger(q) && q > 0) return q;
  return null;
}
