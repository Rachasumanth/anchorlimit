import { useRouter } from 'expo-router'
import { Text, View } from 'react-native'
import { Button, Card, text } from '@/components/ui'
import { SeekerBadge } from '@/components/seeker-badge'
import { useWallet } from '@/components/wallet-context'
import { notify } from '@/lib/confirm'
import { c } from '@/lib/theme'

const short = (a: string) => `${a.slice(0, 4)}…${a.slice(-4)}`

/** Connect, free ownership check, orders and disconnect in one place. Nothing here needs funds. */
export function WalletCard() {
  const router = useRouter()
  const { address, busy, verification: v, connect, verify, disconnect } = useWallet()

  const onConnect = async () => {
    try {
      await connect()
    } catch (e: any) {
      notify('Wallet', e.message)
    }
  }

  if (!address)
    return (
      <Card>
        <Text style={text.h2}>Wallet</Text>
        <Text style={text.dim}>Connect Phantom, Solflare or any Solana wallet app. Connecting and verifying cost nothing: you approve the connection and sign one message. No funds and no transaction are needed.</Text>
        <Button title="Connect wallet" busy={busy} onPress={onConnect} />
      </Card>
    )

  return (
    <Card>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <Text style={text.h2}>{short(address)}</Text>
        <SeekerBadge address={address} />
      </View>
      {v.state === 'ok' ? (
        <>
          <Text style={[text.body, { color: c.accent, fontWeight: '600' }]}>Wallet verified ✓</Text>
          {v.mode === 'device' ? (
            <Text style={text.dim}>
              Signature checked on this phone, because Jupiter could not be reached right now. No funds moved. Try again later to sign in to Jupiter as well.
            </Text>
          ) : (
            <Text style={text.dim}>
              {v.earlier ? 'You signed earlier; the Jupiter sign-in restarts when you open Orders or place an order. ' : 'Signed in to Jupiter with a message signature. '}No funds moved.{' '}
              {v.vault ? `Order vault ${short(v.vault)}.` : 'No order vault yet: it is created when you place your first order.'}
            </Text>
          )}
          <Button title="Sign again" kind="ghost" onPress={() => verify()} style={{ minHeight: 40 }} />
        </>
      ) : v.state === 'checking' ? (
        <Text style={text.dim}>Approve the request in your wallet. It signs a message only and does not move funds.</Text>
      ) : (
        <>
          {v.state === 'failed' ? <Text style={[text.body, { color: c.bad }]}>Not verified: {v.error}</Text> : <Text style={text.dim}>Connected. Verify to prove you own this wallet: one free message signature.</Text>}
          <Button title="Verify wallet (free signature)" kind="ghost" onPress={() => verify()} />
        </>
      )}
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <Button title="Your orders" kind="ghost" onPress={() => router.push('/orders')} style={{ flex: 1, minHeight: 40 }} />
        <Button title="Disconnect" kind="ghost" onPress={() => disconnect()} style={{ flex: 1, minHeight: 40 }} />
      </View>
    </Card>
  )
}
