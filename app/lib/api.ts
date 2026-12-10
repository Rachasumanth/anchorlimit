import { PROXY_URL } from '@/constants/app-config'
import { USDC_MINT } from '@/constants/assets'
import { deriveAta } from './txguard'

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message)
  }
}

export async function http<T = any>(path: string, init: RequestInit = {}, token?: string): Promise<T> {
  const headers: Record<string, string> = { ...(init.headers as Record<string, string>) }
  if (init.body) headers['content-type'] = 'application/json'
  if (token) headers.authorization = `Bearer ${token}`
  let res: Response
  try {
    res = await fetch(`${PROXY_URL}${path}`, { ...init, headers })
  } catch {
    throw new ApiError(0, 'Network error. Check your connection and try again.')
  }
  const text = await res.text()
  let body: any = null
  try {
    body = text ? JSON.parse(text) : null
  } catch {
    body = null
  }
  if (!res.ok) {
    const msg = body?.message ?? body?.error ?? `Request failed (${res.status})`
    throw new ApiError(res.status, typeof msg === 'string' ? msg : JSON.stringify(msg))
  }
  return body as T
}

export type Reference = { usd: number; change24h: number | null; updatedAt: number | null }
export type Quote = { usd: number; outAmount: string; pricePerToken: number; priceImpactPct: number; fetchedAt: number }

export const getReferences = async (): Promise<Record<string, Reference>> => (await http<{ prices: Record<string, Reference> }>('/v1/reference')).prices

export const getQuote = (mint: string, usd: number) => http<Quote>(`/v1/quote?mint=${mint}&usd=${usd}`)

async function rpc<T>(method: string, params: unknown[]): Promise<T> {
  const r = await http<{ result?: T; error?: { message: string } }>('/v1/rpc', { method: 'POST', body: JSON.stringify({ method, params }) })
  if (r.error || r.result === undefined) throw new ApiError(502, r.error?.message ?? 'RPC error')
  return r.result
}

export async function getBalances(owner: string): Promise<{ sol: number; usdc: number }> {
  const ata = await deriveAta(owner, USDC_MINT)
  const [bal, acc] = await Promise.all([
    rpc<{ value: number }>('getBalance', [owner]),
    rpc<{ value: { data: { parsed?: { info?: { tokenAmount?: { uiAmount: number | null } } } } } | null }>('getAccountInfo', [ata, { encoding: 'jsonParsed' }]),
  ])
  const usdc = acc.value?.data?.parsed?.info?.tokenAmount?.uiAmount ?? 0
  return { sol: bal.value / 1e9, usdc }
}
