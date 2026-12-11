import { USDC_MINT, type Asset } from '@/constants/assets'
import { http, ApiError } from './api'
import { fromB64, toB64 } from './bytes'
import { assertSafeDeposit, assertSafeWithdrawal } from './txguard'
import { usdcBaseUnits } from './math'
import { walletSignMessage, walletSignTransaction } from './wallet'
import { loadRefreshToken, saveRefreshToken } from './session-store'
import { base58Encode } from './base58'

type Session = { address: string; access: string; refresh: string | null; expiresAt: number }
let session: Session | null = null
let inflight: Promise<string> | null = null

export const clearSession = () => {
  session = null
  inflight = null
}

export { base58Encode }
type Tokens = { accessToken: string; refreshToken?: string; expiresAt: string }

/** Jupiter's ownership challenge for this wallet. It must name the wallet's own address, or the app refuses to sign it. */
export async function fetchChallenge(address: string): Promise<string> {
  const c = await http<{ challenge: string }>('/v1/trigger/auth/challenge', {
    method: 'POST',
    body: JSON.stringify({ walletPubkey: address, type: 'message' }),
  })
  // Show the user exactly what they sign: Jupiter's ownership challenge for their own address.
  if (!c.challenge.includes(address)) throw new Error('Unexpected sign-in challenge from server. Not signing.')
  return c.challenge
}

/** Hands Jupiter the signed challenge and keeps the session it returns. */
export async function completeLogin(address: string, challenge: string, signature: Uint8Array): Promise<string> {
  const t = await http<Tokens>('/v1/trigger/auth/verify', {
    method: 'POST',
    body: JSON.stringify({ type: 'message', walletPubkey: address, signature: base58Encode(signature), authMode: 'access_refresh' }),
  })
  session = { address, access: t.accessToken, refresh: t.refreshToken ?? null, expiresAt: Date.parse(t.expiresAt) }
  void saveRefreshToken(address, session.refresh)
  return session.access
}

async function login(address: string): Promise<string> {
  const challenge = await fetchChallenge(address)
  const sig = await walletSignMessage(address, new TextEncoder().encode(challenge))
  return completeLogin(address, challenge, sig)
}

async function ensure(address: string, force = false): Promise<string> {
  if (!force && session && session.address === address && session.expiresAt - Date.now() > 60_000) return session.access
  inflight ??= (async () => {
    try {
      // The background alert check may have rotated the refresh token, so always read the shared store first.
      const stored = await loadRefreshToken(address)
      const refresh = stored?.refreshToken ?? (session && session.address === address ? session.refresh : null)
      if (refresh) {
        try {
          const t = await http<Tokens>('/v1/trigger/auth/refresh', { method: 'POST', body: JSON.stringify({ refreshToken: refresh }) })
          session = { address, access: t.accessToken, refresh: t.refreshToken ?? refresh, expiresAt: Date.parse(t.expiresAt) }
          void saveRefreshToken(address, session.refresh)
          return session.access
        } catch {
          session = null
        }
      }
      return await login(address)
    } finally {
      inflight = null
    }
  })()
  return inflight
}

async function authed<T>(address: string, path: string, init: RequestInit = {}): Promise<T> {
  try {
    return await http<T>(path, init, await ensure(address))
  } catch (e) {
    if (e instanceof ApiError && e.status === 401) return http<T>(path, init, await ensure(address, true))
    throw e
  }
}

export const signIn = (address: string) => ensure(address).then(() => undefined)

/**
 * Proves wallet ownership to Jupiter (one wallet signature, no funds, no transaction) and reports the order vault if one
 * exists. A vault is only created when the first order is placed, so a fresh wallet has none.
 */
export async function vaultOrNull(address: string): Promise<string | null> {
  try {
    const v = await authed<{ vaultPubkey: string }>(address, '/v1/trigger/vault')
    return v.vaultPubkey ?? null
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) return null
    throw e
  }
}

export async function verifyWallet(address: string): Promise<{ vault: string | null }> {
  await ensure(address)
  try {
    const v = await authed<{ vaultPubkey: string }>(address, '/v1/trigger/vault')
    return { vault: v.vaultPubkey ?? null }
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) return { vault: null }
    throw e
  }
}

type Vault = { userPubkey: string; vaultPubkey: string }
async function getVault(address: string): Promise<Vault> {
  try {
    return await authed<Vault>(address, '/v1/trigger/vault')
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) return authed<Vault>(address, '/v1/trigger/vault/register')
    if (e instanceof ApiError && e.status === 409) return authed<Vault>(address, '/v1/trigger/vault')
    throw e
  }
}

export type CreateInput = { address: string; asset: Asset; usd: number; triggerPriceUsd: number; slippageBps: number; expiresAt: number }

export async function createOrder(i: CreateInput): Promise<{ id: string; txSignature: string; depositConfirmed: boolean }> {
  const amount = usdcBaseUnits(i.usd)
  const vault = await getVault(i.address)
  const dep = await authed<{ transaction: string; requestId: string; receiverAddress: string; amount: string }>(i.address, '/v1/trigger/deposit/craft', {
    method: 'POST',
    body: JSON.stringify({ inputMint: USDC_MINT, outputMint: i.asset.mint, userAddress: i.address, amount, orderType: 'price', orderSubType: 'single' }),
  })
  if (dep.receiverAddress !== vault.vaultPubkey || dep.amount !== amount) throw new Error('Deposit does not match your order. Not signing.')
  const unsigned = fromB64(dep.transaction)
  await assertSafeDeposit(unsigned, { user: i.address, vault: vault.vaultPubkey, inputMint: USDC_MINT, outputMint: i.asset.mint, amountBaseUnits: amount })
  const signed = await walletSignTransaction(unsigned)
  try {
    return await authed<{ id: string; txSignature: string; depositConfirmed: boolean }>(i.address, '/v1/trigger/orders/price', {
      method: 'POST',
      body: JSON.stringify({
        orderType: 'single',
        depositRequestId: dep.requestId,
        depositSignedTx: toB64(signed),
        userPubkey: i.address,
        inputMint: USDC_MINT,
        outputMint: i.asset.mint,
        inputAmount: amount,
        triggerMint: i.asset.mint,
        triggerCondition: 'below',
        triggerPriceUsd: i.triggerPriceUsd,
        slippageBps: i.slippageBps,
        expiresAt: i.expiresAt,
      }),
    })
  } catch (e) {
    // Jupiter answers 500 when it cannot confirm the deposit in time. The deposit may still land, so never retry blindly.
    if (e instanceof ApiError && e.status === 500 && /deposit/i.test(e.message))
      throw new Error('Deposit not confirmed yet. Do not place the order again. Open Your orders in a few minutes to check it, and check your wallet balance.')
    throw e
  }
}

export type OrderEvent = { type: string; timestamp: number; txSignature?: string; amount?: string; state?: string }
export type Order = {
  id: string
  orderType: string
  orderState: string
  inputMint: string
  outputMint: string
  triggerMint: string
  triggerCondition: string
  triggerPriceUsd: number | null
  initialInputAmount: string
  remainingInputAmount: string
  slippageBps: number | null
  expiresAt: number
  createdAt: number
  outputAmount?: string
  inputUsed?: string
  events?: OrderEvent[]
}

export async function listOrders(address: string, state: 'active' | 'past'): Promise<Order[]> {
  const r = await authed<{ orders: Order[] }>(address, `/v1/trigger/orders/history?state=${state}&limit=50&offset=0`)
  return r.orders ?? []
}

export const reAnchor = (address: string, orderId: string, triggerPriceUsd: number) =>
  authed<{ id: string }>(address, `/v1/trigger/orders/price/${orderId}`, { method: 'PATCH', body: JSON.stringify({ orderType: 'single', triggerPriceUsd }) })

export async function cancelOrder(address: string, orderId: string): Promise<void> {
  const c = await authed<{ transaction: string; requestId: string }>(address, `/v1/trigger/orders/price/cancel/${orderId}`, { method: 'POST' })
  const unsigned = fromB64(c.transaction)
  await assertSafeWithdrawal(unsigned, address)
  const signed = await walletSignTransaction(unsigned)
  await authed(address, `/v1/trigger/orders/price/confirm-cancel/${orderId}`, {
    method: 'POST',
    body: JSON.stringify({ signedTransaction: toB64(signed), cancelRequestId: c.requestId }),
  })
}
