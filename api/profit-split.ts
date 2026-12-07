import type { VercelRequest, VercelResponse } from '@vercel/node';
import { requireUser, resolveShopId } from './_auth.js';
import { ensureSchema, sql } from './_db.js';
import { getSplitBalances } from './_split.js';

/**
 * /api/profit-split
 *   GET   -> balances, percentages, deposit + withdrawal history for a shop
 *   PUT   -> (admin) { shopId, seller, mxl, shop } new percentages for a shop (apply to FUTURE sales only)
 *   PATCH -> (admin) { id, status: 'confirmed' | 'rejected' } approve or reject a pending MXL deposit
 *   POST  -> (seller) { action: 'deposit' | 'withdraw', amount, bankRef?, note? }
 */
export default async function handler(req: VercelRequest, res: VercelResponse) {
  const user = requireUser(req, res);
  if (!user) return;
  await ensureSchema();

  if (req.method === 'GET') {
    let shopId = resolveShopId(req, res, user);
    if (!shopId && user.role === 'admin') {
      const first = await sql`SELECT id FROM shops ORDER BY id ASC LIMIT 1`;
      shopId = first.length ? Number(first[0].id) : null;
    }
    if (!shopId) return res.status(404).json({ error: 'Shop not found.' });

    const balances = await getSplitBalances(shopId);
    const deposits = await sql`
      SELECT id, amount, bank_ref, status, created_at, confirmed_at
      FROM mxl_deposits WHERE shop_id = ${shopId} ORDER BY created_at DESC LIMIT 50
    `;
    const withdrawals = await sql`
      SELECT id, amount, note, created_at FROM seller_withdrawals
      WHERE shop_id = ${shopId} ORDER BY created_at DESC LIMIT 50
    `;
    return res.status(200).json({
      shopId,
      ...balances,
      deposits: deposits.map((r) => ({
        id: Number(r.id),
        amount: Number(r.amount),
        bankRef: r.bank_ref ? String(r.bank_ref) : '',
        status: String(r.status),
        createdAt: r.created_at,
        confirmedAt: r.confirmed_at,
      })),
      withdrawals: withdrawals.map((r) => ({
        id: Number(r.id),
        amount: Number(r.amount),
        note: r.note ? String(r.note) : '',
        createdAt: r.created_at,
      })),
    });
  }

  if (req.method === 'PUT') {
    if (!requireUser(req, res, ['admin'])) return;
    const b = (req.body ?? {}) as { shopId?: number; seller?: number; mxl?: number; shop?: number };
    const shopId = Number(b.shopId || req.query.shopId);
    if (!Number.isInteger(shopId) || shopId <= 0) {
      return res.status(400).json({ error: 'shopId is required.' });
    }
    const vals = [b.seller, b.mxl, b.shop].map(Number);
    if (vals.some((v) => !Number.isFinite(v) || v < 0 || v > 100)) {
      return res.status(400).json({ error: 'Each percentage must be between 0 and 100.' });
    }
    if (Math.abs(vals[0] + vals[1] + vals[2] - 100) > 0.001) {
      return res.status(400).json({ error: 'Percentages must add up to exactly 100.' });
    }
    const updated = await sql`
      UPDATE shops SET seller_pct = ${vals[0]}, mxl_pct = ${vals[1]}, shop_pct = ${vals[2]}
      WHERE id = ${shopId} RETURNING id
    `;
    if (!updated.length) return res.status(404).json({ error: 'Shop not found.' });
    return res.status(200).json({ shopId, seller: vals[0], mxl: vals[1], shop: vals[2] });
  }

  if (req.method === 'PATCH') {
    if (!requireUser(req, res, ['admin'])) return;
    const b = (req.body ?? {}) as { id?: number; status?: string };
    if (b.status !== 'confirmed' && b.status !== 'rejected') {
      return res.status(400).json({ error: 'Status must be confirmed or rejected.' });
    }
    const updated = await sql`
      UPDATE mxl_deposits SET status = ${b.status}, confirmed_at = now()
      WHERE id = ${Number(b.id)} AND status = 'pending' RETURNING id
    `;
    if (!updated.length) return res.status(404).json({ error: 'Pending deposit not found.' });
    return res.status(200).json({ ok: true });
  }

  if (req.method === 'POST') {
    const seller = requireUser(req, res, ['seller']);
    if (!seller) return;
    const shopId = resolveShopId(req, res, seller);
    if (!shopId) return;

    const b = (req.body ?? {}) as { action?: string; amount?: number; bankRef?: string; note?: string };
    const amount = Math.round(Number(b.amount));
    if (!Number.isFinite(amount) || amount <= 0) {
      return res.status(400).json({ error: 'Amount must be greater than 0.' });
    }
    const bal = await getSplitBalances(shopId);

    if (b.action === 'deposit') {
      if (amount > bal.mxl.toDeposit) {
        return res.status(400).json({ error: `You only owe MXL ${bal.mxl.toDeposit} RWF right now.` });
      }
      await sql`
        INSERT INTO mxl_deposits (shop_id, amount, bank_ref)
        VALUES (${shopId}, ${amount}, ${b.bankRef?.trim() || null})
      `;
      return res.status(201).json({ ok: true });
    }

    if (b.action === 'withdraw') {
      if (amount > bal.seller.balance) {
        return res.status(400).json({ error: `Seller balance is only ${bal.seller.balance} RWF.` });
      }
      await sql`
        INSERT INTO seller_withdrawals (shop_id, amount, note)
        VALUES (${shopId}, ${amount}, ${b.note?.trim() || null})
      `;
      return res.status(201).json({ ok: true });
    }

    return res.status(400).json({ error: 'Unknown action.' });
  }

  return res.status(405).json({ error: 'Method not allowed' });
}