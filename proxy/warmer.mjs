// Cache warmers for the Node server (kept separate from server.mjs so tests can run them with scaled timings).
// Requests go through the same handler as clients (cache, scheduler, budgets, per-IP limit under the name 'warmer').
//
// QUOTES. Jupiter allows 8 starts per 10 s here, and quotes may use 5 of them, so the quote lane delivers one quote per
// max(QUOTE_GAP 1.6 s, 10 s / 5) = 2.0 s. A pass over N assets takes N x 2 s: 12 assets = 24 s, 14 assets = 28 s.
// Entries are refreshed with bypassCache (a valid entry is overwritten, not skipped) and live ttlS = 60 s.
// The next pass starts max(everyMs = 40 s, pass duration) after the previous one started, so an entry's age is at most
// that period:  14 assets -> 40 s against a 60 s TTL, which leaves 20 s (about 10 quote slots) of slack for clients that
// queue in the same lane and delay a pass. The loop stays safe up to N = 30 assets (30 x 2 s = 60 s = TTL).
// Load on the quote lane: N / 40 s = 0.35 quotes/s for 14 assets = 3.5 of the 5 quote slots per 10 s; the remaining
// 1.5 slots per 10 s serve quotes at other sizes. Trigger calls are unaffected (priority lane, whole window).
// Default-size quotes asked by clients are served from this cache, so 12 concurrent clients cost 0 Jupiter calls.
//
// MARKET (/v1/market). One asset every marketEveryMs (20 s), or faster when the list is long so that a full round is at
// most 80% of the 300 s cache TTL (14 assets x 17.1 s = 240 s). Each refresh is 2 CoinGecko calls (about 7 per minute).
const realSleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function marketInterval(n, marketEveryMs = 20_000, marketTtlS = 300) {
  return Math.min(marketEveryMs, Math.floor((marketTtlS * 1000 * 0.8) / Math.max(1, n)));
}

export function startWarmers({ worker, env, assets, warmUsd = 50, everyMs = 40_000, ttlS = 60, marketEveryMs = 20_000, marketTtlS = 300, market = true, startDelayMs = 1500, sleep = realSleep }) {
  let stopped = false;
  const hit = async (path, extra) => {
    try {
      const req = new Request(`http://localhost${path}`, { headers: { 'cf-connecting-ip': 'warmer' } });
      const r = await worker.fetch(req, env, { waitUntil: (p) => p?.catch?.(() => {}), bypassCache: true, ...extra });
      await r.arrayBuffer();
      return r.status;
    } catch { return 0; }
  };
  const quoteLoop = async () => {
    await sleep(startDelayMs);
    while (!stopped) {
      const t0 = Date.now();
      for (const a of assets) { if (stopped) return; await hit(`/v1/quote?mint=${a.mint}&usd=${warmUsd}`, { quoteTtl: ttlS }); }
      await sleep(Math.max(0, everyMs - (Date.now() - t0)));
    }
  };
  const marketLoop = async () => {
    await sleep(startDelayMs + 1500);
    const every = marketInterval(assets.length, marketEveryMs, marketTtlS);
    while (!stopped) for (const a of assets) { if (stopped) return; await hit(`/v1/market?mint=${a.mint}`); await sleep(every); }
  };
  if (warmUsd > 0) quoteLoop();
  if (market) marketLoop();
  return () => { stopped = true; };
}
