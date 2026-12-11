// One scheduler for ALL Jupiter requests (swap quotes and Trigger V2), because they share one API key.
//
// Measured on this key (docs/VERIFICATION.md): 10 requests return 200, the next ones 429 until the rolling 10 s window
// frees up. We stay at 8 per 10 s, which leaves 2 slots of margin for clock skew and network jitter.
//
//   window   : at most `windowMax` (8) request starts in any `windowMs` (10 s), both lanes together.
//   trigger  : priority lane. The user is mid-order and a signed deposit can be lost, so it may use the whole window and
//              always goes before queued quotes.
//   quote    : may take at most `quoteMax` (5) of the 8 slots per 10 s, so 3 slots stay free for triggers even under a
//              quote storm. Quote starts are `gapMs` (1.6 s) apart. A quote is held while any trigger call is in flight
//              or started less than `holdMs` (1.5 s) ago, so a trigger and its 429 retry never compete with quotes.
//              The in-flight hold is capped at `inflightMaxHoldMs` (10 s): Jupiter can take about 40 s to confirm a
//              deposit, and starts (not durations) are what its limit counts, so quotes may resume after 10 s.
//   waiting  : a request that would wait longer than `maxWaitMs` (20 s) is rejected with BusyError at once (estimate at
//              enqueue) or when its deadline passes. The caller maps that to 429 {error:'busy, try again shortly'}.
//
// A "request" here is one HTTP attempt: a 429 retry goes through the scheduler again and counts against the window.

export class BusyError extends Error {
  constructor(msg = 'jupiter queue busy') { super(msg); this.name = 'BusyError'; }
}

export const DEFAULT_JUP_CFG = {
  windowMs: 10_000,
  windowMax: 8,
  quoteMax: 5,
  gapMs: 1600,
  holdMs: 1500,
  inflightMaxHoldMs: 10_000,
  maxWaitMs: 20_000,
};

const num = (v, d) => (v !== undefined && v !== null && v !== '' && Number.isFinite(Number(v)) ? Number(v) : d);

// env override names: QUOTE_GAP_MS (existing), JUP_WINDOW_MS, JUP_WINDOW_MAX, JUP_QUOTE_MAX, JUP_TRIGGER_HOLD_MS, JUP_MAX_QUEUE_MS.
export function jupCfgFromEnv(env = {}) {
  const d = DEFAULT_JUP_CFG;
  return {
    windowMs: num(env.JUP_WINDOW_MS, d.windowMs),
    windowMax: num(env.JUP_WINDOW_MAX, d.windowMax),
    quoteMax: num(env.JUP_QUOTE_MAX, d.quoteMax),
    gapMs: num(env.QUOTE_GAP_MS, d.gapMs),
    holdMs: num(env.JUP_TRIGGER_HOLD_MS, d.holdMs),
    inflightMaxHoldMs: num(env.JUP_TRIGGER_MAX_HOLD_MS, d.inflightMaxHoldMs),
    maxWaitMs: num(env.JUP_MAX_QUEUE_MS, d.maxWaitMs),
  };
}

export class JupiterScheduler {
  constructor(cfg = {}, clock = Date.now) {
    this.cfg = { ...DEFAULT_JUP_CFG, ...cfg };
    this.now = clock;
    this.starts = []; // { t, lane } of every start inside the window, oldest first
    this.queue = { trigger: [], quote: [] };
    this.inflightTrigger = 0;
    this.lastTriggerStart = -Infinity;
    this.lastQuoteStart = -Infinity;
    this.penaltyUntil = 0;
    this.timer = null;
  }

  // Test helper: drop all state. Queued waiters are rejected with BusyError.
  reset() {
    if (this.timer) { clearTimeout(this.timer); this.timer = null; }
    for (const lane of ['trigger', 'quote']) for (const w of this.queue[lane].splice(0)) w.reject(new BusyError());
    this.starts = []; this.inflightTrigger = 0;
    this.lastTriggerStart = -Infinity; this.lastQuoteStart = -Infinity; this.penaltyUntil = 0;
  }

  configure(cfg) { this.cfg = { ...this.cfg, ...cfg }; }

  // Called when Jupiter answered 429 anyway (for example another client uses the same key): pause quote starts.
  penalize(ms) { this.penaltyUntil = Math.max(this.penaltyUntil, this.now() + ms); }

  // Run fn() once a slot is available in `lane` ('trigger' | 'quote'). Rejects with BusyError if it would wait too long.
  run(lane, fn) {
    if (lane !== 'trigger' && lane !== 'quote') throw new Error('bad lane');
    const now = this.now();
    this.prune(now);
    if (this.estimateWait(lane, now) > this.cfg.maxWaitMs) return Promise.reject(new BusyError());
    return new Promise((resolve, reject) => {
      this.queue[lane].push({ fn, resolve, reject, at: now });
      this.pump();
    });
  }

  stats() {
    this.prune(this.now());
    return {
      inWindow: this.starts.length,
      quotesInWindow: this.starts.filter((s) => s.lane === 'quote').length,
      queuedTrigger: this.queue.trigger.length,
      queuedQuote: this.queue.quote.length,
      inflightTrigger: this.inflightTrigger,
    };
  }

  prune(now) {
    const { windowMs } = this.cfg;
    while (this.starts.length && now - this.starts[0].t >= windowMs) this.starts.shift();
  }

  quotesInWindow() { let n = 0; for (const s of this.starts) if (s.lane === 'quote') n++; return n; }

  // Earliest time the next quote could start, ignoring an in-flight trigger (which has no known end). Pure time constraints.
  quoteReadyAt(now) {
    const c = this.cfg;
    let t = Math.max(now, this.lastQuoteStart + c.gapMs, this.lastTriggerStart + c.holdMs, this.penaltyUntil);
    if (this.starts.length >= c.windowMax) t = Math.max(t, this.starts[this.starts.length - c.windowMax].t + c.windowMs);
    const q = this.starts.filter((s) => s.lane === 'quote');
    if (q.length >= c.quoteMax) t = Math.max(t, q[q.length - c.quoteMax].t + c.windowMs);
    return t;
  }

  // True while a trigger call is in flight (for at most inflightMaxHoldMs after its start).
  triggerHolds(now) {
    return this.inflightTrigger > 0 && now - this.lastTriggerStart < this.cfg.inflightMaxHoldMs;
  }

  triggerReadyAt(now) {
    const c = this.cfg;
    if (this.starts.length >= c.windowMax) return Math.max(now, this.starts[this.starts.length - c.windowMax].t + c.windowMs);
    return now;
  }

  // Rough wait for a request enqueued now, used only to reject early. Triggers are never estimated beyond the window.
  estimateWait(lane, now) {
    const c = this.cfg;
    if (lane === 'trigger') return Math.max(0, this.triggerReadyAt(now) - now) + this.queue.trigger.length * (c.windowMs / Math.max(1, c.windowMax));
    const perQuote = Math.max(c.gapMs, c.quoteMax > 0 ? c.windowMs / c.quoteMax : 0);
    const ahead = this.queue.quote.length;
    return Math.max(0, this.quoteReadyAt(now) - now) + ahead * perQuote;
  }

  begin(lane, w, now) {
    this.starts.push({ t: now, lane });
    if (lane === 'trigger') { this.inflightTrigger++; this.lastTriggerStart = now; } else this.lastQuoteStart = now;
    Promise.resolve()
      .then(w.fn)
      .then(w.resolve, w.reject)
      .finally(() => {
        if (lane === 'trigger') this.inflightTrigger--;
        this.pump();
      });
  }

  pump() {
    if (this.timer) { clearTimeout(this.timer); this.timer = null; }
    const c = this.cfg;
    let now = this.now();
    this.prune(now);
    // Reject anything that has waited past its deadline.
    for (const lane of ['trigger', 'quote']) {
      const q = this.queue[lane];
      while (q.length && now - q[0].at >= c.maxWaitMs) q.shift().reject(new BusyError());
    }
    for (;;) {
      if (this.starts.length >= c.windowMax) break;
      if (this.queue.trigger.length) { this.begin('trigger', this.queue.trigger.shift(), now); continue; }
      if (
        this.queue.quote.length &&
        !this.triggerHolds(now) &&
        this.quoteReadyAt(now) <= now &&
        now - this.lastTriggerStart >= c.holdMs
      ) { this.begin('quote', this.queue.quote.shift(), now); continue; }
      break;
    }
    // Sleep until something can change. In-flight trigger completion calls pump() itself.
    let wake = Infinity;
    if (this.queue.trigger.length) wake = Math.min(wake, this.triggerReadyAt(now));
    if (this.queue.quote.length) {
      let q = this.quoteReadyAt(now);
      // While a trigger call is in flight, its completion calls pump(); the cap below is the fallback for a call that hangs.
      if (this.triggerHolds(now)) q = Math.max(q, this.lastTriggerStart + c.inflightMaxHoldMs);
      wake = Math.min(wake, q);
    }
    for (const lane of ['trigger', 'quote']) if (this.queue[lane].length) wake = Math.min(wake, this.queue[lane][0].at + c.maxWaitMs);
    if (wake < Infinity) {
      now = this.now();
      this.timer = setTimeout(() => { this.timer = null; this.pump(); }, Math.max(1, Math.ceil(wake - now)));
    }
  }
}
