import type { VercelRequest, VercelResponse } from '@vercel/node';
import { requireUser, resolveShopId } from './_auth.js';
import { ensureSchema, sql } from './_db.js';

/**
 * Daily gross profit (sales subtotal − buying cost) for the last N days,
 * plus 6 warm-up days so the client can compute a 7-day rolling profit
 * for the very first day of the requested range. Days without sales
 * are returned with profit 0 so "no profit" periods are visible.
 */
export default async function handler(req: VercelRequest, res: VercelResponse) {
  const user = requireUser(req, res);
  if (!user) return;
  await ensureSchema();
  if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' });

  let shopId = resolveShopId(req, res, user);
  if (!shopId && user.role === 'admin') {
    const first = await sql`SELECT id FROM shops ORDER BY id ASC LIMIT 1`;
    shopId = first.length ? Number(first[0].id) : null;
  }
  if (!shopId) return res.status(404).json({ error: 'Shop not found.' });

  const requested = Number(req.query.days);
  const days = [14, 30, 90].includes(requested) ? requested : 30;
  const back = days - 1 + 6;

  const rows = await sql`
    SELECT
      to_char(d, 'YYYY-MM-DD')                                          AS day,
      COALESCE(SUM(si.subtotal - p.buying_price * si.qty), 0)           AS profit,
      COALESCE(SUM(si.subtotal), 0)                                     AS revenue
    FROM generate_series(
           (NOW() AT TIME ZONE 'Africa/Kigali')::date - ${back}::int,
           (NOW() AT TIME ZONE 'Africa/Kigali')::date,
           interval '1 day'
         ) AS d
    LEFT JOIN sales s       ON (s.sold_at AT TIME ZONE 'Africa/Kigali')::date = d::date AND s.shop_id = ${shopId}
    LEFT JOIN sale_items si ON si.sale_id = s.id
    LEFT JOIN products p    ON p.id = si.product_id
    GROUP BY d
    ORDER BY d ASC
  `;

  const shops = user.role === 'admin'
    ? (await sql`SELECT id, name FROM shops ORDER BY id ASC`).map((s) => ({ id: Number(s.id), name: String(s.name) }))
    : undefined;

  return res.status(200).json({
    shopId,
    shops,
    days,
    daily: rows.map((r) => ({
      day: String(r.day).slice(0, 10),
      profit: Number(r.profit),
      revenue: Number(r.revenue),
    })),
  });
}