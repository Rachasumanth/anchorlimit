# Verification log

Everything below was run against the proxy (`proxy/server.mjs`, Node) on 2026-12 by the commands listed. No API keys, tokens or secret keys appear here; JWTs are shown by length only. The Trigger V2 checks used a throwaway ed25519 keypair generated in memory per run (`scripts/trigger-flow.mjs`), holding no funds.

## Commands

| What | Command |
|---|---|
| Unit tests | `cd proxy && node --test` (6 tests, 6 pass) |
| Run proxy locally | `cd proxy && set -a && . /path/to/private.env && set +a && PORT=8799 node server.mjs` (the private env file holds the two API keys and is not in the repo) |
| Route checks | `cd scripts && BASE=http://127.0.0.1:8799 node verify-routes.mjs` (30/30 pass locally, 30/30 pass on the public URL) |
| Trigger V2 flow | `cd scripts && BASE=http://127.0.0.1:8799 POLL_SECS=120 node trigger-flow.mjs` |
| Deploy | the host's deploy script (rsync of `proxy/` plus a systemd restart) |

## Proxy changes verified by tests

- `RPC_URLS` now tries `api.mainnet-beta.solana.com` first (AWS egress is not blocked), then publicnode, then `api.mainnet.solana.com`.
- `server.mjs` takes the **right-most** `X-Forwarded-For` entry as the client IP (the one the reverse proxy appended). Test: 125 requests with rotating spoofed left-hand entries and one real right-hand IP get a 429; a different real IP is unaffected. On the public deploy, 130 requests with 130 different spoofed `X-Forwarded-For` values from one client produced 44 `429`s, so spoofing does not bypass the per-IP limit.
- Global upstream budgets (all clients combined, per minute, counted per upstream attempt, cache hits are free): CoinGecko 400 (plan limit is 500 RPM), Jupiter 300. Exceeding returns `429 {"error":"busy, try again shortly"}` with `retry-after: 30`. Test: 300 distinct quote misses from 300 IPs pass, the 301st and a trigger call return 429 with no upstream call made, and a cached quote still returns 200.

## Route table (local proxy on :8799)

| Check | Status | Expected | Pass | Body (truncated) |
|---|---|---|---|---|---|
| GET /v1/health | 200 | 200 | PASS | `{"ok":true}` |
| GET /v1/assets | 200 | 200 | PASS | `{"usdcMint":"EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v","assets":[{"symbol":"TSLAx","na` |
| GET /v1/reference (all) | 200 | 200 | PASS | `{"source":"CoinGecko","prices":{"DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263":{"usd":0.00` |
| GET /v1/reference (one mint) | 200 | 200 | PASS | `{"source":"CoinGecko","prices":{"XsDoVfqeBukxuZHWhdvWHBhgEHjGNst4MLodqsJHzoB":{"usd":349.9` |
| GET /v1/quote TSLAx $11 | 200 | 200 | PASS | `{"source":"Jupiter","usd":11,"outAmount":"3138167","pricePerToken":350.5230919833138,"pric` |
| GET /v1/quote TSLAx $50 | 200 | 200 | PASS | `{"source":"Jupiter","usd":50,"outAmount":"14265034","pricePerToken":350.5074015245951,"pri` |
| GET /v1/quote TSLAx $500 | 200 | 200 | PASS | `{"source":"Jupiter","usd":500,"outAmount":"142640627","pricePerToken":350.53126904721194,"` |
| GET /v1/quote NVDAx $11 | 200 | 200 | PASS | `{"source":"Jupiter","usd":11,"outAmount":"8653487","pricePerToken":127.116386723641,"price` |
| GET /v1/quote NVDAx $50 | 200 | 200 | PASS | `{"source":"Jupiter","usd":50,"outAmount":"39332143","pricePerToken":127.12249113911743,"pr` |
| GET /v1/quote NVDAx $500 | 200 | 200 | PASS | `{"source":"Jupiter","usd":500,"outAmount":"393302861","pricePerToken":127.12849297071348,"` |
| GET /v1/quote SPYx $11 | 200 | 200 | PASS | `{"source":"Jupiter","usd":11,"outAmount":"1539844","pricePerToken":714.3580778312609,"pric` |
| GET /v1/quote SPYx $50 | 200 | 200 | PASS | `{"source":"Jupiter","usd":50,"outAmount":"6999022","pricePerToken":714.3855241489454,"pric` |
| GET /v1/quote SPYx $500 | 200 | 200 | PASS | `{"source":"Jupiter","usd":500,"outAmount":"69981045","pricePerToken":714.4791850421782,"pr` |
| POST /v1/rpc getBalance | 200 | 200 | PASS | `{"jsonrpc":"2.0","result":{"context":{"apiVersion":"4.5.0-rc.1","slot":479889906},"value":` |
| POST /v1/rpc getAccountInfo | 200 | 200 | PASS | `{"jsonrpc":"2.0","result":{"context":{"apiVersion":"4.5.0-rc.1","slot":479889906},"value":` |
| reject: reference unknown mint | 400 | 400 | PASS | `{"error":"unknown mint"}` |
| reject: quote unknown mint | 400 | 400 | PASS | `{"error":"unknown mint"}` |
| reject: quote usd=0 | 400 | 400 | PASS | `{"error":"usd out of range"}` |
| reject: quote usd=1e9 | 400 | 400 | PASS | `{"error":"usd out of range"}` |
| reject: rpc sendTransaction | 400 | 400 | PASS | `{"error":"not allowed"}` |
| reject: rpc getBalance bad address | 400 | 400 | PASS | `{"error":"not allowed"}` |
| reject: rpc non-JSON body | 400 | 400 | PASS | `{"error":"bad json"}` |
| reject: rpc GET | 404 | 404 | PASS | `{"error":"not found"}` |
| reject: trigger unknown path | 404 | 404 | PASS | `{"error":"not allowed"}` |
| reject: trigger path traversal | 404 | 404 | PASS | `{"error":"not allowed"}` |
| reject: trigger wrong method | 404 | 404 | PASS | `{"error":"not allowed"}` |
| reject: trigger DELETE | 404 | 404 | PASS | `{"error":"not allowed"}` |
| reject: unknown route | 404 | 404 | PASS | `{"error":"not found"}` |
| reject: trigger body > 20000 bytes | 413 | 413 | PASS | `{"error":"body too large"}` |
| reject: body > 64KB (server cap) | 413 | 413 | PASS | `` |

(The `ms` column was dropped from this copy; all calls took 2 to 170 ms. The same script against the public URL also passed 30/30.)

Allowed-route notes: quotes at $11, $50 and $500 for TSLAx, NVDAx and SPYx all returned `source: Jupiter` with positive `pricePerToken`. RPC checks used the USDC mint account, which always exists.

## Trigger V2 flow through the proxy (throwaway wallet, no funds)

Response times are from the run on the local proxy.

| Step | Request | HTTP | Result |
|---|---|---|---|
| Challenge | `POST auth/challenge {walletPubkey, type:"message"}` | 200 | `{type, challenge}`; challenge text contains the wallet address |
| Verify | `POST auth/verify {type, walletPubkey, signature(base58), authMode:"access_refresh"}` | 200 | `{authMode, accessToken(303 chars), refreshToken(80), expiresAt:"2026-..Z" (ISO string, about 15 min), tokenType:"Bearer"}` |
| Verify, wrong signature (fresh challenge) | same | 401 | `{"error":"Invalid signature"}` |
| Verify, challenge already used | same | 400 | `{"error":"Challenge not found"}` |
| Refresh | `POST auth/refresh {refreshToken}` | 200 | same shape as verify, rotated tokens |
| Vault without token | `GET vault` | 401 | `{"error":"Unauthorized"}` |
| Vault, new wallet | `GET vault` | 404 | `{"error":"Vault not found"}` |
| Register | `GET vault/register` | 200 | `{userPubkey, vaultPubkey, privyVaultId}` |
| Register again | `GET vault/register` | 409 | `{"error":"Vault already registered","details":{userPubkey,vaultPubkey,privyVaultId}}` |
| Craft, $11 USDC to SPYx | `POST deposit/craft` | 200 | `{transaction, requestId, receiverAddress, mint, amount:"11000000", tokenDecimals:6, inputTokenAccount}`; `receiverAddress` equals `vaultPubkey`; `amount` is a string. Works with no funds. |
| Craft, $50 to TSLAx | same | 200 | same shape (one run took 4.4 s) |
| Craft, $9 | same | 400 | `{"error":"Order must be at least 10 USD (current value: 9.00 USD)"}` |
| Craft, `userAddress` is another wallet | same | 403 | `{"error":"Forbidden: userAddress must match authenticated user"}` |
| Create, no deposit fields | `POST orders/price` | 400 | `{"error":"Request validation failed","details":{"depositRequestId":"Invalid input: expected string, received undefined","depositSignedTx":"Invalid input: expected string, received undefined"}}` |
| Create, bogus request id | same | 400 | `{"error":"Request validation failed","details":{"depositRequestId":"Invalid UUID"}}` |
| Create, crafted deposit left unsigned | same | 400 | `{"error":"Invalid deposit signature"}` |
| Create, `below` trigger above market (seen in an earlier run, SPYx trigger sent for TSLAx) | same | 400 | `{"error":"Trigger price too high - 'below' order would execute immediately at current market price ($350.087498)"}` |
| **Create, valid signed deposit from an unfunded wallet** | same | **500 after about 40 s** | `{"error":"Deposit confirmation timed out. The deposit will be finalized automatically - check the order status in a few minutes before retrying."}` |
| History after that failure | `GET orders/history?state=active&limit=50&offset=0` | 200 | The order **exists**: `orderState:"pending"`, `rawState:"depositing"`, `remainingInputAmount:"11000000"`, one event `{type:"deposit", state:"pending", txSignature, mint, amount}`. Still `pending/depositing` after 120 s of polling; `past` stayed empty. |
| On-chain check of that deposit signature | `getSignatureStatuses` (public RPC) | 200 | `null`: the deposit never landed. |
| PATCH / cancel, unknown but well-formed UUID | `PATCH orders/price/{id}`, `POST orders/price/cancel/{id}` | 404 | `{"error":"Order not found"}` |
| PATCH / cancel, malformed id | same | 400 | `{"error":"Request validation failed","details":{"id":"Invalid UUID"}}` |
| Confirm-cancel, unknown order | `POST orders/price/confirm-cancel/{id}` | 400 | `{"error":"Withdrawal transaction not found in cache. Please initiate cancel again."}` |
| Logout | `POST auth/logout {refreshToken}` | 200 | `{"success":true}` |

The wallet also left one stuck `pending/depositing` order on Jupiter's side (throwaway key, never funded). It was not cancelled because the key no longer exists.

### Exact Jupiter error strings for unfunded-wallet cases

1. Crafting works with no balance. There is no pre-flight error at `deposit/craft`.
2. Creating the order with a correctly signed deposit from a wallet with no USDC (or no SOL for fees): HTTP 500, after about 40 s,
   `Deposit confirmation timed out. The deposit will be finalized automatically - check the order status in a few minutes before retrying.`
   and a `pending` / `depositing` order is left behind in history.
3. Below the minimum: `Order must be at least 10 USD (current value: 9.00 USD)` (HTTP 400, at craft).
4. Unsigned or wrongly signed deposit: `Invalid deposit signature` (HTTP 400).

### Differences from `app/lib/trigger.ts`

Request and response field names for challenge, verify, refresh, vault, craft, create, history, PATCH and cancel all match the code. The differences that matter:

1. **Unfunded wallet.** `createOrder` would surface the 500 text above (`http()` shows `body.error`). That text says the deposit will be finalized automatically, which is false for an empty wallet, and the user would be told to wait while a `pending` order sits in their list. Also the call blocks for about 40 s. The app should check the USDC balance (and a little SOL for fees) before crafting or signing, using `/v1/rpc` `getAccountInfo` on the USDC token account (or `getBalance` for SOL), and show its own message such as "Your wallet has no USDC. Add at least $X USDC and about 0.01 SOL, then try again." On a 500 from `orders/price`, show "Deposit not confirmed" and tell the user to check Orders before retrying, instead of retrying automatically (a retry would create a duplicate deposit).
2. **Pending orders appear in the active list** with `orderState:"pending"`, `rawState:"depositing"`. `app/app/orders.tsx` already labels `pending` as "Pending deposit". Such orders have no cancel path in the app (`isOpen` is false), so a ghost order cannot be removed from the UI.
3. **Trigger-price validation.** A `below` order whose price is at or above the current market is rejected with `Trigger price too high - 'below' order would execute immediately at current market price ($X)` (HTTP 400). The app shows `body.error`, so this reads fine. A client-side check (`triggerPriceUsd < reference`) would avoid the round trip.
4. **Minimum.** Jupiter enforces $10 at `deposit/craft` (400). The app's own minimum should be at least $10.
5. `getVault` calls `vault/register` on any non-409 error from `vault`, including 5xx or network errors. Jupiter returns 404 for a new wallet, so branching on 404 is more precise. Low risk: `vault/register` for an existing vault returns 409, which makes `getVault` throw.

## Not verified

- A successful order create and the cancel/confirm-cancel withdrawal, because they need a funded wallet. The create path past deposit confirmation, `fillPercent` progress and the `open` state were not observed.
- Behaviour of the public Caddy `X-Forwarded-For` handling was inferred from the 429 test, not from the Caddyfile.
- Which RPC endpoint answered each `/v1/rpc` call (the response does not say). All returned 200.


## Re-run on Dec 11, 2026 (after the quote pacing change)

- `cd proxy && node --test`: 7 of 7 pass (adds a test that quotes start one per gap and that a flagged stale quote is served when Jupiter rate-limits).
- `BASE=https://anchorlimit-api.100-49-174-38.sslip.io node scripts/verify-routes.mjs`: 30 of 30 pass through the public URL.
- Measured Jupiter limit on the project key: 10 requests return 200, the 11th and 12th in the next 4 s return 429 (`x-ratelimit-current: 10`, `x-ratelimit-remaining: 0`). The proxy therefore starts at most one quote per second and warms the default $50 quotes every 25 s.
- Burst test of all 12 assets through the public URL before the change: 2 of 12 failed with 502 on every burst (3 bursts). After the change: 0 of 12 failed in two bursts. The warmed $50 view answered in 0.2 s; a cold $100 view took 11.2 s.
- App: `tsc --noEmit` clean, `vitest` 21 of 21 pass.
- APK secret scan (`scripts/scan-secrets.sh`): no key patterns and no exact key values in the repo, git history or the unzipped APK. The JS bundle contains the proxy URL once and none of: `workers.dev`, the web debug wallet, `seeker-connect`, `x-api-key`, `x-cg-pro-api-key`.
- Not verified: anything that needs a phone (wallet connect and signing, notifications, the background task) and anything that needs real funds (a successful order, Re-Anchor, cancel with funds returned). This machine has no `/dev/kvm`, so no emulator.


## Launch crash in v1.0.0 and the v1.0.1 fix (Dec 11, 2026)

**What happened.** v1.0.0 closed immediately on launch. AWS Device Farm reproduced it on a physical Pixel 8a (Android 17) and a Pixel 10 emulator (Android 15): the process died about 40 ms after start with `NoSuchMethodException: androidx.work.impl.WorkDatabase_Impl.<init> []` inside `androidx.startup.InitializationProvider`. Cause: R8 minification removed the no-arg constructor of Room's generated WorkDatabase_Impl, which WorkManager (a dependency of expo-background-task and expo-notifications) creates by reflection at process start. v1.0.0 was shipped without ever running on a device; that is the process gap.

**Fix (v1.0.1, versionCode 2).** `app/plugins/with-release-hardening.js` is an Expo config plugin, so it survives `expo prebuild`. It sets `android.enableMinifyInReleaseBuilds=false` and `android.enableShrinkResourcesInReleaseBuilds=false`, and appends keep rules (Room databases, WorkManager, androidx.startup, Mobile Wallet Adapter, Nitro / quick-crypto, Expo modules) to `proguard-rules.pro`. The APK grows from 44 MB to 52 MB. Same signing certificate as v1.0.0 (SHA-256 fc6e1380...31f3), so it installs over it.

**Regression guard.** `scripts/check-apk.sh` unzips the APK, dumps the dex with `dexdump` and fails unless `androidx.work.impl.WorkDatabase_Impl` has an `<init>()V`. It also checks the package name and the signature. `scripts/build-apk.sh` runs it and renames a failing APK to `anchorlimit.apk.FAILED-CHECK`. Tested both ways: on the v1.0.0 APK it fails with "WorkDatabase_Impl has no <init>()V"; on v1.0.1 it prints "check-apk: PASS".

**Device verification.** AWS Device Farm, region us-west-2, physical Google Pixel 8a, Android 17. Run id `8a19493a-91d6-4c6d-87d4-b3fabbb3215e` (the full ARN is in the handover folder, not in this repo). Test type BUILTIN_FUZZ (Android Monkey), 600 events, throttle 50 ms, seed 1358149848, job timeout 10 min.

| Check | Result |
| :- | :- |
| Run result | COMPLETED, PASSED, 0.55 device minutes |
| App process | started at 08:25:37, MainActivity displayed in 412 ms, no process death |
| Monkey | 600 of 600 events injected, "Monkey finished", no CRASH or NOT RESPONDING line |
| Logcat | no `Process: com.anchorlimit.app`, no `NoSuchMethodException`, no `WorkDatabase_Impl` error. Three `FATAL EXCEPTION` lines are `SecurityException: Package android does not belong to 2000` in Device Farm's own helper processes (uid 2000, the adb shell), not the app |
| Screenshots | Home screen renders with live CoinGecko reference prices and Jupiter spreads (for example SPYx reference $698.30, +0.82% spread). The order screen renders with the anchor slider, the computed trigger ("CoinGecko Reference ($341.09) - 1.3% -> Fixed Trigger: $336.66") and the "Before you sign" box |

One screenshot from the run shows several rows still on "Quoting..." while the reference prices had loaded. The likely cause (measured on the public URL: a 15 s cold round before the fix, 0.05 s after) was in the proxy: its cache warmer read the still-valid cache entry instead of refreshing it, so entries went cold between warm cycles and a fresh open had to wait for Jupiter's one-request-per-second pacing. Fixed in the proxy (warm requests now bypass the cache read; server-side only). Measured on the public URL after the fix: 8 samples over 49 s, 12 quotes each, 0 cold rows and 0 non-200, each sample taking 0.05 to 0.30 s. Proxy tests: 8 of 8 pass.

**Not covered by this run.** Monkey input does not connect a wallet or sign, and the device had no funds. Wallet connect and signing with Phantom and Solflare, a real order, Re-Anchor, cancel, notifications and the background task are still untested on a device. The user's own phone test (docs/TEST_PLAN_PHONE.md) covers them.


## Release v1.1.0 (Dec 11, 2026)

Built from commit `d10f3d1` (tag `v1.1.0`), version 1.1.0 (versionCode 3), APK SHA-256 `c975afadd3a845f022befbad3d40f3a79c9e6fc7c28ad731602adf39417cba35` (48,998,842 bytes), same signing certificate as v1.0.x (SHA-256 `fc6e1380...62531f3`).

**Automated checks**

| Check | Result |
| :- | :- |
| `cd app && npx vitest run` | 98 of 98 pass |
| `cd proxy && node --test` | 34 of 34 pass |
| `cd app && npx tsc --noEmit` | no errors |
| `scripts/check-apk.sh` (runs inside `scripts/build-apk.sh`) | PASS: `WorkDatabase_Impl` keeps `<init>()V`, package `com.anchorlimit.app` 3 / 1.1.0, signature verifies |
| `scripts/scan-secrets.sh` with the exact key values | clean for the repo, git history and the unzipped APK |
| Permissions (`aapt2 dump permissions`) | INTERNET, POST_NOTIFICATIONS, VIBRATE, RECEIVE_BOOT_COMPLETED, ACCESS_NETWORK_STATE, WAKE_LOCK, FOREGROUND_SERVICE. The v1.0.1 extras (biometric, storage, launcher badges, install referrer) are gone; no dev launcher in the manifest |
| JS bundle strings | proxy URL once; none of `workers.dev`, web debug wallet, `seeker-connect`, `x-api-key`, `x-cg-pro-api-key`; the new screens' text is present (the "Wallet verified ✓" string is stored as UTF-16, so a plain grep misses it) |

**Device run.** AWS Device Farm, region us-west-2, physical Google Pixel 8a (Android 17), BUILTIN_FUZZ, 600 events, throttle 50 ms. Run id `c5c3c432-882d-4ff0-a1ef-b5d4fe68f06d` (the full ARN is in the handover folder, not in this repo). Result COMPLETED / PASSED, 0.57 device minutes.

| Check | Result |
| :- | :- |
| App process | started 09:39:21, MainActivity displayed in 400 ms, no process death |
| Monkey | 600 of 600 events injected, "Monkey finished", no CRASH or NOT RESPONDING line |
| Logcat | no `Process: com.anchorlimit.app` crash, no `NoSuchMethodException`, no `UnsatisfiedLinkError`, no JS or React Native error lines. The three `FATAL EXCEPTION` lines are the same Device Farm helper (`SecurityException: Package android does not belong to 2000`), not the app |
| Screenshots | The order screen renders live CoinGecko data: pool "AAPLx / USDC on Raydium (CLMM)", liquidity / 24h volume, an hourly chart with a "trigger $333.62" line that moves with the slider ($333.28 at 2.2%), and "Price traded at or below this trigger on 1 of the last 7 days." The Wallet card renders with its "no funds needed" text and a Connect wallet button. The input validation caught the monkey's random text ("Minimum order is $11.", "Anchor offset must be between 0.1% and 20%.") |

The first screenshot was taken about a second after launch, so its premium rows still say "Quoting…". To confirm the list fills, the same code was exported for the web and loaded at phone width against the live proxy: all 14 assets showed live premiums (for example TSLAx +0.19%, SPYx +0.92%, CBUCKS +1.00%, XMAS +2.86%), 0 rows stuck on "Quoting…", the attribution appeared twice, and the old "Slippage & spread penalty avoided" label was gone.

**Proxy, live.** 14 assets served. Four consecutive samples of all 14 default-size quotes: 0 non-200, 0 cold, 0 stale, at most 0.05 s. `/v1/market` returns 168 hourly candles with the top pool (SPYx: SPYx / USDC on Raydium (CLMM), $1.87M liquidity). `/v1/seeker` returned `isSeeker: true` for a known Seeker Genesis Token holder and false for a throwaway wallet. `/v1/reference` returns full precision (a token near $0.0000018 keeps all digits). The scheduler's limits (8 starts per 10 s, trigger priority, quotes held during a trigger call) are covered by mocked tests only; the real Jupiter limit under many simultaneous users was not tested.

**Not verified (needs a phone or money)**

- Connecting a real wallet, signing the verification message, and the "Wallet verified" card on a device. Device Farm's Monkey cannot drive a wallet app.
- Tapping a notification (including from a cold start) and the "Anchor an order" button on a device. The link parser and handler logic are unit tested (5 tests); the Android notification path has not been exercised.
- Whether Phantom and Solflare report `signTransactions`. The self-test now shows this on the phone.
- Any order with real funds: place, Re-Anchor, cancel. The withdrawal check has never seen a real Jupiter withdrawal transaction.
- The Seeker badge on a Seeker device. The server check was tested live with a real holder address; no Seeker phone was involved.


## Release v1.1.1 (Dec 11, 2026): wallet identity fix

**The defect.** v1.1.0 passed `identity.icon` to Mobile Wallet Adapter as an absolute URL. The MWA spec says the icon is a data URI or a path relative to `uri`, and walletlib (Solana Mobile's wallet-side library, used by the Mock MWA / "Fake" Wallet and very likely the Seeker's wallet) enforces it. Its `MobileWalletAdapterServer.handleAuthorize` rejects the call with JSON-RPC error -32602 unless `identity.uri` is absolute and hierarchical, `identity.icon` satisfies `Uri.isRelative()` and `identity.name` is non-empty. A `data:` URI is absolute, so it would be rejected too. Connecting would have failed before any prompt on those wallets. This was found by an independent review; I had assumed wallets would resolve an absolute URL. Phantom and Solflare were never tested, so their behaviour with the old identity is unknown.

**The fix.** `APP_IDENTITY` is now `name: AnchorLimit`, `uri: https://anchorlimit.100-49-174-38.sslip.io`, `icon: icon.png`. The site serves `/icon.png` (checked: 200, image/png). `app/lib/identity.test.ts` encodes the walletlib rules (absolute https URI, relative icon with no scheme, not protocol-relative, not a data URI, resolves to `/icon.png`, non-empty name).

**Other changes in this build:** connect and sign in one wallet session (one retry on the cold-start association timeout; a successful result survives a failing session close), an on-device ed25519 check when Jupiter or the proxy is unreachable ("Signature checked on this phone"), unknown wallet errors shown with their code (including -32602), verified state persisted with a "Sign again" button, a disconnected order screen shows only "Connect wallet", the test alert carries a deep link, outlier hourly candles are removed from the chart and the touch count, AU79 / OpiumBird / XMAS removed, YZY no longer tagged thin.

**Built from** commit `25529a6` (tag `v1.1.1`), version 1.1.1 (versionCode 4). APK SHA-256 `3256f0f348d7ebb4499ad187adaad7042afc888d15c8b1416f96389802963b33`, 49,052,090 bytes, same signing certificate as v1.0.x (SHA-256 `fc6e1380...62531f3`).

| Check | Result |
| :- | :- |
| `cd app && npx vitest run` | 116 of 116 pass |
| `cd proxy && node --test` | 34 of 34 pass |
| `cd app && npx tsc --noEmit` | no errors |
| `scripts/check-apk.sh` (inside `scripts/build-apk.sh`) | PASS |
| `scripts/scan-secrets.sh` with the exact key values | clean for repo, git history and the unzipped APK |
| Compiled bundle | identity site URL once, no absolute icon URL, no `raw.githubusercontent`, no `workers.dev`, no `x-api-key`; AU79, OpiumBird, XMAS absent |
| Identity site | `/`, `/icon.png`, `/privacy.html`, `/terms.html` return 200; `/anchorlimit.apk` redirects to the APK |

**Device run.** AWS Device Farm, us-west-2, physical Google Pixel 8a (Android 17), BUILTIN_FUZZ, 300 events at the maximum allowed throttle of 1000 ms (so the app stays on the home screen long enough for the list to load). Run id `edf4abcc-c24f-43c2-82c7-76120108859e` (the full ARN is in the handover folder, not in this repo). COMPLETED / PASSED, 1.72 device minutes.

| Check | Result |
| :- | :- |
| App process | MainActivity displayed in 385 ms, no process death |
| Monkey | 300 of 300 events injected, "Monkey finished", no CRASH or NOT RESPONDING line |
| Logcat | no `Process: com.anchorlimit` crash, no `NoSuchMethodException`, no `UnsatisfiedLinkError`, no JS or React Native error lines. The three `FATAL EXCEPTION` lines are the Device Farm helper (`SecurityException: Package android does not belong to 2000`) |
| Home screen (22 screenshots, several viewed) | Fully loaded: Wallet card with its "no funds needed" text and a Connect wallet button, "Price data by CoinGecko", and live premiums (TSLAx +0.11%, NVDAx +0.32%, SPYx +0.87%, AAPLx +0.26%) with the "Instant-buy premium" label |
| Order screen | Disconnected wallet shows a **Connect wallet** button (not "place order"). CoinGecko pool "AAPLx / USDC on Raydium (CLMM)", liquidity $275k / 24h volume $127k, chart with the trigger line, **"2 outlier candles removed from the chart"** and a price range of $332.01 to $356.66 instead of the old $290 floor. The touch sentence follows the slider: "traded at or below this trigger on 2 of the last 7 days" at a 0.4% offset and "did not trade at or below this trigger on any of the last 7 days" at 3% |
| Input validation | Garbage typed by the monkey into the offset field shows "Anchor offset must be between 0.1% and 20%." |

**Not verified (needs a phone with a wallet, or money).** This is the part that matters for the defect above: Device Farm's Monkey cannot drive a wallet app, so **connecting to a wallet with the new identity has not been run on any wallet**, including the Mock MWA Wallet. The identity is checked against the walletlib source and by unit test, not by an actual `authorize` call. Also not verified: signing the verification message, the on-device fallback with a real wallet, the session retry on a slow wallet, notification taps (warm and cold start), the Seeker badge on a Seeker, and any funded order, Re-Anchor or cancel. The phone test plan (`docs/TEST_PLAN_PHONE.md`) covers all of these for Phantom, Solflare and the Mock MWA Wallet.

## v1.1.2: full wallet flow on a real phone (2026-12-11 14:11 UTC)

AWS Device Farm, physical Google Pixel 8a (Android 17), release APK v1.1.2 (sha256 `09c76fe4…`), Solana Mobile's Mock MWA Wallet (built from upstream `d444aff`) installed beside it. A shell driver (uiautomator dump + taps) ran the flow and `screenrecord` captured it. Run: `arn:aws:devicefarm:us-west-2:<account>:run:cd3c9575-ab55-4547-8d46-aff6eddcf89d/b1c97ff6-dfd1-482c-a911-0b531d01f3e2` (PASSED, 2.2 device minutes).

| Step | Result |
|---|---|
| Tap **Connect wallet** | Wallet sheet "AnchorLimit wants to connect" with the app icon (relative `icon.png` resolved against the identity URI) |
| Approve | Wallet returns to AnchorLimit within about 1 s (no network inside the session) |
| Second trip | Wallet sheet "Sign message(s)" carrying Jupiter's real ownership challenge for the connected address |
| Approve | **Wallet verified ✓**, "Signed in to Jupiter with a message signature. No funds moved." |
| Order screen | Live CoinGecko reference, Jupiter quote, 7-day pool chart with trigger line, slider, "Before you sign" box |

Screens: `docs/screenshots/device-flow/`. Not covered by this run: Phantom and Solflare (no wallet app with a key can be scripted on Device Farm), notifications, a funded order.

The identity domain https://anchorlimit.100-49-174-38.sslip.io serves `/.well-known/assetlinks.json` for `com.anchorlimit.app` with the release certificate (Google's Digital Asset Links API returns the statement), so wallets that verify app identity can confirm it.
