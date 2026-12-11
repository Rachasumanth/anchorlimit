// Only the proxy URL ships in the app. API keys live in the proxy as secrets.
export const PROXY_URL = (process.env.EXPO_PUBLIC_PROXY_URL ?? 'https://anchorlimit-api.100-49-174-38.sslip.io').replace(/\/$/, '')

export const APP_IDENTITY = { name: 'AnchorLimit', uri: 'https://github.com/Rachasumanth/anchorlimit' }
