import test from 'node:test';
import assert from 'node:assert/strict';
import { isTriggerAllowed, rateLimited } from '../src/index.js';

test('trigger allowlist permits the order lifecycle', () => {
  assert.ok(isTriggerAllowed('POST', 'auth/challenge'));
  assert.ok(isTriggerAllowed('POST', 'deposit/craft'));
  assert.ok(isTriggerAllowed('POST', 'orders/price'));
  assert.ok(isTriggerAllowed('PATCH', 'orders/price/0f8c2d3a-1111-2222-3333-444455556666'));
  assert.ok(isTriggerAllowed('GET', 'orders/history'));
});
test('trigger allowlist rejects everything else', () => {
  assert.ok(!isTriggerAllowed('GET', 'auth/challenge'));
  assert.ok(!isTriggerAllowed('POST', 'auth/logout-all'));
  assert.ok(!isTriggerAllowed('POST', 'orders/dca'));
  assert.ok(!isTriggerAllowed('PATCH', 'orders/price/../../x'));
  assert.ok(!isTriggerAllowed('DELETE', 'orders/price'));
});
test('rate limiter trips after the limit', () => {
  const t = 1_000_000;
  let last;
  for (let i = 0; i < 5; i++) last = rateLimited('1.1.1.1', t + i, 3);
  assert.equal(last, true);
  assert.equal(rateLimited('2.2.2.2', t, 3), false);
});

import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { upstreamAllowed, resetUpstreamBudget, default as worker } from '../src/index.js';

test('global upstream budget caps calls across all callers', () => {
  const t = 5_000_000;
  for (let i = 0; i < 3; i++) assert.equal(upstreamAllowed('coingecko', t + i, 3), true);
  assert.equal(upstreamAllowed('coingecko', t + 4, 3), false);
  assert.equal(upstreamAllowed('jupiter', t + 4, 3), true, 'buckets are independent');
  assert.equal(upstreamAllowed('coingecko', t + 61_000, 3), true, 'window slides');
});

// Scheduler limits are lifted here so the 300-call budget test is not paced; scheduler.test.mjs covers the real limits.
const ENV = { COINGECKO_API_KEY: 'x', JUPITER_API_KEY: 'y', ALLOWED_WEB_ORIGINS: '', QUOTE_GAP_MS: '0', JUP_WINDOW_MAX: '100000', JUP_QUOTE_MAX: '100000', JUP_TRIGGER_HOLD_MS: '0' };
const MINT = 'XsoCS1TfEyfFhfvj8EtZ528L3CaKBDBRqRapnBbDF2W';
const ctx = { waitUntil() {} };
const call = (path, ip, init) => worker.fetch(new Request(`http://x${path}`, { ...init, headers: { 'cf-connecting-ip': ip, ...(init?.headers || {}) } }), ENV, ctx);

test('worker returns 429 once the global upstream budget is spent, and cache hits do not consume it', async () => {
  const realFetch = globalThis.fetch;
  const store = new Map();
  globalThis.caches = { default: { match: async (r) => store.get(r.url)?.clone(), put: async (r, v) => { store.set(r.url, v); } } };
  let upstream = 0;
  globalThis.fetch = async () => { upstream++; return new Response(JSON.stringify({ outAmount: '1000000', priceImpactPct: '0' }), { status: 200 }); };
  try {
    resetUpstreamBudget();
    // 300 distinct quotes (distinct usd) from 300 distinct IPs: each is a cache miss and one Jupiter call.
    for (let i = 0; i < 300; i++) {
      const r = await call(`/v1/quote?mint=${MINT}&usd=${10 + i / 100}`, `10.0.${i >> 8}.${i & 255}`);
      assert.equal(r.status, 200, `call ${i}`);
    }
    assert.equal(upstream, 300);
    const over = await call(`/v1/quote?mint=${MINT}&usd=500`, '10.9.9.9');
    assert.equal(over.status, 429);
    assert.equal(upstream, 300, 'no upstream call made after cap');
    const trig = await call('/v1/trigger/auth/challenge', '10.9.9.8', { method: 'POST', body: '{}' });
    assert.equal(trig.status, 429);
    const cachedHit = await call(`/v1/quote?mint=${MINT}&usd=10`, '10.9.9.7');
    assert.equal(cachedHit.status, 200, 'cached responses still served');
    assert.equal((await call('/v1/health', '10.9.9.6')).status, 200);
  } finally {
    globalThis.fetch = realFetch;
    delete globalThis.caches;
    resetUpstreamBudget();
  }
});

test('server.mjs rate-limits on the right-most X-Forwarded-For entry (spoofed left entries do not bypass)', async () => {
  const port = 18000 + Math.floor(Math.random() * 1000);
  const child = spawn(process.execPath, ['server.mjs'], {
    cwd: new URL('..', import.meta.url).pathname,
    env: { PATH: process.env.PATH, PORT: String(port), COINGECKO_API_KEY: 'x', JUPITER_API_KEY: 'y', WARM_USD: '0' },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  try {
    await once(child.stdout, 'data');
    const hit = (xff) => fetch(`http://127.0.0.1:${port}/v1/health`, { headers: { 'x-forwarded-for': xff } }).then((r) => r.status);
    let last;
    for (let i = 0; i < 125; i++) last = await hit(`spoof-${i}, 203.0.113.7`);
    assert.equal(last, 429, 'same real IP behind rotating spoofed entries is limited');
    assert.equal(await hit('203.0.113.8'), 200, 'a different real IP is unaffected');
  } finally {
    child.kill();
  }
});

test('quotes are paced one start per gap, and a flagged stale quote is served when Jupiter fails', async () => {
  const realFetch = globalThis.fetch;
  const store = new Map();
  globalThis.caches = { default: { match: async (r) => store.get(r.url)?.clone(), put: async (r, v) => { store.set(r.url, v); } } };
  resetUpstreamBudget();
  const starts = [];
  let failing = false;
  globalThis.fetch = async () => {
    starts.push(Date.now());
    return failing
      ? new Response('{}', { status: 429 })
      : new Response(JSON.stringify({ outAmount: '7000000', priceImpactPct: '0' }), { status: 200 });
  };
  const paced = { ...ENV, QUOTE_GAP_MS: '60' }; // gap only; window limits stay lifted
  const callPaced = (path, ip) => worker.fetch(new Request(`http://x${path}`, { headers: { 'cf-connecting-ip': ip } }), paced, ctx);
  try {
    const res = await Promise.all([11, 12, 13, 14, 15].map((u, i) => callPaced(`/v1/quote?mint=${MINT}&usd=${u}`, `9.9.9.${i}`)));
    assert.ok(res.every((r) => r.status === 200));
    assert.equal(starts.length, 5);
    for (let i = 1; i < starts.length; i++) assert.ok(starts[i] - starts[i - 1] >= 50, `gap ${starts[i] - starts[i - 1]}ms`);
    // Jupiter starts rate limiting. With the cache cleared the handler goes upstream and falls back to the last good quote.
    store.clear();
    failing = true;
    const r = await callPaced(`/v1/quote?mint=${MINT}&usd=11`, '9.9.8.1');
    assert.equal(r.status, 200);
    assert.equal(r.headers.get('x-stale'), '1');
    assert.equal((await r.json()).stale, true);
    // A size that was never fetched has no fallback and reports the failure.
    const miss = await callPaced(`/v1/quote?mint=${MINT}&usd=77`, '9.9.8.2');
    assert.equal(miss.status, 502);
    // The stale answer is not cached as if it were fresh.
    assert.equal([...store.keys()].filter((k) => k.includes('quote:') && k.includes(':1100')).length, 0);
  } finally {
    globalThis.fetch = realFetch;
  }
});

test('warmer refreshes a still-valid cache entry (bypassCache), while normal requests are served from cache', async () => {
  const realFetch = globalThis.fetch;
  const store = new Map();
  globalThis.caches = { default: { match: async (r) => store.get(r.url)?.clone(), put: async (r, v) => { store.set(r.url, v); } } };
  resetUpstreamBudget();
  let upstream = 0;
  globalThis.fetch = async () => { upstream++; return new Response(JSON.stringify({ outAmount: '7000000', priceImpactPct: '0' }), { status: 200 }); };
  const path = `/v1/quote?mint=${MINT}&usd=21`;
  const req = (ip) => new Request(`http://x${path}`, { headers: { 'cf-connecting-ip': ip } });
  const waits = [];
  try {
    await worker.fetch(req('1.1.1.1'), ENV, { waitUntil: (p) => waits.push(p) });
    await Promise.all(waits);
    assert.equal(upstream, 1);
    await worker.fetch(req('1.1.1.2'), ENV, { waitUntil: (p) => waits.push(p) });
    assert.equal(upstream, 1, 'normal request is a cache hit');
    await worker.fetch(req('warmer'), ENV, { waitUntil: (p) => waits.push(p), bypassCache: true });
    assert.equal(upstream, 2, 'warmer request goes upstream even though the entry is valid');
  } finally {
    globalThis.fetch = realFetch;
  }
});
