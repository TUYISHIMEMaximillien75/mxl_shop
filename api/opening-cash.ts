import type { VercelRequest, VercelResponse } from '@vercel/node';
import { requireUser, resolveShopId } from './_auth.js';
import { ensureSchema, sql } from './_db.js';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  const user = requireUser(req, res, ['seller']);
  if (!user) return;
  const shopId = resolveShopId(req, res, user);
  if (!shopId) return;
  await ensureSchema();

  if (req.method === 'GET') {
    const rows = await sql`SELECT opening_cash FROM shops WHERE id = ${shopId}`;
    return res.status(200).json({ openingCash: rows.length ? Number(rows[0].opening_cash) : 0 });
  }

  if (req.method === 'PUT') {
    const { openingCash } = (req.body ?? {}) as { openingCash?: number };
    if (openingCash == null || isNaN(Number(openingCash))) {
      return res.status(400).json({ error: 'openingCash must be a number.' });
    }
    await sql`UPDATE shops SET opening_cash = ${Number(openingCash)} WHERE id = ${shopId}`;
    return res.status(200).json({ openingCash: Number(openingCash) });
  }

  return res.status(405).json({ error: 'Method not allowed.' });
}