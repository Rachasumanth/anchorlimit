// Local notifications: spread alerts and order-fill alerts. Everything runs on the device; no push server.
// Foreground: AlertsRunner polls. Background: expo-background-task wakes the app (Android decides when, 15 min minimum).
// Spread alerts carry a deep link (anchorlimit://asset/<mint>?usd=&offset=) and an "Anchor" action, so a tap lands on
// the order screen with the order prefilled. Nothing is ever placed or signed from a notification.
import AsyncStorage from '@react-native-async-storage/async-storage'
import * as Notifications from 'expo-notifications'
import { Platform } from 'react-native'
import { assetByMint } from '@/constants/assets'
import { getQuote, getReferences, http } from './api'
import { DEFAULT_ALERTS, newFills, sanitizeSettings, shouldAlertSpread, suggestOffsetPct, type AlertSettings, type SeenOrder } from './alerts-logic'
import { spreadPenalty, fmtPct, fmtUsd } from './math'
import { clearRefreshToken as clearStoredRefresh, loadRefreshToken, saveRefreshToken } from './session-store'

const SETTINGS_KEY = 'anchorlimit.alerts.settings.v2'
const SENT_KEY = 'anchorlimit.alerts.sent.v1'
const FILLED_KEY = 'anchorlimit.alerts.filled.v1'
const LAST_FILL_CHECK_KEY = 'anchorlimit.alerts.lastFillCheck.v1'
const CHANNEL = 'anchorlimit-alerts'
export const SPREAD_CATEGORY = 'spread-alert'
export const ANCHOR_ACTION = 'anchor'
/** Fill checks refresh the Jupiter session and list orders, so they are the expensive call. They run at most this often. */
export const FILL_CHECK_EVERY_MS = 7 * 60_000

export async function loadSettings(): Promise<AlertSettings> {
  try {
    const raw = await AsyncStorage.getItem(SETTINGS_KEY)
    return raw ? sanitizeSettings(JSON.parse(raw)) : DEFAULT_ALERTS
  } catch {
    return DEFAULT_ALERTS
  }
}
export const saveSettings = (s: AlertSettings) => AsyncStorage.setItem(SETTINGS_KEY, JSON.stringify(s))

export { saveRefreshToken }
export async function clearRefreshToken() {
  await clearStoredRefresh()
  await AsyncStorage.multiRemove([FILLED_KEY, LAST_FILL_CHECK_KEY]).catch(() => {})
}

export async function setupNotifications(): Promise<boolean> {
  if (Platform.OS === 'web') return false
  Notifications.setNotificationHandler({
    handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: false, shouldSetBadge: false }),
  })
  await Notifications.setNotificationChannelAsync(CHANNEL, { name: 'AnchorLimit alerts', importance: Notifications.AndroidImportance.DEFAULT })
  await Notifications.setNotificationCategoryAsync(SPREAD_CATEGORY, [{ identifier: ANCHOR_ACTION, buttonTitle: 'Anchor an order', options: { opensAppToForeground: true } }]).catch(() => {})
  const cur = await Notifications.getPermissionsAsync()
  return cur.granted
}

export async function requestPermission(): Promise<boolean> {
  await setupNotifications()
  const r = await Notifications.requestPermissionsAsync()
  return r.granted
}

export type AlertData = { url: string }

export async function sendLocal(title: string, body: string, data?: AlertData, category?: string) {
  await Notifications.scheduleNotificationAsync({
    content: { title, body, data: data ?? {}, ...(category ? { categoryIdentifier: category } : {}) },
    trigger: Platform.OS === 'android' ? { channelId: CHANNEL } : null,
  })
}

/** The deep link a spread alert opens. The order screen reads `usd` and `offset` and only prefills; it never signs. */
export const assetLink = (mint: string, usd: number, offsetPct: number) => `anchorlimit://asset/${mint}?usd=${usd}&offset=${offsetPct}`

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
      const offset = suggestOffsetPct(p.penaltyPct)
      await sendLocal(
        `${asset.symbol} instant-buy premium ${fmtPct(p.penaltyPct)}`,
        `Buying ${fmtUsd(s.sizeUsd)} now costs about ${fmtUsd(p.penaltyUsd)} over the CoinGecko reference. Tap to anchor a limit order ${offset}% below it. Price data by CoinGecko.`,
        { url: assetLink(mint, s.sizeUsd, offset) },
        SPREAD_CATEGORY,
      )
      sent[mint] = now
      fired++
    }
  }
  await AsyncStorage.setItem(SENT_KEY, JSON.stringify(sent))
  return fired
}

type Tokens = { accessToken: string; refreshToken?: string }
type RawOrder = SeenOrder & { outputAmount?: string }

async function checkFills(now: number, force: boolean): Promise<number> {
  const stored = await loadRefreshToken()
  if (!stored) return 0
  if (!force) {
    const last = Number(await AsyncStorage.getItem(LAST_FILL_CHECK_KEY)) || 0
    if (now - last < FILL_CHECK_EVERY_MS) return 0
  }
  await AsyncStorage.setItem(LAST_FILL_CHECK_KEY, String(now))
  const t = await http<Tokens>('/v1/trigger/auth/refresh', { method: 'POST', body: JSON.stringify({ refreshToken: stored.refreshToken }) })
  if (t.refreshToken) await saveRefreshToken(stored.address, t.refreshToken)
  const r = await http<{ orders: RawOrder[] }>('/v1/trigger/orders/history?state=past&limit=50&offset=0', {}, t.accessToken)
  const knownRaw = await AsyncStorage.getItem(FILLED_KEY)
  const { fresh, next } = newFills(knownRaw ? JSON.parse(knownRaw) : null, r.orders ?? [])
  await AsyncStorage.setItem(FILLED_KEY, JSON.stringify(next))
  for (const o of fresh) {
    const a = assetByMint(o.outputMint)
    const got = a && o.outputAmount ? `${(Number(o.outputAmount) / 10 ** a.decimals).toPrecision(5)} ${a.symbol}` : 'your tokens'
    await sendLocal(`${a?.symbol ?? 'Order'} order filled`, `Your anchored limit order filled and ${got} arrived in your wallet.`, { url: 'anchorlimit://orders' })
  }
  return fresh.length
}

/** One pass of all enabled checks. Never throws: a failed check must not break the background task. */
export async function runChecks(now = Date.now(), opts: { forceFills?: boolean } = {}): Promise<{ spreads: number; fills: number }> {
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
        out.fills = await checkFills(now, !!opts.forceFills)
      } catch {}
    }
  } catch {}
  return out
}
