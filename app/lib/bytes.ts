import { Base64 } from 'js-base64'

export const toB64 = (b: Uint8Array): string => Base64.fromUint8Array(b)
export const fromB64 = (s: string): Uint8Array => Base64.toUint8Array(s)

/** Wallets return either the bare 64-byte signature or message||signature. Jupiter needs the signature alone. */
export function extractSignature(signed: Uint8Array): Uint8Array {
  if (signed.length < 64) throw new Error('Wallet returned an invalid signature')
  return signed.slice(signed.length - 64)
}
