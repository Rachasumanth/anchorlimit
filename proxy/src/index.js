// AnchorLimit proxy. Holds COINGECKO_API_KEY and JUPITER_API_KEY server-side.
// Allowlist-only: nothing else is forwarded. Caches reads and rate-limits per IP.
import ASSETS from '../assets.json' with { type: 'json' };

const USDC = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
const CG_BASE = 'https://pro-api.coingecko.com/api/v3';
const JUP_BASE = 'https://api.jup.ag';
// Public RPCs, tried in order. The AWS host can reach api.mainnet-beta.solana.com, so it goes first.
// (It blocks Cloudflare Worker egress, so the others matter if this ever runs as a Worker again.)
const RPC_URLS = ['https://api.mainnet-beta.solana.com', 'https://solana-rpc.publicnode.com', 'https://api.mainnet.solana.com'];
const MINTS = new Set(ASSETS.map((a) => a.mint));
const B58 = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const ID = /^[A-Za-z0-9-]{8,64}$/;
const RPC_METHODS = new Set(['getBalance', 'getAccountInfo']);

const TTL = { reference: 30, quote: 30 };
const RATE_PER_MIN = 120;

// Per-isolate sliding window. Best-effort limiter; Cloudflare also enforces upstream via cache.
const hits = new Map();
export function rateLimited(ip, now = Date.now(), limit = RATE_PER_MIN) {
  const w = (hits.get(ip) || []).filter((t) => now - t < 60000);
  w.push(now);
  hits.set(ip, w);
  if (hits.size > 5000) for (const [k, v] of hits) if (now - v[v.length - 1] > 60000) hits.delete(k);
  return w.length > limit;
}

// Global (all clients) cap on upstream calls per minute, so many distinct IPs cannot burn the shared API budgets.
// CoinGecko Analyst plan is 500 calls/min; stay under it. Cache hits never reach this counter.
export const UPSTREAM_LIMITS = { coingecko: 400, jupiter: 300 };
export class UpstreamBudgetError extends Error {}
const upstreamHits = { coingecko: [], jupiter: [] };
export function upstreamAllowed(bucket, now = Date.now(), limit = UPSTREAM_LIMITS[bucket]) {
  const w = upstreamHits[bucket].filter((t) => now - t < 60000);
  const ok = w.length < limit;
  if (ok) w.push(now);
  upstreamHits[bucket] = w;
  return ok;
}
export const resetUpstreamBudget = () => { upstreamHits.coingecko = []; upstreamHits.jupiter = []; };
function takeUpstream(bucket) {
  if (!upstreamAllowed(bucket)) throw new UpstreamBudgetError(bucket);
}

const json = (body, status = 200, extra = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...extra } });

function cors(req, env) {
  const origin = req.headers.get('origin');
  const allowed = (env.ALLOWED_WEB_ORIGINS || '').split(',').filter(Boolean);
  if (origin && allowed.includes(origin)) {
    return {
      'access-control-allow-origin': origin,
      'access-control-allow-headers': 'content-type,authorization',
      'access-control-allow-methods': 'GET,POST,PATCH,OPTIONS',
      vary: 'origin',
    };
  }
  return {};
}

// Trigger V2 allowlist: [method, regex of path after /v1/trigger/]
export const TRIGGER_ROUTES = [
  ['POST', /^auth\/(challenge|verify|refresh|logout)$/],
  ['GET', /^vault$/],
  ['GET', /^vault\/register$/],
  ['POST', /^deposit\/craft$/],
  ['POST', /^orders\/price$/],
  ['PATCH', /^orders\/price\/[A-Za-z0-9-]{8,64}$/],
  ['POST', /^orders\/price\/cancel\/[A-Za-z0-9-]{8,64}$/],
  ['POST', /^orders\/price\/confirm-cancel\/[A-Za-z0-9-]{8,64}$/],
  ['GET', /^orders\/history$/],
];
export const isTriggerAllowed = (method, path) => TRIGGER_ROUTES.some(([m, r]) => m === method && r.test(path));

async function cached(ctx, key, ttl, fetcher) {
  const cache = caches.default;
  const ck = new Request(`https://cache.anchorlimit.internal/${key}`);
  // ctx.bypassCache is set only by the server's own cache warmer (never from a request), so warm fetches always refresh the entry.
  const hit = ctx.bypassCache ? undefined : await cache.match(ck);
  if (hit) return hit;
  const res = await fetcher();
  if (res.status === 200 && !res.headers.get('x-stale')) {
    const copy = new Response(res.clone().body, res);
    copy.headers.set('cache-control', `public, max-age=${ttl}`);
    ctx.waitUntil(cache.put(ck, copy));
  }
  return res;
}

// Jupiter allows about 10 requests per rolling 10 s window on this key (measured: 10 x 200 then 429s).
// Quote calls are therefore paced: one start per QUOTE_GAP_MS, queued in order. Trigger calls are not paced.
const QUOTE_GAP_MS = 1000;
const MAX_QUOTE_QUEUE_MS = 20_000;
let nextQuoteSlot = 0;
async function withQuoteGate(fn, gapMs = QUOTE_GAP_MS) {
  const now = Date.now();
  const start = Math.max(now, nextQuoteSlot);
  if (gapMs > 0 && start - now > MAX_QUOTE_QUEUE_MS) throw new UpstreamBudgetError('quote queue full');
  nextQuoteSlot = start + gapMs;
  if (start > now) await new Promise((res) => setTimeout(res, start - now));
  return fn();
}

// Last good quote per key, served (flagged) for a short time if Jupiter is rate limiting or down.
const STALE_QUOTE_MS = 180_000;
const lastQuote = new Map();

async function jupFetch(env, path, init = {}) {
  const run = () => {
    takeUpstream('jupiter');
    return fetch(`${JUP_BASE}${path}`, {
      ...init,
      headers: { 'x-api-key': env.JUPITER_API_KEY, ...(init.headers || {}) },
    });
  };
  let r = await run();
  for (let attempt = 1; r.status === 429 && attempt <= 3; attempt++) {
    const ra = Number(r.headers.get('retry-after'));
    await new Promise((res) => setTimeout(res, Math.min(2500, ra > 0 ? ra * 1000 : 700 * attempt)));
    r = await run();
  }
  return r;
}

async function handleReference(url, env, ctx) {
  const asked = (url.searchParams.get('mints') || '').split(',').filter(Boolean);
  const mints = asked.length ? asked : [...MINTS];
  if (mints.length > 30 || !mints.every((m) => MINTS.has(m))) return json({ error: 'unknown mint' }, 400);
  mints.sort();
  return cached(ctx, `ref:${mints.join(',')}`, TTL.reference, async () => {
    takeUpstream('coingecko');
    const r = await fetch(
      `${CG_BASE}/simple/token_price/solana?contract_addresses=${mints.join(',')}&vs_currencies=usd&include_24hr_change=true&include_last_updated_at=true`,
      { headers: { 'x-cg-pro-api-key': env.COINGECKO_API_KEY } },
    );
    if (!r.ok) return json({ error: 'reference unavailable', upstream: r.status }, 502);
    const data = await r.json();
    const out = {};
    for (const m of mints) {
      const d = data[m] || data[m.toLowerCase()];
      if (d && typeof d.usd === 'number') out[m] = { usd: d.usd, change24h: d.usd_24h_change ?? null, updatedAt: d.last_updated_at ?? null };
    }
    return json({ source: 'CoinGecko', prices: out });
  });
}

async function handleQuote(url, env, ctx) {
  const mint = url.searchParams.get('mint');
  const usd = Number(url.searchParams.get('usd'));
  const asset = ASSETS.find((a) => a.mint === mint);
  if (!asset) return json({ error: 'unknown mint' }, 400);
  if (!(usd >= 1 && usd <= 100000)) return json({ error: 'usd out of range' }, 400);
  const usdKey = Math.round(usd * 100);
  const key = `quote:${mint}:${usdKey}`;
  return cached(ctx, key, TTL.quote, async () => {
    const stale = () => {
      const l = lastQuote.get(key);
      return l && Date.now() - l.at < STALE_QUOTE_MS ? json({ ...l.body, stale: true }, 200, { 'x-stale': '1' }) : null;
    };
    let r;
    try {
      r = await withQuoteGate(() => jupFetch(env, `/swap/v2/order?inputMint=${USDC}&outputMint=${mint}&amount=${Math.round(usd * 1e6)}`), env.QUOTE_GAP_MS != null ? Number(env.QUOTE_GAP_MS) : QUOTE_GAP_MS);
    } catch (e) {
      if (e instanceof UpstreamBudgetError) throw e;
      return stale() ?? json({ error: 'quote unavailable' }, 502);
    }
    if (!r.ok) return stale() ?? json({ error: 'quote unavailable', upstream: r.status }, 502);
    const q = await r.json();
    if (!q.outAmount) return stale() ?? json({ error: 'no route' }, 502);
    const outTokens = Number(q.outAmount) / 10 ** asset.decimals;
    const body = {
      source: 'Jupiter',
      usd,
      outAmount: q.outAmount,
      pricePerToken: usd / outTokens,
      priceImpactPct: Number(q.priceImpactPct),
      fetchedAt: Date.now(),
    };
    lastQuote.set(key, { body, at: Date.now() });
    if (lastQuote.size > 500) lastQuote.delete(lastQuote.keys().next().value);
    return json(body);
  });
}

async function handleTrigger(req, url, env) {
  const path = url.pathname.replace(/^\/v1\/trigger\//, '');
  if (!isTriggerAllowed(req.method, path)) return json({ error: 'not allowed' }, 404);
  const headers = { 'content-type': 'application/json' };
  const auth = req.headers.get('authorization');
  if (auth) headers.authorization = auth;
  const init = { method: req.method, headers };
  if (req.method !== 'GET') {
    const body = await req.text();
    if (body.length > 20000) return json({ error: 'body too large' }, 413);
    init.body = body || undefined;
  }
  const r = await jupFetch(env, `/trigger/v2/${path}${url.search}`, init);
  return new Response(r.body, { status: r.status, headers: { 'content-type': r.headers.get('content-type') || 'application/json' } });
}

async function handleRpc(req) {
  let body;
  try { body = await req.json(); } catch { return json({ error: 'bad json' }, 400); }
  if (!RPC_METHODS.has(body?.method) || !Array.isArray(body.params) || !B58.test(String(body.params[0]))) return json({ error: 'not allowed' }, 400);
  const payload = JSON.stringify({ jsonrpc: '2.0', id: 1, method: body.method, params: body.params });
  const diag = [];
  for (const u of RPC_URLS) {
    try {
      const r = await fetch(u, { method: 'POST', headers: { 'content-type': 'application/json' }, body: payload });
      const text = await r.text();
      let j;
      try { j = JSON.parse(text); } catch { diag.push(`${new URL(u).host}:${r.status}`); continue; }
      if (r.ok && j.result !== undefined) return new Response(text, { status: 200, headers: { 'content-type': 'application/json' } });
      diag.push(`${new URL(u).host}:${r.status}:${String(j.error?.message || '').slice(0, 60)}`);
    } catch (e) { diag.push(`${new URL(u).host}:${String(e).slice(0, 40)}`); }
  }
  return json({ error: { message: 'rpc unavailable', diag } }, 502);
}

export default {
  async fetch(req, env, ctx) {
    const h = cors(req, env);
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: h });
    const url = new URL(req.url);
    const ip = req.headers.get('cf-connecting-ip') || 'unknown';
    if (rateLimited(ip)) return json({ error: 'rate limited' }, 429, { ...h, 'retry-after': '30' });
    let res;
    try {
      if (url.pathname === '/v1/health' && req.method === 'GET') res = json({ ok: true });
      else if (url.pathname === '/v1/assets' && req.method === 'GET') res = json({ usdcMint: USDC, assets: ASSETS });
      else if (url.pathname === '/v1/reference' && req.method === 'GET') res = await handleReference(url, env, ctx);
      else if (url.pathname === '/v1/quote' && req.method === 'GET') res = await handleQuote(url, env, ctx);
      else if (url.pathname === '/v1/rpc' && req.method === 'POST') res = await handleRpc(req);
      else if (url.pathname.startsWith('/v1/trigger/')) res = await handleTrigger(req, url, env);
      else res = json({ error: 'not found' }, 404);
    } catch (e) {
      res = e instanceof UpstreamBudgetError ? json({ error: 'busy, try again shortly' }, 429, { 'retry-after': '30' }) : json({ error: 'internal' }, 500);
    }
    const out = new Response(res.body, res);
    for (const [k, v] of Object.entries(h)) out.headers.set(k, v);
    return out;
  },
};
