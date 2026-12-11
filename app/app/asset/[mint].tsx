import { useLocalSearchParams, useRouter } from 'expo-router'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { KeyboardAvoidingView, Linking, Platform, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native'
import { assetByMint } from '@/constants/assets'
import { useWallet } from '@/components/wallet-context'
import { AnchorSlider } from '@/components/anchor-slider'
import { MarketChart, PoolInfo } from '@/components/market-chart'
import { Attribution, Button, Card, Chip, Row, text } from '@/components/ui'
import { getBalances, getQuote, getReferences, type Quote } from '@/lib/api'
import { confirm, notify } from '@/lib/confirm'
import { anchorComparison, anchorSavings, checkOrder, fmtPct, fmtTokens, fmtUsd, MAX_OFFSET_PCT, MIN_OFFSET_PCT, MIN_ORDER_USD, parseDecimal, spreadPenalty, triggerPriceFromOffset } from '@/lib/math'
import { c } from '@/lib/theme'
import { describeTouches, filterOutlierCandles, getMarket, outlierNote, triggerTouches, type MarketData } from '@/lib/market'
import { createOrder } from '@/lib/trigger'
import { useReferences } from '@/lib/useMarket'

const OFFSETS = ['0.2', '0.4', '0.8', '1.5']
const DAYS = [1, 7, 30]
const SLIPS = [50, 100, 300]

export default function OrderScreen() {
  const { mint, usd: usdParam, offset: offsetParam } = useLocalSearchParams<{ mint: string; usd?: string; offset?: string }>()
  const asset = assetByMint(String(mint))
  const router = useRouter()
  const { address, connect } = useWallet()
  const { refs } = useReferences()
  const [usdText, setUsdText] = useState(usdParam && parseDecimal(usdParam) >= MIN_ORDER_USD ? usdParam : '25')
  const [offsetText, setOffsetText] = useState(offsetParam && parseDecimal(offsetParam) >= MIN_OFFSET_PCT && parseDecimal(offsetParam) <= MAX_OFFSET_PCT ? offsetParam : '0.4')
  const [days, setDays] = useState(7)
  const [slip, setSlip] = useState(100)
  const [quote, setQuote] = useState<Quote | null>(null)
  const [quoteErr, setQuoteErr] = useState<string | null>(null)
  const [bal, setBal] = useState<{ sol: number; usdc: number } | null>(null)
  const [market, setMarket] = useState<MarketData | null>(null)
  const [marketErr, setMarketErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [connecting, setConnecting] = useState(false)
  const [done, setDone] = useState<{ id: string; tx: string } | null>(null)

  const usd = parseDecimal(usdText)
  const offset = parseDecimal(offsetText)
  const ref = asset ? refs?.[asset.mint]?.usd ?? null : null

  useEffect(() => {
    if (!asset || !(usd >= 1 && usd <= 100000)) return
    let live = true
    const run = () =>
      getQuote(asset.mint, usd)
        .then((q) => live && (setQuote(q), setQuoteErr(null)))
        .catch((e) => live && setQuoteErr(e.message))
    const t0 = setTimeout(run, 500)
    const t = setInterval(run, 30_000)
    return () => {
      live = false
      clearTimeout(t0)
      clearInterval(t)
    }
  }, [asset, usd])

  // Pool, liquidity and 7 days of hourly candles from CoinGecko's on-chain data, loaded once per visit (the proxy caches it for 5 minutes).
  useEffect(() => {
    if (!asset) return
    let live = true
    getMarket(asset.mint).then((m) => live && (setMarket(m), setMarketErr(null))).catch((e) => live && setMarketErr(e.message))
    return () => {
      live = false
    }
  }, [asset])

  const loadBal = useCallback(() => {
    if (address) getBalances(address).then(setBal).catch(() => setBal(null))
  }, [address])
  useEffect(loadBal, [loadBal])

  const trigger = useMemo(() => (ref != null && offset >= 0 ? Number(triggerPriceFromOffset(ref, offset).toPrecision(6)) : null), [ref, offset])
  const exec = quote && quote.usd === usd ? quote.pricePerToken : null
  const check = checkOrder({ usd, offsetPct: offset, usdcBalance: bal?.usdc ?? null, solBalance: bal?.sol ?? null, execPrice: exec, trigger })
  // Bad prints are removed before the chart and the touch count use the candles (see filterOutlierCandles).
  const cleaned = useMemo(() => (market ? filterOutlierCandles(market.candles) : null), [market])
  const touches = cleaned && trigger != null ? triggerTouches(cleaned.candles, trigger) : null
  const needsFunds = bal != null && (bal.usdc < MIN_ORDER_USD || bal.sol < 0.003)
  const ready = ref != null && exec != null && trigger != null && check.errors.length === 0

  if (!asset) return <Text style={text.body}>Unknown asset.</Text>
  const pen = ref != null && exec != null ? spreadPenalty(usd, ref, exec) : null
  const cmp = exec != null && trigger != null ? anchorComparison(usd, exec, trigger) : null
  const sav = exec != null && trigger != null && ref != null ? anchorSavings(usd, exec, trigger, ref) : null

  const connectOnly = async () => {
    try {
      setConnecting(true)
      await connect()
    } catch (e: any) {
      notify('Wallet', e.message ?? String(e))
    } finally {
      setConnecting(false)
    }
  }

  const place = async () => {
    try {
      setBusy(true)
      if (!address) return // the button reads "Connect wallet" in that case and never gets here; kept as a guard
      const wallet = address
      // Check funds right before anything is signed. An unfunded deposit makes Jupiter wait and leave a stuck order.
      const funds = await getBalances(wallet).catch(() => null)
      if (!funds) throw new Error('Could not check your wallet balance. Check your connection and try again.')
      setBal(funds)
      if (funds.usdc < usd) throw new Error(`Your wallet holds ${funds.usdc.toFixed(2)} USDC, less than the ${fmtUsd(usd)} order. Add USDC or lower the amount.`)
      if (funds.sol < 0.003) throw new Error(`Your wallet holds ${funds.sol.toFixed(4)} SOL. Add about 0.01 SOL to pay network fees.`)
      // Re-take the snapshot right before signing so the trigger is anchored to a fresh reference.
      const [fresh, q] = await Promise.all([getReferences(), getQuote(asset.mint, usd)])
      const r = fresh[asset.mint]?.usd
      if (!r) throw new Error('Reference price unavailable. Try again.')
      const trig = Number(triggerPriceFromOffset(r, offset).toPrecision(6))
      const again = checkOrder({ usd, offsetPct: offset, usdcBalance: funds.usdc, solBalance: funds.sol, execPrice: q.pricePerToken, trigger: trig })
      if (again.errors.length) throw new Error(again.errors[0])
      const ok = await confirm(
        'Place order?',
        `Buy ${asset.symbol} with ${fmtUsd(usd)} USDC when its price falls to ${fmtUsd(trig)} (CoinGecko reference ${fmtUsd(r)} − ${offset}%).\n\nYour USDC moves into your Jupiter-managed vault until the order fills, expires in ${days} day(s), or you cancel. Fill price is not guaranteed: slippage up to ${slip / 100}% applies.`,
        'Sign & place',
      )
      if (!ok) return
      const res = await createOrder({ address: wallet, asset, usd, triggerPriceUsd: trig, slippageBps: slip, expiresAt: Date.now() + days * 86_400_000 })
      setDone({ id: res.id, tx: res.txSignature })
      loadBal()
    } catch (e: any) {
      notify('Order not placed', e.message ?? String(e))
    } finally {
      setBusy(false)
    }
  }

  if (done)
    return (
      <ScrollView contentContainerStyle={s.body}>
        <Card>
          <Text style={text.h2}>Order placed</Text>
          <Text style={text.body}>Your {asset.symbol} limit order is live. It fills when the price reaches the trigger, within your slippage setting.</Text>
          <Row label="Order id" value={done.id.slice(0, 8)} />
          {done.tx ? <Button title="View deposit on Solscan" kind="ghost" onPress={() => Linking.openURL(`https://solscan.io/tx/${done.tx}`)} /> : null}
        </Card>
        <Button title="View your orders" onPress={() => router.replace('/orders')} />
      </ScrollView>
    )

  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
      <ScrollView contentContainerStyle={s.body} keyboardShouldPersistTaps="handled">
        <Text style={text.h1}>{asset.symbol}</Text>
        <Text style={text.dim}>{asset.name}</Text>

        <Card>
          <Text style={text.dim}>Amount to spend (USDC)</Text>
          <TextInput value={usdText} onChangeText={setUsdText} keyboardType="decimal-pad" style={s.input} placeholderTextColor={c.dim} />
          <Text style={text.dim}>
            Minimum ${MIN_ORDER_USD}.{bal ? ` Wallet: ${bal.usdc.toFixed(2)} USDC, ${bal.sol.toFixed(3)} SOL.` : ''}
          </Text>
        </Card>

        <Card>
          <Row label="CoinGecko Global Reference Price" value={ref != null ? fmtUsd(ref) : '…'} />
          <Row label={`Instant buy now (Jupiter, ${fmtUsd(usd || 0)})`} value={exec != null ? fmtUsd(exec) : quoteErr ? 'unavailable' : '…'} />
          {pen ? (
            <Row
              label="Instant-buy premium over reference"
              value={`${fmtPct(pen.penaltyPct)} (${pen.penaltyUsd >= 0 ? '' : '-'}${fmtUsd(Math.abs(pen.penaltyUsd))})`}
              color={pen.penaltyPct > 0.05 ? c.warn : c.accent}
            />
          ) : null}
          <Attribution style={{ marginTop: 6 }} />
        </Card>

        <Card>
          <Text style={text.h2}>Last 7 days on CoinGecko</Text>
          {market ? (
            <>
              <PoolInfo pool={market.pool} />
              <MarketChart candles={cleaned?.candles ?? market.candles} trigger={trigger} symbol={asset.symbol} />
              {cleaned && outlierNote(cleaned.removed) ? <Text style={text.dim}>{outlierNote(cleaned.removed)}</Text> : null}
              {touches ? <Text style={text.body}>{describeTouches(touches)}</Text> : null}
              <Text style={text.dim}>History only: it says nothing about whether this order will fill. The trigger line moves with the slider.</Text>
            </>
          ) : marketErr ? (
            <Text style={text.dim}>Chart unavailable right now ({marketErr}). Prices above still work.</Text>
          ) : (
            <Text style={text.dim}>Loading pool and price history…</Text>
          )}
        </Card>

        <Card>
          <Text style={text.h2}>Fair-Value Snapshot Limit (locked at signing)</Text>
          <Text style={text.dim}>Anchor offset below the reference price: {offsetText || '0'}%</Text>
          <AnchorSlider value={Math.min(5, Math.max(0.1, Number.isFinite(offset) ? offset : 0.4))} onChange={(v) => setOffsetText(String(v))} />
          <View style={s.chips}>
            {OFFSETS.map((o) => (
              <Chip key={o} label={`${o}%`} active={offsetText === o} onPress={() => setOffsetText(o)} />
            ))}
          </View>
          <TextInput value={offsetText} onChangeText={setOffsetText} keyboardType="decimal-pad" style={s.input} />
          {trigger != null && ref != null ? (
            <Text style={[text.body, { color: c.accent }]}>
              CoinGecko Reference ({fmtUsd(ref)}) − {offsetText || '0'}% → Fixed Trigger: {fmtUsd(trigger)}
            </Text>
          ) : null}
          {cmp ? (
            <Text style={text.dim}>
              Trigger is {cmp.belowNowPct.toFixed(2)}% below the instant-buy price. At the trigger, {fmtUsd(usd)} buys about {fmtTokens(cmp.tokensAtTrigger)} {asset.symbol} instead of {fmtTokens(cmp.tokensNow)} now.
            </Text>
          ) : null}
          {sav && sav.extraTokens > 0 ? (
            <Text style={[text.body, { color: c.accent }]}>
              If it fills at the trigger you get {fmtTokens(sav.extraTokens)} more {asset.symbol} than buying now ({fmtPct(sav.extraPct)}, about {fmtUsd(sav.extraUsdAtRef)} at the reference price).
            </Text>
          ) : null}
          <Text style={text.dim}>The slider covers 0.1% to 5%; type a value up to {MAX_OFFSET_PCT}% for a deeper offset. The trigger is fixed when you sign. Use Re-Anchor on the Orders screen to move it.</Text>
        </Card>

        <Card>
          <Text style={text.dim}>Expires after</Text>
          <View style={s.chips}>
            {DAYS.map((d) => (
              <Chip key={d} label={`${d} day${d > 1 ? 's' : ''}`} active={days === d} onPress={() => setDays(d)} />
            ))}
          </View>
          <Text style={text.dim}>Max slippage at execution</Text>
          <View style={s.chips}>
            {SLIPS.map((v) => (
              <Chip key={v} label={`${v / 100}%`} active={slip === v} onPress={() => setSlip(v)} />
            ))}
          </View>
        </Card>

        <Card style={{ borderColor: c.warn }}>
          <Text style={[text.body, { color: c.warn, fontWeight: '600' }]}>Before you sign</Text>
          <Text style={text.dim}>
            • Your USDC is deposited into a vault managed by Jupiter (Privy custody), not held by AnchorLimit. AnchorLimit never has your keys.{'\n'}
            • The trigger price is a snapshot. It does not follow the market after you sign.{'\n'}
            • When triggered, Jupiter swaps at market within your slippage. The received amount is not fixed.{'\n'}
            • Trigger uses Jupiter's own USD price feed, which can differ slightly from CoinGecko.
          </Text>
        </Card>

        {check.errors.map((e) => (
          <Text key={e} style={[text.body, { color: c.bad }]}>{e}</Text>
        ))}
        {check.warnings.map((e) => (
          <Text key={e} style={[text.body, { color: c.warn }]}>{e}</Text>
        ))}
        {quoteErr ? <Text style={[text.body, { color: c.bad }]}>Live quote unavailable: {quoteErr}</Text> : null}

        {address && needsFunds ? (
          <Card style={{ borderColor: c.warn }}>
            <Text style={[text.body, { color: c.warn, fontWeight: '600' }]}>This wallet cannot place the order yet</Text>
            <Text style={text.dim}>
              A real order needs at least ${MIN_ORDER_USD} USDC and about 0.01 SOL for network fees in the connected wallet. It holds {bal!.usdc.toFixed(2)} USDC and {bal!.sol.toFixed(4)} SOL. Nothing was signed and nothing was sent. You can still explore the data, set alerts and verify your wallet for free.
            </Text>
          </Card>
        ) : null}

        {address ? (
          <Button title="Sign & place order" onPress={place} busy={busy} disabled={!ready} />
        ) : (
          <Button title="Connect wallet" onPress={connectOnly} busy={connecting} />
        )}
        <Text style={[text.dim, { textAlign: 'center' }]}>Your wallet will ask you to approve the USDC deposit. If your Jupiter session has expired, it first asks for one free message signature.</Text>
      </ScrollView>
    </KeyboardAvoidingView>
  )
}

const s = StyleSheet.create({
  body: { padding: 16, gap: 12 },
  chips: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
  input: { borderWidth: 1, borderColor: c.border, borderRadius: 10, color: c.text, fontSize: 18, paddingHorizontal: 12, paddingVertical: 10 },
})
