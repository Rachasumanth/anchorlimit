import AsyncStorage from '@react-native-async-storage/async-storage'
import { http } from './api'

export const BASE_WATCH = 5
export const SEEKER_WATCH = 8
export const SEEKER_TTL_MS = 10 * 60_000
const KEY = 'anchorlimit.seeker.v1'

export type SeekerStatus = {
  isSeeker: boolean
  checkedAt: number
  fromCache: boolean
  /** True when the check failed. `isSeeker` is then false only because nothing is known, and nothing was cached. */
  unknown?: boolean
}

type Entry = { isSeeker: boolean; checkedAt: number; cachedAt: number }

/** How many tokens a wallet may watch for alerts. */
export const watchLimit = (isSeeker: boolean): number => (isSeeker ? SEEKER_WATCH : BASE_WATCH)

const fresh = (e: Entry | undefined, now: number): e is Entry => !!e && Number.isFinite(e.cachedAt) && e.cachedAt <= now && now - e.cachedAt < SEEKER_TTL_MS

async function readCache(): Promise<Record<string, Entry>> {
  try {
    const raw = await AsyncStorage.getItem(KEY)
    const parsed = raw ? JSON.parse(raw) : null
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {}
  } catch {
    return {}
  }
}

async function writeCache(all: Record<string, Entry>, address: string, entry: Entry, now: number) {
  const kept = Object.fromEntries(Object.entries(all).filter(([a, e]) => a !== address && fresh(e, now)))
  try {
    await AsyncStorage.setItem(KEY, JSON.stringify({ ...kept, [address]: entry }))
  } catch {
    // A cache write failure only costs an extra request later.
  }
}

/** Checks Seeker ownership through the proxy. Never throws; only successful answers are cached (10 minutes). */
export async function getSeekerStatus(address: string, now: number = Date.now()): Promise<SeekerStatus> {
  const unknown: SeekerStatus = { isSeeker: false, checkedAt: now, fromCache: false, unknown: true }
  if (!address) return unknown
  const cache = await readCache()
  const hit = cache[address]
  if (fresh(hit, now)) return { isSeeker: hit.isSeeker === true, checkedAt: hit.checkedAt, fromCache: true }
  try {
    const r = await http<{ isSeeker?: unknown; checkedAt?: unknown }>(`/v1/seeker?address=${encodeURIComponent(address)}`)
    if (typeof r?.isSeeker !== 'boolean') return unknown
    const checkedAt = typeof r.checkedAt === 'number' && Number.isFinite(r.checkedAt) ? r.checkedAt : now
    await writeCache(cache, address, { isSeeker: r.isSeeker, checkedAt, cachedAt: now }, now)
    return { isSeeker: r.isSeeker, checkedAt, fromCache: false }
  } catch {
    return unknown
  }
}
