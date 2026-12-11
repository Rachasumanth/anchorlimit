import { useEffect, useState } from 'react'
import { ScrollView, StyleSheet, Text, View } from 'react-native'
import * as Haptics from 'expo-haptics'
import { ASSETS } from '@/constants/assets'
import { Attribution, Button, Card, Chip, text } from '@/components/ui'
import { DEFAULT_ALERTS, MAX_WATCHED, THRESHOLDS, type AlertSettings } from '@/lib/alerts-logic'
import { loadSettings, requestPermission, runChecks, saveSettings, sendLocal, setupNotifications } from '@/lib/alerts'
import { registerAlertTask } from '@/lib/background'
import { runSelfTest } from '@/lib/selftest'
import { notify } from '@/lib/confirm'
import { c } from '@/lib/theme'

const SIZES = [25, 50, 100]

export default function Alerts() {
  const [s, setS] = useState<AlertSettings>(DEFAULT_ALERTS)
  const [granted, setGranted] = useState<boolean | null>(null)
  const [busy, setBusy] = useState(false)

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
      if (Object.keys(watched).length >= MAX_WATCHED) return notify('Alerts', `You can watch up to ${MAX_WATCHED} assets.`)
      if (!granted && !(await enable())) return
      watched[mint] = 0.5
    }
    update({ ...s, watched })
  }

  const test = async () => {
    try {
      setBusy(true)
      if (!granted && !(await enable())) return
      await sendLocal('AnchorLimit test alert', 'Alerts work. You will be told when a watched spread crosses your threshold or an order fills.')
      const r = await runChecks()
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
        <Text style={text.h2}>Spread alerts</Text>
        <Text style={text.dim}>
          Get a notification when the instant-buy spread on a watched asset reaches your threshold. Checks run while the app is open, and about every 15 minutes or more in the background (Android decides the exact timing).
        </Text>
        <Text style={text.dim}>Order size used for pricing</Text>
        <View style={st.chips}>
          {SIZES.map((v) => (
            <Chip key={v} label={`$${v}`} active={s.sizeUsd === v} onPress={() => update({ ...s, sizeUsd: v })} />
          ))}
        </View>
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
                <Text style={text.dim}>Alert when the spread penalty is at least</Text>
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
        {granted === false ? 'Notifications are off for this app. ' : ''}Watching {watching} of {MAX_WATCHED}.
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
