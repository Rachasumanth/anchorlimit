export const MIN_ORDER_USD = 11 // Trigger V2 minimum is $10; keep a margin for price drift.
export const MIN_OFFSET_PCT = 0.1
export const MAX_OFFSET_PCT = 20
export const MAX_ORDER_USD = 500 // Guard rail for the first release; real funds.

export function triggerPriceFromOffset(reference: number, offsetPct: number): number {
  return reference * (1 - offsetPct / 100)
}

export function offsetFromTrigger(reference: number, trigger: number): number {
  return (1 - trigger / reference) * 100
}

/** Cost of buying `usd` now at `execPrice` compared with paying the reference price for the same tokens. */
export function spreadPenalty(usd: number, reference: number, execPrice: number) {
  const tokens = usd / execPrice
  const fairCost = tokens * reference
  return { tokens, penaltyUsd: usd - fairCost, penaltyPct: (execPrice / reference - 1) * 100 }
}

/** How a fill at the trigger price compares with buying now. */
export function anchorComparison(usd: number, execPrice: number, trigger: number) {
  return {
    tokensNow: usd / execPrice,
    tokensAtTrigger: usd / trigger,
    belowNowPct: (1 - trigger / execPrice) * 100,
  }
}

/** What a fill at the trigger saves versus buying now: extra tokens, valued at the CoinGecko reference. */
export function anchorSavings(usd: number, execPrice: number, trigger: number, reference: number) {
  const extraTokens = usd / trigger - usd / execPrice
  return { extraTokens, extraUsdAtRef: extraTokens * reference, extraPct: (execPrice / trigger - 1) * 100 }
}

export type OrderCheckInput = {
  usd: number
  offsetPct: number
  usdcBalance: number | null
  solBalance: number | null
  execPrice: number | null
  trigger: number | null
}

export type OrderCheck = { errors: string[]; warnings: string[] }

export function checkOrder(i: OrderCheckInput): OrderCheck {
  const errors: string[] = []
  const warnings: string[] = []
  if (!Number.isFinite(i.usd) || i.usd < MIN_ORDER_USD) errors.push(`Minimum order is $${MIN_ORDER_USD}.`)
  else if (i.usd > MAX_ORDER_USD) errors.push(`Maximum order in this release is $${MAX_ORDER_USD}.`)
  if (!Number.isFinite(i.offsetPct) || i.offsetPct < MIN_OFFSET_PCT || i.offsetPct > MAX_OFFSET_PCT)
    errors.push(`Anchor offset must be between ${MIN_OFFSET_PCT}% and ${MAX_OFFSET_PCT}%.`)
  if (i.usdcBalance != null && i.usd > i.usdcBalance) errors.push(`Wallet holds only ${i.usdcBalance.toFixed(2)} USDC.`)
  if (i.solBalance != null && i.solBalance < 0.005) warnings.push('Wallet has under 0.005 SOL; the deposit may fail for network fees.')
  if (i.execPrice != null && i.trigger != null && i.trigger >= i.execPrice)
    errors.push('Trigger is at or above the live buy price, so it would fill immediately. Lower the trigger.')
  return { errors, warnings }
}

export function fmtUsd(v: number): string {
  if (!Number.isFinite(v)) return '-'
  const abs = Math.abs(v)
  if (abs >= 1) return `$${v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
  if (abs === 0) return '$0.00'
  return `$${v.toPrecision(4)}`
}

export function fmtPct(v: number, digits = 2): string {
  if (!Number.isFinite(v)) return '-'
  return `${v >= 0 ? '+' : ''}${v.toFixed(digits)}%`
}

export function fmtTokens(v: number): string {
  if (!Number.isFinite(v)) return '-'
  if (v >= 1000) return v.toLocaleString('en-US', { maximumFractionDigits: 0 })
  if (v >= 1) return v.toFixed(4)
  return v.toPrecision(4)
}

/** Parse a user-typed decimal. Returns NaN for anything that is not a plain positive number. */
export function parseDecimal(s: string): number {
  return /^\d*\.?\d+$/.test(s.trim()) ? Number(s) : NaN
}

/** USDC amount in base units (6 decimals) as a string, rounded down. */
export function usdcBaseUnits(usd: number): string {
  return String(Math.floor(usd * 1e6 + 1e-6))
}
