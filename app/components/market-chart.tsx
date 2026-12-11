import { useMemo, useState } from 'react'
import { Linking, Pressable, StyleSheet, Text, View, type LayoutChangeEvent } from 'react-native'
import { Row } from '@/components/ui'
import { c } from '@/lib/theme'
import { chartSummary, fmtPrice, liquidityLabel, rangeWithTrigger, sparkPoints, spanCaption, type Candle, type Pool } from '@/lib/market'

const HEIGHT = 96
const BAR_SLOT = 3 // target px per bar including its 1 px gap; bars stretch to fill the width
const LABEL_H = 14
const COINGECKO_URL = 'https://www.coingecko.com/?utm_source=anchorlimit&utm_medium=referral'

/** Hourly closes as thin bars with the trigger as a horizontal line. The parent supplies the surrounding Card. */
export function MarketChart({ candles, trigger, symbol }: { candles: Candle[]; trigger: number | null | undefined; symbol: string }) {
  const [width, setWidth] = useState(0)
  const onLayout = (e: LayoutChangeEvent) => setWidth(Math.floor(e.nativeEvent.layout.width))
  const points = useMemo(() => sparkPoints(candles, Math.floor(width / BAR_SLOT)), [candles, width])
  const range = useMemo(() => rangeWithTrigger(points, trigger), [points, trigger])

  if (candles.length === 0) {
    return (
      <View style={s.wrap}>
        <Text style={s.empty}>No chart data</Text>
        <Source />
      </View>
    )
  }

  const span = range.max - range.min
  const shownTrigger = range.triggerY !== null && typeof trigger === 'number' ? trigger : null
  const lineTop = range.triggerY === null ? 0 : Math.min(HEIGHT - 1, Math.max(0, Math.round((1 - range.triggerY) * (HEIGHT - 1))))
  const labelAbove = lineTop >= LABEL_H
  return (
    <View style={s.wrap} accessible accessibilityRole="image" accessibilityLabel={chartSummary(candles, trigger, symbol)}>
      <View style={s.plot} onLayout={onLayout}>
        {width === 0 ? null : (
          <>
            <View style={s.bars}>
              {points.map((p, i) => (
                <View key={i} style={[s.bar, { height: Math.max(2, Math.round(((p - range.min) / span) * HEIGHT)) }]} />
              ))}
            </View>
            {shownTrigger === null || range.triggerY === null ? null : (
              <>
                <View style={[s.line, { top: lineTop }]} />
                <Text numberOfLines={1} style={[s.tag, s.triggerTag, { top: labelAbove ? lineTop - LABEL_H : lineTop + 2, maxWidth: width * 0.55 }]}>
                  trigger {fmtPrice(shownTrigger)}
                </Text>
              </>
            )}
            <Text numberOfLines={1} style={[s.tag, s.axisTag, { top: 0, maxWidth: width * 0.4 }]}>
              {fmtPrice(range.max)}
            </Text>
            <Text numberOfLines={1} style={[s.tag, s.axisTag, { bottom: 0, maxWidth: width * 0.4 }]}>
              {fmtPrice(range.min)}
            </Text>
          </>
        )}
      </View>
      <Text style={s.caption}>{spanCaption(candles.length)}</Text>
      <Source />
    </View>
  )
}

function Source() {
  return (
    <Pressable accessibilityRole="link" onPress={() => Linking.openURL(COINGECKO_URL)}>
      <Text style={s.attr}>Chart data by CoinGecko</Text>
    </Pressable>
  )
}

/** Pool name, DEX, liquidity and 24h volume. */
export function PoolInfo({ pool }: { pool: Pool }) {
  return (
    <View style={s.info}>
      <Row label="Pool" value={pool.dex ? `${pool.name} on ${pool.dex}` : pool.name} />
      <Row label="Liquidity / 24h volume" value={`${liquidityLabel(pool.liquidityUsd)} / ${liquidityLabel(pool.volume24hUsd)}`} />
    </View>
  )
}

const s = StyleSheet.create({
  wrap: { gap: 6 },
  plot: { height: HEIGHT, overflow: 'hidden' },
  bars: { flexDirection: 'row', alignItems: 'flex-end', height: HEIGHT, opacity: 0.6 },
  bar: { flex: 1, marginHorizontal: 0.5, backgroundColor: c.accent },
  line: { position: 'absolute', left: 0, right: 0, height: 1, backgroundColor: c.warn },
  tag: { position: 'absolute', fontSize: 11, lineHeight: LABEL_H, paddingHorizontal: 3, borderRadius: 3, backgroundColor: c.card },
  triggerTag: { left: 0, color: c.warn },
  axisTag: { right: 0, color: c.dim },
  caption: { color: c.dim, fontSize: 11 },
  empty: { color: c.dim, fontSize: 12 },
  attr: { color: c.dim, fontSize: 12, textDecorationLine: 'underline' },
  info: { gap: 8 },
})
