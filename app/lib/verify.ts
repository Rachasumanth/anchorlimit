// "Wallet verified": prove the connected wallet controls its address with one free message signature.
// Normal path: Jupiter's ownership challenge, signed in the same wallet trip as the connection, then checked by Jupiter.
// If Jupiter or the proxy cannot be reached, the app signs a local message instead (still one trip) and checks the
// ed25519 signature on the phone. Either way no transaction is sent and no funds move.
import AsyncStorage from '@react-native-async-storage/async-storage'
import { ApiError } from './api'
import { makeLocalMessage, verifyLocalSignature } from './localverify'
import { completeLogin, fetchChallenge, vaultOrNull } from './trigger'
import { walletConnectAndSign, walletSignChallenge, type MessageSource, type SignedMessage } from './wallet'

export type VerifyMode = 'jupiter' | 'device'
export type VerifyResult = { address: string; mode: VerifyMode; vault: string | null; reason: string | null; at: number }

const KEY = 'anchorlimit.verified.v1'

const source: MessageSource = {
  prepare: async (address) => new TextEncoder().encode(await fetchChallenge(address)),
  fallback: (address) => makeLocalMessage(address),
}

/** Network trouble and server-side failures are worth falling back for. A 4xx means Jupiter looked at the signature and refused it. */
export const isUnreachable = (e: unknown) => !(e instanceof ApiError) || e.status === 0 || e.status === 429 || e.status >= 500

async function finish(s: SignedMessage): Promise<VerifyResult> {
  const at = Date.now()
  if (!s.usedFallback) {
    try {
      await completeLogin(s.address, new TextDecoder().decode(s.message), s.signature)
      const vault = await vaultOrNull(s.address).catch(() => null)
      return { address: s.address, mode: 'jupiter', vault, reason: null, at }
    } catch (e) {
      if (!isUnreachable(e)) throw e
      if (!verifyLocalSignature(s.address, s.message, s.signature)) throw new Error('The wallet returned a signature that does not match this address.')
      return { address: s.address, mode: 'device', vault: null, reason: e instanceof Error ? e.message : String(e), at }
    }
  }
  if (!verifyLocalSignature(s.address, s.message, s.signature)) throw new Error('The wallet returned a signature that does not match this address.')
  return { address: s.address, mode: 'device', vault: null, reason: s.prepareError, at }
}

export async function saveVerified(v: VerifyResult | null) {
  try {
    if (v) await AsyncStorage.setItem(KEY, JSON.stringify(v))
    else await AsyncStorage.removeItem(KEY)
  } catch {
    // Not persisting only means the card asks to verify again after a relaunch.
  }
}

export async function loadVerified(address: string | null): Promise<VerifyResult | null> {
  if (!address) return null
  try {
    const raw = await AsyncStorage.getItem(KEY)
    const v = raw ? (JSON.parse(raw) as VerifyResult) : null
    return v && v.address === address && (v.mode === 'jupiter' || v.mode === 'device') ? v : null
  } catch {
    return null
  }
}

/** Connect and verify in one wallet session. The wallet stays connected even if the signature is declined. */
export async function connectAndVerify(): Promise<VerifyResult> {
  const r = await finish(await walletConnectAndSign(source))
  await saveVerified(r)
  return r
}

/** Sign again for an already-connected wallet. */
export async function verifyConnected(): Promise<VerifyResult> {
  const r = await finish(await walletSignChallenge(source))
  await saveVerified(r)
  return r
}
