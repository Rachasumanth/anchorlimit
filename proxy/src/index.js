// AnchorLimit proxy. Holds COINGECKO_API_KEY and JUPITER_API_KEY server-side.
// Allowlist-only: nothing else is forwarded. Caches reads and rate-limits per IP.
import ASSETS from '../assets.json' with { type: 'json' };
import { JupiterScheduler, BusyError, jupCfgFromEnv } from './scheduler.js';

const USDC = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
const CG_BASE = 'https://pro-api.coingecko.com/api/v3';
const JUP_BASE = 'https://api.jup.ag';
// Public RPCs, tried in order. The AWS host can reach api.mainnet-beta.solana.com, so it goes first.
// (It blocks Cloudflare Worker egress, so the others matter if this ever runs as a Worker again.)
const RPC_URLS = ['https://api.mainnet-beta.solana.com', 'https://solana-rpc.publicnode.com', 'https://api.mainnet.solana.com'];
const TOKEN_2022 = 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb';
const MINTS = new Set(ASSETS.map((a) => a.mint));
const B58 = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const ID = /^[A-Za-z0-9-]{8,64}$/;
const RPC_METHODS = new Set(['getBalance', 'getAccountInfo']);

const TTL = { reference: 30, quote: 30 };
const RATE_PER_MIN = 120;

// Per-isolate sliding window. Best-effort limiter; Cloudflare also enforces upstream via cache.
const hits = new Map();
export function rateLimited(ip, now = Date.now(), limit = RATE_PER_MIN, map = hits) {
  const w = (map.get(ip) || []).filter((t) => now - t < 60000);
  w.push(now);
  map.set(ip, w);
  if (map.size > 5000) for (const [k, v] of map) if (now - v[v.length - 1] > 60000) map.delete(k);
  return w.length > limit;
}
// Seeker checks cost two public-RPC calls on a miss, so they get their own small per-IP budget on top of the general one.
const SEEKER_PER_MIN = 10;
const seekerHits = new Map();
export const seekerRateLimited = (ip, now = Date.now(), limit = SEEKER_PER_MIN) => rateLimited(ip, now, limit, seekerHits);

// Global (all clients) cap on upstream calls per minute, so many distinct IPs cannot burn the shared API budgets.
// CoinGecko Analyst plan is 500 calls/min; stay under it. Cache hits never reach this counter.
export const UPSTREAM_LIMITS = { coingecko: 400, jupiter: 300, rpc: 120 };
export class UpstreamBudgetError extends Error {}
const upstreamHits = { coingecko: [], jupiter: [], rpc: [] };
export function upstreamAllowed(bucket, now = Date.now(), limit = UPSTREAM_LIMITS[bucket]) {
  const w = upstreamHits[bucket].filter((t) => now - t < 60000);
  const ok = w.length < limit;
  if (ok) w.push(now);
  upstreamHits[bucket] = w;
  return ok;
}
export const resetUpstreamBudget = () => { upstreamHits.coingecko = []; upstreamHits.jupiter = []; upstreamHits.rpc = []; seekerHits.clear(); };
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

// Concurrent identical cache misses share one upstream fetch (a cold screen or a burst must not queue the same call N times).
const inflight = new Map();
async function cached(ctx, key, ttl, fetcher) {
  const cache = caches.default;
  const ck = new Request(`https://cache.anchorlimit.internal/${key}`);
  // ctx.bypassCache is set only by the server's own cache warmer (never from a request), so warm fetches always refresh the entry.
  const hit = ctx.bypassCache ? undefined : await cache.match(ck);
  if (hit) return hit;
  const share = !ctx.bypassCache;
  let p = share ? inflight.get(key) : undefined;
  if (!p) {
    p = (async () => {
      const res = await fetcher();
      const buf = await res.arrayBuffer();
      const out = { buf, status: res.status, headers: [...res.headers] };
      if (res.status === 200 && !res.headers.get('x-stale')) {
        const copy = new Response(buf, { status: 200, headers: res.headers });
        copy.headers.set('cache-control', `public, max-age=${ttl}`);
        ctx.waitUntil(cache.put(ck, copy));
      }
      return out;
    })();
    if (share) {
      inflight.set(key, p);
      const done = () => { if (inflight.get(key) === p) inflight.delete(key); };
      p.then(done, done);
    }
  }
  const o = await p;
  return new Response(o.buf.byteLength ? o.buf.slice(0) : null, { status: o.status, headers: o.headers });
}

// All Jupiter calls (quotes and Trigger V2) go through one scheduler, see scheduler.js for the lanes and numbers.
// Measured limit on this key: 10 x 200 per rolling 10 s, then 429. The scheduler starts at most 8 per 10 s.
export const jupiterScheduler = new JupiterScheduler();
export const resetJupiterScheduler = () => jupiterScheduler.reset();

// Last good quote per key, served (flagged) for a short time if Jupiter is rate limiting, busy or down.
const STALE_QUOTE_MS = 180_000;
const lastQuote = new Map();

async function jupFetch(env, path, init = {}, lane = 'quote') {
  jupiterScheduler.configure(jupCfgFromEnv(env));
  const run = () => jupiterScheduler.run(lane, () => {
    takeUpstream('jupiter');
    return fetch(`${JUP_BASE}${path}`, {
      ...init,
      headers: { 'x-api-key': env.JUPITER_API_KEY, ...(init.headers || {}) },
    });
  });
  let r = await run();
  for (let attempt = 1; r.status === 429 && attempt <= 3; attempt++) {
    const ra = Number(r.headers.get('retry-after'));
    const wait = Math.min(2500, ra > 0 ? ra * 1000 : 700 * attempt);
    // Someone else (or clock skew) filled the window: hold quote starts for the same time, then go through the scheduler again.
    jupiterScheduler.penalize(wait);
    await new Promise((res) => setTimeout(res, wait));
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
      `${CG_BASE}/simple/token_price/solana?contract_addresses=${mints.join(',')}&vs_currencies=usd&include_24hr_change=true&include_last_updated_at=true&precision=full`,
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
  // ctx.quoteTtl is set only by the server's own warmer, so warmed default-size entries live longer than ad-hoc ones.
  return cached(ctx, key, ctx.quoteTtl || TTL.quote, async () => {
    const stale = () => {
      const l = lastQuote.get(key);
      return l && Date.now() - l.at < STALE_QUOTE_MS ? json({ ...l.body, stale: true }, 200, { 'x-stale': '1' }) : null;
    };
    let r;
    try {
      r = await jupFetch(env, `/swap/v2/order?inputMint=${USDC}&outputMint=${mint}&amount=${Math.round(usd * 1e6)}`, {}, 'quote');
    } catch (e) {
      if (e instanceof BusyError) { const st = stale(); if (st) return st; throw e; }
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
  const r = await jupFetch(env, `/trigger/v2/${path}${url.search}`, init, 'trigger');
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

// ---- CoinGecko On-chain (GeckoTerminal) market data -------------------------------------------------------------
// Every CoinGecko call that is not /simple/token_price goes through cgGet(), which takes one slot of the global
// CoinGecko budget (400/min) per upstream call. /v1/market costs 2 calls on a cache miss, 0 on a hit.
const MARKET_TTL = 300;
const CANDLES = 168;
async function cgGet(env, path) {
  takeUpstream('coingecko');
  return fetch(`${CG_BASE}${path}`, { headers: { 'x-cg-pro-api-key': env.COINGECKO_API_KEY }, signal: AbortSignal.timeout(10_000) });
}
const num = (v) => (v === null || v === undefined || v === '' ? NaN : Number(v));
const unavailable = () => json({ error: 'market data unavailable' }, 502);

async function handleMarket(url, env, ctx) {
  const mint = url.searchParams.get('mint');
  if (!mint || !MINTS.has(mint)) return json({ error: 'unknown mint' }, 400);
  return cached(ctx, `market:${mint}`, MARKET_TTL, async () => {
    try {
      // 1. Top pools for the token. The list is ranked by liquidity and volume combined, so pick the highest liquidity ourselves.
      const pr = await cgGet(env, `/onchain/networks/solana/tokens/${mint}/pools?include=dex`);
      if (pr.status === 404) return json({ error: 'no pool' }, 404);
      if (!pr.ok) return unavailable();
      const pj = await pr.json();
      let best = null;
      let bestLiq = -Infinity;
      for (const p of Array.isArray(pj?.data) ? pj.data : []) {
        const liq = num(p?.attributes?.reserve_in_usd);
        if (typeof p?.attributes?.address === 'string' && B58.test(p.attributes.address) && Number.isFinite(liq) && liq > bestLiq) { best = p; bestLiq = liq; }
      }
      if (!best) return json({ error: 'no pool' }, 404);
      // The token can be either side of the pool. Use the side to take the token's own USD price and to invert the chart.
      const rel = best.relationships || {};
      const side = rel.base_token?.data?.id === `solana_${mint}` ? 'base' : rel.quote_token?.data?.id === `solana_${mint}` ? 'quote' : null;
      if (!side) return unavailable();
      const a = best.attributes;
      const priceUsd = num(side === 'base' ? a.base_token_price_usd : a.quote_token_price_usd);
      const dexId = rel.dex?.data?.id || '';
      const dexName = (pj.included || []).find((x) => x?.type === 'dex' && x.id === dexId)?.attributes?.name || dexId;
      // 2. Hourly candles for that pool, in USD, for the token's side. CoinGecko returns newest first.
      const or = await cgGet(env, `/onchain/networks/solana/pools/${a.address}/ohlcv/hour?aggregate=1&limit=${CANDLES}&currency=usd&token=${side}`);
      if (!or.ok) return unavailable();
      const oj = await or.json();
      const rows = oj?.data?.attributes?.ohlcv_list;
      if (!Array.isArray(rows)) return unavailable();
      const candles = rows
        .map((r) => (Array.isArray(r) ? r.slice(0, 6).map(Number) : []))
        .filter((r) => r.length === 6 && r.every(Number.isFinite))
        .sort((x, y) => x[0] - y[0])
        .slice(-CANDLES);
      if (!candles.length || !Number.isFinite(priceUsd)) return candles.length ? unavailable() : json({ error: 'no pool' }, 404);
      return json({
        source: 'CoinGecko',
        pool: { address: a.address, name: String(a.name || ''), dex: dexName, liquidityUsd: bestLiq, volume24hUsd: num(a.volume_usd?.h24) || 0, priceUsd },
        candles,
        fetchedAt: Date.now(),
      });
    } catch (e) {
      if (e instanceof UpstreamBudgetError) throw e;
      return unavailable();
    }
  });
}

// ---- Seeker Genesis Token check ----------------------------------------------------------------------------------
// Mirrors @solana-mobile/skr-genesis-token (v1.0.1): list the wallet's Token-2022 accounts, keep non-zero balances,
// read the mint accounts, and accept a mint only if it is owned by Token-2022 and its TLV extensions hold BOTH a
// TokenGroupMember (type 23) and a MetadataPointer (type 18) that point at the Seeker Genesis Token group.
// All RPC requests are built here from fixed templates; the wallet address is the only caller-supplied value and is
// validated as base58 first. This does not touch the generic /v1/rpc allowlist.
export const SGT_GROUP = 'GT22s89nU4iWFkNXj1Bw6uYhJJWDRPpShHt4Bk8f99Te';
const SEEKER_TTL = 600;
const SEEKER_MAX_ACCOUNTS = 20;
const B58_ALPHABET = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
export function b58decode(str) {
  let n = 0n;
  for (const ch of str) { const i = B58_ALPHABET.indexOf(ch); if (i < 0) return null; n = n * 58n + BigInt(i); }
  let hex = n.toString(16); if (hex.length % 2) hex = '0' + hex;
  const body = n === 0n ? [] : [...Buffer.from(hex, 'hex')];
  let zeros = 0; for (const ch of str) { if (ch === '1') zeros++; else break; }
  return Uint8Array.from([...new Array(zeros).fill(0), ...body]);
}
const SGT_GROUP_BYTES = b58decode(SGT_GROUP);

// Pure: raw Token-2022 mint account bytes -> member number (bigint) or null. Same offsets as the npm package.
export function decodeSgtMint(data) {
  if (!(data instanceof Uint8Array) || data.length < 166 || data[165] !== 1) return null;
  const dv = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const isGroup = (at) => at + 32 <= data.length && SGT_GROUP_BYTES.every((b, i) => data[at + i] === b);
  let group = false, pointer = false, member;
  for (let off = 166; off + 4 <= data.length;) {
    const type = dv.getUint16(off, true);
    const len = dv.getUint16(off + 2, true);
    const start = off + 4;
    const end = start + len;
    if (type === 0 || end > data.length) break;
    if (type === 18 && len === 64) pointer = isGroup(start + 32);
    else if (type === 23 && len === 72) { group = isGroup(start + 32); member = dv.getBigUint64(start + 64, true); }
    off = end;
  }
  return group && pointer && member !== undefined ? member : null;
}

async function rpcCall(method, params) {
  for (const u of RPC_URLS) {
    try {
      takeUpstream('rpc');
      const r = await fetch(u, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }), signal: AbortSignal.timeout(8_000) });
      if (!r.ok) continue;
      const j = await r.json();
      if (j && j.result !== undefined && !j.error) return j.result;
    } catch (e) {
      if (e instanceof UpstreamBudgetError) throw e;
    }
  }
  throw new Error('rpc unavailable');
}

async function handleSeeker(url, ctx, ip) {
  if (seekerRateLimited(ip)) return json({ error: 'rate limited' }, 429, { 'retry-after': '30' });
  const address = url.searchParams.get('address') || '';
  if (!B58.test(address)) return json({ error: 'bad address' }, 400);
  return cached(ctx, `seeker:${address}`, SEEKER_TTL, async () => {
    try {
      const ta = await rpcCall('getTokenAccountsByOwner', [address, { programId: TOKEN_2022 }, { encoding: 'jsonParsed', commitment: 'confirmed' }]);
      const held = [];
      for (const acc of Array.isArray(ta?.value) ? ta.value : []) {
        const info = acc?.account?.data?.parsed?.info;
        const amount = info?.tokenAmount?.amount;
        if (typeof info?.mint !== 'string' || !B58.test(info.mint) || typeof amount !== 'string' || !/^\d+$/.test(amount) || BigInt(amount) === 0n) continue;
        held.push(info.mint);
        if (held.length >= SEEKER_MAX_ACCOUNTS) break; // cap on non-zero accounts inspected
      }
      const mints = [...new Set(held)];
      const found = [];
      if (mints.length) {
        const ma = await rpcCall('getMultipleAccounts', [mints, { encoding: 'base64', commitment: 'confirmed' }]);
        const vals = Array.isArray(ma?.value) ? ma.value : [];
        mints.forEach((m, i) => {
          const v = vals[i];
          if (!v || v.owner !== TOKEN_2022 || !Array.isArray(v.data) || typeof v.data[0] !== 'string' || v.data[1] !== 'base64') return;
          if (decodeSgtMint(new Uint8Array(Buffer.from(v.data[0], 'base64'))) !== null) found.push(m);
        });
      }
      return json({ isSeeker: found.length > 0, mints: found, checkedAt: Date.now() });
    } catch (e) {
      if (e instanceof UpstreamBudgetError) throw e;
      return json({ error: 'seeker check unavailable' }, 502);
    }
  });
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
      else if (url.pathname === '/v1/market' && req.method === 'GET') res = await handleMarket(url, env, ctx);
      else if (url.pathname === '/v1/seeker' && req.method === 'GET') res = await handleSeeker(url, ctx, ip);
      else if (url.pathname === '/v1/rpc' && req.method === 'POST') res = await handleRpc(req);
      else if (url.pathname.startsWith('/v1/trigger/')) res = await handleTrigger(req, url, env);
      else res = json({ error: 'not found' }, 404);
    } catch (e) {
      res = e instanceof UpstreamBudgetError || e instanceof BusyError ? json({ error: 'busy, try again shortly' }, 429, { 'retry-after': e instanceof BusyError ? '5' : '30' }) : json({ error: 'internal' }, 500);
    }
    const out = new Response(res.body, res);
    for (const [k, v] of Object.entries(h)) out.headers.set(k, v);
    return out;
  },
};
