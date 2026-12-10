// Trigger V2 flow check through the AnchorLimit proxy with a THROWAWAY in-memory ed25519 keypair.
// Usage: BASE=http://127.0.0.1:8799 node trigger-flow.mjs
// The key is generated per run, never written anywhere, and holds no funds. No Jupiter/CoinGecko keys are
// needed here (the proxy holds them). Tokens and long base64 blobs are redacted in the output.
import nacl from 'tweetnacl';
import bs58 from 'bs58';

const BASE = process.env.BASE || 'http://127.0.0.1:8799';
const USDC = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
const SPYX = 'XsoCS1TfEyfFhfvj8EtZ528L3CaKBDBRqRapnBbDF2W';
const TSLAX = 'XsDoVfqeBukxuZHWhdvWHBhgEHjGNst4MLodqsJHzoB';

const kp = nacl.sign.keyPair(); // ephemeral
const owner = bs58.encode(kp.publicKey);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const redact = (v) => JSON.parse(JSON.stringify(v, (k, x) => {
  if (typeof x !== 'string') return x;
  if (/token$/i.test(k) && k !== 'inputTokenAccount' && k !== 'outputTokenAccount') return `<redacted len=${x.length}>`;
  if (x.length > 120 && !/^(error|message)$/.test(k)) return `<${x.length} chars>`;
  return x;
}));
const log = (title, status, body) => console.log(`\n### ${title}\nHTTP ${status}\n${typeof body === 'string' ? body.slice(0, 600) : JSON.stringify(redact(body), null, 1)}`);

let token = null;
async function call(title, path, { method = 'GET', body, auth = true } = {}) {
  await sleep(400);
  const t0 = Date.now();
  const headers = {};
  if (body !== undefined) headers['content-type'] = 'application/json';
  if (auth && token) headers.authorization = `Bearer ${token}`;
  const r = await fetch(`${BASE}/v1/trigger/${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text();
  const ms = Date.now() - t0;
  let j; try { j = JSON.parse(text); } catch { j = text; }
  log(`${title} [${method} /v1/trigger/${path}] (${ms} ms)`, r.status, j);
  return { status: r.status, body: j };
}

console.log(`throwaway wallet (public key only): ${owner}`);

// 1. challenge -> sign -> verify
const ch = await call('auth challenge', 'auth/challenge', { method: 'POST', auth: false, body: { walletPubkey: owner, type: 'message' } });
console.log('challenge includes wallet address:', String(ch.body.challenge).includes(owner));
const sig = nacl.sign.detached(new TextEncoder().encode(ch.body.challenge), kp.secretKey);
const ver = await call('auth verify', 'auth/verify', { method: 'POST', auth: false, body: { type: 'message', walletPubkey: owner, signature: bs58.encode(sig), authMode: 'access_refresh' } });
token = ver.body.accessToken;
console.log('verify response keys:', Object.keys(ver.body).join(','), '| expiresAt typeof', typeof ver.body.expiresAt, '| Date.parse ok:', !Number.isNaN(Date.parse(ver.body.expiresAt)));
const ch2 = await call('auth challenge (for bad-signature test)', 'auth/challenge', { method: 'POST', auth: false, body: { walletPubkey: owner, type: 'message' } });
void ch2;
await call('auth verify with bad signature', 'auth/verify', { method: 'POST', auth: false, body: { type: 'message', walletPubkey: owner, signature: bs58.encode(new Uint8Array(64)), authMode: 'access_refresh' } });
const rf = await call('auth refresh', 'auth/refresh', { method: 'POST', auth: false, body: { refreshToken: ver.body.refreshToken } });
token = rf.body.accessToken || token;

// 2. no-token behaviour
const saved = token; token = null;
await call('vault without token', 'vault');
token = saved;

// 3. vault then register
let vault = await call('GET vault (fresh wallet)', 'vault');
if (vault.status !== 200) vault = await call('GET vault/register', 'vault/register');
await call('GET vault/register again (already registered)', 'vault/register');
const vp = vault.body.vaultPubkey;
console.log('vault fields:', Object.keys(vault.body).join(','));

// 4. deposit/craft
const craft = (outputMint, amount, extra = {}) => call(`deposit/craft out=${outputMint.slice(0, 4)} amount=${amount}`, 'deposit/craft', {
  method: 'POST',
  body: { inputMint: USDC, outputMint, userAddress: owner, amount, orderType: 'price', orderSubType: 'single', ...extra },
});
const dSpy = await craft(SPYX, '11000000');
const dTsla = await craft(TSLAX, '50000000');
await craft(SPYX, '9000000'); // below the 10 USD minimum
await call('deposit/craft with someone else as userAddress', 'deposit/craft', { method: 'POST', body: { inputMint: USDC, outputMint: SPYX, userAddress: USDC, amount: '11000000', orderType: 'price', orderSubType: 'single' } });
if (dSpy.status === 200) {
  const d = dSpy.body;
  console.log('craft response keys:', Object.keys(d).join(','));
  console.log('receiverAddress === vaultPubkey:', d.receiverAddress === vp, '| amount echoed as string:', d.amount === '11000000', typeof d.amount);
}

// 5. create order without a valid deposit
const refs = (await (await fetch(`${BASE}/v1/reference?mints=${SPYX},${TSLAX}`)).json()).prices;
const px = refs[SPYX].usd;
const below = (p) => Math.round(p * 0.95 * 100) / 100;
const orderBase = {
  orderType: 'single', userPubkey: owner, inputMint: USDC, outputMint: SPYX, inputAmount: '11000000',
  triggerMint: SPYX, triggerCondition: 'below', triggerPriceUsd: below(px), slippageBps: 100,
  expiresAt: Date.now() + 7 * 24 * 3600 * 1000,
};
await call('create order: no deposit fields at all', 'orders/price', { method: 'POST', body: orderBase });
await call('create order: bogus depositRequestId + garbage tx', 'orders/price', { method: 'POST', body: { ...orderBase, depositRequestId: '01234567-89ab-cdef-0123-456789abcdef', depositSignedTx: Buffer.from('not a tx').toString('base64') } });

if (dSpy.status === 200) {
  const raw = Buffer.from(dSpy.body.transaction, 'base64');
  // Versioned tx wire format: compact-u16 signature count, N*64 signature slots, then the message.
  let off = 0, n = 0, shift = 0;
  for (;;) { const b = raw[off++]; n |= (b & 0x7f) << shift; if (!(b & 0x80)) break; shift += 7; }
  const msg = raw.subarray(off + n * 64);
  const slots = [];
  for (let i = 0; i < n; i++) slots.push(raw.subarray(off + i * 64, off + (i + 1) * 64).every((x) => x === 0) ? 'empty' : 'filled');
  console.log(`crafted tx: ${raw.length} bytes, ${n} signature slots (${slots.join(',')}), message ${msg.length} bytes`);
  const signed = Buffer.from(raw);
  Buffer.from(nacl.sign.detached(msg, kp.secretKey)).copy(signed, off); // fee payer / user is account index 0
  await call('create order: crafted deposit signed by the (unfunded) wallet', 'orders/price', {
    method: 'POST', body: { ...orderBase, depositRequestId: dSpy.body.requestId, depositSignedTx: signed.toString('base64') },
  });
  await sleep(2500);
  await call('orders/history active after the failed create', 'orders/history?state=active&limit=50&offset=0');
  await call('create order: crafted deposit left unsigned', 'orders/price', {
    method: 'POST', body: { ...orderBase, depositRequestId: dTsla.body.requestId, outputMint: TSLAX, triggerMint: TSLAX, triggerPriceUsd: below(refs[TSLAX].usd), inputAmount: '50000000', depositSignedTx: dTsla.body.transaction },
  });
}

if (dSpy.status === 200) {
  const pollSecs = Number(process.env.POLL_SECS || 15);
  for (let waited = 0; waited < pollSecs; waited += 15) {
    await sleep(15000);
    const a = await call(`orders/history active (~${waited + 15}s after failed create)`, 'orders/history?state=active&limit=50&offset=0');
    const p = await call(`orders/history past (~${waited + 15}s after failed create)`, 'orders/history?state=past&limit=50&offset=0');
    console.log(`POLL +${waited + 15}s: active=${a.body.orders.map((o) => `${o.orderState}/${o.rawState}`).join(',') || '-'} past=${p.body.orders.map((o) => `${o.orderState}/${o.rawState}`).join(',') || '-'}`);
    for (const o of a.body.orders) for (const e of o.events || []) if (e.txSignature) console.log('deposit txSignature:', e.txSignature);
  }
}
// 6. lifecycle endpoints the app uses
await call('orders/history active', 'orders/history?state=active&limit=50&offset=0');
await call('orders/history past', 'orders/history?state=past&limit=50&offset=0');
const fake = '01a26115-3256-72c4-a645-d4cd6c24e992'; // valid UUID form, no such order
await call('PATCH unknown order', `orders/price/${fake}`, { method: 'PATCH', body: { orderType: 'single', triggerPriceUsd: 1 } });
await call('cancel unknown order', `orders/price/cancel/${fake}`, { method: 'POST' });
await call('confirm-cancel unknown order', `orders/price/confirm-cancel/${fake}`, { method: 'POST', body: { signedTransaction: 'AA==', cancelRequestId: fake } });
await call('auth logout', 'auth/logout', { method: 'POST', auth: false, body: { refreshToken: rf.body.refreshToken || ver.body.refreshToken } });
