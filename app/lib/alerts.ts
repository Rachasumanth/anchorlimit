// Local notifications: spread alerts and order-fill alerts. Everything runs on the device; no push server.
// Foreground: AlertsRunner polls every minute. Background: expo-background-task wakes the app (Android decides when, 15 min minimum).
import AsyncStorage from '@react-native-async-storage/async-storage'
import * as Notifications from 'expo-notifications'
import * as SecureStore from 'expo-secure-store'
import { Platform } from 'react-native'
import { assetByMint } from '@/constants/assets'
import { getQuote, getReferences, http } from './api'
import { DEFAULT_ALERTS, newFills, sanitizeSettings, shouldAlertSpread, type AlertSettings, type SeenOrder } from './alerts-logic'
import { spreadPenalty, fmtPct, fmtUsd } from './math'

const SETTINGS_KEY = 'anchorlimit.alerts.v1'
const SENT_KEY = 'anchorlimit.alerts.sent.v1'
const FILLED_KEY = 'anchorlimit.alerts.filled.v1'
const REFRESH_KEY = 'anchorlimit.jwt.refresh.v1'
const CHANNEL = 'anchorlimit-alerts'

export async function loadSettings(): Promise<AlertSettings> {
  try {
    const raw = await AsyncStorage.getItem(SETTINGS_KEY)
    return raw ? sanitizeSettings(JSON.parse(raw)) : DEFAULT_ALERTS
  } catch {
    return DEFAULT_ALERTS
  }
}
export const saveSettings = (s: AlertSettings) => AsyncStorage.setItem(SETTINGS_KEY, JSON.stringify(s))

/** The Jupiter refresh token lives in the device's encrypted store so background checks can list orders without the wallet. */
export async function saveRefreshToken(address: string, refreshToken: string | null | undefined) {
  try {
    if (refreshToken) await SecureStore.setItemAsync(REFRESH_KEY, JSON.stringify({ address, refreshToken }))
  } catch {}
}
export async function clearRefreshToken() {
  try {
    await SecureStore.deleteItemAsync(REFRESH_KEY)
    await AsyncStorage.removeItem(FILLED_KEY)
  } catch {}
}

export async function setupNotifications(): Promise<boolean> {
  if (Platform.OS === 'web') return false
  Notifications.setNotificationHandler({
    handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: false, shouldSetBadge: false }),
  })
  await Notifications.setNotificationChannelAsync(CHANNEL, { name: 'AnchorLimit alerts', importance: Notifications.AndroidImportance.DEFAULT })
  const cur = await Notifications.getPermissionsAsync()
  return cur.granted
}

export async function requestPermission(): Promise<boolean> {
  await setupNotifications()
  const r = await Notifications.requestPermissionsAsync()
  return r.granted
}

export async function sendLocal(title: string, body: string) {
  await Notifications.scheduleNotificationAsync({ content: { title, body }, trigger: Platform.OS === 'android' ? { channelId: CHANNEL } : null })
}

async function checkSpreads(s: AlertSettings, now: number): Promise<number> {
  const mints = Object.keys(s.watched)
  if (!mints.length) return 0
  const [refs, sent] = await Promise.all([getReferences(), AsyncStorage.getItem(SENT_KEY).then((r) => (r ? (JSON.parse(r) as Record<string, number>) : {}))])
  let fired = 0
  for (const mint of mints) {
    const asset = assetByMint(mint)
    const ref = refs[mint]?.usd
    if (!asset || !ref) continue
    let q
    try {
      q = await getQuote(mint, s.sizeUsd)
    } catch {
      continue
    }
    const p = spreadPenalty(s.sizeUsd, ref, q.pricePerToken)
    if (shouldAlertSpread(p.penaltyPct, s.watched[mint], sent[mint], now)) {
      await sendLocal(`${asset.symbol} spread ${fmtPct(p.penaltyPct)}`, `Buying ${fmtUsd(s.sizeUsd)} now costs about ${fmtUsd(p.penaltyUsd)} over the CoinGecko reference. Open AnchorLimit to anchor a limit order.`)
      sent[mint] = now
      fired++
    }
  }
  await AsyncStorage.setItem(SENT_KEY, JSON.stringify(sent))
  return fired
}

type Tokens = { accessToken: string; refreshToken?: string }
type RawOrder = SeenOrder & { outputAmount?: string }

async function checkFills(): Promise<number> {
  let stored: { address: string; refreshToken: string } | null = null
  try {
    const raw = await SecureStore.getItemAsync(REFRESH_KEY)
    stored = raw ? JSON.parse(raw) : null
  } catch {}
  if (!stored) return 0
  const t = await http<Tokens>('/v1/trigger/auth/refresh', { method: 'POST', body: JSON.stringify({ refreshToken: stored.refreshToken }) })
  if (t.refreshToken) await saveRefreshToken(stored.address, t.refreshToken)
  const r = await http<{ orders: RawOrder[] }>('/v1/trigger/orders/history?state=past&limit=50&offset=0', {}, t.accessToken)
  const knownRaw = await AsyncStorage.getItem(FILLED_KEY)
  const { fresh, next } = newFills(knownRaw ? JSON.parse(knownRaw) : null, r.orders ?? [])
  await AsyncStorage.setItem(FILLED_KEY, JSON.stringify(next))
  for (const o of fresh) {
    const a = assetByMint(o.outputMint)
    const got = a && o.outputAmount ? `${(Number(o.outputAmount) / 10 ** a.decimals).toPrecision(5)} ${a.symbol}` : 'your tokens'
    await sendLocal(`${a?.symbol ?? 'Order'} order filled`, `Your anchored limit order filled and ${got} arrived in your wallet.`)
  }
  return fresh.length
}

/** One pass of all enabled checks. Never throws: a failed check must not break the background task. */
export async function runChecks(now = Date.now()): Promise<{ spreads: number; fills: number }> {
  const out = { spreads: 0, fills: 0 }
  if (Platform.OS === 'web') return out
  try {
    if (!(await setupNotifications())) return out
    const s = await loadSettings()
    try {
      out.spreads = await checkSpreads(s, now)
    } catch {}
    if (s.orderFills) {
      try {
        out.fills = await checkFills()
      } catch {}
    }
  } catch {}
  return out
}
