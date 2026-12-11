// AnchorLimit asset curation: find thin-but-not-dangerous Solana tokens where an instant Jupiter buy
// shows a measurable premium versus CoinGecko's reference price, and that the product can actually use.
//
// Usage:  node scripts/curate.mjs [--fresh] [--phase=discover|screen|trigger|sample|report|all]
// Keys:   read ONLY from the env file given by ANCHORLIMIT_ENV_FILE (default
//         a private env file) or from already-exported COINGECKO_API_KEY /
//         JUPITER_API_KEY. Key values are never printed, logged or written; only their lengths are shown.
// State:  intermediate results are cached in ANCHORLIMIT_CACHE (default /tmp/anchorlimit-curate-cache.json)
//         so an interrupted run resumes without re-spending API calls. --fresh deletes the cache.
// Output: scripts/curation-result.json (docs/CURATION.md is written by hand from that file).
//
// Safety:
//  - Jupiter pacer: >= 4.5 s between calls (so <= 3 calls in any 10 s window), 429 retry-after honoured,
//    hard cap JUP_BUDGET calls in total (Trigger V2 calls included).
//  - CoinGecko pacer: >= 1.2 s between calls, hard cap CG_BUDGET.
//  - Trigger V2 is tested with a throwaway in-memory ed25519 key (never saved). Only auth, vault and
//    deposit/craft are called. No order is created and no funds are moved.
import fs from 'fs';
import os from 'os';
import nacl from 'tweetnacl';
import bs58 from 'bs58';

// ---------- config ----------
const ARGS = process.argv.slice(2);
const FRESH = ARGS.includes('--fresh');
const PHASE = (ARGS.find((a) => a.startsWith('--phase=')) || '--phase=all').split('=')[1];
const HERE = new URL('.', import.meta.url);
const ENV_FILE = process.env.ANCHORLIMIT_ENV_FILE || '';
const CACHE_FILE = process.env.ANCHORLIMIT_CACHE || '/tmp/anchorlimit-curate-cache.json';
const OUT_FILE = new URL('./curation-result.json', import.meta.url);

const USDC = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
const JUP = 'https://api.jup.ag';
const CGB = 'https://pro-api.coingecko.com/api/v3';
const RPC = 'https://api.mainnet-beta.solana.com';
const TRIGGER = `${JUP}/trigger/v2`;

const JUP_BUDGET = 250, CG_BUDGET = 200;
const JUP_GAP_MS = 4500, CG_GAP_MS = 1200;
const MIN_LIQ = 40_000, MIN_VOL = 20_000;     // top-pool floors (task requirement)
const MAX_LIQ = 3_000_000;                    // above this the token is "liquid", not what we are looking for
const MAX_REF_AGE_S = 15 * 60;                // CoinGecko reference older than this counts as stale
const SAMPLE_GAP_MS = 65_000;                 // >= 60 s between the three $50 samples
const SCREEN_MAX = 91;                        // max candidates sent to the Jupiter screening quote
const SHORTLIST = 17;                        // max tokens that get the trigger test + full sampling
const TRIGGER_AMOUNT = '11000000';            // 11 USDC (minimum is >= 11 per the task)

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const now = () => new Date().toISOString();

// ---------- env (values never printed) ----------
function loadEnv() {
  const out = {};
  if (fs.existsSync(ENV_FILE)) {
    for (const line of fs.readFileSync(ENV_FILE, 'utf8').split('\n')) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
      if (m) out[m[1]] = m[2].replace(/^["']|["']$/g, '');
    }
  }
  return {
    cg: process.env.COINGECKO_API_KEY || out.COINGECKO_API_KEY,
    jup: process.env.JUPITER_API_KEY || out.JUPITER_API_KEY,
  };
}
const KEYS = loadEnv();
if (!KEYS.cg || !KEYS.jup) { console.error('Missing COINGECKO_API_KEY or JUPITER_API_KEY (env or env file).'); process.exit(1); }
console.log(`keys loaded: coingecko len=${KEYS.cg.length}, jupiter len=${KEYS.jup.length}`);

// ---------- cache + counters (persisted so budgets span interrupted runs) ----------
if (FRESH && fs.existsSync(CACHE_FILE)) fs.unlinkSync(CACHE_FILE);
const S = fs.existsSync(CACHE_FILE) ? JSON.parse(fs.readFileSync(CACHE_FILE, 'utf8')) : {};
S.calls ||= { jupiter: 0, jupiterByKind: {}, coingecko: 0, rpc: 0, jupiter429: 0 };
S.startedAt ||= now();
const save = () => fs.writeFileSync(CACHE_FILE, JSON.stringify(S));

// ---------- pacers ----------
let lastJup = 0, lastCg = 0, lastRpc = 0;
async function jupFetch(kind, url, opts = {}, attempt = 0) {
  if (S.calls.jupiter >= JUP_BUDGET) throw new Error('Jupiter call budget exhausted');
  const wait = lastJup + JUP_GAP_MS - Date.now();
  if (wait > 0) await sleep(wait);
  lastJup = Date.now();
  S.calls.jupiter++; S.calls.jupiterByKind[kind] = (S.calls.jupiterByKind[kind] || 0) + 1;
  const r = await fetch(url, { ...opts, headers: { 'content-type': 'application/json', 'x-api-key': KEYS.jup, ...(opts.headers || {}) } });
  if (r.status === 429) {
    S.calls.jupiter429++;
    const ra = Number(r.headers.get('retry-after')) || 10;
    console.log(`  jupiter 429 on ${kind}, backing off ${ra}s`);
    lastJup = Date.now() + ra * 1000;
    save();
    if (attempt >= 3) return { status: 429, text: await r.text(), json: null };
    return jupFetch(kind, url, opts, attempt + 1);
  }
  const text = await r.text();
  let json = null; try { json = JSON.parse(text); } catch { /* keep text */ }
  save();
  return { status: r.status, text, json };
}
async function cgFetch(path) {
  if (S.calls.coingecko >= CG_BUDGET) throw new Error('CoinGecko call budget exhausted');
  const wait = lastCg + CG_GAP_MS - Date.now();
  if (wait > 0) await sleep(wait);
  lastCg = Date.now();
  S.calls.coingecko++;
  const r = await fetch(`${CGB}${path}`, { headers: { 'x-cg-pro-api-key': KEYS.cg } });
  const text = await r.text();
  let json = null; try { json = JSON.parse(text); } catch { /* keep text */ }
  save();
  if (r.status === 429) { console.log('  coingecko 429, sleeping 30s'); await sleep(30_000); }
  return { status: r.status, json, text };
}
async function rpc(method, params) {
  const wait = lastRpc + 1500 - Date.now();
  if (wait > 0) await sleep(wait);
  lastRpc = Date.now();
  S.calls.rpc++;
  const r = await fetch(RPC, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) });
  const j = await r.json().catch(() => null);
  save();
  return j;
}

const mintOf = (rel) => rel?.data?.id?.replace(/^solana_/, '');
const num = (x) => (x == null || x === '' ? null : Number(x));

// ---------- phase 1: discovery (CoinGecko On-chain + Jupiter token list, liquidity/volume filter) ----------
function addPool(map, p, source) {
  const a = p.attributes;
  const base = mintOf(p.relationships?.base_token), quote = mintOf(p.relationships?.quote_token);
  const liq = num(a.reserve_in_usd), vol = num(a.volume_usd?.h24);
  const [sb, sq] = (a.name || '').split(' / ').map((s) => s.trim());
  // Skip pools whose both sides are majors; evaluate each non-major side.
  const majors = new Set([USDC, 'So11111111111111111111111111111111111111112', 'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB']);
  for (const [mint, sym, px] of [[base, sb, num(a.base_token_price_usd)], [quote, sq, num(a.quote_token_price_usd)]]) {
    if (!mint || majors.has(mint)) continue;
    const c = map.get(mint) || { mint, symbol: sym, sources: [], pools: [] };
    if (!c.sources.includes(source)) c.sources.push(source);
    c.pools.push({ pool: a.address, name: a.name, dex: p.relationships?.dex?.data?.id, liq, vol, priceUsd: px, createdAt: a.pool_created_at });
    map.set(mint, c);
  }
}

// Wave 2 (run after wave 1 screening showed that references for volatile thin tokens lag): deeper megafilter pages.
async function discoverWave2() {
  if (S.wave2 || !S.discovered) return;
  const map = new Map(S.discovered.cands.map((c) => [c.mint, c]));
  const before = map.size;
  for (const [lo, hi, pages] of [[40000, 150000, [5, 6, 7, 8]], [150000, 600000, [4, 5]]]) {
    for (const page of pages) {
      const r = await cgFetch(`/onchain/pools/megafilter?networks=solana&reserve_in_usd_min=${lo}&reserve_in_usd_max=${hi}&h24_volume_usd_min=${MIN_VOL}&sort=h24_volume_usd_desc&page=${page}`);
      console.log(`  wave2 megafilter liq ${lo}-${hi} page ${page}: HTTP ${r.status}, ${r.json?.data?.length ?? 0} pools`);
      for (const p of r.json?.data || []) addPool(map, p, `megafilter-wave2:${lo}-${hi}`);
    }
  }
  S.discovered.cands = [...map.values()]; S.discovered.rawCount = map.size;
  S.discovered.sources = [...S.discovered.sources, 'coingecko-onchain megafilter pages 5-8 (liq 40k-150k) and 4-5 (150k-600k) [wave 2]'];
  S.wave2 = { at: now(), added: map.size - before };
  save();
  console.log(`wave 2 added ${map.size - before} tokens`);
}

async function discover() {
  if (S.discovered) return discoverWave2();
  const map = new Map();
  const sources = [];
  // megafilter bands: volume-sorted in the liquidity band we want
  for (const [lo, hi, pages] of [[40000, 150000, 4], [150000, 600000, 3], [600000, 3000000, 1]]) {
    for (let page = 1; page <= pages; page++) {
      const r = await cgFetch(`/onchain/pools/megafilter?networks=solana&reserve_in_usd_min=${lo}&reserve_in_usd_max=${hi}&h24_volume_usd_min=${MIN_VOL}&sort=h24_volume_usd_desc&page=${page}`);
      console.log(`  megafilter liq ${lo}-${hi} page ${page}: HTTP ${r.status}, ${r.json?.data?.length ?? 0} pools`);
      for (const p of r.json?.data || []) addPool(map, p, `megafilter:${lo}-${hi}`);
      if (!r.json?.data?.length || r.json.data.length < 20) break;
    }
  }
  for (const dur of ['24h', '6h']) {
    for (const page of [1, 2]) {
      const r = await cgFetch(`/onchain/networks/solana/trending_pools?duration=${dur}&page=${page}`);
      console.log(`  trending ${dur} page ${page}: HTTP ${r.status}, ${r.json?.data?.length ?? 0} pools`);
      for (const p of r.json?.data || []) addPool(map, p, `trending:${dur}`);
    }
  }
  sources.push('coingecko-onchain megafilter + trending_pools');
  // Jupiter token list: few calls, 100 tokens each, carries audit flags and liquidity
  const jupTokens = new Map();
  for (const path of ['/tokens/v2/toporganicscore/24h?limit=100', '/tokens/v2/toptraded/24h?limit=100']) {
    const r = await jupFetch('tokenlist', `${JUP}${path}`);
    console.log(`  jupiter ${path.split('?')[0]}: HTTP ${r.status}, ${Array.isArray(r.json) ? r.json.length : 0} tokens`);
    for (const t of Array.isArray(r.json) ? r.json : []) jupTokens.set(t.id, t);
  }
  sources.push('jupiter tokens/v2 toporganicscore + toptraded (24h)');
  // merge Jupiter list entries
  for (const [mint, t] of jupTokens) {
    if (mint === USDC || t.symbol === 'SOL') continue;
    const c = map.get(mint) || { mint, symbol: t.symbol, sources: [], pools: [] };
    c.sources.push('jupiter-list');
    c.jup = { symbol: t.symbol, name: t.name, decimals: t.decimals, liquidity: t.liquidity, usdPrice: t.usdPrice, organicScore: t.organicScore, isVerified: t.isVerified, audit: t.audit, tags: t.tags, holderCount: t.holderCount, vol24: (t.stats24h?.buyVolume || 0) + (t.stats24h?.sellVolume || 0) };
    c.name = t.name;
    map.set(mint, c);
  }
  S.discovered = { at: now(), sources, rawCount: map.size, cands: [...map.values()] };
  save();
  console.log(`discovered ${map.size} distinct tokens`);
  await discoverWave2();
}

// ---------- phase 2: cheap filters (liquidity/volume band, CoinGecko reference, mint account) ----------
async function prefilter() {
  S.pre ||= { rejected: [], candidates: [] };
  const seen = new Set([...S.pre.rejected.map((r) => r.mint), ...S.pre.candidates.map((c) => c.mint)]);
  const fresh = S.discovered.cands.filter((c) => !seen.has(c.mint));
  if (!fresh.length) return;
  const rejected = [], keep = [];
  for (const c of fresh) {
    const best = [...c.pools].sort((a, b) => (b.liq || 0) - (a.liq || 0))[0];
    const jl = c.jup?.liquidity;
    const liq = best?.liq ?? jl ?? null;
    const vol = best ? Math.max(...c.pools.map((p) => p.vol || 0)) : c.jup?.vol24 ?? null;
    if (liq == null) { rejected.push({ symbol: c.symbol, mint: c.mint, reason: 'no liquidity figure found in discovery' }); continue; }
    if (liq < MIN_LIQ) { rejected.push({ symbol: c.symbol, mint: c.mint, reason: `liquidity $${Math.round(liq)} below $${MIN_LIQ}` }); continue; }
    if (liq > MAX_LIQ) { rejected.push({ symbol: c.symbol, mint: c.mint, reason: `too liquid ($${Math.round(liq)}), premium would be ~0` }); continue; }
    if (vol != null && vol < MIN_VOL) { rejected.push({ symbol: c.symbol, mint: c.mint, reason: `24h volume $${Math.round(vol)} below $${MIN_VOL}` }); continue; }
    keep.push(c);
  }
  S.pre.rejected.push(...rejected);
  console.log(`prefilter: ${keep.length} pass, ${rejected.length} rejected`);

  // CoinGecko reference prices in batches (by mint), with last_updated_at to detect stale references
  const refs = {};
  const mints = keep.map((c) => c.mint);
  for (let i = 0; i < mints.length; i += 30) {
    const batch = mints.slice(i, i + 30);
    const r = await cgFetch(`/simple/token_price/solana?contract_addresses=${batch.join(',')}&vs_currencies=usd&precision=full&include_24hr_change=true&include_last_updated_at=true`);
    console.log(`  reference batch ${i / 30 + 1}: HTTP ${r.status}, ${Object.keys(r.json || {}).length} priced`);
    for (const [k, v] of Object.entries(r.json || {})) refs[k.toLowerCase()] = v;
  }
  const withRef = [];
  const t = Date.now() / 1000;
  for (const c of keep) {
    const ref = refs[c.mint.toLowerCase()];
    if (!ref || !(ref.usd > 0)) { S.pre.rejected.push({ symbol: c.symbol, mint: c.mint, reason: 'no CoinGecko USD reference price for this mint' }); continue; }
    const age = ref.last_updated_at ? t - ref.last_updated_at : null;
    if (age != null && age > MAX_REF_AGE_S) { S.pre.rejected.push({ symbol: c.symbol, mint: c.mint, reason: `CoinGecko reference stale (${Math.round(age / 60)} min old)` }); continue; }
    c.ref = { usd: ref.usd, change24h: ref.usd_24h_change ?? null, lastUpdatedAt: ref.last_updated_at ?? null, fetchedAt: now() };
    withRef.push(c);
  }
  // mint accounts (decimals, program, authorities, Token-2022 extensions): one batched RPC call per 100
  const info = {};
  for (let i = 0; i < withRef.length; i += 100) {
    const batch = withRef.slice(i, i + 100);
    const j = await rpc('getMultipleAccounts', [batch.map((c) => c.mint), { encoding: 'jsonParsed' }]);
    batch.forEach((c, k) => { info[c.mint] = j?.result?.value?.[k] || null; });
  }
  const ok = [];
  for (const c of withRef) {
    const a = info[c.mint];
    const p = a?.data?.parsed;
    if (!p || p.type !== 'mint') { S.pre.rejected.push({ symbol: c.symbol, mint: c.mint, reason: 'could not read SPL mint account via RPC' }); continue; }
    const exts = (p.info.extensions || []).map((e) => e.extension);
    const tf = (p.info.extensions || []).find((e) => e.extension === 'transferFeeConfig');
    const fee = tf ? Math.max(tf.state?.olderTransferFee?.transferFeeBasisPoints || 0, tf.state?.newerTransferFee?.transferFeeBasisPoints || 0) : 0;
    const hook = (p.info.extensions || []).find((e) => e.extension === 'transferHook')?.state?.programId;
    const bad = [];
    if (fee > 0) bad.push(`Token-2022 transfer fee ${fee} bps`);
    if (hook) bad.push('Token-2022 transfer hook');
    if (exts.includes('nonTransferable')) bad.push('Token-2022 non-transferable');
    // permanentDelegate / pausableConfig are issuer powers (xStocks and other tokenized stocks carry both).
    // They are not rejected, but they are listed as risks on every selected token that has them.
    c.mintInfo = { program: a.owner, decimals: p.info.decimals, mintAuthority: p.info.mintAuthority, freezeAuthority: p.info.freezeAuthority, supply: p.info.supply, extensions: exts };
    if (bad.length) { S.pre.rejected.push({ symbol: c.symbol, mint: c.mint, reason: bad.join('; ') }); continue; }
    ok.push(c);
  }
  S.pre.candidates.push(...ok);
  console.log(`prefilter: ${ok.length} have fresh reference + clean mint account`);
  save();
}

// ---------- Jupiter quote ----------
async function quote(mint, usd, decimals, refUsd, kind = 'quote') {
  const r = await jupFetch(kind, `${JUP}/swap/v2/order?inputMint=${USDC}&outputMint=${mint}&amount=${Math.round(usd * 1e6)}`);
  const j = r.json;
  const t = now();
  if (r.status !== 200 || !j?.outAmount) return { usd, at: t, err: `HTTP ${r.status} ${String(j?.error || j?.message || r.text).slice(0, 160)}` };
  const px = usd / (Number(j.outAmount) / 10 ** decimals);
  return {
    usd, at: t, pricePerToken: px, premiumPct: (px / refUsd - 1) * 100,
    priceImpactPct: j.priceImpactPct ?? j.priceImpact ?? null, router: j.router ?? null, routePlan: (j.routePlan || []).map((x) => x.swapInfo?.label).filter(Boolean),
  };
}

// ---------- phase 3: one $50 screening quote per candidate ----------
const KNOWN = () => {
  const m = new Map();
  for (const f of ['../proxy/assets.json', './candidates.json']) {
    try { for (const a of JSON.parse(fs.readFileSync(new URL(f, import.meta.url), 'utf8'))) m.set(a.mint, a.symbol); } catch { /* optional */ }
  }
  return m;
};
async function screen() {
  S.screen ||= {};
  const known = KNOWN();
  const all = S.pre.candidates
    .filter((c) => !known.has(c.mint))
    .sort((a, b) => (a.pools[0]?.liq ?? 1e9) - (b.pools[0]?.liq ?? 1e9));
  const room = Math.max(0, SCREEN_MAX - Object.keys(S.screen).length);
  const list = [...all.filter((c) => S.screen[c.mint]), ...all.filter((c) => !S.screen[c.mint]).slice(0, room)];
  console.log(`screening ${list.length} candidates with one $50 quote (~${Math.round(list.length * 2.4 / 60)} min)`);
  for (const c of list) {
    if (S.screen[c.mint]) continue;
    const q = await quoteFresh(c, 50, 'screen');
    S.screen[c.mint] = q; save();
    console.log(`  ${(c.symbol || '?').padEnd(12)} ${q.err ? q.err : `premium ${q.premiumPct.toFixed(2)}%  impact ${q.priceImpactPct}`}`);
  }
}

// ---------- phase 4: Trigger V2 deposit/craft with a throwaway key ----------
async function triggerTests(mints) {
  S.trigger ||= {};
  const todo = mints.filter((m) => !S.trigger[m]);
  if (!todo.length && S.triggerControl) return;
  const kp = nacl.sign.keyPair();                // in memory only, holds no funds, never written
  const owner = bs58.encode(kp.publicKey);
  const post = (kind, path, body, token) => jupFetch(kind, `${TRIGGER}${path}`, { method: 'POST', body: JSON.stringify(body), headers: token ? { Authorization: `Bearer ${token}` } : {} });
  const ch = await post('trigger-auth', '/auth/challenge', { walletPubkey: owner, type: 'message' });
  const sig = nacl.sign.detached(new TextEncoder().encode(ch.json?.challenge || ''), kp.secretKey);
  const ver = await post('trigger-auth', '/auth/verify', { type: 'message', walletPubkey: owner, signature: bs58.encode(sig), authMode: 'access_refresh' });
  const token = ver.json?.accessToken;
  if (!token) throw new Error(`trigger auth failed: HTTP ${ver.status} ${ver.text.slice(0, 200)}`);
  const H = { Authorization: `Bearer ${token}` };
  let v = await jupFetch('trigger-vault', `${TRIGGER}/vault`, { headers: H });
  if (v.status !== 200) v = await jupFetch('trigger-vault', `${TRIGGER}/vault/register`, { headers: H });
  console.log(`  trigger vault: HTTP ${v.status}`);
  if (!S.triggerControl) {
    // negative control: a non-mint address must be refused, otherwise "accepted" would prove nothing
    const bogus = bs58.encode(nacl.sign.keyPair().publicKey);
    const d = await post('trigger-craft', '/deposit/craft', { inputMint: USDC, outputMint: bogus, userAddress: owner, amount: TRIGGER_AMOUNT, orderType: 'price', orderSubType: 'single' }, token);
    S.triggerControl = { status: d.status, accepted: d.status === 200 && !!d.json?.transaction, body: String(d.text).slice(0, 300) };
    save();
    console.log(`  negative control (random non-mint address): HTTP ${d.status} ${S.triggerControl.accepted ? 'ACCEPTED (check is weak)' : 'refused'} ${S.triggerControl.body.slice(0, 120)}`);
  }
  for (const mint of todo) {
    const d = await post('trigger-craft', '/deposit/craft', { inputMint: USDC, outputMint: mint, userAddress: owner, amount: TRIGGER_AMOUNT, orderType: 'price', orderSubType: 'single' }, token);
    const ok = d.status === 200 && !!d.json?.transaction;
    S.trigger[mint] = { at: now(), ok, status: d.status, error: ok ? null : String(d.text).slice(0, 400) };
    save();
    console.log(`  trigger craft ${mint.slice(0, 6)}…: ${ok ? 'accepted' : `FAILED HTTP ${d.status} ${S.trigger[mint].error}`}`);
  }
}

// ---------- phase 5: sampling ----------
// The CoinGecko reference is re-fetched for each token immediately before each quote, because thin tokens move
// several percent in minutes and a reference taken earlier would be mistaken for a premium.
async function freshRef(mint) {
  const r = await cgFetch(`/simple/token_price/solana?contract_addresses=${mint}&vs_currencies=usd&precision=full&include_24hr_change=true&include_last_updated_at=true`);
  const v = r.json?.[mint] || r.json?.[mint.toLowerCase()];
  if (!v?.usd) return { err: `no CoinGecko reference (HTTP ${r.status})` };
  const age = v.last_updated_at ? Date.now() / 1000 - v.last_updated_at : null;
  if (age != null && age > MAX_REF_AGE_S) return { err: `CoinGecko reference stale (${Math.round(age)} s old)` };
  return { usd: v.usd, ageSec: age == null ? null : Math.round(age), change24h: v.usd_24h_change ?? null };
}
async function quoteFresh(c, usd, kind) {
  const ref = await freshRef(c.mint);
  if (ref.err) return { usd, at: now(), err: ref.err };
  const q = await quote(c.mint, usd, c.mintInfo.decimals, ref.usd, kind);
  return { ...q, refUsd: ref.usd, refAgeSec: ref.ageSec };
}
async function sampleAll(shortlist) {
  S.samples ||= {};
  for (const c of shortlist) S.samples[c.mint] ||= { p50: [], other: {} };
  // passes: $25, $50 #1, $100, $50 #2, $250, $50 #3. Each pass quotes every token once, so a token's $50
  // samples are separated by a full other-size pass (>= 60 s at the Jupiter pacing).
  const plan = [[25], [50, 0], [100], [50, 1], [250], [50, 2]];
  const lastAt = {};
  for (const [usd, idx] of plan) {
    const passStart = Date.now();
    for (const c of shortlist) {
      const s = S.samples[c.mint];
      if (usd === 50) {
        if (s.p50.length > idx) continue;
        const prev = lastAt[c.mint] ?? (s.p50.length ? Date.parse(s.p50[s.p50.length - 1].at) : 0);
        const wait = prev + SAMPLE_GAP_MS - Date.now();
        if (wait > 0) await sleep(wait);
        s.p50.push(await quoteFresh(c, 50, 'sample50')); lastAt[c.mint] = Date.now();
      } else {
        if (s.other[usd]) continue;
        s.other[usd] = await quoteFresh(c, usd, 'size');
      }
      save();
    }
    console.log(`  $${usd}${usd === 50 ? ` sample ${idx + 1}/3` : ''} pass done in ${Math.round((Date.now() - passStart) / 1000)} s`);
  }
}

// ---------- phase 6: refresh references, decide, write result ----------
const median = (a) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : null; };

async function topPool(mint) {
  const r = await cgFetch(`/onchain/networks/solana/tokens/${mint}/pools?page=1`);
  const p = (r.json?.data || [])[0];
  if (!p) return { err: `HTTP ${r.status} no pools` };
  const a = p.attributes;
  return { pool: a.address, name: a.name, dex: p.relationships?.dex?.data?.id, liq: num(a.reserve_in_usd), vol: num(a.volume_usd?.h24), createdAt: a.pool_created_at, fetchedAt: now(),
    priceUsd: mintOf(p.relationships?.base_token) === mint ? num(a.base_token_price_usd) : num(a.quote_token_price_usd) };
}

async function main() {
  if (['all', 'discover'].includes(PHASE)) await discover();
  if (['all', 'discover', 'screen'].includes(PHASE)) await prefilter();
  if (['all', 'screen'].includes(PHASE)) await screen();
  if (!['all', 'trigger', 'sample', 'report'].includes(PHASE)) return finish();

  // rank screened tokens by $50 premium; take the top SHORTLIST for the expensive steps
  const screened = S.pre.candidates.filter((c) => S.screen?.[c.mint] && !S.screen[c.mint].err);
  const rejected = [...S.pre.rejected];
  const known = KNOWN();
  for (const c of S.pre.candidates) {
    if (known.has(c.mint)) rejected.push({ symbol: c.symbol, mint: c.mint, reason: 'already in the app or in the earlier candidate list (scripts/gates-result.json measured 0.0-0.9% premium); not re-quoted' });
    else if (!S.screen?.[c.mint]) rejected.push({ symbol: c.symbol, mint: c.mint, reason: 'not screened (Jupiter call budget / screening cap)' });
  }
  for (const c of S.pre.candidates) {
    const q = S.screen?.[c.mint];
    if (q?.err) rejected.push({ symbol: c.symbol, mint: c.mint, reason: `Jupiter could not quote USDC->token at $50: ${q.err}` });
  }
  const ranked = screened.sort((a, b) => S.screen[b.mint].premiumPct - S.screen[a.mint].premiumPct);
  // keep anything whose screening premium is in/above the target band; the rest are reported as low-premium
  // tokens already trigger-tested in an earlier run stay on the shortlist; the rest fill up to SHORTLIST
  const inBand = ranked.filter((c) => S.screen[c.mint].premiumPct >= 0.8 && S.screen[c.mint].premiumPct <= 40);
  const wanted = [...inBand.filter((c) => S.trigger?.[c.mint]), ...inBand.filter((c) => !S.trigger?.[c.mint])].slice(0, SHORTLIST);
  for (const c of ranked) {
    if (wanted.includes(c)) continue;
    const q = S.screen[c.mint], pm = q.premiumPct;
    const pool = [...c.pools].sort((a, b) => (b.liq || 0) - (a.liq || 0))[0];
    if (pm > 40) rejected.push({ symbol: c.symbol, mint: c.mint, reason: `implausible $50 premium ${pm.toFixed(1)}%: CoinGecko reference ${c.ref.usd} vs top-pool price ${pool?.priceUsd ?? 'n/a'} and Jupiter quote price ${q.pricePerToken.toPrecision(4)}. Treated as a reference/price mismatch, not a real premium` });
    else if (pm < 0.8) rejected.push({ symbol: c.symbol, mint: c.mint, reason: `$50 premium ${pm.toFixed(2)}% is below the 0.8% shortlist floor` });
    else rejected.push({ symbol: c.symbol, mint: c.mint, reason: `$50 premium ${pm.toFixed(2)}% but shortlist was capped at ${SHORTLIST} tokens to stay inside the Jupiter call budget` });
  }
  console.log(`shortlist (${wanted.length}): ${wanted.map((c) => `${c.symbol} ${S.screen[c.mint].premiumPct.toFixed(1)}%`).join(', ')}`);

  if (['all', 'trigger'].includes(PHASE)) await triggerTests(wanted.map((c) => c.mint));
  const triggerFailed = [];
  const trigOk = wanted.filter((c) => {
    const t = S.trigger?.[c.mint];
    if (t && !t.ok) triggerFailed.push({ symbol: c.symbol, mint: c.mint, reason: `Trigger V2 deposit/craft failed: HTTP ${t.status} ${t.error}` });
    return t?.ok;
  });
  rejected.push(...triggerFailed);
  if (['all', 'sample'].includes(PHASE)) await sampleAll(trigOk);
  if (!['all', 'report'].includes(PHASE)) return finish();

  // final checks: top pool via CoinGecko On-chain, reference refreshed in a single call
  const topPools = (S.topPools ||= {});
  for (const c of trigOk) if (!topPools[c.mint]) { topPools[c.mint] = await topPool(c.mint); save(); }
  const evaluated = [];
  for (const c of trigOk) {
    const s = S.samples?.[c.mint]; const tp = topPools[c.mint];
    if (!s) continue;
    const good = s.p50.filter((q) => !q.err);
    const p50 = good.map((q) => q.premiumPct);
    const sym = c.symbol, base = { symbol: sym, mint: c.mint };
    if (good.length < 3) { rejected.push({ ...base, reason: `only ${good.length}/3 $50 quotes succeeded (${s.p50.map((q) => q.err).filter(Boolean).join('; ')})` }); continue; }
    if (tp.err || tp.liq < MIN_LIQ || tp.vol < MIN_VOL) { rejected.push({ ...base, reason: `top pool below floors or missing: ${tp.err || `liq $${Math.round(tp.liq)}, vol24h $${Math.round(tp.vol)}`}` }); continue; }
    const spread = Math.max(...p50) - Math.min(...p50);
    const med = median(p50);
    const refFirst = good[0].refUsd, refLast = good[good.length - 1].refUsd;
    const refMove = (refLast / refFirst - 1) * 100;
    const mi = c.mintInfo;
    const poolVsRef = tp.priceUsd ? (tp.priceUsd / refLast - 1) * 100 : null;
    const lastPx = s.p50[s.p50.length - 1]?.pricePerToken;
    const premVsPool = tp.priceUsd && lastPx ? (lastPx / tp.priceUsd - 1) * 100 : null;
    if (premVsPool != null && Math.abs(premVsPool) > 15) { rejected.push({ ...base, reason: `inconsistent price data: $50 quotes ${p50.map((x) => x.toFixed(1)).join('/')}% over CoinGecko reference, $25 quote ${s.other[25]?.premiumPct?.toFixed(2)}%, $100 ${s.other[100]?.premiumPct?.toFixed(1)}%, $250 ${s.other[250]?.premiumPct?.toFixed(1)}%; last quote is ${premVsPool.toFixed(0)}% above the top pool price (${tp.priceUsd}) while the reference is ${(-poolVsRef / (1 + poolVsRef / 100)).toFixed(0)}% off the pool; routes differ by size (${[s.other[25], s.p50[0]].map((q) => q?.routePlan?.join('>')).join(' vs ')}). Not a clean premium, so excluded` }); continue; }
    if (med < 0.8) { rejected.push({ ...base, reason: `median $50 premium ${med.toFixed(2)}% is below the 0.8% floor (samples ${p50.map((x) => x.toFixed(2)).join('/')}%)` }); continue; }
    if (spread > Math.max(1.5, 0.25 * Math.abs(med))) { rejected.push({ ...base, reason: `unstable premium: $50 samples ${p50.map((x) => x.toFixed(2)).join('/')}% (spread ${spread.toFixed(2)} pp, limit max(1.5 pp, 25% of median))` }); continue; }
    if (poolVsRef != null && Math.abs(poolVsRef) > 25) { rejected.push({ ...base, reason: `CoinGecko reference ${refLast} disagrees with top pool price ${tp.priceUsd} by ${poolVsRef.toFixed(0)}%` }); continue; }
    const pm = (q) => (q && !q.err ? Number(q.premiumPct.toFixed(3)) : null);
    const imp = (q) => (q && !q.err && q.priceImpactPct != null ? Number(q.priceImpactPct) : null);
    const risks = [];
    if (mi.mintAuthority) risks.push('mint authority NOT revoked');
    if (mi.freezeAuthority) risks.push('freeze authority present');
    if (mi.extensions.includes('permanentDelegate')) risks.push('Token-2022 permanent delegate (issuer can move/burn balances)');
    if (mi.extensions.includes('pausableConfig')) risks.push('Token-2022 pausable (issuer can halt transfers)');
    if (mi.program !== 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA') risks.push('Token-2022 program (no transfer fee or transfer hook found)');
    if (Math.abs(c.ref.change24h ?? 0) > 30) risks.push(`very volatile: ${c.ref.change24h.toFixed(0)}% 24h change`);
    if (c.jup?.liquidity && (tp.liq / c.jup.liquidity > 3 || tp.liq / c.jup.liquidity < 1 / 3)) risks.push(`liquidity figures disagree: CoinGecko top pool $${Math.round(tp.liq)} vs Jupiter token list $${Math.round(c.jup.liquidity)}`);
    if (tp.createdAt && Date.now() - Date.parse(tp.createdAt) < 30 * 864e5) risks.push(`pool only ${Math.round((Date.now() - Date.parse(tp.createdAt)) / 864e5)} days old`);
    evaluated.push({
      symbol: sym, name: c.name || c.jup?.name || sym, mint: c.mint, decimals: mi.decimals, kind: 'spl',
      liquidityUsd: Math.round(tp.liq), volume24hUsd: Math.round(tp.vol),
      premiumPct: { p25: pm(s.other[25]), p50_samples: p50.map((x) => Number(x.toFixed(3))), p100: pm(s.other[100]), p250: pm(s.other[250]) },
      priceImpactPct: imp(s.p50[1]) ?? imp(s.p50[0]),
      priceImpactBySizePct: { 25: imp(s.other[25]), 50: imp(s.p50[1]), 100: imp(s.other[100]), 250: imp(s.other[250]) },
      triggerV2: 'accepted',
      notes: {
        topPool: `${tp.name} on ${tp.dex}`, referenceUsdAtLastSample: refLast, referenceAgeSecAtLastSample: good[good.length - 1].refAgeSec,
        referenceMovedBetweenFirstAndLastSamplePct: Number(refMove.toFixed(2)), change24hPct: c.ref.change24h,
        topPoolPriceVsReferencePct: poolVsRef == null ? null : Number(poolVsRef.toFixed(2)),
        lastQuotePriceVsTopPoolPricePct: premVsPool == null ? null : Number(premVsPool.toFixed(2)),
        spreadOfP50SamplesPp: Number(spread.toFixed(3)), route: s.p50[0]?.routePlan?.join(' > ') || null,
        mintAuthority: mi.mintAuthority ? 'active' : 'revoked', freezeAuthority: mi.freezeAuthority ? 'active' : 'none', tokenProgram: mi.program === 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA' ? 'spl-token' : 'token-2022',
        jupiter: c.jup ? { organicScore: c.jup.organicScore, verified: c.jup.isVerified, holderCount: c.jup.holderCount } : null,
        risks, measuredAt: { screen: S.screen[c.mint].at, samples: s.p50.map((q) => q.at) },
      },
    });
  }
  // usefulness: premium in the 1-5% target band first (more liquid/stable first), then bigger premiums, then 0.8-1%
  const band = (e) => { const m = median(e.premiumPct.p50_samples); return m >= 1 && m <= 5 ? 0 : m > 5 ? 1 : 2; };
  evaluated.sort((a, b) => band(a) - band(b) || (b.liquidityUsd + 4 * b.volume24hUsd) - (a.liquidityUsd + 4 * a.volume24hUsd));
  const selected = evaluated.slice(0, 8);
  for (const e of evaluated.slice(8)) rejected.push({ symbol: e.symbol, mint: e.mint, reason: `passed every check but ranked below the 8 selected (median $50 premium ${median(e.premiumPct.p50_samples).toFixed(2)}%, liquidity $${e.liquidityUsd})` });
  writeResult(selected, rejected);
  finish();
}

function writeResult(selected, rejected) {
  const out = {
    generatedAt: now(),
    method: {
      summary: 'Discover thin Solana tokens, filter by top-pool liquidity/volume, require a fresh CoinGecko reference by mint and a clean mint account, screen with one $50 Jupiter quote, test Trigger V2 deposit/craft on the shortlist, then sample $50 x3 (>=65 s apart) and $25/$100/$250 once.',
      premiumFormula: '(usd / (outAmount / 10^decimals) / coingeckoUsdPrice - 1) * 100, USDC treated as $1',
      quoteEndpoint: 'GET https://api.jup.ag/swap/v2/order?inputMint=USDC&outputMint=<mint>&amount=<usdc*1e6> (no taker)',
      discoverySources: S.discovered?.sources, discovered: S.discovered?.rawCount, passedPrefilter: S.pre?.candidates?.length, screenedWithJupiterQuote: Object.keys(S.screen || {}).length,
      thresholds: { minLiquidityUsd: MIN_LIQ, minVolume24hUsd: MIN_VOL, maxLiquidityUsd: MAX_LIQ, maxReferenceAgeSec: MAX_REF_AGE_S, sampleGapMs: SAMPLE_GAP_MS },
      triggerV2: `deposit/craft with a throwaway in-memory ed25519 key, ${Number(TRIGGER_AMOUNT) / 1e6} USDC, orderType price/single. Craft only; no order created, no funds moved.`,
      triggerNegativeControl: S.triggerControl,
      callsMade: { ...S.calls },
      startedAt: S.startedAt,
    },
    selected, rejected,
    triggerV2Failures: rejected.filter((r) => /Trigger V2 deposit\/craft failed/.test(r.reason)),
  };
  fs.writeFileSync(OUT_FILE, JSON.stringify(out, null, 2) + '\n');
  console.log(`wrote ${OUT_FILE.pathname}: ${selected.length} selected, ${rejected.length} rejected`);
}

function finish() {
  save();
  console.log(`calls so far: jupiter=${S.calls.jupiter} (429s: ${S.calls.jupiter429}; by kind ${JSON.stringify(S.calls.jupiterByKind)}), coingecko=${S.calls.coingecko}, rpc=${S.calls.rpc}`);
}

main().catch((e) => { console.error('FAILED:', e.message); save(); finish(); process.exit(1); });
