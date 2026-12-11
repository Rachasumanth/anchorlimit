// Parses the links AnchorLimit puts in notifications: anchorlimit://asset/<mint>?usd=50&offset=1.2 and anchorlimit://orders.
// Pure, so it is tested without React Native. Anything that does not match is rejected: a link can only open one of our
// own screens with values clamped to what the order screen already allows, and it never places or signs anything.
import { ASSETS } from '@/constants/assets'
import { MAX_OFFSET_PCT, MIN_OFFSET_PCT, MIN_ORDER_USD } from './math'

export type Route =
  | { path: '/asset/[mint]'; params: { mint: string; usd?: string; offset?: string } }
  | { path: '/orders'; params: Record<string, never> }

const SCHEME = 'anchorlimit://'

function num(v: string | null, lo: number, hi: number): number | null {
  if (v == null || !/^\d+(\.\d+)?$/.test(v)) return null
  const n = Number(v)
  return Number.isFinite(n) && n >= lo && n <= hi ? n : null
}

export function parseLink(url: unknown): Route | null {
  if (typeof url !== 'string' || !url.startsWith(SCHEME) || url.length > 300) return null
  const rest = url.slice(SCHEME.length)
  const [pathPart, query = ''] = rest.split('?')
  const segs = pathPart.split('/').filter(Boolean)
  if (segs.length === 1 && segs[0] === 'orders') return { path: '/orders', params: {} }
  if (segs.length === 2 && segs[0] === 'asset') {
    const mint = segs[1]
    if (!ASSETS.some((a) => a.mint === mint)) return null
    const q = new URLSearchParams(query)
    const usd = num(q.get('usd'), 1, 100000)
    const offset = num(q.get('offset'), MIN_OFFSET_PCT, MAX_OFFSET_PCT)
    const params: { mint: string; usd?: string; offset?: string } = { mint }
    if (usd != null) params.usd = String(Math.max(usd, MIN_ORDER_USD))
    if (offset != null) params.offset = String(offset)
    return { path: '/asset/[mint]', params }
  }
  return null
}
