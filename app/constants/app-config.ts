// Only the proxy URL ships in the app. API keys live in the proxy as secrets.
export const PROXY_URL = (process.env.EXPO_PUBLIC_PROXY_URL ?? 'https://anchorlimit-proxy.anchorlimit-sathish.workers.dev').replace(/\/$/, '')

export const APP_IDENTITY = { name: 'AnchorLimit', uri: 'https://anchorlimit.app' }
