// Inspects transactions returned by the Jupiter Trigger API before the wallet signs them.
// The proxy and Jupiter are trusted for pricing, not for moving funds: a bad transaction must be rejected here.
import { getAddressDecoder, getAddressEncoder, getProgramDerivedAddress, address } from '@solana/kit'

export const SYSTEM = '11111111111111111111111111111111'
export const TOKEN = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA'
export const TOKEN_2022 = 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb'
export const ATA_PROGRAM = 'ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL'
export const COMPUTE_BUDGET = 'ComputeBudget111111111111111111111111111111'
export const USDC_MINT = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v'
const MAX_CREATE_LAMPORTS = 10_000_000n // 0.01 SOL ceiling for any account creation

export type Ix = { program: string; accounts: string[]; data: Uint8Array }
export type ParsedTx = { numSigs: number; requiredSigners: string[]; feePayer: string; ixs: Ix[]; hasLookups: boolean }

function shortvec(b: Uint8Array, o: { i: number }): number {
  let v = 0
  let shift = 0
  for (;;) {
    const x = b[o.i++]
    if (x === undefined) throw new Error('truncated transaction')
    v |= (x & 0x7f) << shift
    if (!(x & 0x80)) return v
    shift += 7
  }
}

export function parseTx(bytes: Uint8Array): ParsedTx {
  const dec = getAddressDecoder()
  const o = { i: 0 }
  const numSigs = shortvec(bytes, o)
  o.i += 64 * numSigs
  let versioned = false
  if (bytes[o.i] & 0x80) {
    if ((bytes[o.i] & 0x7f) !== 0) throw new Error('unsupported transaction version')
    versioned = true
    o.i++
  }
  const numRequired = bytes[o.i]
  o.i += 3
  const nKeys = shortvec(bytes, o)
  const keys: string[] = []
  for (let k = 0; k < nKeys; k++) {
    keys.push(dec.decode(bytes.subarray(o.i, o.i + 32)))
    o.i += 32
  }
  o.i += 32 // recent blockhash
  const nIx = shortvec(bytes, o)
  const ixs: Ix[] = []
  for (let k = 0; k < nIx; k++) {
    const p = bytes[o.i++]
    const nAcc = shortvec(bytes, o)
    const accounts: string[] = []
    for (let a = 0; a < nAcc; a++) {
      const idx = bytes[o.i++]
      if (idx >= keys.length) throw new Error('instruction references a lookup-table account')
      accounts.push(keys[idx])
    }
    const dl = shortvec(bytes, o)
    const data = bytes.slice(o.i, o.i + dl)
    o.i += dl
    if (p >= keys.length) throw new Error('bad program index')
    ixs.push({ program: keys[p], accounts, data })
  }
  const hasLookups = versioned ? shortvec(bytes, o) > 0 : false
  if (numSigs !== numRequired) throw new Error('signature count mismatch')
  return { numSigs, requiredSigners: keys.slice(0, numRequired), feePayer: keys[0], ixs, hasLookups }
}

export async function deriveAta(owner: string, mint: string, tokenProgram = TOKEN): Promise<string> {
  const enc = getAddressEncoder()
  const [pda] = await getProgramDerivedAddress({
    programAddress: address(ATA_PROGRAM),
    seeds: [enc.encode(address(owner)), enc.encode(address(tokenProgram)), enc.encode(address(mint))],
  })
  return pda
}

const u64le = (d: Uint8Array, at: number) => {
  let v = 0n
  for (let k = 7; k >= 0; k--) v = (v << 8n) | BigInt(d[at + k])
  return v
}
const u32le = (d: Uint8Array, at: number) => d[at] | (d[at + 1] << 8) | (d[at + 2] << 16) | (d[at + 3] << 24)

function fail(msg: string): never {
  throw new Error(`Refusing to sign: ${msg}`)
}

export type DepositExpect = {
  user: string
  vault: string
  inputMint: string // USDC
  outputMint: string // asset being bought
  amountBaseUnits: string
}

/** Deposit = user funds a fresh token account owned by their Jupiter vault. Nothing else may move. */
export async function assertSafeDeposit(txBase64Bytes: Uint8Array, e: DepositExpect): Promise<void> {
  const tx = parseTx(txBase64Bytes)
  if (tx.hasLookups) fail('unexpected address lookup tables')
  if (tx.feePayer !== e.user) fail('fee payer is not your wallet')
  const allowed = new Set([COMPUTE_BUDGET, ATA_PROGRAM, SYSTEM, TOKEN, TOKEN_2022])
  const userAta = await deriveAta(e.user, e.inputMint)
  let created: string | null = null
  let initOwnerOk = false
  let transferred = false
  for (const ix of tx.ixs) {
    if (!allowed.has(ix.program)) fail(`unexpected program ${ix.program}`)
    if (ix.program === COMPUTE_BUDGET) continue
    if (ix.program === ATA_PROGRAM) {
      // Create (0) or CreateIdempotent (1): [payer, ata, owner, mint, system, token]
      if (ix.data.length > 1 || ix.data[0] > 1) fail('unexpected associated-token instruction')
      const [payer, ata, owner, mint] = ix.accounts
      if (payer !== e.user) fail('account creation not paid by your wallet')
      if (owner !== e.user && owner !== e.vault) fail('token account created for an unknown owner')
      if (mint !== e.outputMint && mint !== e.inputMint) fail('token account created for an unexpected mint')
      const tp = ix.accounts[5]
      if (ata !== (await deriveAta(owner, mint, tp))) fail('unexpected token account address')
      continue
    }
    if (ix.program === SYSTEM) {
      // CreateAccountWithSeed (3): [payer, new, base]; data: u32 ix, base32, seedLen u64, seed, lamports u64, space u64, owner32
      if (u32le(ix.data, 0) !== 3) fail('unexpected system instruction')
      const [payer, newAcc, base] = ix.accounts
      if (payer !== e.user || base !== e.vault) fail('unexpected account creation')
      const seedLen = Number(u64le(ix.data, 36))
      const lamports = u64le(ix.data, 44 + seedLen)
      const space = u64le(ix.data, 52 + seedLen)
      const ownerProg = getAddressDecoder().decode(ix.data.subarray(60 + seedLen, 92 + seedLen))
      if (lamports > MAX_CREATE_LAMPORTS) fail('account creation costs too much SOL')
      if (space !== 165n || ownerProg !== TOKEN) fail('unexpected account creation parameters')
      created = newAcc
      continue
    }
    // Token programs
    const kind = ix.data[0]
    if (kind === 18) {
      // InitializeAccount3: [account, mint]; data: 18, owner32
      const owner = getAddressDecoder().decode(ix.data.subarray(1, 33))
      if (ix.accounts[0] !== created || ix.accounts[1] !== e.inputMint || owner !== e.vault) fail('vault account is not owned by your vault')
      initOwnerOk = true
      continue
    }
    if (kind === 12) {
      // TransferChecked: [source, mint, dest, authority]; data: 12, amount u64, decimals
      const [source, mint, dest, authority] = ix.accounts
      if (ix.program !== TOKEN || mint !== e.inputMint || authority !== e.user) fail('unexpected token transfer')
      if (source !== userAta) fail('transfer does not come from your USDC account')
      if (!created || dest !== created) fail('transfer destination is not your vault deposit account')
      if (u64le(ix.data, 1).toString() !== e.amountBaseUnits) fail('transfer amount differs from the order amount')
      transferred = true
      continue
    }
    fail('unexpected token instruction')
  }
  if (!created || !initOwnerOk || !transferred) fail('deposit transaction is missing expected instructions')
}

/** Withdrawal (cancel): funds may only land in the user's own token accounts or SOL return to the user. */
export async function assertSafeWithdrawal(bytes: Uint8Array, user: string): Promise<void> {
  const tx = parseTx(bytes)
  if (tx.hasLookups) fail('unexpected address lookup tables')
  const allowed = new Set([COMPUTE_BUDGET, ATA_PROGRAM, SYSTEM, TOKEN, TOKEN_2022])
  for (const ix of tx.ixs) {
    if (!allowed.has(ix.program)) fail(`unexpected program ${ix.program}`)
    if (ix.program === COMPUTE_BUDGET) continue
    if (ix.program === ATA_PROGRAM) {
      if (ix.data.length > 1 || ix.data[0] > 1) fail('unexpected associated-token instruction')
      if (ix.accounts[2] !== user) fail('token account created for someone else')
      continue
    }
    if (ix.program === SYSTEM) {
      // Only a transfer that pays the user (e.g. SOL return) is acceptable.
      if (u32le(ix.data, 0) !== 2 || ix.accounts[1] !== user) fail('unexpected system instruction')
      continue
    }
    const kind = ix.data[0]
    if (kind === 12) {
      const [, mint, dest] = ix.accounts
      if (dest !== (await deriveAta(user, mint, ix.program))) fail('withdrawal does not go to your own token account')
      continue
    }
    if (kind === 9) {
      // CloseAccount: [account, destination, owner]; rent must return to the user (or the signer paying).
      if (ix.accounts[1] !== user) fail('closed account refunds someone else')
      continue
    }
    fail('unexpected token instruction')
  }
}
