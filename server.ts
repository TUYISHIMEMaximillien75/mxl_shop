import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { existsSync, readFileSync, statSync } from 'node:fs';
import net from 'node:net';
import { dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

/** Load .env into process.env without overriding existing environment variables. */
function loadDotEnv(filePath: string) {
  if (!existsSync(filePath)) return;
  const raw = readFileSync(filePath, 'utf8');
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq <= 0) continue;
    const key = trimmed.slice(0, eq).trim();
    let val = trimmed.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (process.env[key] === undefined) process.env[key] = val;
  }
}

const __dirname = dirname(fileURLToPath(import.meta.url));
// In production, compiled server lives at <root>/dist-server/server.js
const ROOT_DIR = resolve(__dirname, '..');
loadDotEnv(join(ROOT_DIR, '.env'));

// Give dual-stack DNS/TCP enough time when reaching Neon Postgres.
net.setDefaultAutoSelectFamilyAttemptTimeout(3000);

const DIST_DIR = join(ROOT_DIR, 'dist');
const API_DIR = join(__dirname, 'api');
const PORT = Number(process.env.PORT || 3100);
const HOST = process.env.HOST || '0.0.0.0';
const MAX_BODY_BYTES = 2 * 1024 * 1024; // 2 MB

/** Strip connection URLs or credential strings from logged/returned error messages. */
function safeErrorMessage(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err ?? 'Unknown error');
  return msg
    .replace(/postgres(?:ql)?:\/\/[^\s'"]+/gi, '[redacted-db-url]')
    .replace(/(password|secret|token)=[^\s&'"]+/gi, '$1=[redacted]');
}

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
};

type ApiHandler = (req: unknown, res: unknown) => Promise<unknown> | unknown;
const apiCache = new Map<string, ApiHandler>();

async function loadApiHandler(name: string): Promise<ApiHandler | null> {
  if (!name || name.startsWith('_') || name.includes('..') || name.includes('/')) return null;
  const cached = apiCache.get(name);
  if (cached) return cached;
  const file = resolve(API_DIR, `${name}.js`);
  if (!file.startsWith(API_DIR + '/') || !existsSync(file)) return null;
  const mod = (await import(pathToFileURL(file).href)) as { default: ApiHandler };
  apiCache.set(name, mod.default);
  return mod.default;
}

async function readJsonBody(req: IncomingMessage): Promise<{ ok: true; body: unknown } | { ok: false; status: number; error: string }> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = chunk as Buffer;
    total += buf.length;
    if (total > MAX_BODY_BYTES) return { ok: false, status: 413, error: 'Payload too large' };
    chunks.push(buf);
  }
  const raw = Buffer.concat(chunks).toString('utf8');
  if (!raw) return { ok: true, body: undefined };
  try {
    return { ok: true, body: JSON.parse(raw) };
  } catch {
    return { ok: false, status: 400, error: 'Invalid JSON body' };
  }
}

function sendStatic(res: ServerResponse, filePath: string, cacheControl: string) {
  const ext = extname(filePath).toLowerCase();
  res.statusCode = 200;
  res.setHeader('Content-Type', MIME[ext] || 'application/octet-stream');
  res.setHeader('Cache-Control', cacheControl);
  res.end(readFileSync(filePath));
}

const server = createServer(async (req: IncomingMessage, res: ServerResponse) => {
  // Never allow search engines to index this internal app
  res.setHeader('X-Robots-Tag', 'noindex, nofollow, noarchive');
  res.setHeader('X-Content-Type-Options', 'nosniff');

  const url = new URL(req.url ?? '/', `http://${req.headers.host || 'localhost'}`);
  const pathname = decodeURIComponent(url.pathname);

  if (pathname === '/healthz') {
    res.statusCode = 200;
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ ok: true }));
    return;
  }

  // ── 1. API routes (/api/<endpoint>) ──
  if (pathname.startsWith('/api/')) {
    const name = pathname.slice('/api/'.length).replace(/\/+$/, '');
    const handler = await loadApiHandler(name);
    if (!handler) {
      res.statusCode = 404;
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ error: 'API route not found' }));
      return;
    }

    const parsed = await readJsonBody(req);
    if (!parsed.ok) {
      res.statusCode = parsed.status;
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ error: parsed.error }));
      return;
    }

    const vreq = Object.assign(req, {
      query: Object.fromEntries(url.searchParams.entries()),
      body: parsed.body,
      cookies: {},
    });
    const vres = Object.assign(res, {
      status(code: number) {
        res.statusCode = code;
        return vres;
      },
      json(data: unknown) {
        if (!res.headersSent) res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify(data));
        return vres;
      },
      send(data: unknown) {
        res.end(typeof data === 'string' ? data : JSON.stringify(data));
        return vres;
      },
    });

    try {
      await handler(vreq, vres);
      if (!res.writableEnded) res.end();
    } catch (err) {
      const safeMsg = safeErrorMessage(err);
      console.error('[server api]', pathname, safeMsg);
      if (!res.headersSent) {
        res.statusCode = 500;
        res.setHeader('Content-Type', 'application/json');
      }
      if (!res.writableEnded) res.end(JSON.stringify({ error: safeMsg || 'Internal server error' }));
    }
    return;
  }

  // ── 2. Static PWA files from dist/ ──
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.statusCode = 405;
    res.end('Method not allowed');
    return;
  }

  const safeRel = pathname.replace(/^\/+/, '');
  const candidate = resolve(DIST_DIR, safeRel);
  if (safeRel && candidate.startsWith(DIST_DIR + '/') && existsSync(candidate) && statSync(candidate).isFile()) {
    const isNoCache =
      safeRel === 'index.html' ||
      safeRel === 'sw.js' ||
      safeRel === 'manifest.webmanifest' ||
      safeRel === 'robots.txt' ||
      safeRel.startsWith('workbox-');
    const cache = safeRel.startsWith('assets/') && !isNoCache
      ? 'public, max-age=31536000, immutable'
      : 'no-cache';
    sendStatic(res, candidate, cache);
    return;
  }

  // ── 3. SPA fallback -> dist/index.html ──
  const indexHtml = join(DIST_DIR, 'index.html');
  if (existsSync(indexHtml)) {
    sendStatic(res, indexHtml, 'no-cache');
    return;
  }

  res.statusCode = 500;
  res.end('App build missing. Run `npm run build:all` first.');
});

async function boot() {
  if (!process.env.AUTH_SECRET) {
    if (process.env.NODE_ENV === 'production') {
      throw new Error('AUTH_SECRET is required when NODE_ENV=production.');
    }
    console.warn('[warn] AUTH_SECRET is not set in .env; using development fallback secret.');
  }
  // Import dynamically after loadDotEnv() so DATABASE_URL is available in process.env.
  const { ensureSchema } = await import('./api/_db.js');
  // Run database schema setup & migrations at controlled startup before accepting traffic.
  await ensureSchema();
  server.listen(PORT, HOST, () => {
    console.log(`MXL shops listening on http://${HOST}:${PORT}`);
  });
}

boot().catch((err) => {
  console.error('[fatal] Startup failed:', safeErrorMessage(err));
  process.exit(1);
});

for (const sig of ['SIGINT', 'SIGTERM'] as const) {
  process.on(sig, () => {
    server.close(() => process.exit(0));
  });
}
