import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError, http } from './api'
import {
  chartSummary,
  dailyBuckets,
  describeTouches,
  filterOutlierCandles,
  outlierNote,
  fmtPrice,
  getMarket,
  liquidityLabel,
  parseMarket,
  rangeWithTrigger,
  sparkPoints,
  spanCaption,
  triggerTouches,
  type Candle,
} from './market'

vi.mock('./api', async (orig) => ({ ...(await orig<typeof import('./api')>()), http: vi.fn() }))

const H = 3600
const D = 86_400
const NOW = 1_750_000_000 // 2025-06-15 15:06:40 UTC
const day0 = Math.floor(NOW / D) * D

/** Hourly candles ending at the hour that contains `end`, `n` rows, oldest first. Low is price - 1, high is price + 1. */
function series(n: number, price: (i: number) => number, end = NOW): Candle[] {
  const last = Math.floor(end / H) * H
  return Array.from({ length: n }, (_, i): Candle => {
    const p = price(i)
    return [last - (n - 1 - i) * H, p, p + 1, p - 1, p, 1000]
  })
}

describe('dailyBuckets', () => {
  it('returns 7 empty buckets for no candles', () => {
    const b = dailyBuckets([], NOW)
    expect(b).toHaveLength(7)
    expect(b.every((x) => x.low === null && x.high === null && x.close === null && x.hours === 0)).toBe(true)
    expect(b[6].dayStart).toBe(day0)
    expect(b[0].dayStart).toBe(day0 - 6 * D)
  })
  it('splits 168 hourly candles over UTC days', () => {
    const b = dailyBuckets(series(168, (i) => 100 + i), NOW)
    expect(b.reduce((n, x) => n + x.hours, 0)).toBe(160) // the oldest 8 hours fall in an 8th UTC day and drop out
    expect(b[6].hours).toBe(16)
    expect(b[6].close).toBe(267)
    expect(b[5].hours).toBe(24)
    expect(b[5].low).toBe(100 + 168 - 16 - 24 - 1)
    expect(b[5].high).toBe(100 + 168 - 16 - 1 + 1)
  })
  it('handles a single candle', () => {
    const b = dailyBuckets([[day0 + 5 * H, 10, 12, 9, 11, 0]], NOW)
    expect(b[6]).toMatchObject({ low: 9, high: 12, close: 11, hours: 1 })
    expect(b.slice(0, 6).every((x) => x.hours === 0)).toBe(true)
  })
  it('tolerates missing hours and takes the close of the latest candle regardless of order', () => {
    const rows: Candle[] = [
      [day0 + 10 * H, 5, 6, 4, 5.5, 0],
      [day0 + 2 * H, 8, 9, 7, 8.5, 0],
    ]
    const b = dailyBuckets(rows, NOW)
    expect(b[6]).toMatchObject({ low: 4, high: 9, close: 5.5, hours: 2 })
  })
  it('ignores candles outside the window and rows with NaN', () => {
    const rows: Candle[] = [
      [day0 - 7 * D, 1, 1, 1, 1, 0],
      [day0 + D, 1, 1, 1, 1, 0],
      [day0, 1, NaN, 1, 1, 0],
    ]
    expect(dailyBuckets(rows, NOW).every((x) => x.hours === 0)).toBe(true)
  })
})

describe('triggerTouches', () => {
  it('handles empty candles', () => {
    expect(triggerTouches([], 10)).toEqual({ daysTouched: 0, daysCovered: 0, hoursTouched: 0 })
  })
  it('handles one candle', () => {
    const k: Candle = [NOW, 10, 12, 9, 11, 0]
    expect(triggerTouches([k], 9.5)).toEqual({ daysTouched: 1, daysCovered: 1, hoursTouched: 1 })
    expect(triggerTouches([k], 8)).toEqual({ daysTouched: 0, daysCovered: 1, hoursTouched: 0 })
  })
  it('counts a trigger exactly equal to a low as touched', () => {
    const k: Candle = [NOW, 10, 12, 9, 11, 0]
    expect(triggerTouches([k], 9).daysTouched).toBe(1)
    expect(triggerTouches([k], 8.999999).daysTouched).toBe(0)
  })
  it('trigger above the range touches every covered day, below touches none', () => {
    const c = series(168, (i) => 100 + (i % 5))
    const hi = triggerTouches(c, 1000)
    expect(hi.daysTouched).toBe(7)
    expect(hi.daysCovered).toBe(7)
    expect(hi.hoursTouched).toBe(160)
    expect(triggerTouches(c, 1)).toEqual({ daysTouched: 0, daysCovered: 7, hoursTouched: 0 })
  })
  it('counts days and hours where a dip happened', () => {
    const c = series(168, () => 100)
    // dips on two different UTC days
    c[167] = [c[167][0], 100, 100, 80, 100, 0]
    c[100] = [c[100][0], 100, 100, 80, 100, 0]
    c[101] = [c[101][0], 100, 100, 79, 100, 0]
    const t = triggerTouches(c, 85)
    expect(t.hoursTouched).toBe(3)
    expect(t.daysTouched).toBe(2)
  })
  it('works with 24 candles and reports partial coverage', () => {
    const t = triggerTouches(series(24, () => 50), 49)
    expect(t.daysCovered).toBe(2)
    expect(t.daysTouched).toBe(2)
    expect(t.hoursTouched).toBe(24)
  })
  it('handles gaps between days', () => {
    const c: Candle[] = [
      [day0 - 5 * D + H, 10, 10, 5, 10, 0],
      [day0 + H, 10, 10, 10, 10, 0],
    ]
    expect(triggerTouches(c, 6)).toEqual({ daysTouched: 1, daysCovered: 2, hoursTouched: 1 })
  })
  it('honours an explicit nowSec', () => {
    const c = series(168, () => 100)
    expect(triggerTouches(c, 200, NOW + 3 * D).daysCovered).toBe(4)
  })
  it('returns no touches for a non-finite trigger', () => {
    expect(triggerTouches(series(10, () => 1), NaN).daysTouched).toBe(0)
  })
})

describe('describeTouches', () => {
  it('uses plural and singular forms', () => {
    expect(describeTouches({ daysTouched: 3, daysCovered: 7, hoursTouched: 9 })).toBe('Price traded at or below this trigger on 3 of the last 7 days.')
    expect(describeTouches({ daysTouched: 1, daysCovered: 7, hoursTouched: 1 })).toBe('Price traded at or below this trigger on 1 of the last 7 days.')
  })
  it('says so when no day touched', () => {
    expect(describeTouches({ daysTouched: 0, daysCovered: 7, hoursTouched: 0 })).toBe('Price did not trade at or below this trigger on any of the last 7 days.')
  })
  it('names the covered days when data is short', () => {
    expect(describeTouches({ daysTouched: 2, daysCovered: 4, hoursTouched: 5 })).toBe('Price traded at or below this trigger on 2 of the last 4 days with data.')
    expect(describeTouches({ daysTouched: 0, daysCovered: 1, hoursTouched: 0 })).toBe('Price did not trade at or below this trigger on any of the last 1 day with data.')
  })
  it('handles no data and never mentions probability or fills', () => {
    expect(describeTouches({ daysTouched: 0, daysCovered: 0, hoursTouched: 0 })).toBe('No recent price data to compare with this trigger.')
    const all = [describeTouches({ daysTouched: 3, daysCovered: 7, hoursTouched: 9 }), describeTouches({ daysTouched: 0, daysCovered: 3, hoursTouched: 0 })]
    for (const s of all) expect(s).not.toMatch(/probab|likel|fill|chance/i)
  })
})

describe('sparkPoints', () => {
  it('returns [] for empty candles or non-positive width', () => {
    expect(sparkPoints([], 50)).toEqual([])
    expect(sparkPoints(series(10, () => 1), 0)).toEqual([])
    expect(sparkPoints(series(10, () => 1), -3)).toEqual([])
  })
  it('returns the closes unchanged when they fit', () => {
    expect(sparkPoints([[NOW, 1, 2, 0, 1.5, 0]], 10)).toEqual([1.5])
    expect(sparkPoints(series(24, (i) => i), 24)).toEqual(Array.from({ length: 24 }, (_, i) => i))
  })
  it('down-samples 168 candles within the width, keeping first, last, min and max', () => {
    const prices = Array.from({ length: 168 }, (_, i) => 100 + Math.sin(i / 7) * 10)
    prices[63] = 50
    prices[120] = 150
    const out = sparkPoints(series(168, (i) => prices[i]), 40)
    expect(out.length).toBeLessThanOrEqual(40)
    expect(out[0]).toBe(prices[0])
    expect(out[out.length - 1]).toBe(prices[167])
    expect(Math.min(...out)).toBe(50)
    expect(Math.max(...out)).toBe(150)
  })
  it('keeps an extreme at the very first or last candle', () => {
    const out = sparkPoints(series(168, (i) => (i === 0 ? 1 : i === 167 ? 999 : 100)), 20)
    expect(out[0]).toBe(1)
    expect(out[out.length - 1]).toBe(999)
  })
  it('respects tiny widths', () => {
    const c = series(168, (i) => i)
    expect(sparkPoints(c, 1)).toEqual([167])
    expect(sparkPoints(c, 2)).toEqual([0, 167])
    expect(sparkPoints(c, 3)).toEqual([0, 167])
    expect(sparkPoints(c, 5).length).toBeLessThanOrEqual(5)
  })
  it('never exceeds the width for many widths', () => {
    const c = series(168, (i) => (i * 37) % 91)
    for (let w = 1; w <= 200; w++) expect(sparkPoints(c, w).length).toBeLessThanOrEqual(w)
  })
  it('drops non-finite closes', () => {
    expect(sparkPoints([[NOW, 1, 1, 1, NaN, 0], [NOW + H, 1, 1, 1, 2, 0]], 5)).toEqual([2])
  })
})

describe('rangeWithTrigger', () => {
  const pts = [10, 12, 14]
  it('places a trigger inside the range', () => {
    expect(rangeWithTrigger(pts, 11)).toEqual({ min: 10, max: 14, triggerY: 0.25 })
  })
  it('expands the range for a trigger below', () => {
    expect(rangeWithTrigger(pts, 6)).toEqual({ min: 6, max: 14, triggerY: 0 })
  })
  it('expands the range for a trigger above', () => {
    expect(rangeWithTrigger(pts, 20)).toEqual({ min: 10, max: 20, triggerY: 1 })
  })
  it('handles a trigger exactly at an edge', () => {
    expect(rangeWithTrigger(pts, 10).triggerY).toBe(0)
    expect(rangeWithTrigger(pts, 14).triggerY).toBe(1)
  })
  it('has no triggerY without a valid trigger', () => {
    expect(rangeWithTrigger(pts, null)).toEqual({ min: 10, max: 14, triggerY: null })
    expect(rangeWithTrigger(pts, NaN).triggerY).toBeNull()
    expect(rangeWithTrigger(pts, 0).triggerY).toBeNull()
    expect(rangeWithTrigger(pts, -1).triggerY).toBeNull()
  })
  it('pads a flat series so the span is never zero', () => {
    const r = rangeWithTrigger([5, 5, 5], 5)
    expect(r.max).toBeGreaterThan(r.min)
    expect(r.triggerY).toBeCloseTo(0.5)
  })
  it('handles no points', () => {
    expect(rangeWithTrigger([], null)).toEqual({ min: 0, max: 1, triggerY: null })
    const r = rangeWithTrigger([], 2)
    expect(r.min).toBeLessThan(2)
    expect(r.max).toBeGreaterThan(2)
    expect(r.triggerY).toBeCloseTo(0.5)
  })
  it('works at BONK scale', () => {
    const r = rangeWithTrigger([1.8e-6, 1.9e-6], 1.7e-6)
    expect(r.min).toBe(1.7e-6)
    expect(r.triggerY).toBe(0)
  })
})

describe('liquidityLabel', () => {
  it.each([
    [1_200_000, '$1.2M'],
    [84_000, '$84k'],
    [84_400, '$84k'],
    [1_500, '$1.5k'],
    [12_000_000, '$12M'],
    [2_300_000_000, '$2.3B'],
    [420, '$420'],
    [0, '$0'],
    [999_960, '$1M'],
    [999.7, '$1k'],
  ])('%s -> %s', (v, s) => expect(liquidityLabel(v)).toBe(s))
  it('returns a dash for invalid input', () => {
    expect(liquidityLabel(NaN)).toBe('-')
    expect(liquidityLabel(-5)).toBe('-')
  })
})

describe('fmtPrice', () => {
  it('formats normal prices with 2 decimals', () => {
    expect(fmtPrice(142.5)).toBe('$142.50')
    expect(fmtPrice(0)).toBe('$0.00')
  })
  it('shows 4 significant digits for small prices without exponents', () => {
    expect(fmtPrice(0.0123456)).toBe('$0.01235')
    expect(fmtPrice(1.8e-6)).toBe('$0.000001800')
    expect(fmtPrice(1.8e-9)).toBe('$0.000000001800')
    expect(fmtPrice(0.5)).toBe('$0.5000')
  })
})

describe('spanCaption and chartSummary', () => {
  it('labels full and short series', () => {
    expect(spanCaption(168)).toBe('7 days, hourly')
    expect(spanCaption(24)).toBe('Last 24h, hourly')
  })
  it('summarises in words', () => {
    const c = series(168, (i) => 100 + (i % 10))
    expect(chartSummary(c, 90, 'SOL')).toBe('SOL price chart, 7 days, hourly. Closes ranged from $100.00 to $109.00, latest $107.00. Trigger $90.00 is below the lowest close.')
    expect(chartSummary(c, 105, 'SOL')).toContain('inside the range')
    expect(chartSummary(c, 500, 'SOL')).toContain('above the highest close')
    expect(chartSummary(c, null, 'SOL')).not.toContain('Trigger')
  })
  it('handles no data', () => {
    expect(chartSummary([], 1, 'SOL')).toBe('SOL price chart. No chart data.')
  })
})

describe('parseMarket and getMarket', () => {
  const body = {
    source: 'CoinGecko',
    pool: { address: 'P1', name: 'SOL / USDC', dex: 'orca', liquidityUsd: 2_500_000, volume24hUsd: 900_000, priceUsd: 142.5 },
    candles: [
      [NOW, 1, 2, 0.5, 1.5, 10],
      [NOW - H, 1, 2, 0.5, 1.2, 10],
      ['x', 1, 2, 0.5, 1.2, 10],
      [NOW - 2 * H, 1, 2, 0.5],
    ],
    fetchedAt: 1_750_000_001_000,
  }
  beforeEach(() => {
    vi.mocked(http).mockReset()
  })

  it('sorts oldest first, drops bad rows and defaults volume', () => {
    const m = parseMarket(body)
    expect(m.candles.map((k) => k[0])).toEqual([NOW - H, NOW])
    expect(m.pool.name).toBe('SOL / USDC')
    expect(m.fetchedAt).toBe(1_750_000_001_000)
  })
  it('fills the default volume when a row has 5 columns', () => {
    const m = parseMarket({ ...body, candles: [[NOW, 1, 2, 0.5, 1.5]] })
    expect(m.candles[0][5]).toBe(0)
  })
  it.each([[null], [{}], [{ pool: {}, candles: 'x' }], [{ candles: [] }]])('rejects malformed body %#', (b) => {
    expect(() => parseMarket(b)).toThrow(ApiError)
  })
  it('requests the mint-encoded path', async () => {
    vi.mocked(http).mockResolvedValue(body)
    const m = await getMarket('So111/abc')
    expect(http).toHaveBeenCalledWith('/v1/market?mint=So111%2Fabc')
    expect(m.candles).toHaveLength(2)
  })
  it('propagates ApiError from the proxy', async () => {
    vi.mocked(http).mockImplementation(async () => {
      throw new ApiError(404, 'no pool')
    })
    let err: unknown
    try {
      await getMarket('m')
    } catch (e) {
      err = e
    }
    expect(err).toBeInstanceOf(ApiError)
    expect(err).toMatchObject({ status: 404, message: 'no pool' })
  })
})

describe('filterOutlierCandles', () => {
  const candle = (i: number, close: number, low = close * 0.998): Candle => [1_790_000_000 + i * 3600, close, close * 1.002, low, close, 1000]
  // 168 hourly candles around $348, with small noise.
  const calm = Array.from({ length: 168 }, (_, i) => candle(i, 348 + Math.sin(i / 7) * 2))

  it('removes a single bad print far below the market (the AAPLx $290 case)', () => {
    const withBad = calm.map((c, i) => (i === 100 ? candle(i, 290.24) : c))
    const r = filterOutlierCandles(withBad)
    expect(r.removed).toBe(1)
    expect(Math.min(...r.candles.map((c) => c[4]))).toBeGreaterThan(340)
  })
  it('keeps ordinary calm-market movement', () => {
    expect(filterOutlierCandles(calm).removed).toBe(0)
  })
  it('keeps a gradual trend and a real regime change', () => {
    const trend = Array.from({ length: 168 }, (_, i) => candle(i, 100 + i * 0.3))
    expect(filterOutlierCandles(trend).removed).toBe(0)
    const step = Array.from({ length: 168 }, (_, i) => candle(i, i < 84 ? 100 : 112))
    expect(filterOutlierCandles(step).removed).toBeLessThanOrEqual(2)
  })
  it('never removes moves under 2% even when the market is perfectly flat', () => {
    const flat = Array.from({ length: 60 }, (_, i) => candle(i, i === 30 ? 100 * 0.985 : 100, 100 * 0.985))
    expect(filterOutlierCandles(flat).removed).toBe(0)
  })
  it('removes a bad low wick even if the close is normal', () => {
    const wick = calm.map((c, i) => (i === 50 ? ([c[0], c[1], c[2], 250, c[4], c[5]] as Candle) : c))
    expect(filterOutlierCandles(wick).removed).toBe(1)
  })
  it('does nothing for a short series', () => {
    const short = [candle(0, 10), candle(1, 50), candle(2, 10)]
    expect(filterOutlierCandles(short)).toEqual({ candles: short, removed: 0 })
  })
  it('makes the touch count honest after the bad print is gone', () => {
    const withBad = calm.map((c, i) => (i === 100 ? candle(i, 290.24, 289) : c))
    const trigger = 340
    expect(triggerTouches(withBad, trigger).daysTouched).toBeGreaterThan(0)
    expect(triggerTouches(filterOutlierCandles(withBad).candles, trigger).daysTouched).toBe(0)
  })
  it('words the note', () => {
    expect(outlierNote(0)).toBeNull()
    expect(outlierNote(1)).toBe('1 outlier candle removed from the chart.')
    expect(outlierNote(3)).toBe('3 outlier candles removed from the chart.')
  })
})
