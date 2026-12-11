import { useEffect } from 'react'
import { AppState, Platform } from 'react-native'
import { runChecks } from '@/lib/alerts'
import { registerAlertTask } from '@/lib/background'

/** Runs alert checks every two minutes while the app is open and re-registers the background task on launch. */
export function AlertsRunner() {
  useEffect(() => {
    if (Platform.OS === 'web') return
    registerAlertTask()
    runChecks()
    const t = setInterval(() => {
      if (AppState.currentState === 'active') runChecks()
    }, 120_000)
    return () => clearInterval(t)
  }, [])
  return null
}
