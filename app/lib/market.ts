import { ApiError, http } from './api'
import { fmtUsd } from './math'

/** [tsSeconds, open, high, low, close, volumeUsd], one row per hour. */
export type Candle = [number, number, number, number, number, number]

export type Pool = {
  address: string
  name: string
  dex: string
  liquidityUsd: number
  volume24hUsd: number
  priceUsd: number
}

export type MarketData = { source: string; pool: Pool; candles: Candle[]; fetchedAt: number }

export type DayBucket = { dayStart: number; low: number | null; high: number | null; close: number | null; hours: number }
export type Touches = { daysTouched: number; daysCovered: number; hoursTouched: number }
export type PriceRange = { min: number; max: number; triggerY: number | null }

const DAY = 86_400
export const WINDOW_DAYS = 7

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)

function validCandle(row: unknown): row is Candle {
  return Array.isArray(row) && row.length >= 5 && [0, 1, 2, 3, 4].every((i) => isNum(row[i]))
}

/** Validates the proxy response and returns candles sorted oldest first. Throws ApiError(502) on a malformed body. */
export function parseMarket(raw: unknown): MarketData {
  const body = raw as { source?: unknown; pool?: Partial<Pool> | null; candles?: unknown; fetchedAt?: unknown } | null
  if (!body || typeof body !== 'object' || !Array.isArray(body.candles) || !body.pool || typeof body.pool !== 'object') {
    throw new ApiError(502, 'market data unavailable')
  }
  const p = body.pool
  const candles = body.candles
    .filter(validCandle)
    .map((r): Candle => [r[0], r[1], r[2], r[3], r[4], isNum(r[5]) ? r[5] : 0])
    .sort((a, b) => a[0] - b[0])
  return {
    source: typeof body.source === 'string' ? body.source : 'CoinGecko',
    pool: {
      address: String(p.address ?? ''),
      name: String(p.name ?? ''),
      dex: String(p.dex ?? ''),
      liquidityUsd: isNum(p.liquidityUsd) ? p.liquidityUsd : 0,
      volume24hUsd: isNum(p.volume24hUsd) ? p.volume24hUsd : 0,
      priceUsd: isNum(p.priceUsd) ? p.priceUsd : 0,
    },
    candles,
    fetchedAt: isNum(body.fetchedAt) ? body.fetchedAt : Date.now(),
  }
}

export async function getMarket(mint: string): Promise<MarketData> {
  return parseMarket(await http<unknown>(`/v1/market?mint=${encodeURIComponent(mint)}`))
}

/** The last 7 UTC days ending with the day that contains `nowSec`. Days without candles hold nulls. */
export function dailyBuckets(candles: Candle[], nowSec: number): DayBucket[] {
  const first = Math.floor(nowSec / DAY) * DAY - (WINDOW_DAYS - 1) * DAY
  const buckets: DayBucket[] = Array.from({ length: WINDOW_DAYS }, (_, i) => ({ dayStart: first + i * DAY, low: null, high: null, close: null, hours: 0 }))
  const closeTs: number[] = buckets.map(() => -Infinity)
  for (const k of candles) {
    const [ts, , high, low, close] = k
    if (![ts, high, low, close].every(isNum)) continue
    const i = Math.floor((ts - first) / DAY)
    if (i < 0 || i >= WINDOW_DAYS) continue
    const b = buckets[i]
    b.low = b.low === null ? low : Math.min(b.low, low)
    b.high = b.high === null ? high : Math.max(b.high, high)
    if (ts >= closeTs[i]) {
      closeTs[i] = ts
      b.close = close
    }
    b.hours++
  }
  return buckets
}

/**
 * How often the hourly low reached the trigger (a buy-below-trigger order) within the last 7 UTC days.
 * `nowSec` defaults to the newest candle, so the window always ends where the data ends.
 */
export function triggerTouches(candles: Candle[], trigger: number, nowSec?: number): Touches {
  const end = nowSec ?? candles.reduce((m, k) => (isNum(k[0]) ? Math.max(m, k[0]) : m), -Infinity)
  if (!isNum(end)) return { daysTouched: 0, daysCovered: 0, hoursTouched: 0 }
  const buckets = dailyBuckets(candles, end)
  const hit = isNum(trigger)
  const from = buckets[0].dayStart
  const until = from + WINDOW_DAYS * DAY
  const hoursTouched = hit ? candles.filter(([ts, , , low]) => ts >= from && ts < until && isNum(low) && low <= trigger).length : 0
  return {
    daysTouched: hit ? buckets.filter((b) => b.low !== null && b.low <= trigger).length : 0,
    daysCovered: buckets.filter((b) => b.hours > 0).length,
    hoursTouched,
  }
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

/** Plain description of past price action. It never states or implies a fill probability. */
export function describeTouches(t: Touches): string {
  if (t.daysCovered === 0) return 'No recent price data to compare with this trigger.'
  const span = t.daysCovered >= WINDOW_DAYS ? `the last ${WINDOW_DAYS} days` : `the last ${plural(t.daysCovered, 'day')} with data`
  if (t.daysTouched === 0) return `Price did not trade at or below this trigger on any of ${span}.`
  return `Price traded at or below this trigger on ${t.daysTouched} of ${span}.`
}

/**
 * Down-samples hourly closes to at most `width` points. The first and last close are kept; each interior
 * bucket contributes its lowest and highest close in time order, so the overall extremes survive.
 */
export function sparkPoints(candles: Candle[], width: number): number[] {
  const closes = candles.map((k) => k[4]).filter(isNum)
  const max = Math.floor(width)
  if (!(max > 0)) return []
  if (closes.length <= max) return closes
  if (max === 1) return [closes[closes.length - 1]]
  const interior = closes.slice(1, -1)
  const buckets = Math.floor((max - 2) / 2)
  const out = [closes[0]]
  const size = interior.length / Math.max(buckets, 1)
  for (let b = 0; b < buckets; b++) {
    const part = interior.slice(Math.round(b * size), Math.round((b + 1) * size))
    if (part.length === 0) continue
    let lo = 0
    let hi = 0
    part.forEach((v, i) => {
      if (v < part[lo]) lo = i
      if (v > part[hi]) hi = i
    })
    if (lo === hi) out.push(part[lo])
    else out.push(...(lo < hi ? [part[lo], part[hi]] : [part[hi], part[lo]]))
  }
  out.push(closes[closes.length - 1])
  return out
}

/**
 * Visible price range for the chart. The range always includes the trigger, and `triggerY` is its
 * position on a 0 (bottom) to 1 (top) scale. `triggerY` is null when the trigger is not a positive number.
 */
export function rangeWithTrigger(points: number[], trigger: number | null | undefined): PriceRange {
  const t = trigger != null && isNum(trigger) && trigger > 0 ? trigger : null
  const values = points.filter(isNum)
  if (t !== null) values.push(t)
  if (values.length === 0) return { min: 0, max: 1, triggerY: null }
  let min = Math.min(...values)
  let max = Math.max(...values)
  if (min === max) {
    const pad = Math.abs(min) * 0.01 || 1
    min -= pad
    max += pad
  }
  const triggerY = t === null ? null : Math.min(1, Math.max(0, (t - min) / (max - min)))
  return { min, max, triggerY }
}

const UNITS: [number, string][] = [
  [1e9, 'B'],
  [1e6, 'M'],
  [1e3, 'k'],
  [1, ''],
]

/** '$1.2M', '$84k', '$420'. */
export function liquidityLabel(usd: number): string {
  if (!isNum(usd) || usd < 0) return '-'
  const i = UNITS.findIndex(([size]) => usd >= size)
  if (i < 0) return '$0'
  const [size, suffix] = UNITS[i]
  const scaled = usd / size
  const rounded = Number(scaled.toFixed(scaled < 10 && size > 1 ? 1 : 0))
  if (rounded >= 1000 && i > 0) return `$1${UNITS[i - 1][1]}`
  return `$${rounded}${suffix}`
}

/** USD price with 4 significant digits below $1, so BONK-scale prices stay readable and never use exponents. */
export function fmtPrice(v: number): string {
  if (!isNum(v) || Math.abs(v) >= 1 || v === 0) return fmtUsd(v)
  const decimals = Math.min(20, 3 - Math.floor(Math.log10(Math.abs(v))))
  return `$${v.toFixed(decimals)}`
}

/** Time span caption for the chart's x axis. */
export function spanCaption(hours: number): string {
  return hours >= 160 ? '7 days, hourly' : `Last ${hours}h, hourly`
}

/** One-sentence description of the chart for screen readers. */
export function chartSummary(candles: Candle[], trigger: number | null | undefined, symbol: string): string {
  const closes = sparkPoints(candles, candles.length)
  if (closes.length === 0) return `${symbol} price chart. No chart data.`
  const lo = Math.min(...closes)
  const hi = Math.max(...closes)
  const last = closes[closes.length - 1]
  let text = `${symbol} price chart, ${spanCaption(closes.length).toLowerCase()}. Closes ranged from ${fmtPrice(lo)} to ${fmtPrice(hi)}, latest ${fmtPrice(last)}.`
  if (trigger != null && isNum(trigger) && trigger > 0) {
    const where = trigger < lo ? 'below the lowest close' : trigger > hi ? 'above the highest close' : 'inside the range'
    text += ` Trigger ${fmtPrice(trigger)} is ${where}.`
  }
  return text
}

// ---- outlier candles -------------------------------------------------------------------------------------------------
// A single bad print (for example one hourly close 17% below a week of trading around it) would set the chart floor and
// make "price traded at or below this trigger" true for a trigger that was never really reached. Candles are dropped when
// their close is far from the rolling median, using a robust spread (MAD) so one bad print cannot hide itself.

const OUTLIER_WINDOW = 12 // hours on each side, so a 25-hour centered window
const OUTLIER_MADS = 4
const OUTLIER_MIN_CLOSE_PCT = 0.02 // never drop a candle whose close is within 2% of the median, however calm the market
const OUTLIER_MIN_LOW_PCT = 0.05 // a wick must be 5% under the median (and 6 MADs) before it counts as a bad print
const MIN_FOR_FILTER = 8

function median(a: number[]): number {
  const s = [...a].sort((x, y) => x - y)
  const m = s.length >> 1
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2
}

export type CleanedCandles = { candles: Candle[]; removed: number }

export function filterOutlierCandles(candles: Candle[]): CleanedCandles {
  if (candles.length < MIN_FOR_FILTER) return { candles, removed: 0 }
  const keep: Candle[] = []
  let removed = 0
  for (let i = 0; i < candles.length; i++) {
    const lo = Math.max(0, i - OUTLIER_WINDOW)
    const hi = Math.min(candles.length, i + OUTLIER_WINDOW + 1)
    const closes = candles.slice(lo, hi).map((c) => c[4])
    const med = median(closes)
    const mad = 1.4826 * median(closes.map((v) => Math.abs(v - med)))
    const c = candles[i]
    const closeBad = Math.abs(c[4] - med) > Math.max(OUTLIER_MADS * mad, OUTLIER_MIN_CLOSE_PCT * med)
    const lowBad = med - c[3] > Math.max(6 * mad, OUTLIER_MIN_LOW_PCT * med)
    if (med > 0 && (closeBad || lowBad)) removed++
    else keep.push(c)
  }
  return { candles: keep, removed }
}

export const outlierNote = (removed: number): string | null =>
  removed <= 0 ? null : `${removed} outlier candle${removed === 1 ? '' : 's'} removed from the chart.`
