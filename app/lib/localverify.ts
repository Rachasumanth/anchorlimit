// On-device check of a wallet signature, used when Jupiter or the proxy cannot be reached. It proves the connected wallet
// controls the address (ed25519 over a message that names the address), without any server.
import nacl from 'tweetnacl'
import { getAddressEncoder } from '@solana/kit'

/** A short, human-readable message. It names the address and carries a random nonce, so a signature cannot be replayed elsewhere. */
export function makeLocalMessage(address: string, nonce: string = randomNonce(), now: Date = new Date()): Uint8Array {
  const text = `AnchorLimit wallet check\nWallet: ${address}\nNonce: ${nonce}\nTime: ${now.toISOString()}\nThis signs a message only. It sends no transaction and moves no funds.`
  return new TextEncoder().encode(text)
}

function randomNonce(): string {
  const bytes = new Uint8Array(12)
  const g = (globalThis as { crypto?: { getRandomValues?: (a: Uint8Array) => Uint8Array } }).crypto
  if (g?.getRandomValues) g.getRandomValues(bytes)
  else for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256)
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
}

/** True only if `signature` is a valid ed25519 signature of `message` by the key behind `address`, and the message names that address. */
export function verifyLocalSignature(address: string, message: Uint8Array, signature: Uint8Array): boolean {
  try {
    if (signature.length !== 64) return false
    if (!new TextDecoder().decode(message).includes(address)) return false
    const pub = new Uint8Array(getAddressEncoder().encode(address as Parameters<ReturnType<typeof getAddressEncoder>['encode']>[0]))
    return nacl.sign.detached.verify(message, signature, pub)
  } catch {
    return false
  }
}
