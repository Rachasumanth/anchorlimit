import { useRouter } from 'expo-router'
import { useCallback, useEffect, useState } from 'react'
import { RefreshControl, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native'
import { assetByMint } from '@/constants/assets'
import { useWallet } from '@/components/wallet-context'
import { Attribution, Button, Card, Chip, Row, text } from '@/components/ui'
import { getQuote, getReferences } from '@/lib/api'
import { confirm, notify } from '@/lib/confirm'
import { checkOrder, fmtTokens, fmtUsd, MAX_OFFSET_PCT, MIN_OFFSET_PCT, parseDecimal, triggerPriceFromOffset } from '@/lib/math'
import { c } from '@/lib/theme'
import { cancelOrder, listOrders, reAnchor, type Order } from '@/lib/trigger'

const STATE_LABEL: Record<string, string> = {
  open: 'Open',
  pending: 'Waiting for deposit (no funds moved yet)',
  executing: 'Executing',
  pending_withdraw: 'Withdrawing',
  ready_to_cancel: 'Cancelling',
  filled: 'Filled',
  cancelled: 'Cancelled',
  expired: 'Expired',
  failed: 'Failed',
}

/** A deposit Jupiter never saw leaves an order stuck in 'pending'. It holds no money, so it is hidden after 10 minutes. */
const isStaleGhost = (o: Order) => o.orderState === 'pending' && Date.now() - o.createdAt > 10 * 60_000

export default function Orders() {
  const { address, connect, disconnect } = useWallet()
  const router = useRouter()
  const [tab, setTab] = useState<'active' | 'past'>('active')
  const [orders, setOrders] = useState<Order[] | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)

  const load = useCallback(async () => {
    if (!address) return
    setLoading(true)
    try {
      setOrders(await listOrders(address, tab))
      setErr(null)
    } catch (e: any) {
      setErr(e.message)
    } finally {
      setLoading(false)
    }
  }, [address, tab])

  useEffect(() => {
    setOrders(null)
    load()
  }, [load])

  if (!address)
    return (
      <View style={s.center}>
        <Text style={text.body}>Connect your wallet to see your orders.</Text>
        <Button title="Connect wallet" onPress={() => connect().catch((e) => notify('Wallet', e.message))} />
      </View>
    )

  return (
    <ScrollView contentContainerStyle={s.body} refreshControl={<RefreshControl refreshing={loading} onRefresh={load} tintColor={c.accent} />}>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <Chip label="Open" active={tab === 'active'} onPress={() => setTab('active')} />
        <Chip label="History" active={tab === 'past'} onPress={() => setTab('past')} />
      </View>
      {err ? <Text style={[text.body, { color: c.bad }]}>{err}</Text> : null}
      {orders && orders.length === 0 ? <Text style={text.dim}>{tab === 'active' ? 'No open orders.' : 'No past orders.'}</Text> : null}
      {orders?.filter((o) => !isStaleGhost(o)).map((o) => <OrderCard key={o.id} o={o} address={address} onChanged={load} />)}
      {orders && orders.length === 0 && tab === 'active' ? <Button title="Browse assets" kind="ghost" onPress={() => router.replace('/')} /> : null}
      <Text style={text.dim}>Funds in open orders sit in your Jupiter-managed vault. Cancelling returns them to your wallet.</Text>
      <Button title={`Disconnect wallet (${address.slice(0, 4)}…${address.slice(-4)})`} kind="ghost" onPress={async () => { await disconnect(); router.replace('/') }} />
      <Attribution />
    </ScrollView>
  )
}

function OrderCard({ o, address, onChanged }: { o: Order; address: string; onChanged: () => void }) {
  const asset = assetByMint(o.outputMint)
  const usd = Number(o.initialInputAmount) / 1e6
  const [panel, setPanel] = useState(false)
  const [offsetText, setOffsetText] = useState('0.4')
  const [newTrig, setNewTrig] = useState<{ ref: number; trig: number; exec: number } | null>(null)
  const [busy, setBusy] = useState(false)
  const isOpen = o.orderState === 'open'
  const filled = o.outputAmount && asset ? Number(o.outputAmount) / 10 ** asset.decimals : null

  const preview = async () => {
    if (!asset) return
    const off = parseDecimal(offsetText)
    if (!(off >= MIN_OFFSET_PCT && off <= MAX_OFFSET_PCT)) return notify('Re-anchor', `Offset must be between ${MIN_OFFSET_PCT}% and ${MAX_OFFSET_PCT}%.`)
    try {
      setBusy(true)
      const [refs, q] = await Promise.all([getReferences(), getQuote(asset.mint, Math.max(usd, 1))])
      const ref = refs[asset.mint]?.usd
      if (!ref) throw new Error('Reference price unavailable.')
      const trig = Number(triggerPriceFromOffset(ref, off).toPrecision(6))
      const chk = checkOrder({ usd: Math.max(usd, 11), offsetPct: off, usdcBalance: null, solBalance: null, execPrice: q.pricePerToken, trigger: trig })
      if (chk.errors.length) throw new Error(chk.errors[0])
      setNewTrig({ ref, trig, exec: q.pricePerToken })
    } catch (e: any) {
      notify('Re-anchor', e.message)
    } finally {
      setBusy(false)
    }
  }

  const apply = async () => {
    if (!newTrig) return
    const ok = await confirm('Re-anchor order?', `Move the trigger from ${o.triggerPriceUsd != null ? fmtUsd(o.triggerPriceUsd) : '?'} to ${fmtUsd(newTrig.trig)} (CoinGecko reference ${fmtUsd(newTrig.ref)} − ${offsetText}%). Your deposit stays in the vault.`, 'Re-anchor')
    if (!ok) return
    try {
      setBusy(true)
      await reAnchor(address, o.id, newTrig.trig)
      setPanel(false)
      setNewTrig(null)
      onChanged()
    } catch (e: any) {
      notify('Re-anchor failed', e.message)
    } finally {
      setBusy(false)
    }
  }

  const cancel = async () => {
    const ok = await confirm('Cancel order?', `Your ${fmtUsd(usd)} USDC returns from the vault to your wallet. You approve one transaction in your wallet.`, 'Cancel order')
    if (!ok) return
    try {
      setBusy(true)
      await cancelOrder(address, o.id)
      onChanged()
    } catch (e: any) {
      notify('Cancel failed', e.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
        <Text style={text.h2}>Buy {asset?.symbol ?? o.outputMint.slice(0, 6)}</Text>
        <Text style={[text.body, { color: o.orderState === 'filled' ? c.accent : o.orderState === 'open' ? c.text : c.dim }]}>{STATE_LABEL[o.orderState] ?? o.orderState}</Text>
      </View>
      <Row label="Amount" value={fmtUsd(usd)} />
      <Row label="Trigger (buy when price ≤)" value={o.triggerPriceUsd != null ? fmtUsd(o.triggerPriceUsd) : '-'} />
      <Row label="Expires" value={new Date(o.expiresAt).toLocaleString()} />
      {filled != null && asset ? <Row label="Received" value={`${fmtTokens(filled)} ${asset.symbol}`} color={c.accent} /> : null}

      {isOpen ? (
        <View style={{ gap: 8, marginTop: 4 }}>
          {panel ? (
            <View style={{ gap: 8 }}>
              <Text style={text.dim}>New offset below live CoinGecko reference (%)</Text>
              <TextInput value={offsetText} onChangeText={(t) => { setOffsetText(t); setNewTrig(null) }} keyboardType="decimal-pad" style={s.input} />
              {newTrig ? (
                <Text style={[text.body, { color: c.accent }]}>
                  CoinGecko Reference ({fmtUsd(newTrig.ref)}) − {offsetText}% → Fixed Trigger: {fmtUsd(newTrig.trig)}
                </Text>
              ) : null}
              {newTrig ? <Button title="Apply new trigger" onPress={apply} busy={busy} /> : <Button title="Preview new trigger" onPress={preview} busy={busy} />}
            </View>
          ) : (
            <Button title="Re-Anchor to Live Fair Value" kind="ghost" onPress={() => setPanel(true)} />
          )}
          <Button title="Cancel order" kind="danger" onPress={cancel} busy={busy && !panel} />
        </View>
      ) : null}
    </Card>
  )
}

const s = StyleSheet.create({
  body: { padding: 16, gap: 12 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 14, padding: 24 },
  input: { borderWidth: 1, borderColor: c.border, borderRadius: 10, color: c.text, fontSize: 16, paddingHorizontal: 12, paddingVertical: 8 },
})
