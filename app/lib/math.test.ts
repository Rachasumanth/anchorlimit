import { describe, expect, it } from 'vitest'
import { anchorComparison, anchorSavings, checkOrder, offsetFromTrigger, parseDecimal, spreadPenalty, triggerPriceFromOffset, usdcBaseUnits } from './math'

describe('math', () => {
  it('computes what a fill at the trigger saves versus buying now', () => {
    const r = anchorSavings(100, 100.5, 100, 100.2)
    expect(r.extraTokens).toBeCloseTo(1 - 100 / 100.5, 6)
    expect(r.extraPct).toBeCloseTo(0.5, 6)
    expect(r.extraUsdAtRef).toBeCloseTo(r.extraTokens * 100.2, 6)
  })
  it('computes trigger from reference and offset', () => {
    expect(triggerPriceFromOffset(245.1, 0.4)).toBeCloseTo(244.1196, 4)
    expect(offsetFromTrigger(245.1, 244.1196)).toBeCloseTo(0.4, 4)
  })
  it('computes spread penalty', () => {
    const p = spreadPenalty(100, 100, 100.5)
    expect(p.penaltyPct).toBeCloseTo(0.5, 6)
    expect(p.penaltyUsd).toBeCloseTo(100 - (100 / 100.5) * 100, 6)
  })
  it('compares anchor with market', () => {
    const c = anchorComparison(100, 100, 99)
    expect(c.belowNowPct).toBeCloseTo(1, 6)
    expect(c.tokensAtTrigger).toBeGreaterThan(c.tokensNow)
  })
  it('blocks orders that would fill immediately', () => {
    const r = checkOrder({ usd: 50, offsetPct: 0.1, usdcBalance: 100, solBalance: 1, execPrice: 99.9, trigger: 100 })
    expect(r.errors.join()).toMatch(/fill immediately/)
  })
  it('enforces minimum, maximum and balance', () => {
    const base = { offsetPct: 1, usdcBalance: 20, solBalance: 1, execPrice: 100, trigger: 99 }
    expect(checkOrder({ ...base, usd: 5 }).errors.length).toBe(1)
    expect(checkOrder({ ...base, usd: 600, usdcBalance: 1000 }).errors.length).toBe(1)
    expect(checkOrder({ ...base, usd: 30 }).errors.join()).toMatch(/holds only/)
    expect(checkOrder({ ...base, usd: 15 }).errors).toEqual([])
  })
  it('parses decimals strictly', () => {
    expect(parseDecimal('12.5')).toBe(12.5)
    expect(parseDecimal('.5')).toBe(0.5)
    expect(parseDecimal('1e3')).toBeNaN()
    expect(parseDecimal('-3')).toBeNaN()
    expect(parseDecimal('')).toBeNaN()
  })
  it('converts USDC to base units without float drift', () => {
    expect(usdcBaseUnits(10.1)).toBe('10100000')
    expect(usdcBaseUnits(0.29)).toBe('290000')
    expect(usdcBaseUnits(33.3)).toBe('33300000')
  })
})
