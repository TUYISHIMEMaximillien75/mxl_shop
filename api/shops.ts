import type { VercelRequest, VercelResponse } from '@vercel/node';
import { hashPassword, requireUser } from './_auth.js';
import { ensureSchema, sql } from './_db.js';
import { getSplitBalances } from './_split.js';

/**
 * /api/shops (Admin only)
 *   GET   -> all shops with live stats, assigned sellers, MXL totals, and deposit list
 *   POST  -> create a shop (and optional seller account), OR ?action=add-seller
 *   PUT   -> update shop name, location, openingCash, and profit split %
 *   PATCH -> ?action=reset-password to reset a seller's password
 */
export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (!requireUser(req, res, ['admin'])) return;
  await ensureSchema();

  if (req.method === 'GET') {
    const shops = await sql`SELECT id, name, location, opening_cash, seller_pct, mxl_pct, shop_pct, created_at FROM shops ORDER BY id ASC`;
    const sellers = await sql`SELECT id, username, display_name, shop_id FROM users WHERE role = 'seller' ORDER BY id ASC`;
    const stockStats = await sql`
      SELECT shop_id,
             COUNT(*) AS product_count,
             COALESCE(SUM(buying_price * current_quantity), 0) AS stock_cost_value
      FROM products
      GROUP BY shop_id
    `;
    const salesStats = await sql`
      SELECT s.shop_id,
             COUNT(DISTINCT s.id) AS sales_count,
             COALESCE(SUM(si.subtotal), 0) AS total_revenue,
             COALESCE(SUM(si.subtotal - p.buying_price * si.qty), 0) AS gross_profit
      FROM sales s
      JOIN sale_items si ON si.sale_id = s.id
      JOIN products p ON p.id = si.product_id
      GROUP BY s.shop_id
    `;
    const purchStats = await sql`
      SELECT shop_id,
             COALESCE(SUM(total_rwf), 0) AS total_spent,
             COALESCE(SUM(extra_cash), 0) AS total_extra_cash
      FROM purchases
      GROUP BY shop_id
    `;
    const deposits = await sql`
      SELECT d.id, d.shop_id, s.name AS shop_name, d.amount, d.bank_ref, d.status, d.created_at, d.confirmed_at
      FROM mxl_deposits d
      JOIN shops s ON s.id = d.shop_id
      ORDER BY CASE WHEN d.status = 'pending' THEN 0 ELSE 1 END, d.created_at DESC
      LIMIT 100
    `;

    const stockMap = new Map(stockStats.map((r) => [Number(r.shop_id), r]));
    const salesMap = new Map(salesStats.map((r) => [Number(r.shop_id), r]));
    const purchMap = new Map(purchStats.map((r) => [Number(r.shop_id), r]));
    const sellerMap = new Map<number, { id: number; username: string; displayName: string }[]>();
    for (const s of sellers) {
      if (s.shop_id == null) continue;
      const sid = Number(s.shop_id);
      const list = sellerMap.get(sid) ?? [];
      list.push({ id: Number(s.id), username: String(s.username), displayName: String(s.display_name) });
      sellerMap.set(sid, list);
    }

    const shopList = await Promise.all(
      shops.map(async (sh) => {
        const id = Number(sh.id);
        const st = stockMap.get(id);
        const sa = salesMap.get(id);
        const pu = purchMap.get(id);
        const split = await getSplitBalances(id);
        const openingCash = Number(sh.opening_cash);
        const totalRevenue = Number(sa?.total_revenue ?? 0);
        const totalSpent = Number(pu?.total_spent ?? 0);
        const totalExtraCash = Number(pu?.total_extra_cash ?? 0);
        const cashBalance = openingCash + totalRevenue + totalExtraCash - totalSpent - split.reserved;
        return {
          id,
          name: String(sh.name),
          location: String(sh.location ?? ''),
          openingCash,
          pct: { seller: Number(sh.seller_pct), mxl: Number(sh.mxl_pct), shop: Number(sh.shop_pct) },
          createdAt: sh.created_at,
          sellers: sellerMap.get(id) ?? [],
          stats: {
            productCount: Number(st?.product_count ?? 0),
            stockCostValue: Number(st?.stock_cost_value ?? 0),
            salesCount: Number(sa?.sales_count ?? 0),
            totalRevenue,
            grossProfit: Number(sa?.gross_profit ?? 0),
            cashBalance,
            sellerBalance: split.seller.balance,
            mxlEarned: split.mxl.earned,
            mxlConfirmed: split.mxl.confirmed,
            mxlPending: split.mxl.pending,
            mxlToDeposit: split.mxl.toDeposit,
            shopEarned: split.shop.earned,
          },
        };
      }),
    );

    const totals = shopList.reduce(
      (acc, sh) => ({
        shopCount: acc.shopCount + 1,
        totalRevenue: acc.totalRevenue + sh.stats.totalRevenue,
        grossProfit: acc.grossProfit + sh.stats.grossProfit,
        mxlEarned: acc.mxlEarned + sh.stats.mxlEarned,
        mxlConfirmed: acc.mxlConfirmed + sh.stats.mxlConfirmed,
        mxlPending: acc.mxlPending + sh.stats.mxlPending,
        mxlToDeposit: acc.mxlToDeposit + sh.stats.mxlToDeposit,
      }),
      { shopCount: 0, totalRevenue: 0, grossProfit: 0, mxlEarned: 0, mxlConfirmed: 0, mxlPending: 0, mxlToDeposit: 0 },
    );

    return res.status(200).json({
      totals,
      shops: shopList,
      deposits: deposits.map((d) => ({
        id: Number(d.id),
        shopId: Number(d.shop_id),
        shopName: String(d.shop_name),
        amount: Number(d.amount),
        bankRef: d.bank_ref ? String(d.bank_ref) : '',
        status: String(d.status),
        createdAt: d.created_at,
        confirmedAt: d.confirmed_at,
      })),
    });
  }

  if (req.method === 'POST') {
    const action = String(req.query.action ?? '');

    if (action === 'add-seller') {
      const b = (req.body ?? {}) as { shopId?: number; username?: string; displayName?: string; password?: string };
      const shopId = Number(b.shopId);
      const username = b.username?.trim() ?? '';
      const displayName = b.displayName?.trim() || username;
      const password = b.password ?? '';
      if (!Number.isInteger(shopId) || shopId <= 0) return res.status(400).json({ error: 'Select a valid shop.' });
      if (!username) return res.status(400).json({ error: 'Seller username is required.' });
      if (password.length < 4) return res.status(400).json({ error: 'Password must be at least 4 characters.' });

      const exists = await sql`SELECT id FROM users WHERE lower(username) = ${username.toLowerCase()} LIMIT 1`;
      if (exists.length) return res.status(409).json({ error: `Username "${username}" is already taken.` });

      const [created] = await sql`
        INSERT INTO users (username, display_name, role, password_hash, shop_id)
        VALUES (${username}, ${displayName}, 'seller', ${hashPassword(password)}, ${shopId})
        RETURNING id, username, display_name, shop_id
      `;
      return res.status(201).json({
        id: Number(created.id),
        username: String(created.username),
        displayName: String(created.display_name),
        shopId: Number(created.shop_id),
      });
    }

    const b = (req.body ?? {}) as {
      name?: string;
      location?: string;
      openingCash?: number;
      sellerPct?: number;
      mxlPct?: number;
      shopPct?: number;
      sellerUsername?: string;
      sellerName?: string;
      sellerPassword?: string;
    };

    const name = b.name?.trim() ?? '';
    if (!name) return res.status(400).json({ error: 'Shop name is required.' });

    const openingCash = Number(b.openingCash ?? 0);
    if (!Number.isFinite(openingCash) || openingCash < 0) {
      return res.status(400).json({ error: 'Opening cash must be 0 or more.' });
    }

    const sellerPct = Number(b.sellerPct ?? 25);
    const mxlPct = Number(b.mxlPct ?? 25);
    const shopPct = Number(b.shopPct ?? 50);
    if ([sellerPct, mxlPct, shopPct].some((v) => !Number.isFinite(v) || v < 0 || v > 100) || Math.abs(sellerPct + mxlPct + shopPct - 100) > 0.001) {
      return res.status(400).json({ error: 'Profit split percentages must add up to 100%.' });
    }

    const sellerUsername = b.sellerUsername?.trim() ?? '';
    const sellerPassword = b.sellerPassword ?? '';
    if (sellerUsername) {
      if (sellerPassword.length < 4) return res.status(400).json({ error: 'Seller password must be at least 4 characters.' });
      const exists = await sql`SELECT id FROM users WHERE lower(username) = ${sellerUsername.toLowerCase()} LIMIT 1`;
      if (exists.length) return res.status(409).json({ error: `Username "${sellerUsername}" is already taken.` });
    }

    const [shop] = await sql`
      INSERT INTO shops (name, location, opening_cash, seller_pct, mxl_pct, shop_pct)
      VALUES (${name}, ${b.location?.trim() ?? ''}, ${openingCash}, ${sellerPct}, ${mxlPct}, ${shopPct})
      RETURNING id, name, location, opening_cash, seller_pct, mxl_pct, shop_pct
    `;
    const shopId = Number(shop.id);

    if (sellerUsername) {
      const displayName = b.sellerName?.trim() || sellerUsername;
      await sql`
        INSERT INTO users (username, display_name, role, password_hash, shop_id)
        VALUES (${sellerUsername}, ${displayName}, 'seller', ${hashPassword(sellerPassword)}, ${shopId})
      `;
    }

    return res.status(201).json({ id: shopId, name: String(shop.name) });
  }

  if (req.method === 'PUT') {
    const b = (req.body ?? {}) as {
      id?: number;
      name?: string;
      location?: string;
      openingCash?: number;
      sellerPct?: number;
      mxlPct?: number;
      shopPct?: number;
    };
    const id = Number(b.id || req.query.id);
    if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ error: 'Shop id is required.' });

    const name = b.name?.trim() ?? '';
    if (!name) return res.status(400).json({ error: 'Shop name is required.' });

    const openingCash = Number(b.openingCash ?? 0);
    if (!Number.isFinite(openingCash) || openingCash < 0) {
      return res.status(400).json({ error: 'Opening cash must be 0 or more.' });
    }

    const sellerPct = Number(b.sellerPct);
    const mxlPct = Number(b.mxlPct);
    const shopPct = Number(b.shopPct);
    if ([sellerPct, mxlPct, shopPct].some((v) => !Number.isFinite(v) || v < 0 || v > 100) || Math.abs(sellerPct + mxlPct + shopPct - 100) > 0.001) {
      return res.status(400).json({ error: 'Profit split percentages must add up to 100%.' });
    }

    const updated = await sql`
      UPDATE shops
      SET name = ${name},
          location = ${b.location?.trim() ?? ''},
          opening_cash = ${openingCash},
          seller_pct = ${sellerPct},
          mxl_pct = ${mxlPct},
          shop_pct = ${shopPct}
      WHERE id = ${id}
      RETURNING id
    `;
    if (!updated.length) return res.status(404).json({ error: 'Shop not found.' });
    return res.status(200).json({ ok: true });
  }

  if (req.method === 'PATCH') {
    const action = String(req.query.action ?? '');
    if (action === 'reset-password') {
      const b = (req.body ?? {}) as { userId?: number; password?: string };
      const userId = Number(b.userId);
      const password = b.password ?? '';
      if (!Number.isInteger(userId) || userId <= 0) return res.status(400).json({ error: 'Valid userId required.' });
      if (password.length < 4) return res.status(400).json({ error: 'Password must be at least 4 characters.' });
      const updated = await sql`
        UPDATE users SET password_hash = ${hashPassword(password)}
        WHERE id = ${userId} AND role = 'seller' RETURNING id
      `;
      if (!updated.length) return res.status(404).json({ error: 'Seller not found.' });
      return res.status(200).json({ ok: true });
    }
    return res.status(400).json({ error: 'Unknown action.' });
  }

  return res.status(405).json({ error: 'Method not allowed' });
}