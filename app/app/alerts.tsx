import { useEffect, useState } from 'react'
import { ScrollView, StyleSheet, Text, View } from 'react-native'
import * as Haptics from 'expo-haptics'
import { Attribution, Button, Card, Chip, text } from '@/components/ui'
import { DEFAULT_ALERTS, THRESHOLDS, type AlertSettings } from '@/lib/alerts-logic'
import { useWallet } from '@/components/wallet-context'
import { useSeeker } from '@/components/seeker-badge'
import { BASE_WATCH, SEEKER_WATCH, watchLimit } from '@/lib/seeker'
import { SPREAD_CATEGORY, assetLink, loadSettings, requestPermission, runChecks, saveSettings, sendLocal, setupNotifications } from '@/lib/alerts'
import { ASSETS } from '@/constants/assets'
import { registerAlertTask } from '@/lib/background'
import { runSelfTest } from '@/lib/selftest'
import { notify } from '@/lib/confirm'
import { c } from '@/lib/theme'


export default function Alerts() {
  const [s, setS] = useState<AlertSettings>(DEFAULT_ALERTS)
  const [granted, setGranted] = useState<boolean | null>(null)
  const [busy, setBusy] = useState(false)
  const { address } = useWallet()
  const { isSeeker } = useSeeker(address)
  const limit = watchLimit(isSeeker)

  useEffect(() => {
    loadSettings().then(setS)
    setupNotifications().then(setGranted).catch(() => setGranted(false))
  }, [])

  const update = (next: AlertSettings) => {
    setS(next)
    saveSettings(next).catch(() => {})
    Haptics.selectionAsync().catch(() => {})
  }

  const enable = async () => {
    const ok = await requestPermission()
    setGranted(ok)
    if (!ok) notify('Notifications blocked', 'Allow notifications for AnchorLimit in Android settings to receive alerts.')
    else await registerAlertTask()
    return ok
  }

  const toggle = async (mint: string) => {
    const watched = { ...s.watched }
    if (mint in watched) delete watched[mint]
    else {
      if (Object.keys(watched).length >= limit) return notify('Alerts', isSeeker ? `You can watch up to ${SEEKER_WATCH} assets.` : `You can watch up to ${BASE_WATCH} assets. Connect a Seeker wallet with a Genesis Token to watch ${SEEKER_WATCH}.`)
      if (!granted && !(await enable())) return
      watched[mint] = 0.5
    }
    update({ ...s, watched })
  }

  const test = async () => {
    try {
      setBusy(true)
      if (!granted && !(await enable())) return
      // The test alert always carries a deep link, so tapping it opens an order screen even when no real premium alert is due.
      const first = Object.keys(s.watched)[0] ?? ASSETS[2].mint
      await sendLocal(
        'AnchorLimit test alert',
        'Alerts work. Tap this to open the order screen with an order prefilled. Nothing is placed or signed.',
        { url: assetLink(first, 50, 0.4) },
        SPREAD_CATEGORY,
      )
      const r = await runChecks(Date.now(), { forceFills: true })
      notify('Checked now', `Spread alerts sent: ${r.spreads}. Order fills announced: ${r.fills}.`)
    } catch (e: any) {
      notify('Alerts', e.message ?? String(e))
    } finally {
      setBusy(false)
    }
  }

  const diagnose = async () => {
    try {
      setBusy(true)
      const r = await runSelfTest()
      notify(r.ok ? 'Self-test passed' : 'Self-test found a problem', r.report)
    } finally {
      setBusy(false)
    }
  }

  const watching = Object.keys(s.watched).length

  return (
    <ScrollView contentContainerStyle={st.body}>
      <Card>
        <Text style={text.h2}>Premium alerts</Text>
        <Text style={text.dim}>
          Get a notification when the instant-buy premium on a watched asset reaches your threshold. Checks run while the app is open, and about every 15 minutes or more in the background (Android decides the exact timing).
        </Text>
        <Text style={text.dim}>Premiums are priced for a $50 buy, the size the app keeps fresh, so alerts cost almost nothing to check. Tapping an alert opens the order screen with the order prefilled. Nothing is placed until you sign.</Text>
      </Card>

      {ASSETS.map((a) => {
        const on = a.mint in s.watched
        return (
          <Card key={a.mint}>
            <View style={st.rowTop}>
              <View style={{ flex: 1 }}>
                <Text style={text.h2}>{a.symbol}</Text>
                <Text style={text.dim}>{a.name}</Text>
              </View>
              <Chip label={on ? 'Watching' : 'Watch'} active={on} onPress={() => toggle(a.mint)} />
            </View>
            {on ? (
              <View style={{ gap: 6 }}>
                <Text style={text.dim}>Alert when the premium is at least</Text>
                <View style={st.chips}>
                  {THRESHOLDS.map((t) => (
                    <Chip key={t} label={`${t}%`} active={s.watched[a.mint] === t} onPress={() => update({ ...s, watched: { ...s.watched, [a.mint]: t } })} />
                  ))}
                </View>
              </View>
            ) : null}
          </Card>
        )
      })}

      <Card>
        <Text style={text.h2}>Order fills</Text>
        <Text style={text.dim}>Notify me when one of my open orders fills. This keeps a Jupiter sign-in token in your phone's encrypted storage so the app can check your orders without opening your wallet. Disconnect your wallet to delete it.</Text>
        <Chip label={s.orderFills ? 'On' : 'Off'} active={s.orderFills} onPress={() => update({ ...s, orderFills: !s.orderFills })} />
      </Card>

      <Button title="Send test alert and check now" onPress={test} busy={busy} />
      <Button title="Run self-test" kind="ghost" onPress={diagnose} busy={busy} />
      <Text style={[text.dim, { textAlign: 'center' }]}>
        {granted === false ? 'Notifications are off for this app. ' : ''}Watching {watching} of {limit}{isSeeker ? ' (Seeker perk)' : ''}.
      </Text>
      <Attribution />
    </ScrollView>
  )
}

const st = StyleSheet.create({
  body: { padding: 16, gap: 12 },
  chips: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
  rowTop: { flexDirection: 'row', alignItems: 'center', gap: 10 },
})
