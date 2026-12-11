import { createContext, PropsWithChildren, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import { walletDisconnect, walletRestore } from '@/lib/wallet'
import { clearSession } from '@/lib/trigger'
import { clearRefreshToken } from '@/lib/alerts'
import { connectAndVerify, loadVerified, saveVerified, verifyConnected, type VerifyMode } from '@/lib/verify'

/** Wallet ownership check: one message signature, no funds, no transaction. */
export type Verification = {
  state: 'idle' | 'checking' | 'ok' | 'failed'
  mode: VerifyMode | null
  vault: string | null
  /** For `device` mode: why Jupiter was not used. For `failed`: what went wrong. */
  error: string | null
  /** True when the check was done in an earlier session and restored after a relaunch. */
  earlier: boolean
}
const IDLE: Verification = { state: 'idle', mode: null, vault: null, error: null, earlier: false }

type Ctx = {
  address: string | null
  busy: boolean
  verification: Verification
  connect: () => Promise<string>
  verify: () => Promise<void>
  disconnect: () => Promise<void>
}
const WalletCtx = createContext<Ctx>({ address: null, busy: false, verification: IDLE, connect: async () => '', verify: async () => {}, disconnect: async () => {} })
export const useWallet = () => useContext(WalletCtx)

export function WalletProvider({ children }: PropsWithChildren) {
  const [address, setAddress] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [verification, setVerification] = useState<Verification>(IDLE)

  useEffect(() => {
    walletRestore()
      .then(async (a) => {
        setAddress(a)
        const v = await loadVerified(a)
        if (v) setVerification({ state: 'ok', mode: v.mode, vault: v.vault, error: v.reason, earlier: true })
      })
      .catch(() => {})
  }, [])

  /** Connect and sign in one wallet trip. A declined signature leaves the wallet connected with a retry button. */
  const connect = useCallback(async () => {
    setBusy(true)
    setVerification({ state: 'checking', mode: null, vault: null, error: null, earlier: false })
    try {
      clearSession()
      await clearRefreshToken()
      const r = await connectAndVerify()
      setAddress(r.address)
      setVerification({ state: 'ok', mode: r.mode, vault: r.vault, error: r.reason, earlier: false })
      return r.address
    } catch (e: any) {
      const a = await walletRestore()
      if (a) {
        // Connected, but the signature did not go through. Keep the connection and let the user try the signature again.
        setAddress(a)
        setVerification({ state: 'failed', mode: null, vault: null, error: e?.message ?? String(e), earlier: false })
        return a
      }
      setVerification(IDLE)
      throw e
    } finally {
      setBusy(false)
    }
  }, [])

  const verify = useCallback(async () => {
    if (!address) return
    setVerification({ state: 'checking', mode: null, vault: null, error: null, earlier: false })
    try {
      const r = await verifyConnected()
      setVerification({ state: 'ok', mode: r.mode, vault: r.vault, error: r.reason, earlier: false })
    } catch (e: any) {
      setVerification({ state: 'failed', mode: null, vault: null, error: e?.message ?? String(e), earlier: false })
    }
  }, [address])

  const disconnect = useCallback(async () => {
    await walletDisconnect().catch(() => {})
    clearSession()
    await clearRefreshToken()
    await saveVerified(null)
    setAddress(null)
    setVerification(IDLE)
  }, [])

  const value = useMemo(() => ({ address, busy, verification, connect, verify, disconnect }), [address, busy, verification, connect, verify, disconnect])
  return <WalletCtx.Provider value={value}>{children}</WalletCtx.Provider>
}
