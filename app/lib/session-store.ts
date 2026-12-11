// The one place the Jupiter refresh token lives (Android Keystore through expo-secure-store).
// Both the foreground session (trigger.ts) and the background alert check (alerts.ts) read and write it here, so a
// token rotated by one is never stale in the other.
import * as SecureStore from 'expo-secure-store'

const KEY = 'anchorlimit.jwt.refresh.v1'

type Stored = { address: string; refreshToken: string }

async function read(): Promise<Stored | null> {
  try {
    const raw = await SecureStore.getItemAsync(KEY)
    const v = raw ? (JSON.parse(raw) as Partial<Stored>) : null
    return v && typeof v.address === 'string' && typeof v.refreshToken === 'string' ? (v as Stored) : null
  } catch {
    return null
  }
}

/** The stored refresh token, only if it belongs to `address` (or to anyone when `address` is omitted). */
export async function loadRefreshToken(address?: string): Promise<{ address: string; refreshToken: string } | null> {
  const v = await read()
  return v && (!address || v.address === address) ? v : null
}

export async function saveRefreshToken(address: string, refreshToken: string | null | undefined): Promise<void> {
  if (!refreshToken) return
  try {
    await SecureStore.setItemAsync(KEY, JSON.stringify({ address, refreshToken } satisfies Stored))
  } catch {
    // Without storage the app still works; background fill alerts just cannot refresh the session.
  }
}

export async function clearRefreshToken(): Promise<void> {
  try {
    await SecureStore.deleteItemAsync(KEY)
  } catch {
    // Nothing to clear.
  }
}
