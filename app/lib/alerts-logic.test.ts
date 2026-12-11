import { describe, expect, it } from 'vitest'
import { DEFAULT_ALERTS, MAX_WATCHED, newFills, REPEAT_MS, sanitizeSettings, shouldAlertSpread, suggestOffsetPct } from './alerts-logic'

describe('shouldAlertSpread', () => {
  it('fires at or above the threshold', () => {
    expect(shouldAlertSpread(0.5, 0.5, undefined, 1000)).toBe(true)
    expect(shouldAlertSpread(0.49, 0.5, undefined, 1000)).toBe(false)
  })
  it('does not repeat inside the cool-down', () => {
    expect(shouldAlertSpread(1, 0.5, 1000, 1000 + REPEAT_MS - 1)).toBe(false)
    expect(shouldAlertSpread(1, 0.5, 1000, 1000 + REPEAT_MS)).toBe(true)
  })
  it('ignores non-finite input', () => {
    expect(shouldAlertSpread(NaN, 0.5, undefined, 0)).toBe(false)
  })
})

describe('newFills', () => {
  const o = (id: string, orderState: string) => ({ id, orderState, outputMint: 'm' })
  it('records a baseline without notifying on the first run', () => {
    const r = newFills(null, [o('a', 'filled'), o('b', 'open')])
    expect(r.fresh).toEqual([])
    expect(r.next).toEqual(['a'])
  })
  it('reports only fills it has not seen', () => {
    const r = newFills(['a'], [o('a', 'filled'), o('b', 'filled'), o('c', 'cancelled')])
    expect(r.fresh.map((x) => x.id)).toEqual(['b'])
    expect(r.next).toEqual(['a', 'b'])
  })
})

describe('sanitizeSettings', () => {
  it('falls back to defaults on garbage', () => {
    expect(sanitizeSettings(null)).toEqual(DEFAULT_ALERTS)
    expect(sanitizeSettings({ sizeUsd: -5, watched: { x: 'no' } })).toEqual(DEFAULT_ALERTS)
  })
  it('caps the watch list', () => {
    const watched = Object.fromEntries(Array.from({ length: 9 }, (_, i) => [`m${i}`, 0.5]))
    expect(Object.keys(sanitizeSettings({ watched }).watched)).toHaveLength(MAX_WATCHED)
  })
})

describe('suggestOffsetPct', () => {
  it('follows the premium, clamped to the slider range with one decimal', () => {
    expect(suggestOffsetPct(1.93)).toBe(1.9)
    expect(suggestOffsetPct(0.04)).toBe(0.2)
    expect(suggestOffsetPct(12)).toBe(5)
    expect(suggestOffsetPct(NaN)).toBe(0.4)
  })
})
