# AnchorLimit

See what an instant buy of a Solana token costs above its fair price, then anchor a limit order below it and sign it with your wallet.

Native Android app (Expo / React Native) for the Superteam Earn track "Long Tail: Seeker Mobile Apps with CoinGecko Data". Version 1.1.2, package `com.anchorlimit.app`.

**Demo video:** https://youtu.be/8ZhWz8K5LLg · **APK:** https://github.com/Rachasumanth/anchorlimit/releases/latest

Price data by CoinGecko.

## Judges: 60-second test with an empty wallet

You do not need any funds for this. Nothing here sends a transaction or moves money.

1. **Install.** Download `anchorlimit.apk` from the [latest release](https://github.com/Rachasumanth/anchorlimit/releases/latest), open it, and allow "Install unknown apps" when Android asks.
2. **Look at live data (no wallet).** The home screen lists 11 assets with the live premium an instant Jupiter buy pays over CoinGecko's reference price. Tap one (try `CBUCKS`, the thin token, or any stock): you see the CoinGecko top pool with its liquidity, a 7-day hourly chart, and a line for your trigger price that moves as you drag the slider (you feel a haptic tick per step). A sentence says on how many of the last 7 days the price traded at or below that trigger.
3. **Connect and sign.** Tap **Connect wallet** (Phantom, Solflare or Solana Mobile's Mock MWA Wallet, also called the Fake Wallet). Approve the connection and one **message signature**: both happen in a single trip to the wallet app. The card turns to **Wallet verified ✓**: that is a real Mobile Wallet Adapter connect plus a real signature, checked by Jupiter. It needs no USDC and no SOL.
4. **Get an alert and tap it.** Open **Alerts**, tap **Watch** on an asset (allow notifications), then **Send test alert and check now**. Tap the notification: the app opens that asset's order screen with the order prefilled (it never places anything on its own).
5. **See the honest end of the path.** On the order screen, a wallet without funds shows exactly what a real order needs (at least $11 USDC and about 0.01 SOL on Solana mainnet) and that nothing was signed. A real order is the only step that needs money, because Jupiter's limit orders exist only on mainnet.
6. **Check the device.** Alerts → **Run self-test** reports crypto, proxy, CoinGecko data, secure storage, notification permission and what the connected wallet says it can do.

## Contents

- [What it does](#what-it-does) · [Screenshots](#screenshots) · [Install](#install-android) · [Build from source](#build-from-source) · [Proxy](#proxy-setup)
- [How CoinGecko API is used](#how-coingecko-api-is-used) · [How Solana Mobile is used](#how-solana-mobile-is-used-mobile-wallet-adapter) · [Seeker](#seeker)
- [Security model](#security-model) · [Limitations](#limitations) · [Verification status](#verification-status) · [Privacy](#privacy)
- Docs: [phone test plan](docs/TEST_PLAN_PHONE.md) · [submission answers](docs/SUBMISSION.md) · [verification log](docs/VERIFICATION.md) · [asset curation](docs/CURATION.md) · [privacy policy](docs/PRIVACY.md)

## What it does

1. **Shows the premium.** For 11 curated assets, the home screen compares the price you would pay on Jupiter for your trade size (the executable buy price) with CoinGecko's reference price. It works without a wallet.
2. **Shows the market behind it.** The order screen loads the asset's top pool from CoinGecko's on-chain data: liquidity, 24h volume and seven days of hourly candles, with your trigger drawn on the chart.
3. **Anchors a limit order.** A one-thumb slider (with haptic ticks) sets how far below the CoinGecko reference your buy trigger sits. You also pick the order size, expiry and slippage.
4. **Signs with your wallet.** The app connects through Mobile Wallet Adapter, proves wallet ownership to Jupiter Trigger V2 with one message signature, and asks the wallet to sign the USDC deposit that funds a real order.
5. **Manages orders.** The Orders screen lists open orders and history. You can Re-Anchor an open order to the live reference price, or cancel it and get your USDC back.
6. **Sends actionable local alerts.** A notification fires when a watched asset's premium crosses your threshold. Tapping it (or its "Anchor an order" button) opens the order screen prefilled. Another fires when one of your orders fills.

### Assets

Nine tokenized stocks and ETFs from xStocks (TSLAx, NVDAx, SPYx, AAPLx, CRCLx, COINx, QQQx, GOOGLx, AVGOx) and two long-tail Solana tokens (CBUCKS, tagged "Thin market", and YZY). The long-tail picks come from a measured screen (method, numbers and rejects in [docs/CURATION.md](docs/CURATION.md)). Three volatile tokens from the first screen (AU79, OpiumBird, XMAS) were removed because their premium was mostly CoinGecko's reference lagging fast-moving pools, and a second screen of 523 candidates for steadier replacements found none that qualified, so the list stays short rather than padded. Thin tokens can be hard to sell, and nothing here is investment advice.

### How the numbers are labelled

- The reference is **CoinGecko's price for the Solana token**. It is not an exchange quote for an underlying stock.
- **Instant-buy premium** is `(Jupiter price for your size / CoinGecko reference - 1)`. A negative value means the instant buy was below the reference. For thin tokens part of the premium can be the reference lagging a fast-moving pool, not only fees and slippage (see [docs/CURATION.md](docs/CURATION.md)).
- Orders are a **Fair-Value Snapshot Limit (locked at signing)**. The trigger is computed from the CoinGecko reference when you sign and does not follow the market afterwards. **Re-Anchor** edits the trigger of an existing order in place (Jupiter Trigger V2 `PATCH`).
- The fill price is not guaranteed. When the trigger hits, Jupiter swaps at market within the slippage you chose.

## Screenshots

| Premiums (live) | Order: pool, chart, trigger line | Order: anchor slider |
|---|---|---|
| ![Home: live premiums](docs/screenshots/home.png) | ![Order: CoinGecko pool and 7-day chart](docs/screenshots/order.png) | ![Order: slider and savings](docs/screenshots/order-slider.png) |

These are **device captures**: screenshots of the v1.1.1 APK running on a physical Google Pixel 8a (Android 17) on AWS Device Farm, with live data from the public proxy, cropped to the app area. Device Farm drives the app with random taps, so the wallet sheets of Phantom and Solflare and the notification are not in the set; the wallet flow is described in [docs/TEST_PLAN_PHONE.md](docs/TEST_PLAN_PHONE.md) and its results in [docs/VERIFICATION.md](docs/VERIFICATION.md). The chart in the middle image shows "2 outlier candles removed": the app drops hourly prints that sit far from the surrounding market before drawing the line and counting the days.

## Install (Android)

1. On the phone, open the [latest release](https://github.com/Rachasumanth/anchorlimit/releases/latest) and download `anchorlimit.apk`.
2. Open the downloaded file. When Android asks, allow your browser or file manager to **install unknown apps** (Settings > Apps > Special access > Install unknown apps; wording varies), then tap Install.
3. Open AnchorLimit. The premium list loads with no wallet.

The APK is built for arm64 phones (nearly all current Android phones) and is signed with the project's release key. It installs over an earlier AnchorLimit release.

Wallets: the app uses Mobile Wallet Adapter 2.0, so any wallet app that implements it can connect. Which wallets have been tested, and how, is stated under [Verification status](#verification-status).

To place a real order you need USDC and a little SOL for network fees in the same wallet on Solana mainnet. The app's minimum order is $11 (Jupiter's own minimum is $10). Its maximum is $500 in this release.

## Build from source

Requirements: Node 20+, JDK 17, Android SDK (platform 36), Linux or macOS shell.

```bash
git clone https://github.com/Rachasumanth/anchorlimit.git
cd anchorlimit/app
npm install
npx expo prebuild -p android      # generates app/android (git-ignored)
cd ..
scripts/build-apk.sh              # release build, arm64 only, then scripts/check-apk.sh
scripts/scan-secrets.sh           # confirms no API key is in the repo or the APK
```

Output: `dist-apk/anchorlimit.apk`. `scripts/build-apk.sh` has the maintainer's paths hard-coded, so a contributor edits these lines first:

| Line in `scripts/build-apk.sh` | Default | Change it to |
|---|---|---|
| `export JAVA_HOME=... ANDROID_HOME=...` | `$HOME/dev-tools/jdk17`, `$HOME/dev-tools/android-sdk` | your JDK 17 and Android SDK folders |
| `apksigner sign --ks ...` | `$HOME/.anchorlimit-signing/release.jks` | your keystore |
| `--ks-pass file:...` | `$HOME/.anchorlimit-signing/pw.txt` | a file that contains only your keystore password |
| `--ks-key-alias` | `anchorlimit` | your key alias |

Create your own keystore with `keytool -genkeypair -v -keystore ~/my-release.jks -alias anchorlimit -keyalg RSA -keysize 2048 -validity 10000`. An APK signed with a different key cannot update an installed APK signed with the release key. Keystores (`*.jks`, `*.keystore`) and `.env*` files are git-ignored. Never commit them.

The release build keeps code minification **off** on purpose (`app/plugins/with-release-hardening.js`). Version 1.0.0 shipped with it on and crashed at launch, because R8 removed a constructor that WorkManager creates by reflection. `scripts/check-apk.sh` now fails the build if that constructor is missing.

To point the app at your own proxy: `EXPO_PUBLIC_PROXY_URL=https://proxy.example.com scripts/build-apk.sh`. The value is read when the JavaScript bundle is built. If unset, the app uses `https://anchorlimit-api.100-49-174-38.sslip.io`.

Checks that do not need a build:

```bash
cd app && npm test && npx tsc --noEmit        # 116 app unit tests
cd proxy && npm install && npm test            # 34 proxy unit tests
```

## Proxy setup

The proxy (`proxy/`) is a small server that holds the two API keys. The app talks only to the proxy.

| Variable | Used by | Purpose |
|---|---|---|
| `COINGECKO_API_KEY` | proxy | CoinGecko Pro API key (required) |
| `JUPITER_API_KEY` | proxy | Jupiter API key for quotes and Trigger V2 (required) |
| `ALLOWED_WEB_ORIGINS` | proxy | CORS origins for the web debug build only |
| `PORT`, `HOST` | `server.mjs` | listen address, defaults `8787` and `127.0.0.1` |
| `EXPO_PUBLIC_PROXY_URL` | app build | proxy URL baked into the APK |

[`.env.example`](.env.example) lists them with comments and no values.

```bash
cd proxy
set -a && . /path/to/your/private.env && set +a   # exports COINGECKO_API_KEY and JUPITER_API_KEY
PORT=8787 node server.mjs
curl http://127.0.0.1:8787/v1/health               # {"ok":true}
cd ../scripts && npm install && BASE=http://127.0.0.1:8787 node verify-routes.mjs   # route checks
```

Deploy on a Node host behind HTTPS (systemd with a root-only environment file, and a reverse proxy such as Caddy that appends the client address to `X-Forwarded-For`; this is how the public instance runs), or as a Cloudflare Worker (`proxy/src/index.js` is the Worker entry; `api.mainnet-beta.solana.com` blocks Worker egress, so `/v1/rpc` relies on fallback endpoints there).

Proxy behaviour:

- **Allowlist only:** `/v1/health`, `/v1/assets`, `/v1/reference`, `/v1/quote`, `/v1/market`, `/v1/seeker`, `/v1/rpc` (only `getBalance` and `getAccountInfo`) and the Trigger V2 routes the app uses. Everything else returns 404.
- **Jupiter budget:** this project's Jupiter key allows about 10 requests per 10 seconds (measured). One scheduler paces every Jupiter call, quotes and Trigger V2 together, to at most 8 starts per 10 s. Trigger calls (a user mid-order) have priority and may use the whole window. Quotes use at most 5 of the 8 slots, start at least 1.6 s apart, and wait while a Trigger call is in flight. A busy queue answers quickly with a clear 429, or with a flagged stale quote if one is under 3 minutes old. A cache warmer keeps the $50 quote for every asset fresh, so the home screen opens instantly even when several people use the app at once.
- **Caching:** reference prices 30 s, quotes 30 s (warmed $50 quotes 60 s), market pool and chart data 5 min, Seeker check 10 min.
- **Limits:** 120 requests per minute per IP, a global cap on upstream calls per minute (CoinGecko 400 under the plan's 500, Jupiter by the scheduler), and request body caps.

## How CoinGecko API is used

CoinGecko is the fair-value reference that every screen is built on, and the source of the market context on the order screen. All calls go through the proxy on `pro-api.coingecko.com` (Analyst plan).

| Endpoint | What it drives |
|---|---|
| `GET /simple/token_price/solana` (`precision=full`, 24h change, last updated) | The reference price on every row, the premium, the trigger price (`reference x (1 - offset%)`, refetched right before signing), Re-Anchor, spread alerts. `precision=full` matters for thin tokens priced below a cent. |
| `GET /onchain/networks/solana/tokens/{mint}/pools` | The asset's top pool by liquidity: name, DEX, liquidity, 24h volume, shown on the order screen. |
| `GET /onchain/networks/solana/pools/{pool}/ohlcv/hour` | Seven days of hourly candles for the sparkline, with the trigger line, and the sentence "price traded at or below this trigger on N of the last 7 days". |

Attribution ("Price data by CoinGecko", linking to CoinGecko) sits at the top and bottom of the home screen, on the order screen's chart and prices, on the Alerts screen, and in notification text. For tokenized stocks the reference is CoinGecko's global price for the Solana token, not the exchange price of the underlying share. The key stays on the proxy; it is not in the repo or the APK.

## How Solana Mobile is used (Mobile Wallet Adapter)

The app starts from the official template (`npx solana-mobile@latest create`, template `expo-kit-minimal`) and uses `@solana-mobile/mobile-wallet-adapter-protocol` (MWA 2.0) in `app/lib/wallet.ts`.

| Step | MWA call | Used for |
|---|---|---|
| Connect | `authorize` (chain `solana:mainnet`), `getCapabilities` | Gets the account and an auth token reused on later sessions; records whether the wallet reports `signTransactions` |
| Verify wallet | `signMessages` | Signs Jupiter's ownership challenge (needs no funds) |
| Place order | `signTransactions` | Signs the USDC deposit into your Jupiter vault |
| Cancel order | `signTransactions` | Signs the withdrawal that returns USDC to your wallet |
| Disconnect | none | Forgets the wallet on this phone. It does not open the wallet app; revoke access in the wallet's connected-apps list |

Each operation opens one wallet session and re-authorizes with the saved token. It falls back to a fresh authorization only when the wallet rejects that token, and it stops if the wallet now exposes a different account. `docs/VERIFICATION.md` records what has and has not been run against real wallets.

## Seeker

The app has no Seeker-only requirement and behaves the same on any Android phone. If the connected wallet holds a Seeker Genesis Token, the app shows a "Seeker verified" badge and raises the number of assets you can watch for alerts from 5 to 8. The check (`GET /v1/seeker`) follows the official `@solana-mobile/skr-genesis-token` logic: Token-2022 mints whose group member and metadata pointer extensions point at the Seeker Genesis Token group, held with a non-zero balance. On any failure the app treats the wallet as a normal one. The app does not use SKR or Seeker Connect. A [dApp Store](dapp-store/README.md) listing draft, 512 px icon, banner and a [privacy policy](docs/PRIVACY.md) are in the repo; screenshots and publisher details are still to be filled.

## Security model

- **API keys are server side only.** The APK contains the proxy URL and nothing else. `scripts/scan-secrets.sh` greps the repo, its git history and an unzipped APK for key-shaped strings, and the APK for the header names `x-cg-pro-api-key` and `x-api-key`. With `ANCHORLIMIT_ENV_FILE` set it also checks for the exact key values.
- **AnchorLimit holds no keys and no funds.** Your wallet signs everything. USDC for an order goes to a Jupiter-managed vault, not to the project.
- **Transactions are checked before the wallet is asked to sign.** `app/lib/txguard.ts` decodes the transaction Jupiter returns and throws `Refusing to sign: ...` unless it matches what the app expects.
  - *Deposit:* no address lookup tables; your wallet is the fee payer; only the Compute Budget, Associated Token Account, System, Token and Token-2022 programs appear; token accounts may be created only if you pay; the only transfer allowed is a `TransferChecked` of USDC from your own account into the vault's new token account for exactly the order amount, authorized by you. `trigger.ts` also checks that the receiver equals your vault address and the amount equals the order amount.
  - *Withdrawal (cancel):* no lookup tables; same program allowlist; token transfers must go to your own token account for that mint; a system transfer must pay you; a closed account must refund you. This limits where funds can go; it does not check amounts. It has been tested against a deposit transaction captured from Jupiter, but not against a real withdrawal transaction yet.
  - *Sign-in:* the app refuses to sign a challenge that does not contain your own wallet address.
- **The wallet app is a second check.** It shows its own prompt for every signature.
- **Notification links cannot act.** A link can only open the order screen for a known asset with values clamped to the screen's own limits. Placing an order always needs your tap and your wallet's approval.
- **One token store.** The Jupiter refresh token (used for order-fill alerts) lives only in the Android Keystore through `expo-secure-store`; the access token lives in memory.
- Android backup is off, and the APK requests only the permissions it uses (network, notifications, vibration, background work).

## Limitations

- **Custody.** Order funds sit in a Jupiter-managed (Privy) vault until fill, expiry or cancel. You trust Jupiter for that period. Cancel returns USDC to your wallet through a transaction you sign.
- **Snapshot trigger.** The trigger is fixed when you sign. If the market moves, the order does not follow. Use Re-Anchor.
- **No fill guarantee.** The fill is a market swap within your slippage setting. An order may never fill, and the chart's history says nothing about whether it will.
- **Two price feeds.** The app shows CoinGecko's reference, but Jupiter triggers on its own USD price feed. They can differ, and the gap can be larger for thin tokens.
- **Premium is not only slippage.** Jupiter's reported price impact is about zero at these sizes. The premium reflects pool fees and the gap between CoinGecko's reference and the pools, and for fast-moving tokens the reference can lag. See [docs/CURATION.md](docs/CURATION.md).
- **Thin tokens are risky.** They can be hard to sell and can move several percent in minutes.
- **Proxy availability.** If the proxy is down or rate limited, the list and orders do not load. Funds already in the vault are not affected.
- **Buy orders only** (USDC to asset), $11 to $500 per order. Mainnet only: Jupiter's limit orders have no devnet.
- **Background alerts are best effort.** Android decides when background tasks run, so an alert can arrive many minutes late.

## Verification status

What has been run, and what has not, is kept in [docs/VERIFICATION.md](docs/VERIFICATION.md). In short:

- **Automated:** 116 app unit tests, 34 proxy unit tests, route checks against the public proxy, type checks, secret scans of the repo, history and APK.
- **On a physical phone (AWS Device Farm, Pixel 8a, Android 17):** a random-input run confirms the app launches and the screens render with live data. That run cannot connect a wallet.
- **Jupiter Trigger V2 with a throwaway key and no funds:** sign-in, vault lookup and deposit crafting work for every listed asset.
- **Not yet verified by the author:** connecting and signing with Phantom or Solflare on a phone, notifications and the background task on a phone, and any order with real funds (placing, Re-Anchor, cancel). [docs/TEST_PLAN_PHONE.md](docs/TEST_PLAN_PHONE.md) lists these steps; results will be added to the verification log.

## Built during the hackathon

The first commit in this repository is dated Dec 10, 2026, inside the hackathon window (Dec 1 to Dec 15). Everything here was built in that window on top of the official Solana Mobile template: the app screens, the Trigger V2 client, the transaction checks, the proxy and its scheduler, the asset curation scripts, notifications and the release build. `git log` has the full history.

## Privacy

Full policy: [docs/PRIVACY.md](docs/PRIVACY.md). In short:

- **On your device:** the connected wallet address and the Mobile Wallet Adapter auth token (app storage); a Jupiter refresh token in the Android Keystore (used for order-fill alerts); your alert settings. Disconnecting removes the wallet data and the token.
- **What the proxy sees:** your IP address (in memory, for rate limiting), the assets you request, your wallet address for the Seeker check, and for Trigger V2 calls it forwards to Jupiter: your wallet address, signed challenge, access token, signed deposit transactions and order parameters. It never sees a private key. It does not store these; a reverse proxy in front of it may keep access logs.
- **Notifications are local.** No push service is involved. No analytics, no ads, no accounts.

## Licenses and attribution

- Price data by CoinGecko, used through the CoinGecko API under its terms and attribution guide.
- Swap quotes and limit orders use Jupiter (Swap API and Trigger V2). Jupiter's terms apply to orders and vaults.
- The app is based on the Solana Mobile template; its license is in [`app/LICENSE`](app/LICENSE) (Apache-2.0).
- Tokenized stock tokens such as TSLAx are issued by third parties and have no affiliation with AnchorLimit.
