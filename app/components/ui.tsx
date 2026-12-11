import { ReactNode } from 'react'
import { ActivityIndicator, Linking, Pressable, StyleSheet, Text, View, ViewStyle } from 'react-native'
import { c } from '@/lib/theme'

export function Button({ title, onPress, disabled, busy, kind = 'primary', style }: { title: string; onPress: () => void; disabled?: boolean; busy?: boolean; kind?: 'primary' | 'ghost' | 'danger'; style?: ViewStyle }) {
  const off = disabled || busy
  return (
    <Pressable
      accessibilityRole="button"
      onPress={off ? undefined : onPress}
      style={[s.btn, kind === 'primary' && s.btnPrimary, kind === 'ghost' && s.btnGhost, kind === 'danger' && s.btnDanger, off && { opacity: 0.45 }, style]}
    >
      {busy ? <ActivityIndicator color={kind === 'primary' ? c.accentText : c.text} /> : <Text style={[s.btnText, kind === 'primary' && { color: c.accentText }, kind === 'danger' && { color: c.bad }]}>{title}</Text>}
    </Pressable>
  )
}

export function Card({ children, style }: { children: ReactNode; style?: ViewStyle }) {
  return <View style={[s.card, style]}>{children}</View>
}

export function Row({ label, value, color }: { label: string; value: string; color?: string }) {
  return (
    <View style={s.row}>
      <Text style={s.rowLabel}>{label}</Text>
      <Text style={[s.rowValue, color ? { color } : null]}>{value}</Text>
    </View>
  )
}

export function Chip({ label, active, onPress }: { label: string; active: boolean; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={[s.chip, active && s.chipActive]}>
      <Text style={[s.chipText, active && { color: c.accentText }]}>{label}</Text>
    </Pressable>
  )
}

/** CoinGecko attribution, using the wording from CoinGecko's attribution guide. Shown next to every place its data appears. */
export function Attribution({ style, label = 'Price data by CoinGecko' }: { style?: ViewStyle; label?: string }) {
  return (
    <Pressable onPress={() => Linking.openURL('https://www.coingecko.com/?utm_source=anchorlimit&utm_medium=referral')} style={style}>
      <Text style={s.attr}>{label}</Text>
    </Pressable>
  )
}

export const text = StyleSheet.create({
  h1: { color: c.text, fontSize: 26, fontWeight: '700' },
  h2: { color: c.text, fontSize: 17, fontWeight: '600' },
  body: { color: c.text, fontSize: 14, lineHeight: 20 },
  dim: { color: c.dim, fontSize: 12, lineHeight: 17 },
})

const s = StyleSheet.create({
  btn: { minHeight: 48, borderRadius: 12, paddingHorizontal: 18, alignItems: 'center', justifyContent: 'center' },
  btnPrimary: { backgroundColor: c.accent },
  btnGhost: { borderWidth: 1, borderColor: c.border },
  btnDanger: { borderWidth: 1, borderColor: c.bad },
  btnText: { color: c.text, fontSize: 15, fontWeight: '600' },
  card: { backgroundColor: c.card, borderRadius: 14, borderWidth: 1, borderColor: c.border, padding: 14, gap: 8 },
  row: { flexDirection: 'row', justifyContent: 'space-between', gap: 12 },
  rowLabel: { color: c.dim, fontSize: 13, flexShrink: 1 },
  rowValue: { color: c.text, fontSize: 13, fontWeight: '600', textAlign: 'right', flexShrink: 1 },
  chip: { paddingVertical: 8, paddingHorizontal: 14, borderRadius: 20, borderWidth: 1, borderColor: c.border },
  chipActive: { backgroundColor: c.accent, borderColor: c.accent },
  chipText: { color: c.text, fontSize: 13, fontWeight: '600' },
  attr: { color: c.dim, fontSize: 12, textDecorationLine: 'underline', textAlign: 'center' },
})
