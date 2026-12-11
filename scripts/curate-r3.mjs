// AnchorLimit curation, round 3: find 0-3 STEADIER long-tail Solana tokens with a real, repeatable instant-buy premium.
//
// Usage:  node scripts/curate-r3.mjs [--fresh] [--phase=screen|quote|report|all]
//   screen = CoinGecko/RPC checks only (discovery, reference, authorities, top pool, 7-day candles)
//   quote  = Jupiter quotes, 3 spaced $50 samples, $25/$100/$250, Trigger V2 craft check
//   report = (re)write scripts/curation-r3-result.json from the cache
// Keys:   read ONLY from the env file named by the ANCHORLIMIT_ENV_FILE environment variable, or from already-exported
//         COINGECKO_API_KEY / JUPITER_API_KEY. Key values are never printed, logged or written; only lengths are shown.
// State:  cached in ANCHORLIMIT_R3_CACHE (default /tmp/anchorlimit-curate-r3-cache.json); an interrupted run resumes
//         without re-spending calls, and call budgets span resumed runs. --fresh deletes the cache.
// Safety:
//  - Jupiter (key shared with the live proxy): >= 3.6 s between calls, never more than 3 calls in any 10 s window,
//    429 retry-after honoured, hard cap JUP_BUDGET calls in total (Trigger V2 calls and 429 retries included).
//  - CoinGecko: >= 0.6 s between calls, hard cap CG_BUDGET.
//  - Trigger V2 uses a throwaway in-memory ed25519 key. Only auth, vault and deposit/craft are called. No order is
//    created and nothing is funded.
//  - Do not run two copies at once (a lock file in /tmp is checked).
import fs from 'fs';
import nacl from 'tweetnacl';
import bs58 from 'bs58';

// ---------- config ----------
const ARGS = process.argv.slice(2);
const FRESH = ARGS.includes('--fresh');
const PHASE = (ARGS.find((a) => a.startsWith('--phase=')) || '--phase=all').split('=')[1];
const ENV_FILE = process.env.ANCHORLIMIT_ENV_FILE || '';
const CACHE_FILE = process.env.ANCHORLIMIT_R3_CACHE || '/tmp/anchorlimit-curate-r3-cache.json';
const LOCK_FILE = '/tmp/anchorlimit-curate-r3.lock';
const OUT_FILE = new URL('./curation-r3-result.json', import.meta.url);

const USDC = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
const USDT = 'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB';
const WSOL = 'So11111111111111111111111111111111111111112';
const SIDE_LABEL = { [USDC]: 'USDC', [USDT]: 'USDT', [WSOL]: 'SOL' };
const JUP = 'https://api.jup.ag';
const CGB = 'https://pro-api.coingecko.com/api/v3';
const RPC = 'https://api.mainnet-beta.solana.com';
const TRIGGER = `${JUP}/trigger/v2`;

const JUP_BUDGET = 110, CG_BUDGET = 150;
const JUP_GAP_MS = 3600, CG_GAP_MS = 600, RPC_GAP_MS = 1500;
const CG_PRE_SAMPLE_LIMIT = Number(process.env.R3_CG_PRE_SAMPLE_LIMIT) || 122;            // stop the CoinGecko-only screening after this many calls (keeps room for the sampling references)
const MAX_QUOTE_TOKENS = 24;                // at most this many tokens get a Jupiter quote
const SAMPLE_GAP_MS = 62_000;               // >= 60 s between the three $50 samples of one token
const TRIGGER_AMOUNT = '11000000';          // 11 USDC

const RULES = {
  r1_steady: { max24hChangeAbsPct: 15, maxSevenDayCloseRatio: 1.6, maxCandleDeviationFromRolling24hMedianPct: 8, minCandles: 144 },
  r2_pool: { minLiquidityUsd: 150_000, maxLiquidityUsd: 3_000_000, minVolume24hUsd: 50_000, otherSide: 'SOL, USDC or USDT' },
  r3_age: { minPoolAgeDays: 30, minPoolAgeDaysForPumpMints: 60 },
  r4_authorities: 'mint authority null, freeze authority null, no Token-2022 transfer fee / transfer hook / non-transferable / permanent delegate / pausable',
  r5_reference: { coingeckoUsdForExactMint: true, maxReferenceVsTopPoolPct: 1, maxReferenceAgeMin: 15 },
  r6_quotes: 'Jupiter USDC->token quotes at $25, $50, $100, $250',
  r7_premium: { minPremiumPct: 0.8, samples: 3, minSampleGapSec: 60, maxSpreadPp: 0.6, referenceRefetchedBeforeEveryFiftyQuote: true },
  r8_trigger: 'Trigger V2 deposit/craft accepts 11 USDC deposit (throwaway in-memory key, nothing funded, no order created)',
  other: 'exclude scam-looking names and meme-of-the-day tokens (pump mints need >= 60 days of pool history)',
  maxSelected: 3,
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const now = () => new Date().toISOString();
const num = (x) => (x == null || x === '' ? null : Number.isFinite(Number(x)) ? Number(x) : null);
const median = (a) => { const s = [...a].sort((x, y) => x - y); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const r2 = (x, d = 2) => (x == null ? null : Math.round(x * 10 ** d) / 10 ** d);

// Seeds: screened in round 2 but never sampled (mints from docs/CURATION.md and the round-2 cache).
const SEEDS = [
  ['KLED', '1zJX5gRnjLgmTpq5sVwkq69mNDQkCemqoasyjaPW6jm'],
  ['SID', '5w3wVdJaESaJKyLmStM6Hv9UyUkmZ1b9DLQquAqqpump'],
  ['LC', '43YakhC3TcSuTgSXnxFgw8uKL8VkuLuFa4M6Bninpump'],
  ['OPCAT', 'BJL6UgRceGFc5JVtX7EPrVQdCbertqNtyVdAFWyHETCH'],
  ['DJT', 'DJTu7vi8norVzdVAffgvb39VP7wjKeTsgaMBJrzfxvoF'],
];
// Round-2 assets: the three being removed, and the two that stay (not re-measured here).
const EXCLUDE_R2 = new Set([
  'AT13ipG8K4HDyEJm3H1ZVQV2Bw8sihewoLQReSMsYo3o', 'HmCxqpgxaQng3A73F7vLgJjc9sr6ACFt8CEJwWY2hMGR', '4jfRNGVvZCCe98hWLPtizGxMAGrCDCVgLzdBHgM2pump',
  'DtcicPCKTKeAh7TDEzTym3hXeoHAoMiBdYJhMYxZpump', 'DrZ26cKJDksVRWib3DVVsjo9eeXccc7hKhDJviiYEEZY',
]);

// ---------- env (values never printed) ----------
function loadEnv() {
  const out = {};
  if (ENV_FILE && fs.existsSync(ENV_FILE)) {
    for (const line of fs.readFileSync(ENV_FILE, 'utf8').split('\n')) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
      if (m) out[m[1]] = m[2].replace(/^["']|["']$/g, '');
    }
  }
  return { cg: process.env.COINGECKO_API_KEY || out.COINGECKO_API_KEY, jup: process.env.JUPITER_API_KEY || out.JUPITER_API_KEY };
}
const KEYS = loadEnv();
if (!KEYS.cg || !KEYS.jup) { console.error('Missing COINGECKO_API_KEY or JUPITER_API_KEY (env or the file named by ANCHORLIMIT_ENV_FILE).'); process.exit(1); }
console.log(`keys loaded: coingecko len=${KEYS.cg.length}, jupiter len=${KEYS.jup.length}`);

// ---------- single-instance lock ----------
if (fs.existsSync(LOCK_FILE)) {
  const pid = Number(fs.readFileSync(LOCK_FILE, 'utf8'));
  let alive = false; try { process.kill(pid, 0); alive = true; } catch { /* stale */ }
  if (alive) { console.error(`another curate-r3 run is active (pid ${pid}); refusing to start`); process.exit(1); }
}
fs.writeFileSync(LOCK_FILE, String(process.pid));
const unlock = () => { try { if (fs.readFileSync(LOCK_FILE, 'utf8') === String(process.pid)) fs.unlinkSync(LOCK_FILE); } catch { /* gone */ } };
process.on('exit', unlock);
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => { try { save(); } catch { /* ignore */ } process.exit(130); });

// ---------- cache + counters ----------
if (FRESH && fs.existsSync(CACHE_FILE)) fs.unlinkSync(CACHE_FILE);
const S = fs.existsSync(CACHE_FILE) ? JSON.parse(fs.readFileSync(CACHE_FILE, 'utf8')) : {};
S.calls ||= { jupiter: 0, jupiter429: 0, jupiterByKind: {}, coingecko: 0, coingeckoByKind: {}, rpc: 0 };
S.startedAt ||= now();
S.cand ||= {};            // mint -> candidate record
S.rejected ||= {};        // mint -> {symbol, mint, rule, reason, evidence?}
const save = () => fs.writeFileSync(CACHE_FILE, JSON.stringify(S));
const reject = (c, rule, reason, evidence) => {
  S.rejected[c.mint] = { symbol: c.symbol, mint: c.mint, rule, reason, ...(evidence ? { evidence } : {}) };
  c.status = 'rejected'; save();
  console.log(`  x ${c.symbol} (${c.mint.slice(0, 6)}…) rule ${rule}: ${reason}`);
};

// ---------- pacers ----------
let jupTimes = [], lastJup = 0, lastCg = 0, lastRpc = 0, jupGap = JUP_GAP_MS;
async function jupFetch(kind, url, opts = {}, attempt = 0) {
  if (S.calls.jupiter >= JUP_BUDGET) throw new Error('Jupiter call budget exhausted');
  for (;;) {
    const t = Date.now();
    jupTimes = jupTimes.filter((x) => t - x < 10_000);
    const wait = Math.max(lastJup + jupGap - t, jupTimes.length >= 3 ? jupTimes[0] + 10_050 - t : 0);
    if (wait <= 0) break;
    await sleep(wait);
  }
  lastJup = Date.now(); jupTimes.push(lastJup);
  S.calls.jupiter++; S.calls.jupiterByKind[kind] = (S.calls.jupiterByKind[kind] || 0) + 1;
  const r = await fetch(url, { ...opts, headers: { 'content-type': 'application/json', 'x-api-key': KEYS.jup, ...(opts.headers || {}) } });
  if (r.status === 429) {
    S.calls.jupiter429++;
    const ra = Number(r.headers.get('retry-after')) || 10;
    console.log(`  jupiter 429 on ${kind}, backing off ${ra}s (gap now 5 s)`);
    jupGap = 5000; lastJup = Date.now() + ra * 1000; save();
    if (attempt >= 2) return { status: 429, text: await r.text(), json: null };
    return jupFetch(kind, url, opts, attempt + 1);
  }
  const text = await r.text();
  let json = null; try { json = JSON.parse(text); } catch { /* keep text */ }
  save();
  return { status: r.status, text, json };
}
async function cgFetch(kind, path) {
  if (S.calls.coingecko >= CG_BUDGET) throw new Error('CoinGecko call budget exhausted');
  const wait = lastCg + CG_GAP_MS - Date.now();
  if (wait > 0) await sleep(wait);
  lastCg = Date.now();
  S.calls.coingecko++; S.calls.coingeckoByKind[kind] = (S.calls.coingeckoByKind[kind] || 0) + 1;
  const r = await fetch(`${CGB}${path}`, { headers: { 'x-cg-pro-api-key': KEYS.cg } });
  const text = await r.text();
  let json = null; try { json = JSON.parse(text); } catch { /* keep text */ }
  save();
  if (r.status === 429) { console.log('  coingecko 429, sleeping 30s'); await sleep(30_000); }
  return { status: r.status, json, text };
}
async function rpc(method, params) {
  const wait = lastRpc + RPC_GAP_MS - Date.now();
  if (wait > 0) await sleep(wait);
  lastRpc = Date.now();
  S.calls.rpc++;
  const r = await fetch(RPC, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) });
  const j = await r.json().catch(() => null);
  save();
  return j;
}
const mintOf = (rel) => rel?.data?.id?.replace(/^solana_/, '');
const ageDays = (iso) => (iso ? (Date.now() - Date.parse(iso)) / 86_400_000 : null);

// Parse one CoinGecko pool object for a given token mint -> pool record from the token's point of view.
function poolFor(p, mint, dexNames = {}) {
  const a = p.attributes || {}, rel = p.relationships || {};
  const base = mintOf(rel.base_token), quote = mintOf(rel.quote_token);
  const side = base === mint ? 'base' : quote === mint ? 'quote' : null;
  if (!side) return null;
  const other = side === 'base' ? quote : base;
  const [sb, sq] = String(a.name || '').split(' / ').map((s) => s.trim());
  const ch = num(a.price_change_percentage?.h24);
  const dexId = rel.dex?.data?.id || '';
  return {
    address: a.address, name: a.name, dex: dexNames[dexId] || dexId, side, otherMint: other,
    otherSide: SIDE_LABEL[other] || `other:${(side === 'base' ? sq : sb) || other}`, otherAllowed: !!SIDE_LABEL[other],
    liq: num(a.reserve_in_usd), vol24: num(a.volume_usd?.h24),
    priceUsd: num(side === 'base' ? a.base_token_price_usd : a.quote_token_price_usd),
    // CoinGecko's pool change is for the base token; invert it when our token is the quote side.
    change24: ch == null ? null : side === 'base' ? ch : (1 / (1 + ch / 100) - 1) * 100,
    createdAt: a.pool_created_at, symbol: side === 'base' ? sb : sq,
  };
}

// ---------- phase 1: discovery (CoinGecko On-chain lists + Jupiter token list), free filters ----------
async function discover() {
  if (S.discovered?.wave3) return;
  const wave1Done = !!S.discovered;
  const wave2Done = !!S.discovered?.wave2;
  const addPool = (p, source) => {
    for (const mint of [mintOf(p.relationships?.base_token), mintOf(p.relationships?.quote_token)]) {
      if (!mint || SIDE_LABEL[mint]) continue;
      const pr = poolFor(p, mint);
      if (!pr) continue;
      const c = (S.cand[mint] ||= { mint, symbol: pr.symbol, sources: [], pools: [], status: 'new' });
      if (!c.sources.includes(source)) c.sources.push(source);
      if (!c.pools.some((x) => x.address === pr.address)) c.pools.push(pr);
    }
  };
  // Server-side filters: liquidity band, volume >= 50k, pool >= 30 days old, |24h change| <= 25% (loose; exact check later).
  const bands = [[150_000, 500_000, 3], [500_000, 1_500_000, 2], [1_500_000, 3_000_000, 1]];
  for (const [lo, hi, pages] of wave1Done ? [] : bands) {
    for (let page = 1; page <= pages; page++) {
      const q = `networks=solana&reserve_in_usd_min=${lo}&reserve_in_usd_max=${hi}&h24_volume_usd_min=50000&pool_created_hour_min=720&price_change_percentage_min=-25&price_change_percentage_max=25&price_change_percentage_duration=24h&sort=h24_volume_usd_desc&page=${page}`;
      const r = await cgFetch('megafilter', `/onchain/pools/megafilter?${q}`);
      console.log(`  megafilter liq ${lo}-${hi} page ${page}: HTTP ${r.status}, ${r.json?.data?.length ?? 0} pools`);
      for (const p of r.json?.data || []) addPool(p, `megafilter:${lo}-${hi}`);
      if ((r.json?.data?.length ?? 0) < 20) break;
    }
  }
  // Wave 2 ("steady" bias): same filters but |24h change| <= 12% on the server side, so more pages are relevant.
  for (const [lo, hi, pages] of wave2Done ? [] : [[150_000, 600_000, 6], [600_000, 1_500_000, 2]]) {
    for (let page = 1; page <= pages; page++) {
      const q = `networks=solana&reserve_in_usd_min=${lo}&reserve_in_usd_max=${hi}&h24_volume_usd_min=50000&pool_created_hour_min=720&price_change_percentage_min=-12&price_change_percentage_max=12&price_change_percentage_duration=24h&sort=h24_volume_usd_desc&page=${page}`;
      const r = await cgFetch('megafilter-steady', `/onchain/pools/megafilter?${q}`);
      console.log(`  megafilter(steady) liq ${lo}-${hi} page ${page}: HTTP ${r.status}, ${r.json?.data?.length ?? 0} pools`);
      for (const p of r.json?.data || []) addPool(p, `megafilter-steady:${lo}-${hi}`);
      if ((r.json?.data?.length ?? 0) < 20) break;
    }
  }
  for (const page of wave1Done ? [] : [1, 2]) {
    const r = await cgFetch('trending', `/onchain/networks/solana/trending_pools?duration=24h&page=${page}`);
    console.log(`  trending 24h page ${page}: HTTP ${r.status}, ${r.json?.data?.length ?? 0} pools`);
    for (const p of r.json?.data || []) addPool(p, 'trending:24h');
  }
  // Jupiter token list (2 calls): add tokens in the liquidity band with a small 24h move that CoinGecko lists did not show.
  let jupAdded = 0;
  for (const path of wave1Done ? [] : ['/tokens/v2/toporganicscore/24h?limit=100', '/tokens/v2/toptraded/24h?limit=100']) {
    const r = await jupFetch('tokenlist', `${JUP}${path}`);
    console.log(`  jupiter ${path.split('?')[0]}: HTTP ${r.status}, ${Array.isArray(r.json) ? r.json.length : 0} tokens`);
    for (const t of Array.isArray(r.json) ? r.json : []) {
      const liq = num(t.liquidity), chg = num(t.stats24h?.priceChange);
      if (SIDE_LABEL[t.id] || liq == null || liq < RULES.r2_pool.minLiquidityUsd || liq > RULES.r2_pool.maxLiquidityUsd) continue;
      if (chg != null && Math.abs(chg) > RULES.r1_steady.max24hChangeAbsPct) continue;
      const c = (S.cand[t.id] ||= { mint: t.id, symbol: t.symbol, sources: [], pools: [], status: 'new' });
      if (!c.sources.includes('jupiter-list')) { c.sources.push('jupiter-list'); if (!c.pools.length) jupAdded++; }
      c.name = t.name; c.jup = { decimals: t.decimals, liquidity: liq, priceChange24: chg, firstPool: t.firstPool?.createdAt || null, isVerified: t.isVerified };
    }
  }
  // Wave 3: CoinGecko's solana-ecosystem category (coins that have a CoinGecko listing, so a reference price exists),
  // mapped to Solana mints through coins/list?include_platform=true. Pools are resolved later, only for survivors.
  let catAdded = 0;
  {
    const ids = [];
    for (const page of [1, 2]) {
      const r = await cgFetch('categories', `/coins/markets?vs_currency=usd&category=solana-ecosystem&order=volume_desc&per_page=250&page=${page}&price_change_percentage=24h`);
      console.log(`  coins/markets solana-ecosystem page ${page}: HTTP ${r.status}, ${Array.isArray(r.json) ? r.json.length : 0} coins`);
      for (const m of Array.isArray(r.json) ? r.json : []) {
        const chg = num(m.price_change_percentage_24h), vol = num(m.total_volume);
        if (chg == null || Math.abs(chg) > RULES.r1_steady.max24hChangeAbsPct || vol == null || vol < 50_000) continue;
        ids.push({ id: m.id, symbol: String(m.symbol).toUpperCase(), name: m.name, chg, vol });
      }
    }
    const lr = await cgFetch('coins-list', '/coins/list?include_platform=true&status=active');
    const byId = new Map((Array.isArray(lr.json) ? lr.json : []).map((x) => [x.id, x.platforms?.solana]));
    console.log(`  coins/list: HTTP ${lr.status}, ${byId.size} coins; ${ids.length} category coins pass volume/24h-change`);
    for (const m of ids) {
      const mint = byId.get(m.id);
      if (!mint || SIDE_LABEL[mint]) continue;
      const c = (S.cand[mint] ||= { mint, symbol: m.symbol, sources: [], pools: [], status: 'new' });
      if (!c.sources.includes('coingecko-category:solana-ecosystem')) { c.sources.push('coingecko-category:solana-ecosystem'); if (!c.pools.length && !c.jup) catAdded++; }
      c.name ||= m.name; c.cgCoin = { id: m.id, change24: m.chg, volume24: m.vol };
    }
  }
  for (const [symbol, mint] of wave1Done ? [] : SEEDS) {
    const c = (S.cand[mint] ||= { mint, symbol, sources: [], pools: [], status: 'new' });
    if (!c.sources.includes('round2-unsampled')) c.sources.push('round2-unsampled');
  }
  S.discovered = { ...(S.discovered || {}), at: now(), total: Object.keys(S.cand).length, jupiterOnly: (S.discovered?.jupiterOnly || 0) + jupAdded, wave2: true, wave3: true, categoryAdded: catAdded };
  save();
  console.log(`discovered ${S.discovered.total} distinct tokens (${jupAdded} only from the Jupiter list)`);
}

// ---------- phase 2: free filters on discovery data (no calls) ----------
function freeFilters() {
  const known = new Set();
  for (const f of ['../proxy/assets.json', './candidates.json']) {
    try { for (const a of JSON.parse(fs.readFileSync(new URL(f, import.meta.url), 'utf8'))) known.add(a.mint); } catch { /* optional */ }
  }
  const R = RULES;
  for (const c of Object.values(S.cand)) {
    if (c.status !== 'new') continue;
    if (known.has(c.mint)) { c.status = 'skipped'; S.rejected[c.mint] = { symbol: c.symbol, mint: c.mint, rule: 'n/a', reason: 'already an app asset or in candidates.json (liquid, premium about 0)' }; continue; }
    if (EXCLUDE_R2.has(c.mint)) { c.status = 'skipped'; S.rejected[c.mint] = { symbol: c.symbol, mint: c.mint, rule: 'n/a', reason: 'round-2 asset (removed or kept by the review), not re-measured' }; continue; }
    if (!c.pools.length) { c.free = 'pending-pools'; c.status = 'ok-free'; continue; } // Jupiter-list token or seed: pools resolved later
    const top = [...c.pools].sort((a, b) => (b.liq || 0) - (a.liq || 0))[0];
    c.topSeen = top;
    if (!top.otherAllowed) { reject(c, 2, `top pool ${top.name} is paired with ${top.otherSide}, not SOL/USDC/USDT`); continue; }
    if (top.liq < R.r2_pool.minLiquidityUsd) { reject(c, 2, `top-pool liquidity $${Math.round(top.liq)} < $150k`); continue; }
    if (top.liq > R.r2_pool.maxLiquidityUsd) { reject(c, 2, `too liquid ($${Math.round(top.liq)}), premium would be ~0`); continue; }
    if (top.vol24 < R.r2_pool.minVolume24hUsd) { reject(c, 2, `top-pool 24h volume $${Math.round(top.vol24)} < $50k`); continue; }
    const age = ageDays(top.createdAt), need = c.mint.endsWith('pump') ? R.r3_age.minPoolAgeDaysForPumpMints : R.r3_age.minPoolAgeDays;
    if (age != null && age < need) { reject(c, 3, `pool is ${r2(age, 1)} days old (< ${need}${c.mint.endsWith('pump') ? ', pump-style mint' : ''})`); continue; }
    if (top.change24 != null && Math.abs(top.change24) > R.r1_steady.max24hChangeAbsPct) { reject(c, 1, `24h change ${r2(top.change24)}% (pool)`); continue; }
    c.status = 'ok-free';
  }
  save();
  const n = Object.values(S.cand).filter((c) => c.status === 'ok-free').length;
  console.log(`free filters: ${n} candidates remain of ${Object.keys(S.cand).length}`);
}

// ---------- phase 3: CoinGecko reference batch, then authorities via RPC ----------
async function references() {
  const list = Object.values(S.cand).filter((c) => c.status === 'ok-free' && !c.refChecked);
  for (let i = 0; i < list.length; i += 30) {
    const batch = list.slice(i, i + 30);
    const r = await cgFetch('reference-batch', `/simple/token_price/solana?contract_addresses=${batch.map((c) => c.mint).join(',')}&vs_currencies=usd&precision=full&include_24hr_change=true&include_last_updated_at=true`);
    console.log(`  reference batch ${i / 30 + 1}: HTTP ${r.status}, ${Object.keys(r.json || {}).length} priced`);
    const refs = {}; for (const [k, v] of Object.entries(r.json || {})) refs[k.toLowerCase()] = v;
    const t = Date.now() / 1000;
    for (const c of batch) {
      c.refChecked = true;
      const ref = refs[c.mint.toLowerCase()];
      if (!ref || !(ref.usd > 0)) { reject(c, 5, 'no CoinGecko USD reference for this exact mint'); continue; }
      const age = ref.last_updated_at ? t - ref.last_updated_at : null;
      c.ref = { usd: ref.usd, change24: num(ref.usd_24h_change), ageSec: age == null ? null : Math.round(age), fetchedAt: now() };
      if (age != null && age > RULES.r5_reference.maxReferenceAgeMin * 60) { reject(c, 5, `reference is ${Math.round(age / 60)} min old`); continue; }
      if (c.ref.change24 != null && Math.abs(c.ref.change24) > RULES.r1_steady.max24hChangeAbsPct) { reject(c, 1, `24h change ${r2(c.ref.change24)}% (CoinGecko reference)`); continue; }
      if (c.topSeen?.priceUsd) {
        c.refVsPoolPct = (ref.usd / c.topSeen.priceUsd - 1) * 100;
        if (Math.abs(c.refVsPoolPct) > RULES.r5_reference.maxReferenceVsTopPoolPct) { reject(c, 5, `reference differs from top-pool price by ${r2(c.refVsPoolPct)}% (> 1%)`, { refUsd: ref.usd, poolUsd: c.topSeen.priceUsd }); continue; }
      }
    }
    save();
  }
}
async function authorities() {
  const list = Object.values(S.cand).filter((c) => c.status === 'ok-free' && c.ref && !c.mintInfo);
  for (let i = 0; i < list.length; i += 100) {
    const batch = list.slice(i, i + 100);
    const j = await rpc('getMultipleAccounts', [batch.map((c) => c.mint), { encoding: 'jsonParsed' }]);
    batch.forEach((c, k) => {
      const a = j?.result?.value?.[k]; const p = a?.data?.parsed;
      if (!p || p.type !== 'mint') { reject(c, 4, 'could not read the SPL mint account via RPC'); return; }
      const ext = p.info.extensions || [];
      const names = ext.map((e) => e.extension);
      const tf = ext.find((e) => e.extension === 'transferFeeConfig');
      const fee = tf ? Math.max(tf.state?.olderTransferFee?.transferFeeBasisPoints || 0, tf.state?.newerTransferFee?.transferFeeBasisPoints || 0) : 0;
      const hook = ext.find((e) => e.extension === 'transferHook')?.state?.programId;
      c.mintInfo = { program: a.owner, decimals: p.info.decimals, mintAuthority: p.info.mintAuthority, freezeAuthority: p.info.freezeAuthority, extensions: names };
      const bad = [];
      if (p.info.mintAuthority) bad.push('mint authority active');
      if (p.info.freezeAuthority) bad.push('freeze authority active');
      if (fee > 0) bad.push(`Token-2022 transfer fee ${fee} bps`);
      if (hook) bad.push('Token-2022 transfer hook');
      for (const n of ['nonTransferable', 'permanentDelegate', 'pausableConfig']) if (names.includes(n)) bad.push(`Token-2022 ${n}`);
      if (bad.length) reject(c, 4, bad.join('; '), c.mintInfo);
    });
    save();
  }
  console.log(`authority check done; ${Object.values(S.cand).filter((c) => c.status === 'ok-free' && c.mintInfo).length} tokens remain`);
}

// ---------- phase 4: verified top pool, then 7-day hourly candles ----------
function candleStats(rows, token) {
  const c = rows.map((r) => (Array.isArray(r) ? r.slice(0, 6).map(Number) : [])).filter((r) => r.length === 6 && r.every(Number.isFinite)).sort((x, y) => x[0] - y[0]);
  const close = c.map((r) => r[4]);
  if (!c.length) return { n: 0 };
  const min = Math.min(...close), max = Math.max(...close);
  const outliers = [];
  for (let i = 0; i < c.length; i++) {
    const win = close.slice(Math.max(0, i - 23), i + 1);
    if (win.length < 12) continue;
    const m = median(win), dev = (close[i] / m - 1) * 100;
    if (Math.abs(dev) > RULES.r1_steady.maxCandleDeviationFromRolling24hMedianPct) outliers.push({ ts: new Date(c[i][0] * 1000).toISOString(), closeUsd: close[i], rollingMedianUsd: m, devPct: r2(dev) });
  }
  const last = c[c.length - 1], dayAgo = [...c].reverse().find((r) => r[0] <= last[0] - 24 * 3600);
  return {
    n: c.length, firstTs: new Date(c[0][0] * 1000).toISOString(), lastTs: new Date(last[0] * 1000).toISOString(), min, max, ratio: max / min,
    change24: dayAgo ? (last[4] / dayAgo[4] - 1) * 100 : null, lastCloseUsd: last[4], outliers,
  };
}
async function topPoolAndCandles() {
  const list = Object.values(S.cand).filter((c) => c.status === 'ok-free' && c.ref && c.mintInfo && !c.verified)
    // Order: candidates with a known pool, thinner first (premium more likely real); then category-only coins,
    // steadiest 24h change first, with the very high-volume (likely exchange-traded, liquid) ones last.
    .sort((a, b) => ((a.topSeen?.liq ?? 1e12) - (b.topSeen?.liq ?? 1e12)) || (((a.cgCoin?.volume24 > 800_000) - (b.cgCoin?.volume24 > 800_000)) || Math.abs(a.cgCoin?.change24 ?? 99) - Math.abs(b.cgCoin?.change24 ?? 99)));
  let done = 0;
  for (const c of list) {
    if (S.calls.coingecko >= CG_PRE_SAMPLE_LIMIT) { console.log(`  CoinGecko screening limit (${CG_PRE_SAMPLE_LIMIT}) reached; ${list.length - done} candidates not examined`); break; }
    done++;
    const pr = await cgFetch('token-pools', `/onchain/networks/solana/tokens/${c.mint}/pools?include=dex`);
    if (pr.status !== 200 || !Array.isArray(pr.json?.data)) { reject(c, 2, `token pools lookup failed (HTTP ${pr.status})`); continue; }
    const dexNames = {}; for (const x of pr.json.included || []) if (x?.type === 'dex') dexNames[x.id] = x.attributes?.name;
    const pools = pr.json.data.map((p) => poolFor(p, c.mint, dexNames)).filter(Boolean);
    const top = [...pools].sort((a, b) => (b.liq || 0) - (a.liq || 0))[0];
    if (!top) { reject(c, 2, 'no pool found'); continue; }
    c.topPool = top; c.poolsSeen = pools.length;
    const R = RULES;
    if (!top.otherAllowed) { reject(c, 2, `top pool by reserve ${top.name} is paired with ${top.otherSide}`); continue; }
    if (top.liq < R.r2_pool.minLiquidityUsd) { reject(c, 2, `top-pool liquidity $${Math.round(top.liq)} < $150k`); continue; }
    if (top.liq > R.r2_pool.maxLiquidityUsd) { reject(c, 2, `too liquid ($${Math.round(top.liq)})`); continue; }
    if (top.vol24 < R.r2_pool.minVolume24hUsd) { reject(c, 2, `top-pool 24h volume $${Math.round(top.vol24)} < $50k`); continue; }
    const age = ageDays(top.createdAt), need = c.mint.endsWith('pump') ? R.r3_age.minPoolAgeDaysForPumpMints : R.r3_age.minPoolAgeDays;
    if (age != null && age < need) { reject(c, 3, `pool is ${r2(age, 1)} days old (< ${need})`); continue; }
    if (top.change24 != null && Math.abs(top.change24) > R.r1_steady.max24hChangeAbsPct) { reject(c, 1, `24h change ${r2(top.change24)}% (top pool)`); continue; }
    if (top.priceUsd) {
      c.refVsPoolPct = (c.ref.usd / top.priceUsd - 1) * 100;
      if (Math.abs(c.refVsPoolPct) > R.r5_reference.maxReferenceVsTopPoolPct) { reject(c, 5, `reference differs from top-pool price by ${r2(c.refVsPoolPct)}% (> 1%)`, { refUsd: c.ref.usd, poolUsd: top.priceUsd }); continue; }
    } else { reject(c, 5, 'top pool has no USD price to compare with the reference'); continue; }
    const or = await cgFetch('ohlcv', `/onchain/networks/solana/pools/${top.address}/ohlcv/hour?aggregate=1&limit=168&currency=usd&token=${top.side}`);
    const rows = or.json?.data?.attributes?.ohlcv_list;
    if (or.status !== 200 || !Array.isArray(rows)) { reject(c, 1, `hourly candles unavailable (HTTP ${or.status})`); continue; }
    const st = candleStats(rows);
    c.candles = { n: st.n, firstTs: st.firstTs, lastTs: st.lastTs, min: st.min, max: st.max, ratio: st.ratio, change24: st.change24, outliers: st.outliers };
    c.verified = true; save();
    if (st.n < R.r1_steady.minCandles) { reject(c, 1, `only ${st.n} hourly candles in 7 days (< ${R.r1_steady.minCandles})`); continue; }
    if (st.ratio > R.r1_steady.maxSevenDayCloseRatio) { reject(c, 1, `7-day max/min close ratio ${r2(st.ratio)} > 1.6`, { min: st.min, max: st.max }); continue; }
    if (st.change24 != null && Math.abs(st.change24) > R.r1_steady.max24hChangeAbsPct) { reject(c, 1, `24h change ${r2(st.change24)}% (candles)`); continue; }
    if (st.outliers.length) { reject(c, 1, `${st.outliers.length} hourly close(s) deviate > 8% from the 24h rolling median (worst ${st.outliers.map((o) => o.devPct).sort((a, b) => Math.abs(b) - Math.abs(a))[0]}%)`, { outliers: st.outliers.slice(0, 5) }); continue; }
    c.status = 'cg-pass'; c.cgPass = true;
    console.log(`  + ${c.symbol} passes CoinGecko-side rules: liq $${Math.round(top.liq)}, vol $${Math.round(top.vol24)}, ${top.name} (${top.dex}), ratio ${r2(st.ratio)}, 24h ${r2(st.change24)}%, ref vs pool ${r2(c.refVsPoolPct)}%`);
    save();
  }
}

// ---------- phase 5: Jupiter quotes ----------
async function refetch(c) {
  const r = await cgFetch('reference-single', `/simple/token_price/solana?contract_addresses=${c.mint}&vs_currencies=usd&precision=full&include_last_updated_at=true`);
  const v = r.json?.[c.mint] ?? r.json?.[c.mint.toLowerCase()];
  if (!v || !(v.usd > 0)) return null;
  return { usd: v.usd, ageSec: v.last_updated_at ? Math.round(Date.now() / 1000 - v.last_updated_at) : null, at: now() };
}
async function quote(c, usd, ref) {
  const r = await jupFetch('quote', `${JUP}/swap/v2/order?inputMint=${USDC}&outputMint=${c.mint}&amount=${Math.round(usd * 1e6)}`);
  const j = r.json, t = now();
  if (r.status !== 200 || !j?.outAmount) return { usd, at: t, err: `HTTP ${r.status} ${String(j?.error || j?.message || r.text).slice(0, 160)}` };
  const px = usd / (Number(j.outAmount) / 10 ** c.mintInfo.decimals);
  return {
    usd, at: t, refUsd: ref.usd, refAgeSec: ref.ageSec, pricePerToken: px, premiumPct: (px / ref.usd - 1) * 100,
    priceImpactPct: j.priceImpactPct ?? j.priceImpact ?? null, router: j.router ?? null, routePlan: (j.routePlan || []).map((x) => x.swapInfo?.label).filter(Boolean),
  };
}
async function sampleRound(tokens, k) {
  for (const c of tokens) {
    if (c.status !== 'cg-pass' || (c.samples50 || []).length !== k) continue;
    const last = c.samples50[k - 1];
    if (last) { const w = Date.parse(last.at) + SAMPLE_GAP_MS - Date.now(); if (w > 0) await sleep(w); }
    const ref = await refetch(c);                       // reference fetched immediately before THIS quote
    if (!ref) { reject(c, 5, 'reference disappeared while sampling'); continue; }
    if (ref.ageSec != null && ref.ageSec > RULES.r5_reference.maxReferenceAgeMin * 60) { reject(c, 5, `reference was ${Math.round(ref.ageSec / 60)} min old at sample ${k + 1}`); continue; }
    const q = await quote(c, 50, ref);
    (c.samples50 ||= []).push(q); save();
    if (q.err) { reject(c, 6, `$50 quote failed: ${q.err}`); continue; }
    console.log(`  ${c.symbol} sample ${k + 1}: ${r2(q.premiumPct)}% (ref $${ref.usd}, age ${ref.ageSec}s, impact ${q.priceImpactPct}, ${q.routePlan.join(' > ')})`);
    if (q.premiumPct < RULES.r7_premium.minPremiumPct) { reject(c, 7, `sample ${k + 1} premium ${r2(q.premiumPct)}% < 0.8%`, { samples: c.samples50.map((s) => r2(s.premiumPct)) }); continue; }
    const ps = c.samples50.map((s) => s.premiumPct);
    if (Math.max(...ps) - Math.min(...ps) > RULES.r7_premium.maxSpreadPp) reject(c, 7, `samples ${ps.map((x) => r2(x)).join(' / ')}% spread ${r2(Math.max(...ps) - Math.min(...ps))} pp > 0.6 pp`, { samples: ps.map((x) => r2(x)) });
  }
}
async function sizes(c) {
  c.sizes ||= {};
  const ref = await refetch(c);
  if (!ref) { reject(c, 5, 'reference disappeared before size quotes'); return; }
  for (const usd of [25, 100, 250]) {
    if (c.sizes[usd]) continue;
    c.sizes[usd] = await quote(c, usd, ref); save();
    console.log(`  ${c.symbol} $${usd}: ${c.sizes[usd].err || r2(c.sizes[usd].premiumPct) + '%'}`);
    if (c.sizes[usd].err) { reject(c, 6, `$${usd} quote failed: ${c.sizes[usd].err}`); return; }
  }
}

// ---------- phase 6: Trigger V2 deposit/craft with a throwaway in-memory key ----------
async function triggerTests(tokens) {
  S.trigger ||= {};
  const todo = tokens.filter((c) => c.status === 'cg-pass' && !S.trigger[c.mint]);
  if (!todo.length) return;
  const kp = nacl.sign.keyPair(); // never saved
  const owner = bs58.encode(kp.publicKey);
  const post = (kind, path, body, token) => jupFetch(kind, `${TRIGGER}${path}`, { method: 'POST', body: JSON.stringify(body), headers: token ? { Authorization: `Bearer ${token}` } : {} });
  const ch = await post('trigger-auth', '/auth/challenge', { walletPubkey: owner, type: 'message' });
  const sig = nacl.sign.detached(new TextEncoder().encode(String(ch.json?.challenge)), kp.secretKey);
  const ver = await post('trigger-auth', '/auth/verify', { type: 'message', walletPubkey: owner, signature: bs58.encode(sig), authMode: 'access_refresh' });
  const token = ver.json?.accessToken;
  if (!token) throw new Error(`trigger auth failed: HTTP ${ver.status} ${String(ver.text).slice(0, 160).replace(/[A-Za-z0-9_-]{40,}/g, '<redacted>')}`);
  const H = { Authorization: `Bearer ${token}` };
  let v = await jupFetch('trigger-vault', `${TRIGGER}/vault`, { headers: H });
  if (v.status !== 200) v = await jupFetch('trigger-vault', `${TRIGGER}/vault/register`, { headers: H });
  console.log(`  trigger vault: HTTP ${v.status}`);
  if (!S.triggerControl) {
    const bogus = bs58.encode(nacl.sign.keyPair().publicKey);
    const d = await post('trigger-craft', '/deposit/craft', { inputMint: USDC, outputMint: bogus, userAddress: owner, amount: TRIGGER_AMOUNT, orderType: 'price', orderSubType: 'single' }, token);
    S.triggerControl = { status: d.status, accepted: d.status === 200 && !!d.json?.transaction };
    console.log(`  negative control (random non-mint address): HTTP ${d.status} ${S.triggerControl.accepted ? 'ACCEPTED (check is weak)' : 'refused'}`);
  }
  for (const c of todo) {
    const d = await post('trigger-craft', '/deposit/craft', { inputMint: USDC, outputMint: c.mint, userAddress: owner, amount: TRIGGER_AMOUNT, orderType: 'price', orderSubType: 'single' }, token);
    const ok = d.status === 200 && !!d.json?.transaction;
    S.trigger[c.mint] = { at: now(), ok, status: d.status, error: ok ? null : String(d.text).slice(0, 300).replace(/[A-Za-z0-9_-]{40,}/g, '<redacted>') };
    console.log(`  trigger craft ${c.symbol}: ${ok ? 'accepted' : `FAILED HTTP ${d.status} ${S.trigger[c.mint].error}`}`);
    if (!ok) reject(c, 8, `Trigger V2 deposit/craft refused: HTTP ${d.status} ${S.trigger[c.mint].error}`);
    save();
  }
}

// Informational only: one $50 quote for tokens that failed ONLY the candle-outlier part of rule 1 (<= 8 outliers, worst <= 13%).
// These are never selected; the number tells the reader whether relaxing that one rule would have mattered.
async function nearMissPhase() {
  const list = Object.values(S.cand).filter((c) => c.candles && c.status === 'rejected' && S.rejected[c.mint]?.rule === 1 && /hourly close/.test(S.rejected[c.mint].reason)
    && c.candles.ratio <= RULES.r1_steady.maxSevenDayCloseRatio && c.candles.outliers.length <= 8 && Math.max(...c.candles.outliers.map((o) => Math.abs(o.devPct))) <= 13 && !c.nearMiss)
    .sort((a, b) => a.candles.outliers.length - b.candles.outliers.length).slice(0, 6);
  console.log(`near-miss informational quotes: ${list.map((c) => c.symbol).join(', ') || 'none'}`);
  for (const c of list) {
    const ref = await refetch(c);
    if (!ref) { c.nearMiss = { err: 'no reference' }; continue; }
    c.nearMiss = await quote(c, 50, ref); save();
    console.log(`  ${c.symbol} informational $50: ${c.nearMiss.err || r2(c.nearMiss.premiumPct) + '%'}`);
  }
}

async function quotePhase() {
  const all = Object.values(S.cand).filter((c) => c.status === 'cg-pass');
  if (!all.length) { console.log('no candidates passed the CoinGecko-side rules; nothing to quote'); return; }
  const tokens = all.sort((a, b) => (a.topPool.liq) - (b.topPool.liq)).slice(0, MAX_QUOTE_TOKENS);
  for (const c of all.slice(MAX_QUOTE_TOKENS)) { c.status = 'not-quoted'; S.rejected[c.mint] = { symbol: c.symbol, mint: c.mint, rule: 'n/a', reason: 'passed the CoinGecko-side rules but was not quoted (quote cap reached)' }; }
  console.log(`quoting ${tokens.length} tokens: ${tokens.map((c) => c.symbol).join(', ')}`);
  for (const k of [0, 1, 2]) await sampleRound(tokens, k);
  for (const c of tokens) if (c.status === 'cg-pass' && (c.samples50 || []).length === 3) await sizes(c);
  await triggerTests(tokens);
  for (const c of tokens) if (c.status === 'cg-pass') c.status = 'selected-candidate';
  save();
}

// ---------- report ----------
function report() {
  const cands = Object.values(S.cand);
  const pass = cands.filter((c) => c.status === 'selected-candidate');
  const rank = (c) => { const ps = c.samples50.map((s) => s.premiumPct); return [Math.max(...ps) - Math.min(...ps), -c.topPool.liq]; };
  pass.sort((a, b) => { const [sa, la] = rank(a), [sb, lb] = rank(b); return sa - sb || la - lb; });
  const picked = pass.slice(0, RULES.maxSelected);
  const selected = picked.map((c) => {
    const ps = c.samples50.map((s) => s.premiumPct);
    const auth = c.mintInfo.extensions.length ? `revoked (mint and freeze null; Token-2022 extensions: ${c.mintInfo.extensions.join(', ')})` : 'revoked';
    return {
      symbol: c.symbol, name: c.name || c.symbol, mint: c.mint, decimals: c.mintInfo.decimals, kind: 'spl',
      topPool: { address: c.topPool.address, name: c.topPool.name, dex: c.topPool.dex, liquidityUsd: Math.round(c.topPool.liq), volume24hUsd: Math.round(c.topPool.vol24), otherSide: c.topPool.otherSide, createdAt: c.topPool.createdAt, ageDays: r2(ageDays(c.topPool.createdAt), 0), priceUsd: c.topPool.priceUsd },
      change24hPct: { candles: r2(c.candles.change24), pool: r2(c.topPool.change24), coingeckoReference: r2(c.ref.change24) },
      sevenDayRange: { min: c.candles.min, max: c.candles.max, ratio: r2(c.candles.ratio, 3), candles: c.candles.n },
      outlierCandles: c.candles.outliers.length,
      authorities: auth, tokenProgram: c.mintInfo.program,
      referenceVsPoolPct: r2(c.refVsPoolPct), referenceUsd: c.ref.usd,
      premiumPct: { p25: r2(c.sizes[25].premiumPct), p50_samples: ps.map((x) => r2(x)), p100: r2(c.sizes[100].premiumPct), p250: r2(c.sizes[250].premiumPct) },
      priceImpactPctAt50: c.samples50.map((s) => s.priceImpactPct),
      routeAt50: c.samples50.map((s) => s.routePlan.join(' > ')),
      measuredAt: { p50: c.samples50.map((s) => s.at), p25: c.sizes[25].at, p100: c.sizes[100].at, p250: c.sizes[250].at },
      referenceAgeSecAtSamples: c.samples50.map((s) => s.refAgeSec),
      triggerV2: 'accepted',
    };
  });
  const rejected = [
    ...Object.values(S.rejected),
    ...pass.slice(RULES.maxSelected).map((c) => ({ symbol: c.symbol, mint: c.mint, rule: 'n/a', reason: 'passed every rule but the list is capped at 3; less stable or less liquid than the selected tokens' })),
  ];
  const unexamined = cands.filter((c) => c.status === 'ok-free').map((c) => ({ symbol: c.symbol, mint: c.mint, rule: 'n/a', reason: 'passed free filters but was not examined: CoinGecko screening limit reached' }));
  const out = {
    generatedAt: now(), startedAt: S.startedAt, rules: RULES, selected,
    rejected: [...rejected, ...unexamined],
    funnel: {
      discovered: cands.length, rejectedByRule: Object.values(S.rejected).reduce((m, r) => ((m[`rule ${r.rule}`] = (m[`rule ${r.rule}`] || 0) + 1), m), {}),
      passedCoinGeckoSideRules: cands.filter((c) => c.cgPass).length,
      quoted: cands.filter((c) => (c.samples50 || []).length).length,
    },
    measured: Object.fromEntries(cands.filter((c) => c.samples50?.length).map((c) => [c.symbol, { mint: c.mint, topPool: c.topPool && `${c.topPool.name} (${c.topPool.dex}) liq $${Math.round(c.topPool.liq)}`, samples50Pct: c.samples50.map((s) => r2(s.premiumPct)), sizesPct: c.sizes ? Object.fromEntries(Object.entries(c.sizes).map(([k, v]) => [k, v.err || r2(v.premiumPct)])) : null, sampleTimes: c.samples50.map((s) => s.at), trigger: S.trigger?.[c.mint]?.ok ?? null }])),
    nearMisses: cands.filter((c) => c.candles && S.rejected[c.mint]?.rule === 1 && c.candles.ratio <= RULES.r1_steady.maxSevenDayCloseRatio).map((c) => ({
      symbol: c.symbol, mint: c.mint, failed: S.rejected[c.mint].reason, pool: `${c.topPool.name} (${c.topPool.dex})`, liquidityUsd: Math.round(c.topPool.liq), volume24hUsd: Math.round(c.topPool.vol24),
      sevenDayRatio: r2(c.candles.ratio), outlierCandles: c.candles.outliers.length, worstOutlierDevPct: Math.max(...c.candles.outliers.map((o) => Math.abs(o.devPct)), 0), change24hPct: r2(c.candles.change24), referenceVsPoolPct: r2(c.refVsPoolPct),
      informationalPremiumAt50Pct: c.nearMiss?.err ? c.nearMiss.err : c.nearMiss ? r2(c.nearMiss.premiumPct) : null, informationalQuoteAt: c.nearMiss?.at || null, routeAt50: c.nearMiss?.routePlan?.join(' > ') || null,
    })),
    triggerNegativeControl: S.triggerControl || null,
    calls: { jupiter: S.calls.jupiter, jupiter429: S.calls.jupiter429, jupiterByKind: S.calls.jupiterByKind, coingecko: S.calls.coingecko, coingeckoByKind: S.calls.coingeckoByKind, rpc: S.calls.rpc },
    notes: {
      authorityCheck: 'getMultipleAccounts (jsonParsed, batched) on the public RPC instead of one getAccountInfo per mint',
      premiumFormula: '(50 / (outAmount / 10^decimals) / coingeckoUsd - 1) * 100; USDC counted as $1; the reference is re-fetched for that mint immediately before each $50 quote. $25/$100/$250 share one reference fetched just before the $25 quote.',
      candleRule: 'rolling median = median of the trailing 24 hourly closes including the current one (at least 12 available); outlier if |close/median - 1| > 8%',
    },
  };
  fs.writeFileSync(OUT_FILE, JSON.stringify(out, null, 2) + '\n');
  console.log(`wrote ${OUT_FILE.pathname}: ${selected.length} selected, ${out.rejected.length} rejected`);
}

async function main() {
  if (['all', 'screen'].includes(PHASE)) {
    await discover(); freeFilters(); await references(); await authorities(); await topPoolAndCandles();
    console.log(`CoinGecko-side survivors: ${Object.values(S.cand).filter((c) => c.status === 'cg-pass').map((c) => c.symbol).join(', ') || 'none'}`);
  }
  if (['all', 'quote'].includes(PHASE)) { await quotePhase(); await nearMissPhase(); }
  report();
}
main().then(finish).catch((e) => { console.error('FAILED:', e.message); finish(); process.exit(1); });
function finish() {
  save();
  console.log(`calls so far: jupiter=${S.calls.jupiter} (429s: ${S.calls.jupiter429}; ${JSON.stringify(S.calls.jupiterByKind)}), coingecko=${S.calls.coingecko} (${JSON.stringify(S.calls.coingeckoByKind)}), rpc=${S.calls.rpc}`);
}
