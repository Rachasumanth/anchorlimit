import { describe, expect, it } from 'vitest'
import { Buffer } from 'buffer'
import sample from './deposit-sample.fixture.json'
import { assertSafeDeposit, parseTx, USDC_MINT } from './txguard'

const bytes = () => new Uint8Array(Buffer.from(sample.deposit.transaction, 'base64'))
const expectBase = {
  user: sample.owner,
  vault: sample.vault.vaultPubkey,
  inputMint: USDC_MINT,
  outputMint: 'XsoCS1TfEyfFhfvj8EtZ528L3CaKBDBRqRapnBbDF2W',
  amountBaseUnits: '11000000',
}

describe('txguard', () => {
  it('parses the live Jupiter deposit transaction', () => {
    const t = parseTx(bytes())
    expect(t.feePayer).toBe(sample.owner)
    expect(t.numSigs).toBe(3)
    expect(t.ixs.length).toBe(7)
  })
  it('accepts the live Jupiter deposit transaction', async () => {
    await expect(assertSafeDeposit(bytes(), expectBase)).resolves.toBeUndefined()
  })
  it('rejects a different amount', async () => {
    await expect(assertSafeDeposit(bytes(), { ...expectBase, amountBaseUnits: '12000000' })).rejects.toThrow(/amount/)
  })
  it('rejects a different vault', async () => {
    await expect(assertSafeDeposit(bytes(), { ...expectBase, vault: sample.owner })).rejects.toThrow(/Refusing/)
  })
  it('rejects another user as fee payer', async () => {
    await expect(assertSafeDeposit(bytes(), { ...expectBase, user: sample.vault.vaultPubkey })).rejects.toThrow(/Refusing/)
  })
})

import { base58Encode } from './trigger'
describe('base58Encode', () => {
  it('matches known vectors', () => {
    expect(base58Encode(new Uint8Array([0, 0, 1]))).toBe('112')
    expect(base58Encode(new TextEncoder().encode('hello world'))).toBe('StV1DL6CwTryKyV')
    expect(base58Encode(new Uint8Array(0))).toBe('')
  })
})
