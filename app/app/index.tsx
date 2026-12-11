import { useRouter } from 'expo-router'
import { useState } from 'react'
import { FlatList, Pressable, RefreshControl, StyleSheet, Text, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { ASSETS, type Asset } from '@/constants/assets'
import { useWallet } from '@/components/wallet-context'
import { Attribution, Button, Chip, text } from '@/components/ui'
import { fmtPct, fmtUsd, spreadPenalty } from '@/lib/math'
import { notify } from '@/lib/confirm'
import { c } from '@/lib/theme'
import { useQuotes, useReferences, type QuoteState } from '@/lib/useMarket'
import type { Reference } from '@/lib/api'

const SIZES = [25, 50, 100, 250]
const MINTS = ASSETS.map((a) => a.mint)
const short = (a: string) => `${a.slice(0, 4)}…${a.slice(-4)}`

export default function Home() {
  const router = useRouter()
  const { address, connect, busy } = useWallet()
  const [size, setSize] = useState(50)
  const { refs, error: refErr, reload } = useReferences()
  const { quotes, reload: reloadQuotes } = useQuotes(MINTS, size)

  const onConnect = async () => {
    try {
      await connect()
    } catch (e: any) {
      notify('Wallet', e.message)
    }
  }

  return (
    <SafeAreaView style={s.screen}>
      <View style={s.header}>
        <View style={{ flex: 1 }}>
          <Text style={text.h1}>AnchorLimit</Text>
          <Text style={text.dim}>Stop paying the instant-buy spread. Anchor a limit order to fair value.</Text>
        </View>
        <View style={{ gap: 6 }}>
          <Button title={address ? short(address) : 'Connect'} kind="ghost" busy={busy} onPress={address ? () => router.push('/orders') : onConnect} style={{ minHeight: 40 }} />
          {address ? <Button title="Orders" kind="ghost" onPress={() => router.push('/orders')} style={{ minHeight: 36 }} /> : null}
          <Button title="Alerts" kind="ghost" onPress={() => router.push('/alerts')} style={{ minHeight: 36 }} />
        </View>
      </View>

      <View style={s.sizes}>
        <Text style={text.dim}>Order size</Text>
        {SIZES.map((v) => (
          <Chip key={v} label={`$${v}`} active={v === size} onPress={() => setSize(v)} />
        ))}
      </View>

      {refErr ? <Text style={[text.dim, { color: c.bad, paddingHorizontal: 16 }]}>Reference prices unavailable: {refErr}</Text> : null}

      <FlatList
        data={ASSETS}
        keyExtractor={(a) => a.mint}
        contentContainerStyle={{ padding: 16, gap: 10 }}
        refreshControl={<RefreshControl refreshing={false} onRefresh={() => { reload(); reloadQuotes() }} tintColor={c.accent} />}
        renderItem={({ item }) => <AssetRow asset={item} size={size} ref_={refs?.[item.mint]} q={quotes[item.mint]} onPress={() => router.push({ pathname: '/asset/[mint]', params: { mint: item.mint, usd: String(size) } })} />}
        ListFooterComponent={
          <View style={{ gap: 6, paddingVertical: 12 }}>
            <Attribution />
            <Text style={[text.dim, { textAlign: 'center' }]}>Executable prices from Jupiter. Reference is CoinGecko's global multi-venue price, not an exchange quote for the underlying stock.</Text>
          </View>
        }
      />
    </SafeAreaView>
  )
}

function AssetRow({ asset, size, ref_, q, onPress }: { asset: Asset; size: number; ref_?: Reference; q?: QuoteState; onPress: () => void }) {
  const quote = q?.quote
  const p = ref_ && quote ? spreadPenalty(size, ref_.usd, quote.pricePerToken) : null
  const label = asset.kind === 'spl' ? 'Slippage & spread penalty avoided' : 'Spread vs CoinGecko reference'
  return (
    <Pressable onPress={onPress} style={s.row}>
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={text.h2}>{asset.symbol}</Text>
        <Text style={text.dim}>{asset.name}</Text>
        <Text style={text.dim}>Reference {ref_ ? fmtUsd(ref_.usd) : '…'}{ref_?.change24h != null ? `  ·  24h ${fmtPct(ref_.change24h, 1)}` : ''}</Text>
      </View>
      <View style={{ alignItems: 'flex-end', gap: 2 }}>
        {p ? (
          <>
            <Text style={[text.h2, { color: p.penaltyPct > 0.05 ? c.warn : c.accent }]}>{fmtPct(p.penaltyPct)}</Text>
            <Text style={text.dim}>{p.penaltyUsd >= 0 ? `~${fmtUsd(p.penaltyUsd)} extra on $${size}` : `${fmtUsd(-p.penaltyUsd)} under ref`}</Text>
            <Text style={[text.dim, { fontSize: 10 }]}>{label}</Text>
          </>
        ) : (
          <Text style={text.dim}>{q?.error ? 'Quote unavailable' : 'Quoting…'}</Text>
        )}
      </View>
    </Pressable>
  )
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: c.bg },
  header: { flexDirection: 'row', gap: 12, padding: 16, alignItems: 'flex-start' },
  sizes: { flexDirection: 'row', gap: 8, paddingHorizontal: 16, alignItems: 'center' },
  row: { backgroundColor: c.card, borderRadius: 14, borderWidth: 1, borderColor: c.border, padding: 14, flexDirection: 'row', gap: 10 },
})
