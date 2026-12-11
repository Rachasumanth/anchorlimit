// Only the proxy URL ships in the app. API keys live in the proxy as secrets.
export const PROXY_URL = (process.env.EXPO_PUBLIC_PROXY_URL || 'https://anchorlimit-api.100-49-174-38.sslip.io').replace(/\/$/, '')

// Shown by the wallet in its connect and sign sheets. The icon is an absolute URL so wallets that do not resolve
// relative paths still find it; both become reachable when the repository is public.
export const APP_IDENTITY = {
  name: 'AnchorLimit',
  uri: 'https://github.com/Rachasumanth/anchorlimit',
  icon: 'https://raw.githubusercontent.com/Rachasumanth/anchorlimit/master/app/assets/images/icon.png',
}
