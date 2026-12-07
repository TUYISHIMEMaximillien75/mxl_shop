import type { VercelRequest, VercelResponse } from '@vercel/node';
import { ensureSchema, sql } from './_db.js';
import { clearSessionCookie, getSessionUser, setSessionCookie, verifyPassword, type SessionUser } from './_auth.js';

/**
 * /api/auth
 *   GET    -> current user (401 when signed out)
 *   POST   -> { username, password } sign in
 *   DELETE -> sign out
 */
export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method === 'GET') {
    const user = getSessionUser(req);
    if (!user) return res.status(401).json({ error: 'Not signed in.' });
    return res.status(200).json({ user });
  }

  if (req.method === 'DELETE') {
    clearSessionCookie(req, res);
    return res.status(200).json({ ok: true });
  }

  if (req.method === 'POST') {
    await ensureSchema();
    const { username, password } = (req.body ?? {}) as { username?: string; password?: string };
    if (!username?.trim() || !password) {
      return res.status(400).json({ error: 'Enter your username and password.' });
    }

    const rows = await sql`
      SELECT u.id, u.username, u.display_name, u.role, u.password_hash, u.shop_id, s.name AS shop_name
      FROM users u
      LEFT JOIN shops s ON s.id = u.shop_id
      WHERE lower(u.username) = ${username.trim().toLowerCase()} LIMIT 1
    `;
    const row = rows[0];
    const ok = row ? verifyPassword(password, String(row.password_hash)) : false;
    if (!row || !ok) {
      await new Promise((r) => setTimeout(r, 600)); // slow down guessing
      return res.status(401).json({ error: 'Wrong username or password.' });
    }

    const user: SessionUser = {
      id: Number(row.id),
      username: String(row.username),
      name: String(row.display_name),
      role: row.role === 'admin' ? 'admin' : 'seller',
      shopId: row.shop_id != null ? Number(row.shop_id) : null,
      shopName: row.shop_name ? String(row.shop_name) : null,
    };
    setSessionCookie(req, res, user);
    return res.status(200).json({ user });
  }

  return res.status(405).json({ error: 'Method not allowed' });
}
