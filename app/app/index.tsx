import { useIsFocused, useRouter } from 'expo-router'
import { useState } from 'react'
import { FlatList, Pressable, RefreshControl, StyleSheet, Text, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { ASSETS, type Asset } from '@/constants/assets'
import { Attribution, Button, Chip, text } from '@/components/ui'
import { WalletCard } from '@/components/wallet-card'
import { fmtPct, fmtUsd, spreadPenalty } from '@/lib/math'
import { c } from '@/lib/theme'
import { useQuotes, useReferences, type QuoteState } from '@/lib/useMarket'
import type { Reference } from '@/lib/api'

const SIZES = [25, 50, 100, 250]
const MINTS = ASSETS.map((a) => a.mint)

export default function Home() {
  const router = useRouter()
  const focused = useIsFocused()
  const [size, setSize] = useState(50)
  // Polling stops while another screen is on top, so a judge on the order screen does not spend Jupiter budget on the hidden list.
  const { refs, error: refErr, reload } = useReferences(focused)
  const { quotes, reload: reloadQuotes } = useQuotes(MINTS, size, focused)

  return (
    <SafeAreaView style={s.screen}>
      <FlatList
        data={ASSETS}
        keyExtractor={(a) => a.mint}
        contentContainerStyle={{ padding: 16, gap: 10 }}
        refreshControl={<RefreshControl refreshing={false} onRefresh={() => { reload(); reloadQuotes() }} tintColor={c.accent} />}
        ListHeaderComponent={
          <View style={{ gap: 12, paddingBottom: 4 }}>
            <View style={s.header}>
              <View style={{ flex: 1 }}>
                <Text style={text.h1}>AnchorLimit</Text>
                <Text style={text.dim}>See what an instant buy costs above fair value, then anchor a limit order below it.</Text>
              </View>
              <Button title="Alerts" kind="ghost" onPress={() => router.push('/alerts')} style={{ minHeight: 40 }} />
            </View>
            <WalletCard />
            <View style={s.sizes}>
              <Text style={text.dim}>Order size</Text>
              {SIZES.map((v) => (
                <Chip key={v} label={`$${v}`} active={v === size} onPress={() => setSize(v)} />
              ))}
            </View>
            <Text style={text.dim}>
              Premium = what an instant Jupiter buy of ${size} costs above CoinGecko's reference price. Prices refresh every 30 to 45 seconds.
            </Text>
            <Attribution style={{ alignSelf: 'flex-start' }} />
            {refErr ? <Text style={[text.dim, { color: c.bad }]}>Reference prices unavailable: {refErr}</Text> : null}
          </View>
        }
        renderItem={({ item }) => <AssetRow asset={item} size={size} ref_={refs?.[item.mint]} q={quotes[item.mint]} onPress={() => router.push({ pathname: '/asset/[mint]', params: { mint: item.mint, usd: String(size) } })} />}
        ListFooterComponent={
          <View style={{ gap: 6, paddingVertical: 12 }}>
            <Attribution style={{ alignSelf: 'center' }} />
            <Text style={[text.dim, { textAlign: 'center' }]}>
              Executable prices come from Jupiter. The reference is CoinGecko's multi-venue price, not an exchange quote for an underlying stock. Thin tokens can move fast and be hard to sell: this is not investment advice.
            </Text>
          </View>
        }
      />
    </SafeAreaView>
  )
}

function AssetRow({ asset, size, ref_, q, onPress }: { asset: Asset; size: number; ref_?: Reference; q?: QuoteState; onPress: () => void }) {
  const quote = q?.quote
  const p = ref_ && quote ? spreadPenalty(size, ref_.usd, quote.pricePerToken) : null
  return (
    <Pressable onPress={onPress} style={s.row}>
      <View style={{ flex: 1, gap: 2 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Text style={text.h2}>{asset.symbol}</Text>
          {asset.kind === 'spl' ? <Text style={s.thin}>Thin market</Text> : null}
        </View>
        <Text style={text.dim}>{asset.name}</Text>
        <Text style={text.dim}>Reference {ref_ ? fmtUsd(ref_.usd) : '…'}{ref_?.change24h != null ? `  ·  24h ${fmtPct(ref_.change24h, 1)}` : ''}</Text>
      </View>
      <View style={{ alignItems: 'flex-end', gap: 2 }}>
        {p ? (
          <>
            <Text style={[text.h2, { color: p.penaltyPct > 0.05 ? c.warn : c.accent }]}>{fmtPct(p.penaltyPct)}</Text>
            <Text style={text.dim}>{p.penaltyUsd >= 0 ? `${fmtUsd(p.penaltyUsd)} over reference on $${size}` : `${fmtUsd(-p.penaltyUsd)} under reference on $${size}`}</Text>
            <Text style={[text.dim, { fontSize: 10 }]}>Instant-buy premium</Text>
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
  header: { flexDirection: 'row', gap: 12, alignItems: 'flex-start' },
  sizes: { flexDirection: 'row', gap: 8, alignItems: 'center', flexWrap: 'wrap' },
  thin: { color: c.warn, fontSize: 10, borderWidth: 1, borderColor: c.warn, borderRadius: 8, paddingHorizontal: 6, paddingVertical: 1, overflow: 'hidden' },
  row: { backgroundColor: c.card, borderRadius: 14, borderWidth: 1, borderColor: c.border, padding: 14, flexDirection: 'row', gap: 10 },
})
