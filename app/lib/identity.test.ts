import { describe, expect, it } from 'vitest'
import { APP_IDENTITY } from '@/constants/app-config'

// Mirrors the checks in walletlib's MobileWalletAdapterServer.handleAuthorize (solana-mobile/mobile-wallet-adapter):
//   identity.uri  must be absolute and hierarchical
//   identity.icon must satisfy Uri.isRelative()  (no scheme, no authority)
//   identity.name must be non-empty
const hasScheme = (s: string) => /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(s)

describe('wallet identity passes walletlib validation', () => {
  it('uri is an absolute https URL with a host', () => {
    const u = new URL(APP_IDENTITY.uri)
    expect(u.protocol).toBe('https:')
    expect(u.hostname.length).toBeGreaterThan(3)
  })
  it('icon is a relative path: no scheme, not protocol-relative, not a data URI', () => {
    expect(hasScheme(APP_IDENTITY.icon)).toBe(false)
    expect(APP_IDENTITY.icon.startsWith('//')).toBe(false)
    expect(APP_IDENTITY.icon.startsWith('data:')).toBe(false)
    expect(APP_IDENTITY.icon.length).toBeGreaterThan(0)
  })
  it('the icon resolves to a file on the identity site', () => {
    expect(new URL(APP_IDENTITY.icon, APP_IDENTITY.uri).href).toBe(`${APP_IDENTITY.uri}/icon.png`)
  })
  it('name is non-empty', () => {
    expect(APP_IDENTITY.name.trim().length).toBeGreaterThan(0)
  })
})
