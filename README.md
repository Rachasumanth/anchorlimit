# AnchorLimit

Instant-buy swaps on thin Solana markets hide a spread. AnchorLimit shows it, then lets you set a limit order below fair value and sign it with your wallet.

Native Android app (Expo / React Native) for the Superteam Earn track "Long Tail: Seeker Mobile Apps with CoinGecko Data". Version 1.0.0, package `com.anchorlimit.app`.

Reference prices powered by CoinGecko.

- APK: [GitHub Release v1.0.0](https://github.com/Rachasumanth/anchorlimit/releases/tag/v1.0.0) (asset `anchorlimit.apk`)
- Source: https://github.com/Rachasumanth/anchorlimit
- Phone test steps: [docs/TEST_PLAN_PHONE.md](docs/TEST_PLAN_PHONE.md)
- Submission answers: [docs/SUBMISSION.md](docs/SUBMISSION.md)
- Test log: [docs/VERIFICATION.md](docs/VERIFICATION.md)

## Screenshots

| Spreads | Long-tail rows | Order | Alerts |
|---|---|---|---|
| ![Home: live spread list](docs/screenshots/home.png) | ![Long-tail tokens and attribution](docs/screenshots/home-longtail.png) | ![Order: anchor slider](docs/screenshots/order.png) | ![Alerts](docs/screenshots/alerts.png) |

These were captured from the app's web build at phone width (412 px) against the live proxy, so the prices are real. The Orders screen and the wallet screens need a connected wallet and are not shown here. Device screenshots from the APK will replace these once available.

## What it does

1. **Shows the spread.** For 12 curated assets, the home screen compares the price you would pay on Jupiter for your trade size (the executable buy price) with CoinGecko's global reference price. It works without a wallet.
2. **Anchors a limit order.** On the order screen you drag a one-thumb slider (with haptic ticks) to choose how far below the CoinGecko reference price your buy trigger sits. You also pick the order size, expiry and slippage.
3. **Signs with your wallet.** The app connects through Mobile Wallet Adapter, signs you in to Jupiter Trigger V2, and asks the wallet to sign the USDC deposit that funds the order.
4. **Manages orders.** The Orders screen lists open orders and history. You can Re-Anchor an open order to the live reference price, or cancel it and get your USDC back.
5. **Sends local alerts.** Notifications fire when a watched asset's spread penalty crosses your threshold, and when an open order fills.

Assets: eight tokenized stocks and ETFs (TSLAx, NVDAx, SPYx, AAPLx, CRCLx, COINx, QQQx, GOOGLx) and four long-tail SPL tokens (JUP, BONK, WIF, JTO).

How the numbers are labelled:

- The reference is the **CoinGecko Global Reference Price**. It is not an exchange quote (for example NYSE) for the underlying stock.
- For the long-tail SPL tokens the penalty is labelled **Slippage & Spread Penalty Avoided**.
- Orders are a **Fair-Value Snapshot Limit (locked at signing)**. The trigger is computed from the CoinGecko reference at the moment you sign and does not follow the market afterwards. **Re-Anchor to Live Fair Value** edits the trigger of an existing order in place (Jupiter Trigger V2 `PATCH`).
- The fill price is not guaranteed. When the trigger hits, Jupiter swaps at market within the slippage you chose.

## Install (Android)

1. On the phone, open the [v1.0.0 release](https://github.com/Rachasumanth/anchorlimit/releases/tag/v1.0.0) and download `anchorlimit.apk`.
2. Open the downloaded file. When Android asks, allow your browser or file manager to **install unknown apps** (usually under Settings > Apps > Special access > Install unknown apps; wording varies by phone), then tap Install.
3. Open AnchorLimit. The spread list loads with no wallet.

The APK is built for arm64 phones (nearly all current Android phones). It is signed with the project's release key.

Wallets: any Mobile Wallet Adapter 2.0 wallet. Phantom and Solflare are the ones used in [docs/TEST_PLAN_PHONE.md](docs/TEST_PLAN_PHONE.md). On a Seeker, the built-in wallet also works.

To place a real order you need USDC and a little SOL for network fees in the same wallet. The app's minimum order is $11 (Jupiter's own minimum is $10). Its maximum is $500 in this release.

## Build from source

Requirements: Node 20+, JDK 17, Android SDK (platform 36), Linux or macOS shell.

```bash
git clone https://github.com/Rachasumanth/anchorlimit.git
cd anchorlimit/app
npm install
npx expo prebuild -p android      # generates app/android (git-ignored)
cd ..
scripts/build-apk.sh              # release build, arm64 only
scripts/scan-secrets.sh           # confirms no API key is in the repo or the APK
```

Output: `dist-apk/anchorlimit.apk`.

`scripts/build-apk.sh` does four things: runs `expo prebuild` if `app/android` is missing, writes `android/local.properties`, runs `./gradlew assembleRelease -PreactNativeArchitectures=arm64-v8a`, and signs the result with `apksigner`. It has the maintainer's paths hard-coded, so a contributor edits these lines first:

| Line in `scripts/build-apk.sh` | Default | Change it to |
|---|---|---|
| `export JAVA_HOME=... ANDROID_HOME=...` | `$HOME/dev-tools/jdk17`, `$HOME/dev-tools/android-sdk` | your JDK 17 and Android SDK folders |
| `apksigner sign --ks ...` | `$HOME/.anchorlimit-signing/release.jks` | your keystore |
| `--ks-pass file:...` | `$HOME/.anchorlimit-signing/pw.txt` | a file that contains only your keystore password |
| `--ks-key-alias` | `anchorlimit` | your key alias |

Sign with your own keystore:

```bash
keytool -genkeypair -v -keystore ~/my-release.jks -alias anchorlimit \
  -keyalg RSA -keysize 2048 -validity 10000
printf '%s' 'your-keystore-password' > ~/my-release.pw && chmod 600 ~/my-release.pw
```

An APK signed with a different key cannot update an installed APK signed with the release key. Uninstall the old one first. Keystores (`*.jks`, `*.keystore`) and `.env*` files are git-ignored. Never commit them.

To point the app at your own proxy, set the variable when you build:

```bash
EXPO_PUBLIC_PROXY_URL=https://proxy.example.com scripts/build-apk.sh
```

The value is read when the JavaScript bundle is built, so rebuild after changing it. If the variable is unset, the app uses the public proxy `https://anchorlimit-api.100-49-174-38.sslip.io`.

Checks that do not need a build:

```bash
cd app && npm test && npx tsc --noEmit        # 13 app unit tests
cd proxy && npm install && npm test            # 6 proxy unit tests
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

Run locally (Node 20+, no dependencies needed for the server itself):

```bash
cd proxy
set -a && . /path/to/your/private.env && set +a   # exports COINGECKO_API_KEY and JUPITER_API_KEY
PORT=8787 node server.mjs
curl http://127.0.0.1:8787/v1/health               # {"ok":true}
cd ../scripts && npm install && BASE=http://127.0.0.1:8787 node verify-routes.mjs   # 30 route checks
```

Deploy, either way:

- **Node host.** Run `node server.mjs` under systemd with `EnvironmentFile=` pointing at a root-only file holding the keys, behind a reverse proxy such as Caddy that provides HTTPS and appends the client address to `X-Forwarded-For`. This is how the public instance runs.
- **Cloudflare Worker.** `cd proxy && npx wrangler secret put COINGECKO_API_KEY && npx wrangler secret put JUPITER_API_KEY && npx wrangler deploy`. `src/index.js` is the Worker entry. Note that `api.mainnet-beta.solana.com` blocks Cloudflare Worker egress, so `/v1/rpc` depends on the fallback RPC endpoints there.

Proxy behaviour:

- Allowlist only: `/v1/health`, `/v1/assets`, `/v1/reference`, `/v1/quote`, `/v1/rpc` (only `getBalance` and `getAccountInfo`) and the Trigger V2 routes the app uses (auth, vault, deposit craft, create, edit, cancel, history). Everything else returns 404.
- Caching: reference prices 30 s, Jupiter quotes 10 s.
- Limits: 120 requests per minute per IP, and a global cap on upstream calls per minute (CoinGecko 400, Jupiter 300) so many clients cannot exhaust the shared API budgets.
- Request bodies are capped (20 KB for Trigger calls, 64 KB overall).

## How CoinGecko API is used

CoinGecko is the fair-value reference that every screen is built on.

- **Endpoint:** `GET /api/v3/simple/token_price/solana` on `pro-api.coingecko.com` (Analyst plan), with `vs_currencies=usd`, `include_24hr_change=true` and `include_last_updated_at=true`. The proxy sends one batched call for all 12 mint addresses and caches the answer for 30 seconds. The app reads it from `GET /v1/reference`.
- **What it drives:**
  - The spread shown on the home and order screens: Jupiter's executable price for your size compared with the CoinGecko reference.
  - The trigger price: `trigger = reference x (1 - offset%)`. The reference is fetched again right before you sign.
  - Re-Anchor: the new trigger comes from the live reference.
  - The 24-hour change on each row, and the spread-threshold alerts.
- **Attribution:** "Reference prices powered by CoinGecko" appears on every screen that shows CoinGecko data.
- **Caveat:** for tokenized stocks the reference is CoinGecko's global price for the Solana token, not the exchange price of the underlying share.
- **Keys:** the key stays on the proxy. It is not in the repo or the APK.

## How Solana Mobile is used (Mobile Wallet Adapter)

The app starts from the official template (`npx solana-mobile@latest create`, template `expo-kit-minimal`) and uses `@solana-mobile/mobile-wallet-adapter-protocol` (MWA 2.0) in `app/lib/wallet.ts`.

| Step | MWA call | Used for |
|---|---|---|
| Connect | `authorize` (chain `solana:mainnet`) | Gets the account and an auth token that is reused on later sessions |
| Sign in | `signMessages` | Signs Jupiter's ownership challenge to get a 15-minute access token |
| Place order | `signTransactions` | Signs the USDC deposit into your Jupiter vault |
| Cancel order | `signTransactions` | Signs the withdrawal that returns USDC to your wallet |
| Disconnect | `deauthorize` | Revokes the auth token |

Each operation opens one wallet session, re-authorizes with the saved token, and refuses to continue if the wallet now exposes a different account.

The app has no Seeker-specific features. It does not use SKR, the Seeker Genesis Token or Seeker Connect, and it behaves the same on a Seeker and on any other Android phone.

## Architecture

```
 Android phone                                   Your server (Node or Cloudflare Worker)
+-------------------------------+              +-------------------------------------------+
| AnchorLimit app               |   HTTPS      | proxy (allowlist, cache, rate limits)     |
|  - spread list, order screen  | -----------> |  holds COINGECKO_API_KEY, JUPITER_API_KEY |
|  - txguard (checks every tx)  |              +-----+----------------+----------------+---+
|  - local notifications        |                    |                |                |
+---------------+---------------+                    v                v                v
                |  Mobile Wallet Adapter     CoinGecko Pro API   Jupiter swap API   Solana RPC
                v  (authorize, signMessages,  /simple/token_price  quotes            getBalance
+---------------+---------------+   signTransactions)            Jupiter Trigger V2  getAccountInfo
| Wallet app (Phantom, Solflare,|                                (auth, vault, deposit,
| Seeker wallet) holds the keys |                                 orders, cancel)
+-------------------------------+
```

The proxy forwards Trigger V2 requests as-is, including your access token. Jupiter holds the deposited USDC in a Privy-managed vault until the order fills, expires or is cancelled.

## Security model

- **API keys are server side only.** The APK contains the proxy URL and nothing else. `scripts/scan-secrets.sh` greps the repo and an unzipped APK for key-shaped strings, and also greps the APK for the header names `x-cg-pro-api-key` and `x-api-key`. It exits with an error if it finds any.
- **AnchorLimit holds no keys and no funds.** Your wallet signs everything. USDC for an order goes to a Jupiter-managed vault, not to the project.
- **Transactions are checked before the wallet is asked to sign.** `app/lib/txguard.ts` decodes the transaction Jupiter returns and throws `Refusing to sign: ...` unless it matches what the app expects.
  - *Deposit:* no address lookup tables; your wallet is the fee payer; only the Compute Budget, Associated Token Account, System, Token and Token-2022 programs appear. Associated token accounts may be created only if you pay, for you or your vault, for the USDC or asset mint. The only other account creation allowed is a 165-byte token account created from your vault (`CreateAccountWithSeed`, at most 0.01 SOL rent), initialized with the vault as owner for the USDC mint. The only transfer allowed is a `TransferChecked` of USDC from your own USDC account into that new account, for exactly the order amount, authorized by you. Before decoding, `trigger.ts` also checks that the receiver address equals your vault address and the amount equals the order amount.
  - *Withdrawal (cancel):* no lookup tables; same program allowlist. Token transfers must go to your own associated token account for that mint, account creations must be owned by you, a system transfer must pay you, and a closed account must refund you. This check limits where funds can go. It does not check the amounts.
  - *Sign-in:* the app refuses to sign a challenge that does not contain your own wallet address.
- **The wallet app is a second check.** It shows its own prompt for every signature.
- **Proxy hardening.** Allowlisted routes only, size caps, per-IP and global rate limits, and unknown mints are rejected. The per-IP limit uses the right-most `X-Forwarded-For` entry so spoofed headers do not bypass it ([docs/VERIFICATION.md](docs/VERIFICATION.md)).
- Android backup is turned off for the app (`allowBackup: false`).

## Limitations

- **Custody.** Order funds sit in a Jupiter-managed (Privy) vault until fill, expiry or cancel. You trust Jupiter for that period. Cancel returns USDC to your wallet through a transaction you sign.
- **Snapshot trigger.** The trigger is fixed when you sign. If the market moves, the order does not follow. Use Re-Anchor.
- **No fill guarantee on price.** The fill is a market swap within your slippage setting. The amount received is not fixed. An order may never fill.
- **Two price feeds.** The app shows CoinGecko's reference, but Jupiter triggers on its own USD price feed. They can differ slightly, and the gap can be larger for thin tokens.
- **Reference, not the stock exchange.** For tokenized stocks the reference is the token's global price, so it can differ from the underlying share price, especially outside market hours.
- **Spreads can be near zero.** On liquid names the measured spread was small (about 0.05% to 0.85% at $50 in testing). The app shows the real number even when it is near zero.
- **Proxy availability.** If the proxy is down or rate limited, the spread list and orders do not load. Funds already in the vault are not affected.
- **Buy orders only** (USDC to asset), $11 to $500 per order in this release.
- **Background alerts are best effort.** Android decides when background tasks run, so an alert can arrive many minutes late.
- **Real-money flows are verified by phone.** Order, cancel and Re-Anchor with a funded wallet are covered by [docs/TEST_PLAN_PHONE.md](docs/TEST_PLAN_PHONE.md) and are checked by the user on a phone. Automated checks used a throwaway key with no funds (see Testing).

## Testing

- Proxy unit tests: 6/6 pass.
- App unit tests: 13/13 pass.
- Route checks (`scripts/verify-routes.mjs`): 30/30 pass against a local proxy and against the public URL.
- Trigger V2 sign-in, vault registration and deposit crafting were verified with a throwaway key. Details and the exact Jupiter error strings are in [docs/VERIFICATION.md](docs/VERIFICATION.md).

## Built during the hackathon (from Dec 1)

AnchorLimit was started on Dec 1, 2026 for this hackathon (build window Dec 1 to Dec 15). Everything in this repository was built in that window on top of the official Solana Mobile template: the app screens, the Trigger V2 client, the transaction checks (`txguard`), the proxy, the asset curation scripts, notifications and the release build.

## Privacy

- **On your device:** the connected wallet address and the Mobile Wallet Adapter auth token (app storage); a Jupiter refresh token kept in the device's encrypted secure store (Android Keystore through `expo-secure-store`), used so notifications can check your orders in the background; and your alert settings. The Jupiter access token lives in memory only. Disconnecting, or clearing the app's data in Android settings, removes the wallet data.
- **What the proxy sees:** your IP address (used in memory for rate limiting), the assets and order sizes you request quotes for, and, for Trigger V2 calls it forwards to Jupiter, your wallet address, signed challenge, access token, signed deposit transactions and order parameters. It does not see your private key, which never leaves the wallet app. The proxy forwards these requests and does not store them. If you host a reverse proxy in front of it, its access logs are your own decision.
- **Notifications are local.** They are created on the phone. No push service or third-party server is involved.
- **No analytics.** The app has no analytics or advertising SDK and no account system.

## Licenses and attribution

- Reference prices powered by CoinGecko. CoinGecko data is used through the CoinGecko API under its terms and attribution guide.
- Swap quotes and limit orders use Jupiter (Swap API and Trigger V2). Jupiter's terms apply to orders and vaults.
- The app is based on the Solana Mobile template; its license is in [`app/LICENSE`](app/LICENSE) (Apache-2.0).
- "Tokenized stock" tokens such as TSLAx are issued by third parties. AnchorLimit has no affiliation with them, and nothing here is investment advice.
