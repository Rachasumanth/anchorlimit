// Web debug builds have no background tasks.
export const ALERT_TASK = 'anchorlimit-alert-check'
export async function registerAlertTask(): Promise<void> {}
