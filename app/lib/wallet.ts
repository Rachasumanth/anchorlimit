// Android wallet layer: Seeker Connect on top of Mobile Wallet Adapter. Web builds use wallet.web.ts instead.
import { SeekerConnect, SeekerConnectError } from '@solana-mobile/seeker-connect-react-native'
import { APP_IDENTITY } from '@/constants/app-config'
import { extractSignature } from './bytes'

let configured: Promise<void> | null = null
function configure() {
  configured ??= SeekerConnect.configure({ chain: 'solana:mainnet', identity: APP_IDENTITY })
  return configured
}

function friendly(e: unknown): Error {
  if (e instanceof SeekerConnectError) {
    const map: Record<string, string> = {
      'no-wallet-found': 'No Solana wallet app found. Install Phantom, Solflare or Seed Vault first.',
      'authorization-declined': 'Wallet connection was declined.',
      'request-declined': 'Request was declined in the wallet.',
      cancelled: 'Cancelled.',
      'association-failed': 'Could not reach the wallet app. Try again.',
      'session-closed': 'Wallet session closed before finishing.',
    }
    return new Error(map[e.code] ?? e.message)
  }
  return e instanceof Error ? e : new Error(String(e))
}

async function guard<T>(f: () => Promise<T>): Promise<T> {
  try {
    await configure()
    return await f()
  } catch (e) {
    throw friendly(e)
  }
}

export const walletRestore = (): Promise<string | null> => guard(async () => (await SeekerConnect.restore())?.accounts[0]?.address ?? null)
export const walletConnect = (): Promise<string> => guard(async () => (await SeekerConnect.connect()).accounts[0].address)
export const walletDisconnect = (): Promise<void> => guard(() => SeekerConnect.disconnect())

export const walletSignMessage = (address: string, message: Uint8Array): Promise<Uint8Array> =>
  guard(async () => extractSignature((await SeekerConnect.signMessages([address], [message]))[0]))

export const walletSignTransaction = (tx: Uint8Array): Promise<Uint8Array> => guard(async () => (await SeekerConnect.signTransactions([tx]))[0])

export const walletName = 'Mobile Wallet'
