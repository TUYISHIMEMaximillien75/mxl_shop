import { getSplit, sql, type SplitPct } from './_db.js';

export interface SplitBalances {
  pct: SplitPct;
  seller: { earned: number; withdrawn: number; balance: number };
  mxl: { earned: number; confirmed: number; pending: number; toDeposit: number };
  shop: { earned: number };
  /** Seller + MXL shares already taken out of the shop's cash. */
  reserved: number;
}

export async function getSplitBalances(shopId: number): Promise<SplitBalances> {
  const [e] = await sql`
    SELECT COALESCE(SUM(seller_share), 0) AS seller,
           COALESCE(SUM(mxl_share), 0)    AS mxl,
           COALESCE(SUM(shop_share), 0)   AS shop
    FROM sales
    WHERE shop_id = ${shopId}
  `;
  const [w] = await sql`
    SELECT COALESCE(SUM(amount), 0) AS total
    FROM seller_withdrawals
    WHERE shop_id = ${shopId}
  `;
  const [d] = await sql`
    SELECT COALESCE(SUM(amount) FILTER (WHERE status = 'confirmed'), 0) AS confirmed,
           COALESCE(SUM(amount) FILTER (WHERE status = 'pending'), 0)   AS pending
    FROM mxl_deposits
    WHERE shop_id = ${shopId}
  `;
  const sellerEarned = Number(e.seller);
  const mxlEarned = Number(e.mxl);
  const withdrawn = Number(w.total);
  const confirmed = Number(d.confirmed);
  const pending = Number(d.pending);
  return {
    pct: await getSplit(shopId),
    seller: { earned: sellerEarned, withdrawn, balance: sellerEarned - withdrawn },
    mxl: { earned: mxlEarned, confirmed, pending, toDeposit: mxlEarned - confirmed - pending },
    shop: { earned: Number(e.shop) },
    reserved: sellerEarned + mxlEarned,
  };
}