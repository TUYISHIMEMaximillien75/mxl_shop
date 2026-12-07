import type { VercelRequest, VercelResponse } from '@vercel/node';
import { requireUser, resolveShopId } from './_auth.js';
import { ensureSchema, insertSampleProducts, sql } from './_db.js';
import { sendError, withErrors } from './_http.js';

/**
 * /api/sample (seller only, scoped to the seller's shop)
 *   POST   -> add the sample products
 *   DELETE -> remove all sample products (your own products are kept)
 */
export default withErrors(async (req: VercelRequest, res: VercelResponse) => {
  const user = requireUser(req, res, ['seller']);
  if (!user) return;
  const shopId = resolveShopId(req, res, user);
  if (!shopId) return;
  await ensureSchema();

  if (req.method === 'POST') {
    await insertSampleProducts(shopId);
    res.status(201).json({ ok: true });
    return;
  }

  if (req.method === 'DELETE') {
    const rows = await sql`DELETE FROM products WHERE is_sample = TRUE AND shop_id = ${shopId} RETURNING id`;
    res.status(200).json({ ok: true, deleted: rows.length });
    return;
  }

  res.setHeader('Allow', 'POST, DELETE');
  sendError(res, 405, 'Method not allowed');
});