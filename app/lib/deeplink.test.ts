import { describe, expect, it } from 'vitest'
import { ASSETS } from '@/constants/assets'
import { parseLink } from './deeplink'

const mint = ASSETS[2].mint

describe('parseLink', () => {
  it('opens an asset with the order prefilled', () => {
    expect(parseLink(`anchorlimit://asset/${mint}?usd=50&offset=1.2`)).toEqual({ path: '/asset/[mint]', params: { mint, usd: '50', offset: '1.2' } })
  })
  it('opens an asset without parameters', () => {
    expect(parseLink(`anchorlimit://asset/${mint}`)).toEqual({ path: '/asset/[mint]', params: { mint } })
  })
  it('raises a too-small amount to the app minimum and drops out-of-range or malformed values', () => {
    const r = parseLink(`anchorlimit://asset/${mint}?usd=3&offset=99`)
    expect(r).toEqual({ path: '/asset/[mint]', params: { mint, usd: '11' } })
    expect(parseLink(`anchorlimit://asset/${mint}?usd=abc&offset=-1`)).toEqual({ path: '/asset/[mint]', params: { mint } })
  })
  it('opens the orders screen', () => {
    expect(parseLink('anchorlimit://orders')).toEqual({ path: '/orders', params: {} })
  })
  it('rejects unknown mints, other schemes, other paths and non-strings', () => {
    expect(parseLink('anchorlimit://asset/So11111111111111111111111111111111111111112')).toBeNull()
    expect(parseLink(`https://evil.example/asset/${mint}`)).toBeNull()
    expect(parseLink('anchorlimit://settings')).toBeNull()
    expect(parseLink('anchorlimit://asset')).toBeNull()
    expect(parseLink(`anchorlimit://asset/${mint}/extra`)).toBeNull()
    expect(parseLink(undefined)).toBeNull()
    expect(parseLink({ url: 'x' })).toBeNull()
    expect(parseLink(`anchorlimit://asset/${mint}?usd=${'9'.repeat(400)}`)).toBeNull()
  })
})
