# MXL Shops

Multi-shop inventory, POS sales, restock (*Kurangura*), profit trend, and profit-split manager built for small shops in Rwanda (RWF), with role-based access (`admin` and `seller`) and full offline PWA support.

## Tech Stack

- **Frontend:** React 19, TypeScript, Vite 8, Tailwind CSS v4, React Router, `vite-plugin-pwa` (Workbox + IndexedDB offline clone & sync outbox)
- **Backend / Production Server:** Standalone Node.js 22 HTTP server (`server.ts` compiled to `dist-server/server.js`) serving `dist/` and `/api/*` handlers from one process
- **Database:** Neon PostgreSQL (`@neondatabase/serverless`)

---

## Deploy with Coolify (Primary / Self-Hosted)

MXL Shops runs as a single Node.js 22 container using Coolify's **Nixpacks** build pack.

### 1. Create a Separate Neon PostgreSQL Database

Create a **dedicated Neon project or database** for MXL Shops (do not share a database with KuraTech Academy or other production apps) and copy its pooled connection string (`?sslmode=require`).

### 2. Configure the Application in Coolify

- **Repository:** `https://github.com/TUYISHIMEMaximillien75/mxl_shop` (branch `main`)
- **Build Pack:** `Nixpacks`
- **Base Directory:** `/`
- **Node.js Version:** `22` (pinned via `.nvmrc` and `package.json` `engines`)
- **Install Command:** `npm ci`
- **Build Command:** `npm run build:all`
- **Start Command:** `npm start`
- **Ports Exposes:** `3100`
- **Health Check Path:** `/healthz` (returns HTTP `200` with `{"ok":true}`)

### 3. Environment Variables in Coolify

Add these in Coolify → **Environment Variables**:

| Variable | Required | Value / Notes |
|---|---|---|
| `DATABASE_URL` | Yes | Separate Neon PostgreSQL connection string (`postgresql://...?sslmode=require`) |
| `AUTH_SECRET` | Yes | Long random string (`openssl rand -hex 32`) used to sign `HttpOnly` session cookies |
| `NODE_ENV` | Yes | `production` |
| `HOST` | Optional | `0.0.0.0` (server default; required so Coolify's proxy can reach the container) |
| `PORT` | Optional | `3100` (server default) |
| `INITIAL_ADMIN_PASSWORD` | First boot only | Password for initial `admin` user when `users` table is empty |
| `INITIAL_SELLER_PASSWORD` | First boot only | Password for initial `Sarah` seller user when `users` table is empty |

### 4. Custom Domain & HTTPS

- Set the Coolify **Domains** field to your custom domain (e.g. `https://shops.kuratech.online`) and enable automatic HTTPS/TLS in Coolify.
- **HTTPS is required** for PWA installation on phones/browsers and for `Secure` session cookies (`X-Forwarded-Proto: https` is handled automatically behind Coolify's proxy).
- Search-engine indexing is disabled via `X-Robots-Tag: noindex, nofollow, noarchive`, `<meta name="robots">`, and `public/robots.txt`.

### 5. Initial Account & Database Setup

- On container startup (`npm start`), `server.ts` connects to PostgreSQL and runs `ensureSchema()` once before listening on port `3100`.
- If the `users` table is empty (`COUNT(*) = 0`), it creates `Main Shop`, `admin` (role `admin`), and `Sarah` (role `seller`) using hashed `INITIAL_ADMIN_PASSWORD` and `INITIAL_SELLER_PASSWORD`.
- Existing accounts are **never** overwritten on subsequent restarts, and `INITIAL_*_PASSWORD` are not needed once the database is initialized.

### 6. CI Verification

`.github/workflows/deploy.yml` runs `npm ci`, `npm run lint`, and `npm run build:all` on pushes and pull requests to `main`, while Coolify handles builds and deployments.

---

## Deploy to Vercel (Alternative)

Vercel serverless deployment remains supported via `vercel.json` and `/api/*.ts`:

1. Import the repository in Vercel (framework `Vite` is auto-detected; Root Directory `/` or `mxl-shops` if nested).
2. In **Settings → Environment Variables**, add `DATABASE_URL`, `AUTH_SECRET`, `INITIAL_ADMIN_PASSWORD`, and `INITIAL_SELLER_PASSWORD`.
3. Deploy.

---

## Run Locally

```bash
cp .env.example .env      # Set DATABASE_URL, AUTH_SECRET, and INITIAL_*_PASSWORD
npm install
npm run dev               # Vite dev server + /api/* middleware
```

To test the production Node server locally:

```bash
npm run build:all
npm start                 # Serves dist/ and /api/* on http://0.0.0.0:3100
```

---

## Project Structure

```text
server.ts               Standalone Node.js 22 production server (dist/ + /api/* + /healthz)
api/                    API route handlers (auth, shops, products, sales, restock, analytics, profit-split, profit-trend)
src/
  components/           Layout, Sidebar, Modal, ProductTable, StockBadge, StatCard…
  context/              AuthContext, ProductsContext, ToastContext
  lib/                  api, adminApi, offlineDb (IndexedDB), offlineSync (outbox), validation, format
  pages/                Login, Sales, Restock, Dashboard, Inventory, AddProduct, Calculations, ProfitTrend, ProfitSplit, AdminOverview, AdminShops, AdminConfirmations, Settings
public/                 PWA icons, favicon.svg, robots.txt
db/schema.sql           Reference schema
```
