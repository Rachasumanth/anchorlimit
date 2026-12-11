// Android wallet layer: Mobile Wallet Adapter 2.0 (works with Phantom, Solflare, Backpack and the Seeker's Seed Vault).
// Web builds use wallet.web.ts instead. Every operation opens one MWA session, re-authorizes with the cached token,
// checks the wallet still exposes the connected account, then runs the request.
import AsyncStorage from '@react-native-async-storage/async-storage'
import { transact, type MobileWallet } from '@solana-mobile/mobile-wallet-adapter-protocol'
import { getAddressDecoder } from '@solana/kit'
import { APP_IDENTITY } from '@/constants/app-config'
import { fromB64, toB64, extractSignature } from './bytes'

const STORE_KEY = 'anchorlimit.wallet.v1'
const CHAIN = 'solana:mainnet'
const IDENTITY = { name: APP_IDENTITY.name, uri: APP_IDENTITY.uri, icon: 'favicon.ico' }

type Saved = { authToken: string; address: string; addressB64: string }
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

function friendly(e: unknown): Error {
  const code = (e as any)?.code
  const msg = e instanceof Error ? e.message : String(e)
  switch (code) {
    case 'ERROR_WALLET_NOT_FOUND':
      return new Error('No Solana wallet app found. Install Phantom or Solflare, then try again.')
    case 'ERROR_SESSION_TIMEOUT':
      return new Error('The wallet did not respond in time. Open it and try again.')
    case 'ERROR_ASSOCIATION_CANCELLED':
      return new Error('Cancelled.')
    case 'ERROR_SESSION_CLOSED':
      return new Error('The wallet closed before finishing. Try again.')
    case -1:
      return new Error('Wallet connection was declined.')
    case -2:
      return new Error('The wallet rejected the request as invalid.')
    case -3:
      return new Error('Request was declined in the wallet.')
    case -5:
      return new Error('The wallet cannot sign that many items at once.')
    case -32601:
      return new Error('This wallet does not support signing without sending, which AnchorLimit needs. Update the wallet app or try Phantom or Solflare.')
  }
  return e instanceof Error ? e : new Error(msg)
}

type Auth = { authToken: string; address: string; addressB64: string }

async function authorize(wallet: MobileWallet, token?: string): Promise<Auth> {
  const r = await wallet.authorize({ identity: IDENTITY, chain: CHAIN, ...(token ? { auth_token: token } : {}) })
  const account = r.accounts[0]
  if (!account) throw new Error('The wallet returned no account.')
  return { authToken: r.auth_token, address: toBase58(account.address), addressB64: account.address }
}

/** Opens one wallet session for the connected account. Falls back to a fresh authorization if the cached token expired. */
async function withSession<T>(run: (wallet: MobileWallet, auth: Auth) => Promise<T>): Promise<T> {
  const s = await load()
  if (!s) throw new Error('Connect your wallet first.')
  try {
    return await transact(async (wallet) => {
      let auth: Auth
      try {
        auth = await authorize(wallet, s.authToken)
      } catch {
        auth = await authorize(wallet)
      }
      if (auth.address !== s.address) throw new Error('The wallet switched accounts. Disconnect and connect again.')
      if (auth.authToken !== s.authToken) await persist(auth)
      return run(wallet, auth)
    })
  } catch (e) {
    throw friendly(e)
  }
}

export const walletRestore = async (): Promise<string | null> => (await load())?.address ?? null

export async function walletConnect(): Promise<string> {
  try {
    const auth = await transact((wallet) => authorize(wallet))
    await persist(auth)
    return auth.address
  } catch (e) {
    throw friendly(e)
  }
}

export async function walletDisconnect(): Promise<void> {
  const s = await load()
  await persist(null)
  if (!s) return
  try {
    await transact((wallet) => wallet.deauthorize({ auth_token: s.authToken }))
  } catch {
    // Local state is already cleared; a wallet that cannot be reached has nothing more to revoke.
  }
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
