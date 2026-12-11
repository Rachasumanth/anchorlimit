import AsyncStorage from '@react-native-async-storage/async-storage'
import * as Notifications from 'expo-notifications'
import { useRouter } from 'expo-router'
import { useEffect, useRef } from 'react'
import { Platform } from 'react-native'
import { parseLink } from '@/lib/deeplink'

const HANDLED_KEY = 'anchorlimit.notification.handled.v1'

/**
 * Opens the screen a notification points at. Handles a tap while the app is running and a cold start from a tap
 * (the system launches the app and the response is read once the router is ready). Only prefills; never places an order.
 */
export function NotificationLinks() {
  const router = useRouter()
  const routerRef = useRef(router)
  routerRef.current = router

  useEffect(() => {
    if (Platform.OS === 'web') return
    let alive = true
    const open = async (response: Notifications.NotificationResponse) => {
      const id = response.notification.request.identifier
      const route = parseLink(response.notification.request.content.data?.url)
      if (!route) return
      if ((await AsyncStorage.getItem(HANDLED_KEY).catch(() => null)) === id) return
      await AsyncStorage.setItem(HANDLED_KEY, id).catch(() => {})
      // On a cold start the navigator may not be mounted yet, so retry briefly.
      for (let i = 0; i < 15 && alive; i++) {
        try {
          routerRef.current.push(route.path === '/orders' ? '/orders' : { pathname: '/asset/[mint]', params: route.params })
          return
        } catch {
          await new Promise((r) => setTimeout(r, 200))
        }
      }
    }
    Notifications.getLastNotificationResponseAsync().then((r) => r && open(r)).catch(() => {})
    const sub = Notifications.addNotificationResponseReceivedListener((r) => void open(r))
    return () => {
      alive = false
      sub.remove()
    }
  }, [])
  return null
}
