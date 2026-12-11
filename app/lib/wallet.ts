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
  }
  if (/wallet_not_found|no installed wallet|found no installed wallet/.test(text)) return new Error('No Solana wallet app found. Install Phantom or Solflare, then try again.')
  if (/association cancelled|cancelled by user|association_cancelled/.test(text)) return new Error('Cancelled.')
  if (/timed out/.test(text)) return new Error('The wallet did not respond in time. Open it and try again.')
  if (/session.?closed|session_closed|end session|ended/.test(text)) return new Error('The wallet closed before finishing. Try again.')
  return e instanceof Error ? e : new Error(message)
}

const isAuthorizationFailed = (e: unknown) => (e as { code?: unknown })?.code === -1

type Auth = { authToken: string; address: string; addressB64: string }

async function authorize(wallet: MobileWallet, token?: string): Promise<Auth> {
  const r = await wallet.authorize({ identity: IDENTITY, chain: CHAIN, ...(token ? { auth_token: token } : {}) })
  const account = r.accounts[0]
  if (!account) throw new Error('The wallet returned no account.')
  return { authToken: r.auth_token, address: toBase58(account.address), addressB64: account.address }
}

async function readCaps(wallet: MobileWallet): Promise<WalletCaps> {
  try {
    const c = await wallet.getCapabilities()
    const features = Array.isArray(c.features) ? c.features : null
    return { signTransactions: features ? features.includes(SIGN_TRANSACTIONS) : null, maxTransactions: typeof c.max_transactions_per_request === 'number' ? c.max_transactions_per_request : null }
  } catch {
    return { signTransactions: null, maxTransactions: null }
  }
}

/** Opens one wallet session for the connected account. Falls back to a fresh authorization only if the cached token was rejected. */
async function withSession<T>(run: (wallet: MobileWallet, auth: Auth) => Promise<T>): Promise<T> {
  const s = await load()
  if (!s) throw new Error('Connect your wallet first.')
  try {
    return await transact(async (wallet) => {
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
    const { auth, caps } = await transact(async (wallet) => ({ auth: await authorize(wallet), caps: await readCaps(wallet) }))
    await persist({ ...auth, caps })
    return auth.address
  } catch (e) {
    throw friendlyWalletError(e)
  }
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
