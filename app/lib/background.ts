// Registers the Android background task that runs alert checks while the app is closed.
// Imported once from the root layout so the task is defined at module scope, as expo-task-manager requires.
import * as BackgroundTask from 'expo-background-task'
import * as TaskManager from 'expo-task-manager'
import { runChecks } from './alerts'

export const ALERT_TASK = 'anchorlimit-alert-check'

if (!TaskManager.isTaskDefined(ALERT_TASK)) {
  TaskManager.defineTask(ALERT_TASK, async () => {
    try {
      await runChecks()
      return BackgroundTask.BackgroundTaskResult.Success
    } catch {
      return BackgroundTask.BackgroundTaskResult.Failed
    }
  })
}

export async function registerAlertTask(): Promise<void> {
  try {
    if ((await BackgroundTask.getStatusAsync()) !== BackgroundTask.BackgroundTaskStatus.Available) return
    if (await TaskManager.isTaskRegisteredAsync(ALERT_TASK)) return
    await BackgroundTask.registerTaskAsync(ALERT_TASK, { minimumInterval: 15 })
  } catch {
    // Background scheduling is best effort; foreground checks still run.
  }
}
