import AsyncStorage from '@react-native-async-storage/async-storage'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { http } from './api'
import { BASE_WATCH, getSeekerStatus, SEEKER_TTL_MS, SEEKER_WATCH, watchLimit } from './seeker'

vi.mock('./api', () => ({ http: vi.fn() }))

const KEY = 'anchorlimit.seeker.v1'
const NOW = 1_750_000_000_000
const A = 'AddrA1111111111111111111111111111111111111'
const B = 'AddrB1111111111111111111111111111111111111'

const reply = (isSeeker: boolean, checkedAt = NOW) => ({ isSeeker, mints: isSeeker ? ['M1'] : [], checkedAt })

beforeEach(async () => {
  vi.mocked(http).mockReset()
  await AsyncStorage.clear()
})

describe('watchLimit', () => {
  it('gives Seeker holders 8 and everyone else 5', () => {
    expect(BASE_WATCH).toBe(5)
    expect(SEEKER_WATCH).toBe(8)
    expect(watchLimit(true)).toBe(8)
    expect(watchLimit(false)).toBe(5)
  })
})

describe('getSeekerStatus', () => {
  it('calls the proxy with the encoded address and returns the answer', async () => {
    vi.mocked(http).mockResolvedValue(reply(true, NOW - 5))
    const s = await getSeekerStatus(A, NOW)
    expect(http).toHaveBeenCalledWith(`/v1/seeker?address=${A}`)
    expect(s).toEqual({ isSeeker: true, checkedAt: NOW - 5, fromCache: false })
  })

  it('serves the second call from the cache', async () => {
    vi.mocked(http).mockResolvedValue(reply(true))
    await getSeekerStatus(A, NOW)
    const s = await getSeekerStatus(A, NOW + 60_000)
    expect(http).toHaveBeenCalledTimes(1)
    expect(s).toEqual({ isSeeker: true, checkedAt: NOW, fromCache: true })
  })

  it('caches negative answers too', async () => {
    vi.mocked(http).mockResolvedValue(reply(false))
    await getSeekerStatus(A, NOW)
    const s = await getSeekerStatus(A, NOW + 1000)
    expect(http).toHaveBeenCalledTimes(1)
    expect(s).toMatchObject({ isSeeker: false, fromCache: true })
    expect(s.unknown).toBeUndefined()
  })

  it('refreshes after 10 minutes', async () => {
    vi.mocked(http).mockResolvedValueOnce(reply(true)).mockResolvedValueOnce(reply(false, NOW + SEEKER_TTL_MS))
    await getSeekerStatus(A, NOW)
    expect((await getSeekerStatus(A, NOW + SEEKER_TTL_MS - 1)).fromCache).toBe(true)
    const s = await getSeekerStatus(A, NOW + SEEKER_TTL_MS)
    expect(http).toHaveBeenCalledTimes(2)
    expect(s).toMatchObject({ isSeeker: false, fromCache: false })
  })

  it('caches per address', async () => {
    vi.mocked(http).mockResolvedValueOnce(reply(true)).mockResolvedValueOnce(reply(false))
    expect((await getSeekerStatus(A, NOW)).isSeeker).toBe(true)
    expect((await getSeekerStatus(B, NOW)).isSeeker).toBe(false)
    expect(http).toHaveBeenCalledTimes(2)
    expect(await getSeekerStatus(A, NOW + 1)).toMatchObject({ isSeeker: true, fromCache: true })
    expect(await getSeekerStatus(B, NOW + 1)).toMatchObject({ isSeeker: false, fromCache: true })
  })

  it('returns unknown without throwing or caching when the request fails', async () => {
    vi.mocked(http).mockRejectedValueOnce(new Error('boom')).mockResolvedValueOnce(reply(true))
    const failed = await getSeekerStatus(A, NOW)
    expect(failed).toEqual({ isSeeker: false, checkedAt: NOW, fromCache: false, unknown: true })
    expect(await AsyncStorage.getItem(KEY)).toBeNull()
    const retry = await getSeekerStatus(A, NOW + 1000)
    expect(retry).toMatchObject({ isSeeker: true, fromCache: false })
    expect(http).toHaveBeenCalledTimes(2)
  })

  it('keeps an earlier good answer when a later refresh fails, without extending it', async () => {
    vi.mocked(http).mockResolvedValueOnce(reply(true)).mockRejectedValueOnce(new Error('down'))
    await getSeekerStatus(A, NOW)
    const s = await getSeekerStatus(A, NOW + SEEKER_TTL_MS + 1)
    expect(s).toMatchObject({ isSeeker: false, unknown: true })
    const stored = JSON.parse((await AsyncStorage.getItem(KEY)) ?? '{}')
    expect(stored[A].cachedAt).toBe(NOW)
  })

  it('treats a malformed body as unknown and does not cache it', async () => {
    vi.mocked(http).mockResolvedValue({ isSeeker: 'yes' })
    expect(await getSeekerStatus(A, NOW)).toMatchObject({ isSeeker: false, unknown: true })
    vi.mocked(http).mockResolvedValue(null)
    expect(await getSeekerStatus(A, NOW)).toMatchObject({ isSeeker: false, unknown: true })
    expect(await AsyncStorage.getItem(KEY)).toBeNull()
  })

  it('falls back to now when the proxy omits checkedAt', async () => {
    vi.mocked(http).mockResolvedValue({ isSeeker: true, mints: [] })
    expect((await getSeekerStatus(A, NOW)).checkedAt).toBe(NOW)
  })

  it('returns unknown for an empty address without calling the proxy', async () => {
    expect(await getSeekerStatus('', NOW)).toMatchObject({ isSeeker: false, unknown: true })
    expect(http).not.toHaveBeenCalled()
  })

  it('ignores a corrupt cache and a cache entry from the future', async () => {
    vi.mocked(http).mockResolvedValue(reply(true))
    await AsyncStorage.setItem(KEY, '{not json')
    expect((await getSeekerStatus(A, NOW)).fromCache).toBe(false)
    await AsyncStorage.setItem(KEY, JSON.stringify({ [A]: { isSeeker: false, checkedAt: NOW, cachedAt: NOW + 5 * SEEKER_TTL_MS } }))
    expect(await getSeekerStatus(A, NOW)).toMatchObject({ isSeeker: true, fromCache: false })
  })

  it('prunes expired entries of other addresses on write', async () => {
    vi.mocked(http).mockResolvedValue(reply(true))
    await AsyncStorage.setItem(KEY, JSON.stringify({ [B]: { isSeeker: true, checkedAt: 1, cachedAt: 1 } }))
    await getSeekerStatus(A, NOW)
    expect(Object.keys(JSON.parse((await AsyncStorage.getItem(KEY)) ?? '{}'))).toEqual([A])
  })

  it('still answers when storage writes fail', async () => {
    vi.mocked(http).mockResolvedValue(reply(true))
    const spy = vi.spyOn(AsyncStorage, 'setItem').mockRejectedValueOnce(new Error('disk'))
    expect(await getSeekerStatus(A, NOW)).toMatchObject({ isSeeker: true, fromCache: false })
    spy.mockRestore()
  })
})
