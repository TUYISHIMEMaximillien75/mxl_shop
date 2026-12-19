import { neon } from '@neondatabase/serverless';
import type { Product } from '../src/types.js';
import { SAMPLE_PRODUCTS } from './_sample-data.js';
import { hashPassword } from './_auth.js';

const url = process.env.DATABASE_URL;
if (!url) {
  throw new Error('DATABASE_URL is not set. Add it to .env (local) or Coolify environment variables.');
}

/** Neon HTTP client – works well in serverless functions. */
export const sql = neon(url);

let schemaReady: Promise<void> | null = null;

/** Inserts all sample products into a shop in one transaction. */
export async function insertSampleProducts(shopId: number) {
  await sql.transaction(
    SAMPLE_PRODUCTS.map(
      (p) => sql`
        INSERT INTO products
          (shop_id, name, category, buying_price, selling_price, initial_quantity, current_quantity, is_sample)
        VALUES
          (${shopId}, ${p.name}, ${p.category}, ${p.buyingPrice}, ${p.sellingPrice}, ${p.initialQuantity}, ${p.currentQuantity}, TRUE)
      `,
    ),
  );
}

async function setup() {
  await sql`
    CREATE TABLE IF NOT EXISTS products (
      id               SERIAL PRIMARY KEY,
      name             TEXT NOT NULL,
      category         TEXT NOT NULL,
      buying_price     NUMERIC(12,2) NOT NULL CHECK (buying_price > 0),
      selling_price    NUMERIC(12,2) NOT NULL CHECK (selling_price > 0),
      initial_quantity INTEGER NOT NULL CHECK (initial_quantity >= 0),
      current_quantity INTEGER NOT NULL CHECK (current_quantity >= 0),
      date_added       DATE NOT NULL DEFAULT CURRENT_DATE,
      is_sample        BOOLEAN NOT NULL DEFAULT FALSE,
      created_at       TIMESTAMPTZ NOT NULL DEFAULT now()
    )
  `;
  await sql`CREATE TABLE IF NOT EXISTS app_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)`;

  // Sales tables
  await sql`
    CREATE TABLE IF NOT EXISTS sales (
      id          SERIAL PRIMARY KEY,
      sold_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
      total_rwf   NUMERIC(12,2) NOT NULL,
      note        TEXT
    )
  `;
  await sql`
    CREATE TABLE IF NOT EXISTS sale_items (
      id          SERIAL PRIMARY KEY,
      sale_id     INTEGER NOT NULL REFERENCES sales(id) ON DELETE CASCADE,
      product_id  INTEGER NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
      qty         INTEGER NOT NULL CHECK (qty > 0),
      unit_price  NUMERIC(12,2) NOT NULL,
      subtotal    NUMERIC(12,2) NOT NULL
    )
  `;

  // Kurangura: shopping-list table
  await sql`
    CREATE TABLE IF NOT EXISTS restock_list (
      id            SERIAL PRIMARY KEY,
      product_id    INTEGER REFERENCES products(id) ON DELETE SET NULL,
      name          TEXT NOT NULL,
      category      TEXT NOT NULL DEFAULT '',
      selling_price NUMERIC(12,2),
      qty           INTEGER NOT NULL CHECK (qty > 0),
      buy_price     NUMERIC(12,2) NOT NULL CHECK (buy_price > 0),
      checked       BOOLEAN NOT NULL DEFAULT FALSE,
      created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
    )
  `;

  // Purchase history header
  await sql`
    CREATE TABLE IF NOT EXISTS purchases (
      id           SERIAL PRIMARY KEY,
      bought_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
      total_rwf    NUMERIC(12,2) NOT NULL,
      note         TEXT,
      extra_cash   NUMERIC(12,2) NOT NULL DEFAULT 0
    )
  `;

  // Purchase history lines
  await sql`
    CREATE TABLE IF NOT EXISTS purchase_items (
      id          SERIAL PRIMARY KEY,
      purchase_id INTEGER NOT NULL REFERENCES purchases(id) ON DELETE CASCADE,
      product_id  INTEGER REFERENCES products(id) ON DELETE SET NULL,
      name        TEXT NOT NULL,
      qty         INTEGER NOT NULL CHECK (qty > 0),
      buy_price   NUMERIC(12,2) NOT NULL,
      subtotal    NUMERIC(12,2) NOT NULL
    )
  `;

  // Shops table (Admin creates & manages shops)
  await sql`
    CREATE TABLE IF NOT EXISTS shops (
      id           SERIAL PRIMARY KEY,
      name         TEXT NOT NULL,
      location     TEXT NOT NULL DEFAULT '',
      opening_cash NUMERIC(12,2) NOT NULL DEFAULT 0,
      seller_pct   NUMERIC(5,2)  NOT NULL DEFAULT 25,
      mxl_pct      NUMERIC(5,2)  NOT NULL DEFAULT 25,
      shop_pct     NUMERIC(5,2)  NOT NULL DEFAULT 50,
      created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
    )
  `;

  // Ensure at least one default shop exists and preserve legacy app_meta settings
  let shopRows = await sql`SELECT id FROM shops ORDER BY id ASC LIMIT 1`;
  if (shopRows.length === 0) {
    const claimed = await sql`
      INSERT INTO app_meta (key, value) VALUES ('initial_shop_seeded', 'true')
      ON CONFLICT (key) DO NOTHING
      RETURNING key
    `;
    if (claimed.length > 0) {
      const ocRow = await sql`SELECT value FROM app_meta WHERE key = 'opening_cash'`;
      const spRow = await sql`SELECT value FROM app_meta WHERE key = 'profit_split'`;
      const openingCash = ocRow.length ? Number(ocRow[0].value) || 0 : 0;
      let pct = DEFAULT_SPLIT;
      if (spRow.length) {
        try {
          const parsed = JSON.parse(String(spRow[0].value)) as SplitPct;
          if (Math.abs(parsed.seller + parsed.mxl + parsed.shop - 100) < 0.001) pct = parsed;
        } catch {/* keep default */}
      }
      shopRows = await sql`
        INSERT INTO shops (name, location, opening_cash, seller_pct, mxl_pct, shop_pct)
        VALUES ('Main Shop', '', ${openingCash}, ${pct.seller}, ${pct.mxl}, ${pct.shop})
        RETURNING id
      `;
    } else {
      shopRows = await sql`SELECT id FROM shops ORDER BY id ASC LIMIT 1`;
    }
  }
  const defaultShopId = Number(shopRows[0].id);

  // Accounts for role-based login (admin / seller). Seeded once when the table is empty.
  await sql`
    CREATE TABLE IF NOT EXISTS users (
      id            SERIAL PRIMARY KEY,
      username      TEXT NOT NULL UNIQUE,
      display_name  TEXT NOT NULL,
      role          TEXT NOT NULL CHECK (role IN ('admin', 'seller')),
      password_hash TEXT NOT NULL,
      shop_id       INTEGER REFERENCES shops(id) ON DELETE SET NULL,
      created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
    )
  `;
  await sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS shop_id INTEGER REFERENCES shops(id) ON DELETE SET NULL`;
  const [{ n }] = await sql`SELECT COUNT(*)::int AS n FROM users`;
  if (Number(n) === 0) {
    const adminPassword = process.env.INITIAL_ADMIN_PASSWORD?.trim();
    const sellerPassword = process.env.INITIAL_SELLER_PASSWORD?.trim();
    if (!adminPassword || !sellerPassword) {
      throw new Error(
        'Initial account setup required: set INITIAL_ADMIN_PASSWORD and INITIAL_SELLER_PASSWORD environment variables for first-time initialization.',
      );
    }
    await sql`INSERT INTO users (username, display_name, role, password_hash, shop_id)
              VALUES ('admin', 'Admin', 'admin', ${hashPassword(adminPassword)}, NULL)
              ON CONFLICT (username) DO NOTHING`;
    await sql`INSERT INTO users (username, display_name, role, password_hash, shop_id)
              VALUES ('Sarah', 'Sarah', 'seller', ${hashPassword(sellerPassword)}, ${defaultShopId})
              ON CONFLICT (username) DO NOTHING`;
  }

  // Scope shop tables to shops(id), preserving all existing records under the default shop.
  await sql`ALTER TABLE products           ADD COLUMN IF NOT EXISTS shop_id INTEGER REFERENCES shops(id) ON DELETE CASCADE`;
  await sql`ALTER TABLE sales              ADD COLUMN IF NOT EXISTS shop_id INTEGER REFERENCES shops(id) ON DELETE CASCADE`;
  await sql`ALTER TABLE restock_list       ADD COLUMN IF NOT EXISTS shop_id INTEGER REFERENCES shops(id) ON DELETE CASCADE`;
  await sql`ALTER TABLE purchases          ADD COLUMN IF NOT EXISTS shop_id INTEGER REFERENCES shops(id) ON DELETE CASCADE`;

  // Profit split: per-sale shares (Seller / MXL / Shop), fixed at the time of sale.
  await sql`ALTER TABLE sales ADD COLUMN IF NOT EXISTS profit_rwf   NUMERIC(12,2)`;
  await sql`ALTER TABLE sales ADD COLUMN IF NOT EXISTS seller_share NUMERIC(12,2)`;
  await sql`ALTER TABLE sales ADD COLUMN IF NOT EXISTS mxl_share    NUMERIC(12,2)`;
  await sql`ALTER TABLE sales ADD COLUMN IF NOT EXISTS shop_share   NUMERIC(12,2)`;

  // MXL deposits to the bank. Status: pending (waiting for approval) | confirmed | rejected
  await sql`
    CREATE TABLE IF NOT EXISTS mxl_deposits (
      id           SERIAL PRIMARY KEY,
      shop_id      INTEGER REFERENCES shops(id) ON DELETE CASCADE,
      amount       NUMERIC(12,2) NOT NULL CHECK (amount > 0),
      bank_ref     TEXT,
      status       TEXT NOT NULL DEFAULT 'pending',
      created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
      confirmed_at TIMESTAMPTZ
    )
  `;
  await sql`ALTER TABLE mxl_deposits ADD COLUMN IF NOT EXISTS shop_id INTEGER REFERENCES shops(id) ON DELETE CASCADE`;

  // Seller withdrawals (money the seller took from his own share)
  await sql`
    CREATE TABLE IF NOT EXISTS seller_withdrawals (
      id         SERIAL PRIMARY KEY,
      shop_id    INTEGER REFERENCES shops(id) ON DELETE CASCADE,
      amount     NUMERIC(12,2) NOT NULL CHECK (amount > 0),
      note       TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )
  `;
  await sql`ALTER TABLE seller_withdrawals ADD COLUMN IF NOT EXISTS shop_id INTEGER REFERENCES shops(id) ON DELETE CASCADE`;

  // Backfill any pre-multi-shop rows onto defaultShopId
  await sql`UPDATE users              SET shop_id = ${defaultShopId} WHERE role = 'seller' AND shop_id IS NULL`;
  await sql`UPDATE products           SET shop_id = ${defaultShopId} WHERE shop_id IS NULL`;
  await sql`UPDATE sales              SET shop_id = ${defaultShopId} WHERE shop_id IS NULL`;
  await sql`UPDATE restock_list       SET shop_id = ${defaultShopId} WHERE shop_id IS NULL`;
  await sql`UPDATE purchases          SET shop_id = ${defaultShopId} WHERE shop_id IS NULL`;
  await sql`UPDATE mxl_deposits       SET shop_id = ${defaultShopId} WHERE shop_id IS NULL`;
  await sql`UPDATE seller_withdrawals SET shop_id = ${defaultShopId} WHERE shop_id IS NULL`;

  // One-time backfill for sales recorded before profit split existed (default 25/25/50).
  await sql`
    UPDATE sales s SET
      profit_rwf   = x.profit,
      seller_share = ROUND(GREATEST(x.profit, 0) * 0.25),
      mxl_share    = ROUND(GREATEST(x.profit, 0) * 0.25),
      shop_share   = x.profit - 2 * ROUND(GREATEST(x.profit, 0) * 0.25)
    FROM (
      SELECT si.sale_id, SUM(si.subtotal - p.buying_price * si.qty) AS profit
      FROM sale_items si JOIN products p ON p.id = si.product_id
      GROUP BY si.sale_id
    ) x
    WHERE s.id = x.sale_id AND s.profit_rwf IS NULL
  `;
}

/** Creates tables on first use (once per server instance). */
export function ensureSchema() {
  if (!schemaReady) {
    schemaReady = setup().catch((err) => {
      schemaReady = null; // retry next time
      throw err;
    });
  }
  return schemaReady;
}

type Row = Record<string, unknown>;

function toISODate(v: unknown): string {
  if (v instanceof Date) {
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${v.getFullYear()}-${pad(v.getMonth() + 1)}-${pad(v.getDate())}`;
  }
  return String(v).slice(0, 10);
}

/** Converts a database row (snake_case, NUMERIC as string) into a Product. */
export function rowToProduct(r: Row): Product {
  return {
    id: Number(r.id),
    name: String(r.name),
    category: String(r.category),
    buyingPrice: Number(r.buying_price),
    sellingPrice: Number(r.selling_price),
    initialQuantity: Number(r.initial_quantity),
    currentQuantity: Number(r.current_quantity),
    dateAdded: toISODate(r.date_added),
    isSample: Boolean(r.is_sample),
  };
}

export interface SplitPct { seller: number; mxl: number; shop: number }
export const DEFAULT_SPLIT: SplitPct = { seller: 25, mxl: 25, shop: 50 };

/** Profit-split percentages (seller / MXL / shop) for a shop, always totalling 100. */
export async function getSplit(shopId: number): Promise<SplitPct> {
  const rows = await sql`SELECT seller_pct, mxl_pct, shop_pct FROM shops WHERE id = ${shopId}`;
  if (!rows.length) return DEFAULT_SPLIT;
  const v: SplitPct = {
    seller: Number(rows[0].seller_pct),
    mxl: Number(rows[0].mxl_pct),
    shop: Number(rows[0].shop_pct),
  };
  return Math.abs(v.seller + v.mxl + v.shop - 100) < 0.01 ? v : DEFAULT_SPLIT;
}

/** Splits a profit amount. Seller & MXL get rounded shares; Shop gets the remainder (absorbs losses too). */
export function splitProfit(profit: number, pct: SplitPct) {
  const base = Math.max(profit, 0);
  const seller = Math.round((base * pct.seller) / 100);
  const mxl = Math.round((base * pct.mxl) / 100);
  return { seller, mxl, shop: profit - seller - mxl };
}
