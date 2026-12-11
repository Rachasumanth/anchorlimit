import { createContext, PropsWithChildren, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import { walletConnect, walletDisconnect, walletRestore } from '@/lib/wallet'
import { clearSession } from '@/lib/trigger'
import { clearRefreshToken } from '@/lib/alerts'

type Ctx = { address: string | null; busy: boolean; connect: () => Promise<string>; disconnect: () => Promise<void> }
const WalletCtx = createContext<Ctx>({ address: null, busy: false, connect: async () => '', disconnect: async () => {} })
export const useWallet = () => useContext(WalletCtx)

export function WalletProvider({ children }: PropsWithChildren) {
  const [address, setAddress] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    walletRestore().then(setAddress).catch(() => {})
  }, [])

  const connect = useCallback(async () => {
    setBusy(true)
    try {
      const a = await walletConnect()
      clearSession()
      await clearRefreshToken()
      setAddress(a)
      return a
    } finally {
      setBusy(false)
    }
  }, [])

  const disconnect = useCallback(async () => {
    await walletDisconnect().catch(() => {})
    clearSession()
    await clearRefreshToken()
    setAddress(null)
  }, [])

  const value = useMemo(() => ({ address, busy, connect, disconnect }), [address, busy, connect, disconnect])
  return <WalletCtx.Provider value={value}>{children}</WalletCtx.Provider>
}
