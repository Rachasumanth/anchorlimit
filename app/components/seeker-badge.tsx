import { useEffect, useState } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { c } from '@/lib/theme'
import { getSeekerStatus } from '@/lib/seeker'

/** Seeker ownership for a wallet address. `loading` is true until the first check finishes; a failed check reads as not a Seeker. */
export function useSeeker(address: string | null | undefined) {
  const [state, setState] = useState<{ address: string | null | undefined; isSeeker: boolean }>({ address: undefined, isSeeker: false })
  useEffect(() => {
    if (!address) return
    let live = true
    getSeekerStatus(address).then((r) => {
      if (live) setState({ address, isSeeker: r.isSeeker })
    })
    return () => {
      live = false
    }
  }, [address])
  const loading = !!address && state.address !== address
  return { isSeeker: !!address && state.address === address && state.isSeeker, loading }
}

/** Small pill shown only for Seeker holders. Renders nothing otherwise, so the layout never shifts. */
export function SeekerBadge({ address }: { address: string | null | undefined }) {
  const { isSeeker } = useSeeker(address)
  if (!isSeeker) return null
  return (
    <View style={s.pill} accessible accessibilityLabel="Seeker verified: this wallet holds a Seeker Genesis Token">
      <Text style={s.text}>Seeker verified</Text>
    </View>
  )
}

const s = StyleSheet.create({
  pill: { alignSelf: 'flex-start', borderRadius: 20, borderWidth: 1, borderColor: c.accent, paddingVertical: 3, paddingHorizontal: 10 },
  text: { color: c.accent, fontSize: 12, fontWeight: '600' },
})
