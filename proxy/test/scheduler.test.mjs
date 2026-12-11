// Jupiter scheduler tests. Time is scaled down (window 400 ms instead of 10 s) and fetch is mocked: nothing here
// touches the network or the real Jupiter key.
import test from 'node:test';
import assert from 'node:assert/strict';
import { JupiterScheduler, BusyError, DEFAULT_JUP_CFG, jupCfgFromEnv } from '../src/scheduler.js';
import worker, { resetUpstreamBudget, resetJupiterScheduler, jupiterScheduler } from '../src/index.js';
import ASSETS from '../assets.json' with { type: 'json' };
import { startWarmers } from '../warmer.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const FAST = { windowMs: 400, windowMax: 8, quoteMax: 5, gapMs: 20, holdMs: 60, inflightMaxHoldMs: 2000, maxWaitMs: 30_000 };

// Largest number of starts (optionally of one lane) inside any window shorter than `windowMs - tol`.
function maxInWindow(log, windowMs, lane, tol = 12) {
  const xs = log.filter((e) => !lane || e.lane === lane).map((e) => e.t).sort((a, b) => a - b);
  let max = 0;
  for (let i = 0; i < xs.length; i++) {
    let n = 0;
    for (let j = i; j < xs.length && xs[j] - xs[i] < windowMs - tol; j++) n++;
    max = Math.max(max, n);
  }
  return max;
}

test('defaults are 8 per 10 s, quotes at most 5, 1.6 s apart, 1.5 s hold, 20 s queue limit', () => {
  assert.deepEqual(
    { w: DEFAULT_JUP_CFG.windowMs, m: DEFAULT_JUP_CFG.windowMax, q: DEFAULT_JUP_CFG.quoteMax, g: DEFAULT_JUP_CFG.gapMs, h: DEFAULT_JUP_CFG.holdMs, mw: DEFAULT_JUP_CFG.maxWaitMs },
    { w: 10_000, m: 8, q: 5, g: 1600, h: 1500, mw: 20_000 },
  );
  assert.equal(jupCfgFromEnv({ QUOTE_GAP_MS: '0' }).gapMs, 0, 'QUOTE_GAP_MS still overrides');
  assert.equal(jupCfgFromEnv({}).gapMs, 1600);
});

test('priority lane: a trigger call starts before quotes that were queued earlier', async () => {
  const s = new JupiterScheduler(FAST);
  const order = [];
  const job = (name) => () => { order.push(name); return sleep(5); };
  const ps = [];
  for (let i = 1; i <= 5; i++) ps.push(s.run('quote', job(`q${i}`)));
  ps.push(s.run('trigger', job('T1')));
  ps.push(s.run('trigger', job('T2')));
  await Promise.all(ps);
  assert.equal(order[0], 'q1', 'first quote found the scheduler idle');
  assert.ok(order.indexOf('T1') < order.indexOf('q2') && order.indexOf('T2') < order.indexOf('q2'), `order ${order}`);
  assert.deepEqual(order.filter((x) => x[0] === 'q'), ['q1', 'q2', 'q3', 'q4', 'q5'], 'quotes stay in FIFO order');
});

test('window never exceeded under a burst of 40 mixed calls; quotes never take more than 5 slots per window', async () => {
  const s = new JupiterScheduler(FAST);
  const log = [];
  const ps = [];
  for (let i = 0; i < 40; i++) {
    const lane = i % 2 === 0 ? 'quote' : 'trigger';
    ps.push(s.run(lane, async () => { log.push({ t: Date.now(), lane }); await sleep(3); }));
  }
  await Promise.all(ps);
  assert.equal(log.length, 40);
  assert.ok(maxInWindow(log, FAST.windowMs) <= 8, `max in window ${maxInWindow(log, FAST.windowMs)}`);
  assert.ok(maxInWindow(log, FAST.windowMs, 'quote') <= 5, `quotes in window ${maxInWindow(log, FAST.windowMs, 'quote')}`);
  assert.ok(maxInWindow(log, FAST.windowMs) >= 6, 'the burst did use the window (test is not vacuous)');
  // quote starts keep the gap
  const q = log.filter((e) => e.lane === 'quote').map((e) => e.t);
  for (let i = 1; i < q.length; i++) assert.ok(q[i] - q[i - 1] >= FAST.gapMs - 3, `quote gap ${q[i] - q[i - 1]}`);
});

test('a trigger call may use the whole window (8 slots) while queued quotes wait; the 9th waits for the window', async () => {
  const s = new JupiterScheduler(FAST);
  const log = [];
  const t0 = Date.now();
  const mk = (lane) => s.run(lane, async () => { log.push({ t: Date.now() - t0, lane }); });
  // Hold the quote lane with a trigger call first, so no quote has used a slot yet.
  const trig = Array.from({ length: 9 }, () => mk('trigger'));
  const quotes = Array.from({ length: 3 }, () => mk('quote'));
  await Promise.all(trig);
  const trigTimes = log.filter((e) => e.lane === 'trigger').map((e) => e.t);
  assert.ok(trigTimes.slice(0, 8).every((t) => t < 50), `first eight trigger calls started at once: ${trigTimes}`);
  assert.ok(trigTimes[8] >= FAST.windowMs - 10, `the ninth waited for the window: ${trigTimes[8]}`);
  await Promise.all(quotes);
  assert.ok(maxInWindow(log.map((e) => ({ ...e, t: e.t })), FAST.windowMs) <= 8);
});

test('quotes are held while a trigger call is in flight and for holdMs after it started', async () => {
  const s = new JupiterScheduler(FAST);
  let trigStart = 0, trigEnd = 0, quoteStart = 0;
  const trig = s.run('trigger', async () => { trigStart = Date.now(); await sleep(250); trigEnd = Date.now(); });
  await sleep(5);
  const quote = s.run('quote', async () => { quoteStart = Date.now(); });
  await Promise.all([trig, quote]);
  assert.ok(quoteStart >= trigEnd, `quote started ${trigEnd - quoteStart} ms before the trigger call ended`);

  // A short trigger call still holds quotes for holdMs after its start.
  const s2 = new JupiterScheduler({ ...FAST, holdMs: 120 });
  let t2 = 0, q2 = 0;
  const a = s2.run('trigger', async () => { t2 = Date.now(); });
  const b = s2.run('quote', async () => { q2 = Date.now(); });
  await Promise.all([a, b]);
  assert.ok(q2 - t2 >= 115, `quote started ${q2 - t2} ms after a trigger call`);
});

test('a hung trigger call releases quotes after inflightMaxHoldMs', async () => {
  const s = new JupiterScheduler({ ...FAST, inflightMaxHoldMs: 150 });
  let release;
  const hung = s.run('trigger', () => new Promise((r) => { release = r; }));
  const t0 = Date.now();
  let started = 0;
  await s.run('quote', async () => { started = Date.now() - t0; });
  assert.ok(started >= 140 && started < 600, `quote started after ${started} ms`);
  release();
  await hung;
});

test('a queue longer than maxWaitMs is rejected quickly with BusyError', async () => {
  // Quote lane delivers one per 100 ms (gap); limit is 250 ms, so only the first few fit.
  const s = new JupiterScheduler({ ...FAST, gapMs: 100, holdMs: 0, maxWaitMs: 250, windowMs: 10_000 });
  const t0 = Date.now();
  const results = await Promise.allSettled(Array.from({ length: 12 }, () => s.run('quote', async () => 'ok')));
  const rejected = results.filter((r) => r.status === 'rejected');
  assert.ok(rejected.length >= 6, `${rejected.length} rejected`);
  assert.ok(rejected.every((r) => r.reason instanceof BusyError));
  assert.ok(results.filter((r) => r.status === 'fulfilled').length >= 2);
  assert.ok(Date.now() - t0 < 700, 'finished within the queue limit, not hanging');
  // A waiter that is stuck behind a hung trigger call is rejected at its deadline.
  const s2 = new JupiterScheduler({ ...FAST, maxWaitMs: 120, inflightMaxHoldMs: 10_000 });
  let release;
  const hung = s2.run('trigger', () => new Promise((r) => { release = r; }));
  const t1 = Date.now();
  await assert.rejects(s2.run('quote', async () => 1), BusyError);
  const waited = Date.now() - t1;
  assert.ok(waited >= 100 && waited < 400, `rejected after ${waited} ms`);
  release();
  await hung;
});

// ---- Through the worker, with mocked Jupiter --------------------------------------------------------------------

const WENV = { COINGECKO_API_KEY: 'x', JUPITER_API_KEY: 'y', ALLOWED_WEB_ORIGINS: '', JUP_WINDOW_MS: '400', QUOTE_GAP_MS: '20', JUP_TRIGGER_HOLD_MS: '60', JUP_MAX_QUEUE_MS: '30000' };
const MINT = ASSETS[2].mint;
function memCache() {
  const store = new Map();
  globalThis.caches = {
    default: {
      match: async (r) => { const e = store.get(r.url); if (!e) return undefined; if (Date.now() > e.exp) { store.delete(r.url); return undefined; } return e.res.clone(); },
      put: async (r, v) => { const ttl = Number((v.headers.get('cache-control') || '').match(/max-age=(\d+(?:\.\d+)?)/)?.[1] || 0); store.set(r.url, { res: v, exp: Date.now() + ttl * 1000 }); },
    },
  };
  return store;
}
const quoteBody = JSON.stringify({ outAmount: '7000000', priceImpactPct: '0' });
const call = (env, path, init = {}, ip = '1.1.1.1', ctx) => worker.fetch(new Request(`http://x${path}`, { ...init, headers: { 'cf-connecting-ip': ip, ...(init.headers || {}) } }), env, ctx || { waitUntil: (p) => p?.catch?.(() => {}) });

test('worker: trigger and quote calls share one window and the stale quote fallback survives a busy scheduler', async () => {
  const realFetch = globalThis.fetch;
  const store = memCache();
  resetUpstreamBudget(); resetJupiterScheduler();
  const log = [];
  let hang = null;
  globalThis.fetch = async (url) => {
    const lane = String(url).includes('/trigger/') ? 'trigger' : 'quote';
    log.push({ t: Date.now(), lane });
    if (lane === 'trigger' && hang) await hang;
    return new Response(lane === 'trigger' ? '{"ok":true}' : quoteBody, { status: 200 });
  };
  try {
    // 20 distinct quotes and 20 trigger calls at once, all through the worker.
    const ps = [];
    for (let i = 0; i < 20; i++) {
      ps.push(call(WENV, `/v1/quote?mint=${MINT}&usd=${10 + i}`, {}, `2.0.0.${i}`));
      ps.push(call(WENV, '/v1/trigger/auth/challenge', { method: 'POST', body: '{}' }, `3.0.0.${i}`));
    }
    const res = await Promise.all(ps);
    assert.ok(res.every((r) => r.status === 200), res.map((r) => r.status).join());
    assert.equal(log.length, 40);
    assert.ok(maxInWindow(log, 400) <= 8, `window ${maxInWindow(log, 400)}`);
    assert.ok(maxInWindow(log, 400, 'quote') <= 5);

    // Stale fallback with a busy scheduler: a trigger call hangs and the quote waits past JUP_MAX_QUEUE_MS.
    store.clear();
    resetJupiterScheduler();
    let release;
    hang = new Promise((r) => { release = r; });
    const busyEnv = { ...WENV, JUP_MAX_QUEUE_MS: '150', JUP_TRIGGER_MAX_HOLD_MS: '10000' };
    const trig = call(busyEnv, '/v1/trigger/vault', {}, '4.0.0.1');
    await sleep(10);
    const t0 = Date.now();
    const stale = await call(busyEnv, `/v1/quote?mint=${MINT}&usd=11`, {}, '4.0.0.2');
    assert.equal(stale.status, 200, 'a quote seen before is served stale');
    assert.equal(stale.headers.get('x-stale'), '1');
    assert.ok(Date.now() - t0 < 600, 'answered quickly');
    const busy = await call(busyEnv, `/v1/quote?mint=${MINT}&usd=977`, {}, '4.0.0.3');
    assert.equal(busy.status, 429);
    assert.deepEqual(await busy.json(), { error: 'busy, try again shortly' });
    release();
    assert.equal((await trig).status, 200);
  } finally {
    globalThis.fetch = realFetch;
    resetJupiterScheduler();
    delete globalThis.caches;
  }
});

test('worker: a 429 retry goes through the scheduler and counts against the window', async () => {
  const realFetch = globalThis.fetch;
  memCache();
  resetUpstreamBudget(); resetJupiterScheduler();
  const log = [];
  let n = 0;
  globalThis.fetch = async () => {
    log.push({ t: Date.now(), lane: 'quote' });
    return n++ === 0 ? new Response('{}', { status: 429, headers: { 'retry-after': '1' } }) : new Response(quoteBody, { status: 200 });
  };
  try {
    const r = await call({ ...WENV, JUP_WINDOW_MS: '10000', QUOTE_GAP_MS: '0' }, `/v1/quote?mint=${MINT}&usd=12`);
    assert.equal(r.status, 200);
    assert.equal(log.length, 2);
    assert.ok(log[1].t - log[0].t >= 950, 'retry-after honoured');
    assert.equal(jupiterScheduler.stats().inWindow, 2, 'both attempts are in the window');
  } finally {
    globalThis.fetch = realFetch;
    resetJupiterScheduler();
    delete globalThis.caches;
  }
});

// ---- Warmer ------------------------------------------------------------------------------------------------------

test('warmer arithmetic: 14 assets fit the quote lane inside the TTL with slack', () => {
  const lane = Math.max(DEFAULT_JUP_CFG.gapMs, DEFAULT_JUP_CFG.windowMs / DEFAULT_JUP_CFG.quoteMax); // 2000 ms per quote
  const pass = 14 * lane; // 28 s
  const period = Math.max(40_000, pass);
  assert.equal(lane, 2000);
  assert.equal(pass, 28_000);
  assert.ok(period + 10 * lane <= 60_000, 'age at refresh plus 10 foreign quote slots still under the 60 s TTL');
  assert.ok((14 * 1000) / period <= DEFAULT_JUP_CFG.quoteMax / 10 * 0.8, 'warmer takes at most 80% of the quote lane');
});

test('warmer keeps every default-size quote valid (scaled 1/50: window 200 ms, TTL 1.2 s, period 0.8 s)', async () => {
  const realFetch = globalThis.fetch;
  const store = memCache();
  resetUpstreamBudget(); resetJupiterScheduler();
  const log = [];
  globalThis.fetch = async () => { log.push({ t: Date.now(), lane: 'quote' }); return new Response(quoteBody, { status: 200 }); };
  // Real proportions: window 10 s -> 200 ms, gap 1.6 s -> 32 ms, hold 1.5 s -> 30 ms, TTL 60 s -> 1.2 s, period 40 s -> 800 ms.
  const env = { ...WENV, JUP_WINDOW_MS: '200', QUOTE_GAP_MS: '32', JUP_TRIGGER_HOLD_MS: '30' };
  const stop = startWarmers({ worker, env, assets: ASSETS, warmUsd: 50, everyMs: 800, ttlS: 1.2, market: false, startDelayMs: 10 });
  const keys = ASSETS.map((a) => `https://cache.anchorlimit.internal/quote:${a.mint}:5000`);
  try {
    // Pass 1 takes 12 x 40 ms = 480 ms. Wait for it, then require every key to be valid at every probe for 3 more seconds.
    await sleep(700);
    let cold = 0, probes = 0;
    for (let i = 0; i < 150; i++) {
      for (const k of keys) { probes++; const e = store.get(k); if (!e || Date.now() > e.exp) cold++; }
      await sleep(20);
    }
    assert.equal(cold, 0, `${cold} cold probes of ${probes}`);
    assert.ok(log.length >= 12 * 4, `warmer ran several passes (${log.length} calls)`);
    assert.ok(maxInWindow(log, 200, null, 6) <= 5, `warmer alone stays inside the quote lane (${maxInWindow(log, 200, null, 6)})`);
  } finally {
    stop();
    await sleep(120);
    globalThis.fetch = realFetch;
    resetJupiterScheduler();
    delete globalThis.caches;
  }
});
