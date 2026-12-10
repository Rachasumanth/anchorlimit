// Day-1 verification gates G1-G3. Keys come from env only: JUPITER_API_KEY, COINGECKO_API_KEY.
import nacl from 'tweetnacl';
import bs58 from 'bs58';
import fs from 'fs';

const JK = process.env.JUPITER_API_KEY, CG = process.env.COINGECKO_API_KEY;
const USDC = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
const BASE = 'https://api.jup.ag/trigger/v2';
const cands = JSON.parse(fs.readFileSync(new URL('./candidates.json', import.meta.url)));

const kp = nacl.sign.keyPair();
const owner = bs58.encode(kp.publicKey);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const jf = async (p, o = {}) => { await sleep(1300); return fetch(p, { ...o, headers: { 'content-type': 'application/json', 'x-api-key': JK, ...(o.headers || {}) } }); };

async function auth() {
  const c = await (await jf(`${BASE}/auth/challenge`, { method: 'POST', body: JSON.stringify({ walletPubkey: owner, type: 'message' }) })).json();
  const sig = nacl.sign.detached(new TextEncoder().encode(c.challenge), kp.secretKey);
  const v = await (await jf(`${BASE}/auth/verify`, { method: 'POST', body: JSON.stringify({ type: 'message', walletPubkey: owner, signature: bs58.encode(sig), authMode: 'access_refresh' }) })).json();
  return v.accessToken;
}

const out = [];
const token = await auth();
const H = { Authorization: `Bearer ${token}` };
let v = await jf(`${BASE}/vault`, { headers: H });
if (!v.ok) v = await jf(`${BASE}/vault/register`, { headers: H });
console.log('vault', v.status, (await v.text()).slice(0, 120));

for (const c of cands) {
  const r = { ...c };
  // G1 reference
  try {
    const j = await (await fetch(`https://pro-api.coingecko.com/api/v3/simple/token_price/solana?contract_addresses=${c.mint}&vs_currencies=usd`, { headers: { 'x-cg-pro-api-key': CG } })).json();
    r.cgPrice = j[c.mint]?.usd ?? j[c.mint.toLowerCase()]?.usd ?? null;
  } catch (e) { r.cgPrice = null; }
  // G2 quotes for $10 / $100 / $1000 buys
  r.quotes = {};
  for (const usd of [10, 100, 1000]) {
    try {
      const q = await (await jf(`https://api.jup.ag/swap/v2/order?inputMint=${USDC}&outputMint=${c.mint}&amount=${usd * 1e6}`)).json();
      const dec = c.decimals;
      if (q.outAmount && r.cgPrice) {
        const px = usd / (Number(q.outAmount) / 10 ** dec);
        r.quotes[usd] = { px, vsRefPct: (px / r.cgPrice - 1) * 100, impact: q.priceImpactPct };
      } else r.quotes[usd] = { err: q.error || q.message || 'no outAmount' };
    } catch (e) { r.quotes[usd] = { err: String(e) }; }
  }
  // G3 trigger v2 deposit craft: USDC -> asset buy order
  try {
    const d = await jf(`${BASE}/deposit/craft`, { method: 'POST', headers: H, body: JSON.stringify({ inputMint: USDC, outputMint: c.mint, userAddress: owner, amount: '10500000', orderType: 'price', orderSubType: 'single' }) });
    const t = await d.text();
    r.g3 = { status: d.status, ok: d.ok, body: d.ok ? 'ok' : t.slice(0, 200) };
  } catch (e) { r.g3 = { err: String(e) }; }
  out.push(r);
  console.log(c.symbol, 'cg', r.cgPrice, JSON.stringify(r.quotes), JSON.stringify(r.g3));
}
fs.writeFileSync(new URL('./gates-result.json', import.meta.url), JSON.stringify(out, null, 1));
