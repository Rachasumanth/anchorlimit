import nacl from 'tweetnacl'
import { getAddressDecoder } from '@solana/kit'
import { describe, expect, it } from 'vitest'
import { makeLocalMessage, verifyLocalSignature } from './localverify'

const kp = nacl.sign.keyPair()
const address = getAddressDecoder().decode(kp.publicKey)
const other = nacl.sign.keyPair()

describe('local wallet verification', () => {
  it('accepts a signature by the address over a message that names it', () => {
    const msg = makeLocalMessage(address)
    expect(verifyLocalSignature(address, msg, nacl.sign.detached(msg, kp.secretKey))).toBe(true)
  })
  it('rejects a signature by a different key', () => {
    const msg = makeLocalMessage(address)
    expect(verifyLocalSignature(address, msg, nacl.sign.detached(msg, other.secretKey))).toBe(false)
  })
  it('rejects a tampered message and a wrong-length signature', () => {
    const msg = makeLocalMessage(address)
    const sig = nacl.sign.detached(msg, kp.secretKey)
    const tampered = new Uint8Array(msg)
    tampered[tampered.length - 1] ^= 1
    expect(verifyLocalSignature(address, tampered, sig)).toBe(false)
    expect(verifyLocalSignature(address, msg, sig.slice(0, 63))).toBe(false)
  })
  it('rejects a message that does not name the address', () => {
    const msg = new TextEncoder().encode('hello world')
    expect(verifyLocalSignature(address, msg, nacl.sign.detached(msg, kp.secretKey))).toBe(false)
  })
  it('rejects a malformed address without throwing', () => {
    const msg = makeLocalMessage(address)
    expect(verifyLocalSignature('not-an-address', msg, nacl.sign.detached(msg, kp.secretKey))).toBe(false)
  })
  it('makes a different message each time (nonce)', () => {
    expect(new TextDecoder().decode(makeLocalMessage(address))).not.toBe(new TextDecoder().decode(makeLocalMessage(address)))
  })
})
