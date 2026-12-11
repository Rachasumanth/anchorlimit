// Pure alert rules. No React Native imports, so they run under vitest.

export type AlertSettings = {
  /** mint -> spread-penalty threshold in percent. Present means the asset is watched. */
  watched: Record<string, number>
  /** Order size in USD used to price the executable buy. Alerts use the size the proxy keeps warm ($50) so they do not cost Jupiter budget. */
  sizeUsd: number
  /** Notify when one of the user's orders fills. */
  orderFills: boolean
}

export const DEFAULT_ALERTS: AlertSettings = { watched: {}, sizeUsd: 50, orderFills: true }

export const THRESHOLDS = [0.3, 0.5, 1]
/** Hard cap stored in settings. The app allows 5, or 8 for a verified Seeker (see lib/seeker.ts). */
export const MAX_WATCHED = 8
/** Do not repeat an alert for the same asset sooner than this. */
export const REPEAT_MS = 6 * 3_600_000

export function shouldAlertSpread(penaltyPct: number, thresholdPct: number, lastSentAt: number | undefined, now: number): boolean {
  if (!Number.isFinite(penaltyPct) || !Number.isFinite(thresholdPct)) return false
  if (penaltyPct < thresholdPct) return false
  return lastSentAt == null || now - lastSentAt >= REPEAT_MS
}

export type SeenOrder = { id: string; orderState: string; outputMint: string; outputAmount?: string }

/**
 * Returns orders that are filled and have not been announced yet. The first run (known === null)
 * only records the baseline, so old fills never trigger a notification.
 */
export function newFills(known: string[] | null, orders: SeenOrder[]): { fresh: SeenOrder[]; next: string[] } {
  const filled = orders.filter((o) => o.orderState === 'filled')
  const ids = filled.map((o) => o.id)
  if (known === null) return { fresh: [], next: ids.slice(0, 200) }
  const seen = new Set(known)
  const fresh = filled.filter((o) => !seen.has(o.id))
  return { fresh, next: [...known, ...fresh.map((o) => o.id)].slice(-200) }
}

export function sanitizeSettings(raw: unknown): AlertSettings {
  const r = (raw ?? {}) as Partial<AlertSettings>
  const watched: Record<string, number> = {}
  if (r.watched && typeof r.watched === 'object') {
    for (const [mint, t] of Object.entries(r.watched)) {
      if (typeof t === 'number' && t > 0 && t <= 50 && Object.keys(watched).length < MAX_WATCHED) watched[mint] = t
    }
  }
  const sizeUsd = typeof r.sizeUsd === 'number' && r.sizeUsd >= 1 && r.sizeUsd <= 100000 ? r.sizeUsd : DEFAULT_ALERTS.sizeUsd
  return { watched, sizeUsd, orderFills: r.orderFills !== false }
}

/** Offset (percent below the reference) a spread alert suggests: roughly the premium itself, kept inside the slider range. */
export function suggestOffsetPct(premiumPct: number): number {
  if (!Number.isFinite(premiumPct)) return 0.4
  const v = Math.round(Math.max(0.2, Math.min(5, premiumPct)) * 10) / 10
  return v
}
