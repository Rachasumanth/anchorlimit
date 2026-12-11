// /v1/market, /v1/reference precision and /v1/seeker tests. fetch is mocked; nothing touches the network.
import test from 'node:test';
import assert from 'node:assert/strict';
import worker, { resetUpstreamBudget, resetJupiterScheduler, upstreamAllowed, decodeSgtMint, b58decode, SGT_GROUP } from '../src/index.js';
import ASSETS from '../assets.json' with { type: 'json' };
import { marketInterval } from '../warmer.mjs';

const ENV = { COINGECKO_API_KEY: 'cg-secret', JUPITER_API_KEY: 'y', ALLOWED_WEB_ORIGINS: '' };
const MINT = ASSETS[2].mint; // SPYx
const THIN = ASSETS.find((a) => a.symbol === 'CBUCKS').mint; // a thin token from the current list
const realFetch = globalThis.fetch;
const ctx = { waitUntil: (p) => p?.catch?.(() => {}) };
let ipN = 0;
const call = (path, ip = `10.1.${(ipN >> 8) & 255}.${ipN++ & 255}`) => worker.fetch(new Request(`http://x${path}`, { headers: { 'cf-connecting-ip': ip } }), ENV, ctx);
function setup() {
  const store = new Map();
  globalThis.caches = { default: { match: async (r) => store.get(r.url)?.clone(), put: async (r, v) => { store.set(r.url, v); } } };
  resetUpstreamBudget(); resetJupiterScheduler();
}
const teardown = () => { globalThis.fetch = realFetch; delete globalThis.caches; resetUpstreamBudget(); };
const J = (b, status = 200) => new Response(JSON.stringify(b), { status });

// ---- reference ----

test('reference asks CoinGecko for precision=full and keeps the response shape', async () => {
  setup();
  let seen;
  globalThis.fetch = async (url, init) => { seen = { url: String(url), key: init.headers['x-cg-pro-api-key'] }; return J({ [THIN]: { usd: 1.8414593214723397e-6, usd_24h_change: -3.39, last_updated_at: 1796978137 } }); };
  try {
    const r = await call(`/v1/reference?mints=${THIN}`);
    assert.equal(r.status, 200);
    assert.match(seen.url, /precision=full/);
    assert.equal(seen.key, 'cg-secret');
    assert.deepEqual(await r.json(), { source: 'CoinGecko', prices: { [THIN]: { usd: 1.8414593214723397e-6, change24h: -3.39, updatedAt: 1796978137 } } });
  } finally { teardown(); }
});

// ---- market ----

const poolsBody = (mint, side = 'base') => ({
  data: [
    { id: 'solana_P1', attributes: { address: 'P1' + 'a'.repeat(40), name: 'X / SOL', reserve_in_usd: '1000', base_token_price_usd: '9', quote_token_price_usd: '9', volume_usd: { h24: '5' } }, relationships: { base_token: { data: { id: `solana_${mint}` } }, quote_token: { data: { id: 'solana_So11111111111111111111111111111111111111112' } }, dex: { data: { id: 'orca' } } } },
    // highest liquidity, listed second; token is on the requested side
    { id: 'solana_P2', attributes: { address: 'P2' + 'b'.repeat(40), name: side === 'base' ? 'X / USDC' : 'SOL / X', reserve_in_usd: '2500.5', base_token_price_usd: side === 'base' ? '123.4' : '0.5', quote_token_price_usd: side === 'quote' ? '123.4' : '1', volume_usd: { h24: '777.7' } }, relationships: { base_token: { data: { id: side === 'base' ? `solana_${mint}` : 'solana_other' } }, quote_token: { data: { id: side === 'quote' ? `solana_${mint}` : 'solana_other' } }, dex: { data: { id: 'raydium-clmm' } } } },
  ],
  included: [{ id: 'raydium-clmm', type: 'dex', attributes: { name: 'Raydium (CLMM)' } }, { id: 'orca', type: 'dex', attributes: { name: 'Orca' } }],
});
const candlesNewestFirst = (n, last = 123.4) => ({ data: { attributes: { ohlcv_list: Array.from({ length: n }, (_, i) => [1_800_000_000 - i * 3600, last - i, last + 1, last - 2, last - i, 10 + i]) } } });

test('market: picks the highest-liquidity pool, asks for the token side, returns oldest-first candles', async () => {
  setup();
  const calls = [];
  globalThis.fetch = async (url, init) => {
    const u = String(url); calls.push({ u, key: init.headers['x-cg-pro-api-key'] });
    if (u.includes('/tokens/')) return J(poolsBody(MINT, 'quote'));
    return J(candlesNewestFirst(168));
  };
  try {
    const r = await call(`/v1/market?mint=${MINT}`);
    assert.equal(r.status, 200);
    const b = await r.json();
    assert.equal(calls.length, 2);
    assert.equal(calls[0].u, `https://pro-api.coingecko.com/api/v3/onchain/networks/solana/tokens/${MINT}/pools?include=dex`);
    assert.equal(calls[1].u, `https://pro-api.coingecko.com/api/v3/onchain/networks/solana/pools/P2${'b'.repeat(40)}/ohlcv/hour?aggregate=1&limit=168&currency=usd&token=quote`);
    assert.ok(calls.every((c) => c.key === 'cg-secret'));
    assert.deepEqual(Object.keys(b), ['source', 'pool', 'candles', 'fetchedAt']);
    assert.equal(b.source, 'CoinGecko');
    assert.deepEqual(b.pool, { address: `P2${'b'.repeat(40)}`, name: 'SOL / X', dex: 'Raydium (CLMM)', liquidityUsd: 2500.5, volume24hUsd: 777.7, priceUsd: 123.4 });
    assert.equal(b.candles.length, 168);
    assert.ok(b.candles.every((c) => c.length === 6 && c.every(Number.isFinite)));
    assert.ok(b.candles.every((c, i) => i === 0 || c[0] > b.candles[i - 1][0]), 'oldest first');
    assert.equal(b.candles.at(-1)[0], 1_800_000_000, 'newest candle is last');
    assert.ok(Number.isInteger(b.fetchedAt));
  } finally { teardown(); }
});

test('market: token on the base side uses token=base; response is cached 300 s on success and not on errors', async () => {
  setup();
  let n = 0; let fail = true; let lastOhlcv = '';
  globalThis.fetch = async (url) => {
    n++;
    const u = String(url);
    if (u.includes('/tokens/')) return J(poolsBody(MINT, 'base'));
    lastOhlcv = u;
    return fail ? J({}, 500) : J(candlesNewestFirst(24));
  };
  try {
    const bad = await call(`/v1/market?mint=${MINT}`);
    assert.equal(bad.status, 502);
    assert.deepEqual(await bad.json(), { error: 'market data unavailable' });
    assert.match(lastOhlcv, /token=base$/);
    fail = false; n = 0;
    assert.equal((await call(`/v1/market?mint=${MINT}`)).status, 200, 'the failure was not cached');
    assert.equal(n, 2);
    const again = await call(`/v1/market?mint=${MINT}`);
    assert.equal(again.status, 200);
    assert.match(again.headers.get('content-type'), /json/);
    assert.equal(n, 2, 'second call is a cache hit');
  } finally { teardown(); }
});

test('market: concurrent misses for one mint share one upstream fetch', async () => {
  setup();
  let n = 0;
  globalThis.fetch = async (url) => { n++; await new Promise((r) => setTimeout(r, 20)); return String(url).includes('/tokens/') ? J(poolsBody(MINT)) : J(candlesNewestFirst(5)); };
  try {
    const rs = await Promise.all(Array.from({ length: 10 }, () => call(`/v1/market?mint=${MINT}`)));
    assert.ok(rs.every((r) => r.status === 200));
    assert.equal(n, 2);
    assert.equal((await rs[9].json()).candles.length, 5);
  } finally { teardown(); }
});

test('market: unknown mint is 400 (no upstream call), no pool is 404, upstream failures are 502', async () => {
  setup();
  let n = 0; let mode = 'empty';
  globalThis.fetch = async () => { n++; if (mode === 'empty') return J({ data: [] }); if (mode === '404') return J({ errors: [] }, 404); if (mode === 'throw') throw new Error('boom'); return J({}, 429); };
  try {
    for (const q of ['', '?mint=', '?mint=So11111111111111111111111111111111111111112', `?mint=${MINT}x`, '?mint=../../etc']) {
      const r = await call(`/v1/market${q}`);
      assert.equal(r.status, 400, q);
      assert.deepEqual(await r.json(), { error: 'unknown mint' });
    }
    assert.equal(n, 0);
    let r = await call(`/v1/market?mint=${MINT}`);
    assert.equal(r.status, 404); assert.deepEqual(await r.json(), { error: 'no pool' });
    mode = '404';
    r = await call(`/v1/market?mint=${THIN}`);
    assert.equal(r.status, 404);
    mode = 'throw';
    r = await call(`/v1/market?mint=${MINT}`);
    assert.equal(r.status, 502); assert.deepEqual(await r.json(), { error: 'market data unavailable' });
    mode = '429';
    r = await call(`/v1/market?mint=${MINT}`);
    assert.equal(r.status, 502);
  } finally { teardown(); }
});

test('market: every upstream call counts against the CoinGecko cap, so an exhausted cap blocks it with no upstream call', async () => {
  setup();
  let n = 0;
  globalThis.fetch = async (url) => { n++; return String(url).includes('/tokens/') ? J(poolsBody(MINT)) : J(candlesNewestFirst(3)); };
  try {
    // Use up 398 of the 400 slots; one market miss needs 2.
    for (let i = 0; i < 398; i++) assert.ok(upstreamAllowed('coingecko'));
    assert.equal((await call(`/v1/market?mint=${MINT}`)).status, 200);
    assert.equal(n, 2);
    // Cap is now spent: another asset (cache miss) is refused before any fetch, a cached one is still served.
    const over = await call(`/v1/market?mint=${THIN}`);
    assert.equal(over.status, 429);
    assert.deepEqual(await over.json(), { error: 'busy, try again shortly' });
    assert.equal(n, 2);
    assert.equal((await call(`/v1/market?mint=${MINT}`)).status, 200);
    assert.equal((await call(`/v1/reference?mints=${MINT}`)).status, 429, 'reference shares the same cap');
  } finally { teardown(); }
});

test('market warmer: one asset per ~20 s, faster if the list is long enough to outlive the 300 s TTL', () => {
  assert.equal(marketInterval(12), 20_000);
  assert.equal(marketInterval(14), 17_142, '14 assets x 17.1 s = 240 s < 300 s');
  assert.ok(marketInterval(14) * 14 <= 300_000 * 0.8 + 14);
  assert.equal(marketInterval(30), 8_000);
});

// ---- seeker ----

const TOK22 = 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb';
const WALLET = '9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM';
const GROUP = b58decode(SGT_GROUP);
const OTHER = b58decode('So11111111111111111111111111111111111111112');
function mintBytes({ memberGroup = GROUP, pointer = GROUP, member = 4242n, withMember = true, withPointer = true, owner = null } = {}) {
  const parts = [];
  if (withPointer) { const b = Buffer.alloc(4 + 64); b.writeUInt16LE(18, 0); b.writeUInt16LE(64, 2); Buffer.from(pointer).copy(b, 4 + 32); parts.push(b); }
  if (withMember) { const b = Buffer.alloc(4 + 72); b.writeUInt16LE(23, 0); b.writeUInt16LE(72, 2); Buffer.from(memberGroup).copy(b, 4 + 32); b.writeBigUInt64LE(member, 4 + 64); parts.push(b); }
  const head = Buffer.alloc(166); head[165] = 1;
  return Buffer.concat([head, ...parts]);
}
const acct = (mint, amount) => ({ pubkey: 'Acct' + mint.slice(0, 8), account: { data: { parsed: { info: { mint, tokenAmount: { amount } } } } } });
const MINT_A = 'XsDoVfqeBukxuZHWhdvWHBhgEHjGNst4MLodqsJHzoB';
const MINT_B = 'Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh';
const mintAcct = (bytes, owner = TOK22) => ({ owner, data: [bytes.toString('base64'), 'base64'] });

function rpcMock({ tokenAccounts = [], mints = {}, failFirstHosts = 0, failAll = false } = {}) {
  const seen = [];
  let hostCalls = 0;
  const f = async (url, init) => {
    const body = JSON.parse(init.body);
    seen.push({ url: String(url), body });
    if (failAll) throw new Error('network down');
    if (hostCalls++ < failFirstHosts) return new Response('nope', { status: 503 });
    if (body.method === 'getTokenAccountsByOwner') return J({ jsonrpc: '2.0', id: 1, result: { value: tokenAccounts } });
    if (body.method === 'getMultipleAccounts') return J({ jsonrpc: '2.0', id: 1, result: { value: body.params[0].map((m) => mints[m] ?? null) } });
    return J({ jsonrpc: '2.0', id: 1, error: { message: 'unexpected method' } });
  };
  f.seen = seen;
  return f;
}

test('seeker: holder of a Seeker Genesis Token', async () => {
  setup();
  const f = rpcMock({ tokenAccounts: [acct(MINT_A, '1'), acct(MINT_B, '1')], mints: { [MINT_A]: mintAcct(mintBytes()), [MINT_B]: mintAcct(mintBytes({ memberGroup: OTHER })) } });
  globalThis.fetch = f;
  try {
    const r = await call(`/v1/seeker?address=${WALLET}`);
    assert.equal(r.status, 200);
    const b = await r.json();
    assert.deepEqual(Object.keys(b), ['isSeeker', 'mints', 'checkedAt']);
    assert.equal(b.isSeeker, true);
    assert.deepEqual(b.mints, [MINT_A]);
    assert.ok(Number.isInteger(b.checkedAt));
    // Requests are built from fixed templates, first host is api.mainnet-beta.solana.com.
    assert.equal(f.seen.length, 2);
    assert.equal(f.seen[0].url, 'https://api.mainnet-beta.solana.com');
    assert.deepEqual(f.seen[0].body, { jsonrpc: '2.0', id: 1, method: 'getTokenAccountsByOwner', params: [WALLET, { programId: TOK22 }, { encoding: 'jsonParsed', commitment: 'confirmed' }] });
    assert.deepEqual(f.seen[1].body.params, [[MINT_A, MINT_B], { encoding: 'base64', commitment: 'confirmed' }]);
    // Cached for 600 s per address.
    await call(`/v1/seeker?address=${WALLET}`);
    assert.equal(f.seen.length, 2);
  } finally { teardown(); }
});

test('seeker: non-holder (no Token-2022 accounts) needs a single RPC call', async () => {
  setup();
  const f = rpcMock();
  globalThis.fetch = f;
  try {
    const r = await call(`/v1/seeker?address=${WALLET}`);
    assert.deepEqual({ ...(await r.json()), checkedAt: 0 }, { isSeeker: false, mints: [], checkedAt: 0 });
    assert.equal(f.seen.length, 1);
  } finally { teardown(); }
});

test('seeker: a zero-balance account does not count and its mint is not fetched', async () => {
  setup();
  const f = rpcMock({ tokenAccounts: [acct(MINT_A, '0')], mints: { [MINT_A]: mintAcct(mintBytes()) } });
  globalThis.fetch = f;
  try {
    const b = await (await call(`/v1/seeker?address=${WALLET}`)).json();
    assert.equal(b.isSeeker, false);
    assert.deepEqual(b.mints, []);
    assert.equal(f.seen.length, 1);
  } finally { teardown(); }
});

test('seeker: wrong group, missing/mismatched metadata pointer, wrong owner program and non-mint data are rejected', async () => {
  const cases = {
    wrongGroup: mintAcct(mintBytes({ memberGroup: OTHER })),
    pointerElsewhere: mintAcct(mintBytes({ pointer: OTHER })),
    noPointer: mintAcct(mintBytes({ withPointer: false })),
    noMember: mintAcct(mintBytes({ withMember: false })),
    notToken2022: mintAcct(mintBytes(), 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA'),
    truncated: mintAcct(mintBytes().subarray(0, 120)),
    notAMint: mintAcct(Buffer.concat([Buffer.alloc(165), Buffer.from([2]), mintBytes().subarray(166)])),
  };
  for (const [name, m] of Object.entries(cases)) {
    setup();
    globalThis.fetch = rpcMock({ tokenAccounts: [acct(MINT_A, '1')], mints: { [MINT_A]: m } });
    try {
      const b = await (await call(`/v1/seeker?address=${WALLET}`)).json();
      assert.equal(b.isSeeker, false, name);
    } finally { teardown(); }
  }
  assert.equal(decodeSgtMint(mintBytes()), 4242n, 'control: the good mint decodes');
  assert.equal(decodeSgtMint(new Uint8Array(10)), null);
});

test('seeker: malformed addresses are 400 and never reach the RPC', async () => {
  setup();
  const f = rpcMock();
  globalThis.fetch = f;
  try {
    for (const a of ['', 'short', 'O'.repeat(44), '0OIl' + 'a'.repeat(40), WALLET + 'x'.repeat(10), `${WALLET}%26foo%3D1`, '../../etc/passwd', encodeURIComponent(WALLET + '"}')]) {
      const r = await call(`/v1/seeker?address=${a}`);
      assert.equal(r.status, 400, a);
      assert.deepEqual(await r.json(), { error: 'bad address' });
    }
    assert.equal((await call('/v1/seeker')).status, 400);
    assert.equal(f.seen.length, 0);
  } finally { teardown(); }
});

test('seeker: upstream failure is 502 {error:"seeker check unavailable"} and is not cached', async () => {
  setup();
  globalThis.fetch = rpcMock({ failAll: true });
  try {
    const r = await call(`/v1/seeker?address=${WALLET}`);
    assert.equal(r.status, 502);
    assert.deepEqual(await r.json(), { error: 'seeker check unavailable' });
    const f = rpcMock();
    globalThis.fetch = f;
    assert.equal((await call(`/v1/seeker?address=${WALLET}`)).status, 200);
    // RPC error object and garbage bodies also map to 502.
    setup();
    globalThis.fetch = async () => J({ jsonrpc: '2.0', id: 1, error: { message: 'Too many accounts' } });
    assert.equal((await call(`/v1/seeker?address=${WALLET}`)).status, 502);
    setup();
    globalThis.fetch = async () => new Response('<html>', { status: 200 });
    assert.equal((await call(`/v1/seeker?address=${WALLET}`)).status, 502);
  } finally { teardown(); }
});

test('seeker: falls back to the next RPC host, and caps inspected accounts and mints at 20', async () => {
  setup();
  const many = Array.from({ length: 30 }, (_, i) => acct(i === 0 ? MINT_A : `Mint${'123456789ABCDEFGHJKLMNPQRSTUVWXYZ'[i]}${'1'.repeat(36)}`, '1'));
  const f = rpcMock({ tokenAccounts: many, mints: { [MINT_A]: mintAcct(mintBytes()) }, failFirstHosts: 1 });
  globalThis.fetch = f;
  try {
    const b = await (await call(`/v1/seeker?address=${WALLET}`)).json();
    assert.equal(b.isSeeker, true);
    assert.equal(f.seen[0].url, 'https://api.mainnet-beta.solana.com');
    assert.equal(f.seen[1].url, 'https://solana-rpc.publicnode.com', 'second host used after the first failed');
    const gma = f.seen.find((s) => s.body.method === 'getMultipleAccounts');
    assert.equal(gma.body.params[0].length, 20);
  } finally { teardown(); }
});

test('seeker: separate small per-IP limit (10/min) and the generic /v1/rpc allowlist is unchanged', async () => {
  setup();
  globalThis.fetch = rpcMock();
  try {
    let last;
    for (let i = 0; i < 11; i++) last = await call(`/v1/seeker?address=${WALLET}`, '7.7.7.7');
    assert.equal(last.status, 429);
    assert.equal((await call(`/v1/seeker?address=${WALLET}`, '7.7.7.8')).status, 200, 'other IPs are unaffected');
    for (const method of ['getTokenAccountsByOwner', 'getMultipleAccounts']) {
      const r = await worker.fetch(new Request('http://x/v1/rpc', { method: 'POST', headers: { 'cf-connecting-ip': '8.8.8.8' }, body: JSON.stringify({ method, params: [WALLET, { programId: TOK22 }] }) }), ENV, ctx);
      assert.equal(r.status, 400, method);
    }
  } finally { teardown(); }
});
