// Route verification against a proxy (default local). Usage: BASE=http://127.0.0.1:8799 node verify-routes.mjs
// Prints a markdown table. Uses no keys; the proxy holds them.
const BASE = process.env.BASE || 'http://127.0.0.1:8799';
const USDC = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
const KNOWN = USDC; // USDC mint account: always exists on mainnet
const assets = await (await fetch(`${BASE}/v1/assets`)).json();
const mints = assets.assets.map((a) => a.mint);
const rows = [];
const short = (s, n = 90) => String(s).replace(/\s+/g, ' ').slice(0, n);
async function t(name, path, init, expectStatus, check) {
  const t0 = Date.now();
  let status, text;
  try {
    const r = await fetch(`${BASE}${path}`, init);
    status = r.status;
    text = await r.text();
  } catch (e) { status = 0; text = String(e); }
  let j = null; try { j = JSON.parse(text); } catch {}
  const okStatus = status === expectStatus;
  const okCheck = !check || (j && check(j));
  rows.push({ name, status, expect: expectStatus, pass: okStatus && okCheck, ms: Date.now() - t0, note: short(text) });
}
const rpc = (method, params) => ({ method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) });

await t('GET /v1/health', '/v1/health', {}, 200, (j) => j.ok === true);
await t('GET /v1/assets', '/v1/assets', {}, 200, (j) => j.usdcMint === USDC && j.assets.length > 0);
await t('GET /v1/reference (all)', '/v1/reference', {}, 200, (j) => Object.keys(j.prices).length > 0);
await t('GET /v1/reference (one mint)', `/v1/reference?mints=${mints[0]}`, {}, 200, (j) => typeof j.prices[mints[0]]?.usd === 'number');
for (const m of mints.slice(0, 3)) for (const usd of [11, 50, 500]) {
  const sym = assets.assets.find((a) => a.mint === m).symbol;
  await t(`GET /v1/quote ${sym} $${usd}`, `/v1/quote?mint=${m}&usd=${usd}`, {}, 200, (j) => j.source === 'Jupiter' && j.pricePerToken > 0 && j.outAmount);
}
await t('POST /v1/rpc getBalance', '/v1/rpc', rpc('getBalance', [KNOWN]), 200, (j) => typeof j.result?.value === 'number' && j.result.value > 0);
await t('POST /v1/rpc getAccountInfo', '/v1/rpc', rpc('getAccountInfo', [KNOWN, { encoding: 'base64' }]), 200, (j) => j.result?.value?.data !== undefined);
// rejections
await t('reject: reference unknown mint', `/v1/reference?mints=${USDC}`, {}, 400);
await t('reject: quote unknown mint', `/v1/quote?mint=${USDC}&usd=50`, {}, 400);
await t('reject: quote usd=0', `/v1/quote?mint=${mints[0]}&usd=0`, {}, 400);
await t('reject: quote usd=1e9', `/v1/quote?mint=${mints[0]}&usd=1000000000`, {}, 400);
await t('reject: rpc sendTransaction', '/v1/rpc', rpc('sendTransaction', [KNOWN]), 400);
await t('reject: rpc getBalance bad address', '/v1/rpc', rpc('getBalance', ['not-base58!']), 400);
await t('reject: rpc non-JSON body', '/v1/rpc', { method: 'POST', body: 'x' }, 400);
await t('reject: rpc GET', '/v1/rpc', {}, 404);
await t('reject: trigger unknown path', '/v1/trigger/orders/dca', { method: 'POST', body: '{}' }, 404);
await t('reject: trigger path traversal', '/v1/trigger/orders/price/../../x', { method: 'PATCH', body: '{}' }, 404);
await t('reject: trigger wrong method', '/v1/trigger/auth/challenge', {}, 404);
await t('reject: trigger DELETE', '/v1/trigger/orders/price', { method: 'DELETE' }, 404);
await t('reject: unknown route', '/v2/anything', {}, 404);
await t('reject: trigger body > 20000 bytes', '/v1/trigger/auth/challenge', { method: 'POST', body: JSON.stringify({ x: 'a'.repeat(21000) }) }, 413);
await t('reject: body > 64KB (server cap)', '/v1/rpc', { method: 'POST', body: 'a'.repeat(70000) }, 413);

console.log('| Check | Status | Expected | Pass | ms | Body (truncated) |\n|---|---|---|---|---|---|');
for (const r of rows) console.log(`| ${r.name} | ${r.status} | ${r.expect} | ${r.pass ? 'PASS' : 'FAIL'} | ${r.ms} | \`${r.note.replace(/\|/g, '/')}\` |`);
const fails = rows.filter((r) => !r.pass).length;
console.log(`\n${rows.length - fails}/${rows.length} passed`);
process.exit(fails ? 1 : 0);
