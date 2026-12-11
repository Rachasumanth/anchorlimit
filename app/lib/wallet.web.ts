// Web debug wallet. Metro only resolves this file for web builds, so it can never be bundled into the Android APK.
// It holds a throwaway in-memory key to exercise the Jupiter auth and deposit flow in a desktop browser.
import nacl from 'tweetnacl'
import { getAddressDecoder } from '@solana/kit'

let kp: nacl.SignKeyPair | null = null
const addr = () => getAddressDecoder().decode(kp!.publicKey)

export const walletRestore = async (): Promise<string | null> => (kp ? addr() : null)
export const walletConnect = async (): Promise<string> => {
  kp ??= nacl.sign.keyPair()
  return addr()
}
export const walletDisconnect = async () => {
  kp = null
}
export const walletSignMessage = async (_a: string, m: Uint8Array) => nacl.sign.detached(m, kp!.secretKey)

export const walletSignTransaction = async (tx: Uint8Array): Promise<Uint8Array> => {
  // Legacy/v0 layout: shortvec sig count, 64-byte signature slots, message. Fill slot 0 (fee payer).
  let i = 0
  while (tx[i] & 0x80) i++
  const sigStart = i + 1
  const sigs = tx[0] & 0x7f
  const msg = tx.subarray(sigStart + 64 * sigs)
  const out = tx.slice()
  out.set(nacl.sign.detached(msg, kp!.secretKey), sigStart)
  return out
}

export const walletCapabilities = async () => null

export type MessageSource = { prepare: (address: string) => Promise<Uint8Array>; fallback: (address: string) => Uint8Array }
export type SignedMessage = { address: string; message: Uint8Array; signature: Uint8Array; usedFallback: boolean; prepareError: string | null }

async function signWith(src: MessageSource): Promise<SignedMessage> {
  const address = addr()
  let message: Uint8Array
  let usedFallback = false
  let prepareError: string | null = null
  try {
    message = await src.prepare(address)
  } catch (e) {
    usedFallback = true
    prepareError = e instanceof Error ? e.message : String(e)
    message = src.fallback(address)
  }
  return { address, message, signature: nacl.sign.detached(message, kp!.secretKey), usedFallback, prepareError }
}
export const walletConnectAndSign = async (src: MessageSource): Promise<SignedMessage> => {
  kp ??= nacl.sign.keyPair()
  return signWith(src)
}
export const walletSignChallenge = async (src: MessageSource): Promise<SignedMessage> => signWith(src)

export const walletName = 'Web debug wallet (throwaway key)'
