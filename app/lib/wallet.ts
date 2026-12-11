// Android wallet layer: Mobile Wallet Adapter 2.0, so any MWA wallet app can connect. Which wallets have actually been
// tested is listed in docs/VERIFICATION.md, not here.
// Web builds use wallet.web.ts instead. Every operation opens one MWA session, re-authorizes with the cached token,
// checks the wallet still exposes the connected account, then runs the request.
import AsyncStorage from '@react-native-async-storage/async-storage'
import { transact, type MobileWallet } from '@solana-mobile/mobile-wallet-adapter-protocol'
import { getAddressDecoder } from '@solana/kit'
import { APP_IDENTITY } from '@/constants/app-config'
import { fromB64, toB64, extractSignature } from './bytes'

const STORE_KEY = 'anchorlimit.wallet.v2'
const CHAIN = 'solana:mainnet'
const IDENTITY = { name: APP_IDENTITY.name, uri: APP_IDENTITY.uri, icon: APP_IDENTITY.icon }
const SIGN_TRANSACTIONS = 'solana:signTransactions'

/** What the connected wallet told us it can do. `null` means the wallet did not say. */
export type WalletCaps = { signTransactions: boolean | null; maxTransactions: number | null }

type Saved = { authToken: string; address: string; addressB64: string; caps?: WalletCaps }
let saved: Saved | null = null
let loaded = false

async function load(): Promise<Saved | null> {
  if (!loaded) {
    loaded = true
    try {
      const raw = await AsyncStorage.getItem(STORE_KEY)
      saved = raw ? (JSON.parse(raw) as Saved) : null
    } catch {
      saved = null
    }
  }
  return saved
}

async function persist(s: Saved | null) {
  saved = s
  try {
    if (s) await AsyncStorage.setItem(STORE_KEY, JSON.stringify(s))
    else await AsyncStorage.removeItem(STORE_KEY)
  } catch {
    // Storage failure only costs a reconnect on next launch.
  }
}

const toBase58 = (b64: string) => getAddressDecoder().decode(fromB64(b64))

/** Numeric MWA protocol codes (JSON-RPC errors from the wallet) and the string codes the Android native module rejects with. */
export function friendlyWalletError(e: unknown): Error {
  const code = (e as { code?: unknown })?.code
  const message = e instanceof Error ? e.message : String(e)
  const text = `${typeof code === 'string' ? code : ''} ${message}`.toLowerCase()
  if (typeof code === 'number') {
    if (code === -1) return new Error('Wallet connection was declined.')
    if (code === -2) return new Error('The wallet rejected the request as invalid.')
    if (code === -3) return new Error('Request was declined in the wallet.')
    if (code === -5) return new Error('The wallet cannot sign that many items at once.')
    if (code === -32601) return new Error('This wallet does not support signing without sending, which AnchorLimit needs. Update the wallet app or try Phantom or Solflare.')
    if (code === -32602) return new Error(`The wallet rejected how AnchorLimit identifies itself (code -32602: ${message}). Please report this with the wallet name and version.`)
  }
  if (/wallet_not_found|no installed wallet|found no installed wallet/.test(text)) return new Error('No Solana wallet app found. Install Phantom or Solflare, then try again.')
  if (/association cancelled|cancelled by user|association_cancelled/.test(text)) return new Error('Cancelled.')
  if (/timed out/.test(text)) return new Error('The wallet did not respond in time. Open your wallet app once, then tap the button again.')
  if (/session.?closed|session_closed|end session|ended/.test(text)) return new Error('The wallet closed before finishing. Try again.')
  // Anything else keeps its code, so a report from a phone says exactly what the wallet answered.
  const label = typeof code === 'number' || typeof code === 'string' ? ` (code ${String(code)})` : ''
  return new Error(`The wallet refused the request${label}: ${message}. Try Phantom or Solflare.`)
}

/** The Android module reports a missed 10 s association window as a timeout. A second try usually works once the wallet is awake. */
const isColdStartTimeout = (e: unknown) => /timed out waiting for local association/i.test(`${(e as { code?: unknown })?.code ?? ''} ${e instanceof Error ? e.message : String(e)}`)

const isAuthorizationFailed = (e: unknown) => (e as { code?: unknown })?.code === -1

type Auth = { authToken: string; address: string; addressB64: string }

async function authorize(wallet: MobileWallet, token?: string): Promise<Auth> {
  const r = await wallet.authorize({ identity: IDENTITY, chain: CHAIN, ...(token ? { auth_token: token } : {}) })
  const account = r.accounts[0]
  if (!account) throw new Error('The wallet returned no account.')
  return { authToken: r.auth_token, address: toBase58(account.address), addressB64: account.address }
}

/** Rejects if `p` does not settle in `ms`. Used for calls that need no user action, so a silent wallet cannot hang the app. */
function withTimeout<T>(p: Promise<T>, ms: number, what: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`The wallet did not answer ${what} in time.`)), ms)
    p.then((v) => { clearTimeout(t); resolve(v) }, (e) => { clearTimeout(t); reject(e) })
  })
}

async function readCaps(wallet: MobileWallet): Promise<WalletCaps> {
  try {
    const c = await withTimeout(wallet.getCapabilities(), 4000, 'the capabilities request')
    const features = Array.isArray(c.features) ? c.features : null
    return { signTransactions: features ? features.includes(SIGN_TRANSACTIONS) : null, maxTransactions: typeof c.max_transactions_per_request === 'number' ? c.max_transactions_per_request : null }
  } catch {
    return { signTransactions: null, maxTransactions: null }
  }
}

/**
 * Runs `body` inside one MWA session. If `body` produced its result and only closing the session failed (the library
 * awaits `endSession` in a `finally`, and a rejection there would hide a result the user already approved), the result wins.
 * A cold-start association timeout is retried once.
 */
async function runSession<T>(body: (wallet: MobileWallet) => Promise<T>): Promise<T> {
  const once = async (): Promise<T> => {
    let result: { value: T } | null = null
    try {
      return await transact(async (wallet) => {
        const value = await body(wallet)
        result = { value }
        return value
      })
    } catch (e) {
      if (result && /end session|ended|closed/i.test(e instanceof Error ? e.message : String(e))) return (result as { value: T }).value
      throw e
    }
  }
  try {
    return await once()
  } catch (e) {
    if (!isColdStartTimeout(e)) throw e
    await new Promise((r) => setTimeout(r, 1200))
    return once()
  }
}

/** Opens one wallet session for the connected account. Falls back to a fresh authorization only if the cached token was rejected. */
async function withSession<T>(run: (wallet: MobileWallet, auth: Auth) => Promise<T>): Promise<T> {
  const s = await load()
  if (!s) throw new Error('Connect your wallet first.')
  try {
    return await runSession(async (wallet) => {
      let auth: Auth
      try {
        auth = await authorize(wallet, s.authToken)
      } catch (e) {
        if (!isAuthorizationFailed(e)) throw e
        auth = await authorize(wallet)
      }
      if (auth.address !== s.address) throw new Error('The wallet switched accounts. Disconnect and connect again.')
      if (auth.authToken !== s.authToken) await persist({ ...s, ...auth })
      return run(wallet, auth)
    })
  } catch (e) {
    throw friendlyWalletError(e)
  }
}

export const walletRestore = async (): Promise<string | null> => (await load())?.address ?? null

export async function walletCapabilities(): Promise<WalletCaps | null> {
  return (await load())?.caps ?? null
}

export async function walletConnect(): Promise<string> {
  try {
    const { auth, caps } = await runSession(async (wallet) => ({ auth: await authorize(wallet), caps: await readCaps(wallet) }))
    await persist({ ...auth, caps })
    return auth.address
  } catch (e) {
    throw friendlyWalletError(e)
  }
}

/** What the message to sign is, and where it came from. `prepare` may reach the network; `fallback` must not. */
export type MessageSource = {
  prepare: (address: string) => Promise<Uint8Array>
  fallback: (address: string) => Uint8Array
}
export type SignedMessage = { address: string; message: Uint8Array; signature: Uint8Array; usedFallback: boolean; prepareError: string | null }

/**
 * Builds the message BEFORE any wallet session opens. Network calls inside an open MWA session leave the wallet
 * waiting with nothing on screen (Phantom shows no feedback after "Connect" while the dApp is busy), and some phones
 * throttle a backgrounded app's network, so the wallet session only ever carries wallet requests.
 */
async function prepareMessage(address: string, src: MessageSource): Promise<{ message: Uint8Array; usedFallback: boolean; prepareError: string | null }> {
  try {
    return { message: await withTimeout(src.prepare(address), 12000, 'the sign-in challenge'), usedFallback: false, prepareError: null }
  } catch (e) {
    // Jupiter or the proxy is unreachable or slow: sign a local message instead.
    return { message: src.fallback(address), usedFallback: true, prepareError: e instanceof Error ? e.message : String(e) }
  }
}

async function signPrepared(address: string, prepared: { message: Uint8Array; usedFallback: boolean; prepareError: string | null }): Promise<SignedMessage> {
  return withSession(async (wallet, auth) => {
    const r = await wallet.signMessages({ addresses: [auth.addressB64], payloads: [toB64(prepared.message)] })
    if (!r.signed_payloads?.[0]) throw new Error('The wallet returned no signature.')
    return { address, ...prepared, signature: extractSignature(fromB64(r.signed_payloads[0])) }
  })
}

/**
 * Connect, then sign one message. Two short wallet trips with the network work in between, back in AnchorLimit:
 * trip 1 only authorizes (the wallet returns to the app as soon as the user taps Connect), trip 2 re-authorizes
 * silently with the token and asks for the signature. If trip 2 fails, the wallet stays connected.
 */
export async function walletConnectAndSign(src: MessageSource): Promise<SignedMessage> {
  const address = await walletConnect()
  const prepared = await prepareMessage(address, src)
  return signPrepared(address, prepared)
}

/** Sign one message for the already-connected account (used by "Sign again" and a later verification). */
export async function walletSignChallenge(src: MessageSource): Promise<SignedMessage> {
  const s = await load()
  if (!s) throw new Error('Connect your wallet first.')
  return signPrepared(s.address, await prepareMessage(s.address, src))
}

/** Forgets the wallet on this phone. It does not open the wallet app; revoke access from the wallet's connected-apps list if you want. */
export async function walletDisconnect(): Promise<void> {
  await persist(null)
}

export const walletSignMessage = (address: string, message: Uint8Array): Promise<Uint8Array> =>
  withSession(async (wallet, auth) => {
    if (address !== auth.address) throw new Error('Signing address does not match the connected wallet.')
    const r = await wallet.signMessages({ addresses: [auth.addressB64], payloads: [toB64(message)] })
    return extractSignature(fromB64(r.signed_payloads[0]))
  })

export const walletSignTransaction = (tx: Uint8Array): Promise<Uint8Array> =>
  withSession(async (wallet) => {
    const r = await wallet.signTransactions({ payloads: [toB64(tx)] })
    if (!r.signed_payloads?.[0]) throw new Error('The wallet returned no signed transaction.')
    return fromB64(r.signed_payloads[0])
  })

export const walletName = 'Mobile Wallet Adapter'
