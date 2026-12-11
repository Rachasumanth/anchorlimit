// Only the proxy URL ships in the app. API keys live in the proxy as secrets.
export const PROXY_URL = (process.env.EXPO_PUBLIC_PROXY_URL || 'https://anchorlimit-api.100-49-174-38.sslip.io').replace(/\/$/, '')

// The app identity wallets show in their connect and sign sheets.
//
// Mobile Wallet Adapter wallets built on Solana Mobile's walletlib (the Fake Wallet, and very likely the Seeker's Seed Vault
// Wallet) validate `authorize` with these rules and reject anything else with JSON-RPC error -32602:
//   - uri must be an absolute, hierarchical URI (here https)
//   - icon, when present, must be RELATIVE to uri (an absolute URL or a data: URI is rejected)
//   - name, when present, must be non-empty
// The site below serves /icon.png, so the relative icon resolves to https://anchorlimit.100-49-174-38.sslip.io/icon.png.
// lib/identity.test.ts pins these rules so a change here cannot silently break connecting.
export const APP_IDENTITY = {
  name: 'AnchorLimit',
  uri: 'https://anchorlimit.100-49-174-38.sslip.io',
  icon: 'icon.png',
}
