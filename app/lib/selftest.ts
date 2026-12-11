// On-device diagnostics: checks the pieces that cannot be tested off a phone. Results are shown in a dialog so a
// tester can report exactly what failed. Nothing here signs or spends anything.
import * as SecureStore from 'expo-secure-store'
import * as Notifications from 'expo-notifications'
import { Platform } from 'react-native'
import { ASSETS, USDC_MINT } from '@/constants/assets'
import { http } from './api'
import { deriveAta } from './txguard'
import { getMarket } from './market'
import { walletCapabilities, walletRestore } from './wallet'

// Known answer, computed off-device with @solana/kit: ATA of 9WzDXw...WWM for USDC.
const PDA_OWNER = '9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM'
const PDA_EXPECTED = 'FGETo8T8wMcN2wCjav8VK6eh3dLk63evNDPxzLSJra8B'

type Line = { ok: boolean; text: string }

async function step(name: string, f: () => Promise<string>): Promise<Line> {
  try {
    return { ok: true, text: `${name}: ${await f()}` }
  } catch (e: any) {
    return { ok: false, text: `${name}: ${String(e?.message ?? e).slice(0, 120)}` }
  }
}

export async function runSelfTest(): Promise<{ ok: boolean; report: string }> {
  const lines: Line[] = []
  lines.push(await step('Crypto (address derivation)', async () => {
    const got = await deriveAta(PDA_OWNER, USDC_MINT)
    if (got !== PDA_EXPECTED) throw new Error(`unexpected result ${got.slice(0, 8)}…`)
    return 'ok'
  }))
  lines.push(await step('Proxy reachable', async () => {
    const r = await http<{ ok: boolean }>('/v1/health')
    if (!r?.ok) throw new Error('bad response')
    return 'ok'
  }))
  lines.push(await step('CoinGecko reference via proxy', async () => {
    const r = await http<{ prices: Record<string, unknown> }>('/v1/reference')
    return `${Object.keys(r.prices ?? {}).length} prices`
  }))
  lines.push(await step('CoinGecko pool and hourly chart', async () => {
    const m = await getMarket(ASSETS[2].mint)
    if (m.candles.length < 24) throw new Error(`only ${m.candles.length} candles`)
    return `${m.pool.name}, ${m.candles.length} candles`
  }))
  lines.push(await step('Secure storage', async () => {
    await SecureStore.setItemAsync('anchorlimit.selftest', 'x')
    const v = await SecureStore.getItemAsync('anchorlimit.selftest')
    await SecureStore.deleteItemAsync('anchorlimit.selftest')
    if (v !== 'x') throw new Error('read back mismatch')
    return 'ok'
  }))
  lines.push(await step('Notifications permission', async () => {
    if (Platform.OS === 'web') return 'n/a on web'
    const p = await Notifications.getPermissionsAsync()
    return p.granted ? 'granted' : 'not granted yet (use Watch on this screen)'
  }))
  lines.push(await step('Wallet', async () => {
    const a = await walletRestore()
    if (!a) return 'not connected'
    const caps = await walletCapabilities()
    const signTx = caps?.signTransactions == null ? 'signTransactions not reported' : caps.signTransactions ? 'can sign transactions' : 'CANNOT sign transactions (orders need this)'
    return `connected ${a.slice(0, 4)}…${a.slice(-4)}, ${signTx}`
  }))
  const required = lines.slice(0, 5)
  return { ok: required.every((l) => l.ok), report: lines.map((l) => `${l.ok ? '✓' : '✗'} ${l.text}`).join('\n') }
}
