// Node runtime for the AnchorLimit proxy (used on the AWS host; the Worker entry stays in src/index.js).
// Runs the same fetch handler behind a plain HTTP server, with an in-memory replacement for the Workers Cache API.
// Secrets come from the process environment (systemd EnvironmentFile), never from the repo.
import http from 'node:http';

const store = new Map();
const MAX_ENTRIES = 2000;
globalThis.caches = {
  default: {
    async match(req) {
      const e = store.get(req.url);
      if (!e) return undefined;
      if (Date.now() > e.expires) { store.delete(req.url); return undefined; }
      return new Response(e.body, { status: e.status, headers: e.headers });
    },
    async put(req, res) {
      const ttl = Number((res.headers.get('cache-control') || '').match(/max-age=(\d+)/)?.[1] || 0);
      if (!ttl) return;
      if (store.size >= MAX_ENTRIES) store.delete(store.keys().next().value);
      store.set(req.url, { body: await res.arrayBuffer(), status: res.status, headers: [...res.headers], expires: Date.now() + ttl * 1000 });
    },
  },
};

const { default: worker } = await import('./src/index.js');

const env = {
  COINGECKO_API_KEY: process.env.COINGECKO_API_KEY,
  JUPITER_API_KEY: process.env.JUPITER_API_KEY,
  ALLOWED_WEB_ORIGINS: process.env.ALLOWED_WEB_ORIGINS || 'http://localhost:8081,http://localhost:19006',
};
// Optional scheduler overrides (see src/scheduler.js): QUOTE_GAP_MS, JUP_WINDOW_MS, JUP_WINDOW_MAX, JUP_QUOTE_MAX, ...
for (const k of ['QUOTE_GAP_MS', 'JUP_WINDOW_MS', 'JUP_WINDOW_MAX', 'JUP_QUOTE_MAX', 'JUP_TRIGGER_HOLD_MS', 'JUP_TRIGGER_MAX_HOLD_MS', 'JUP_MAX_QUEUE_MS']) if (process.env[k]) env[k] = process.env[k];
if (!env.COINGECKO_API_KEY || !env.JUPITER_API_KEY) {
  console.error('COINGECKO_API_KEY and JUPITER_API_KEY must be set');
  process.exit(1);
}
const PORT = Number(process.env.PORT || 8787);
const WARM_USD = Number(process.env.WARM_USD ?? 50);
// Minimum time between the START of two quote warm passes (a pass starts when the previous one has finished, but not sooner).
const WARM_EVERY_MS = Number(process.env.WARM_EVERY_MS ?? 40_000);
// Cache lifetime of warmed default-size quotes. Ad-hoc sizes keep the 30 s TTL set in src/index.js.
const WARM_TTL_S = Number(process.env.WARM_TTL_S ?? 60);
const MARKET_WARM_EVERY_MS = Number(process.env.MARKET_WARM_EVERY_MS ?? 20_000);
const MARKET_TTL_S = 300;
const HOST = process.env.HOST || '127.0.0.1';
const MAX_BODY = 64 * 1024;

http
  .createServer(async (req, res) => {
    try {
      const chunks = [];
      let size = 0;
      for await (const c of req) {
        size += c.length;
        if (size > MAX_BODY) { res.writeHead(413).end(); return; }
        chunks.push(c);
      }
      const headers = new Headers();
      for (const [k, v] of Object.entries(req.headers)) if (typeof v === 'string') headers.set(k, v);
      // The reverse proxy (Caddy) appends the real client address to X-Forwarded-For. Earlier entries are
      // client-supplied and spoofable, so take the right-most entry as the client IP.
      const xff = (req.headers['x-forwarded-for'] || '').split(',').map((x) => x.trim()).filter(Boolean).pop();
      headers.set('cf-connecting-ip', xff || req.socket.remoteAddress || 'unknown');
      const body = req.method === 'GET' || req.method === 'HEAD' || !chunks.length ? undefined : Buffer.concat(chunks);
      const request = new Request(`http://${req.headers.host || 'localhost'}${req.url}`, { method: req.method, headers, body });
      const pending = [];
      const response = await worker.fetch(request, env, { waitUntil: (p) => pending.push(p) });
      res.writeHead(response.status, Object.fromEntries(response.headers));
      res.end(Buffer.from(await response.arrayBuffer()));
      await Promise.allSettled(pending);
    } catch (e) {
      if (!res.headersSent) res.writeHead(500, { 'content-type': 'application/json' });
      res.end('{"error":"internal"}');
    }
  })
  .listen(PORT, HOST, () => console.log(`anchorlimit-proxy listening on ${HOST}:${PORT}`));

// Cache warmers: quotes at the default size and /v1/market for every asset. Timing rationale is in warmer.mjs.
if (WARM_USD > 0) {
  const { default: assets } = await import('./assets.json', { with: { type: 'json' } });
  const { startWarmers } = await import('./warmer.mjs');
  startWarmers({ worker, env, assets, warmUsd: WARM_USD, everyMs: WARM_EVERY_MS, ttlS: WARM_TTL_S, marketEveryMs: MARKET_WARM_EVERY_MS, marketTtlS: MARKET_TTL_S });
}
