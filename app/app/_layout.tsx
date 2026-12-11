import { Stack } from 'expo-router'
import { StatusBar } from 'expo-status-bar'
import '@/lib/background'
import { AlertsRunner } from '@/components/alerts-runner'
import { NotificationLinks } from '@/components/notification-links'
import { WalletProvider } from '@/components/wallet-context'
import { c } from '@/lib/theme'

export default function RootLayout() {
  return (
    <WalletProvider>
      <Stack screenOptions={{ headerStyle: { backgroundColor: c.bg }, headerTintColor: c.text, contentStyle: { backgroundColor: c.bg } }}>
        <Stack.Screen name="index" options={{ headerShown: false }} />
        <Stack.Screen name="asset/[mint]" options={{ title: 'Place anchored order' }} />
        <Stack.Screen name="orders" options={{ title: 'Your orders' }} />
        <Stack.Screen name="alerts" options={{ title: 'Alerts' }} />
      </Stack>
      <AlertsRunner />
      <NotificationLinks />
      <StatusBar style="light" />
    </WalletProvider>
  )
}
