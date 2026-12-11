import * as Haptics from 'expo-haptics'
import { useRef, useState } from 'react'
import { PanResponder, StyleSheet, View } from 'react-native'
import { c } from '@/lib/theme'

const THUMB = 32

/** One-thumb slider with a haptic tick on every step. Value is in the same unit as min/max/step (percent). */
export function AnchorSlider({ value, onChange, min = 0.1, max = 5, step = 0.1 }: { value: number; onChange: (v: number) => void; min?: number; max?: number; step?: number }) {
  const [width, setWidth] = useState(0)
  const last = useRef(value)
  const live = useRef({ width, min, max, step, onChange })
  live.current = { width, min, max, step, onChange }

  const fromX = (x: number) => {
    const { width: w, min: lo, max: hi, step: st } = live.current
    const span = Math.max(1, w - THUMB)
    const raw = lo + (Math.min(Math.max(x - THUMB / 2, 0), span) / span) * (hi - lo)
    return Math.min(hi, Math.max(lo, Math.round(raw / st) * st))
  }
  const emit = (v: number) => {
    const next = Number(v.toFixed(2))
    if (next === last.current) return
    last.current = next
    Haptics.selectionAsync().catch(() => {})
    live.current.onChange(next)
  }

  const pan = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: (e) => emit(fromX(e.nativeEvent.locationX)),
      onPanResponderMove: (e) => emit(fromX(e.nativeEvent.locationX)),
    }),
  ).current

  const frac = Math.min(1, Math.max(0, (value - min) / (max - min)))
  const left = frac * Math.max(0, width - THUMB)
  return (
    <View
      style={s.wrap}
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel="Anchor offset below reference price"
      accessibilityValue={{ min, max, now: value, text: `${value.toFixed(1)} percent` }}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={(e) => emit(Math.min(max, Math.max(min, value + (e.nativeEvent.actionName === 'increment' ? step : -step))))}
      {...pan.panHandlers}
    >
      <View style={s.track} pointerEvents="none" />
      <View style={[s.fill, { width: left + THUMB / 2 }]} pointerEvents="none" />
      <View style={[s.thumb, { left }]} pointerEvents="none" />
    </View>
  )
}

const s = StyleSheet.create({
  wrap: { height: 48, justifyContent: 'center' },
  track: { height: 6, borderRadius: 3, backgroundColor: c.border },
  fill: { position: 'absolute', left: 0, height: 6, borderRadius: 3, backgroundColor: c.accent },
  thumb: { position: 'absolute', top: 8, width: THUMB, height: THUMB, borderRadius: THUMB / 2, backgroundColor: c.accent, borderWidth: 3, borderColor: c.bg },
})
