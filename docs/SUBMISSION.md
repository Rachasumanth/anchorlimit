# Submission draft: Superteam Earn

Listing: "Long Tail: Seeker Mobile Apps with Coingecko Data". Deadline 2026-12-15 23:59 UTC.
Copy each answer into the matching form field.

## Placeholders you must fill before submitting

Search this file for these literal strings and replace them:

| Placeholder | Where it appears | What to put |
| :- | :- | :- |
| `<DEMO_VIDEO_URL>` | "Demo video" section and the links list at the end | YouTube (unlisted is fine), Loom or X link that opens without an account |
| `<X_HANDLE>` | "Team members' X handles" section | Your X handle(s), for example `@yourname` |

Nothing else in this file needs your input. Before submitting, also check that the repository is public and that the APK link below downloads in a private browser window without logging in.

## Public GitHub repository

https://github.com/Rachasumanth/anchorlimit

## Link to your installable APK

https://github.com/Rachasumanth/anchorlimit/releases/latest (asset `anchorlimit.apk`, release-signed arm64, package `com.anchorlimit.app`)

## Demo video (up to 3 minutes)

<DEMO_VIDEO_URL>

The shot list is in [TEST_PLAN_PHONE.md](TEST_PLAN_PHONE.md#demo-video-shot-list-under-3-minutes-no-funds-needed). It is written for an empty wallet and shows the wallet flow: the connect request, the message signature in the wallet app, and "Wallet verified". The link must open for anyone without an account (YouTube unlisted, Loom, or X).

## Project name and one-line pitch

**AnchorLimit**

> See what an instant Solana buy costs above CoinGecko's fair price, then anchor a limit order below it with your wallet.

(Length: 119 characters. Limit: 140.)

## What role does CoinGecko API play in your project?

CoinGecko is the fair-value reference the whole product is built on, and the source of the market context on the order screen. Without it there is no premium to show, no price to anchor to and no chart. All calls use the Pro API (Analyst plan) through a proxy we run, so no key is in the APK or the repo.

- **`GET /simple/token_price/solana`** (`vs_currencies=usd`, `precision=full`, 24-hour change, last-updated time). One batched call covers all 11 supported mint addresses: 9 tokenized stocks and ETFs (TSLAx, NVDAx, SPYx, AAPLx, CRCLx, COINx, QQQx, GOOGLx, AVGOx) and 2 long-tail Solana tokens (CBUCKS, YZY). `precision=full` is needed because thin tokens are priced below a cent.
- **`GET /onchain/networks/solana/tokens/{mint}/pools`** gives each asset's top pool by liquidity (name, DEX, liquidity, 24-hour volume), shown on the order screen.
- **`GET /onchain/networks/solana/pools/{pool}/ohlcv/hour`** gives seven days of hourly candles. The order screen draws them as a chart with the user's trigger as a line, and says on how many of the last 7 days the price traded at or below that trigger.
- **What the data drives:**
  1. *The premium.* The home and order screens compare Jupiter's executable buy price for the user's trade size with CoinGecko's price, in percent and dollars ("Instant-buy premium").
  2. *The order.* The user picks an offset below the reference with a slider. The trigger is `reference x (1 - offset%)`, from a fresh CoinGecko price right before the wallet signs, sent to Jupiter Trigger V2 as a limit buy. It is labelled "Fair-Value Snapshot Limit (locked at signing)".
  3. *Re-Anchor.* An open order's trigger can be moved to the live reference.
  4. *Alerts.* A local notification fires when a watched asset's premium crosses the user's threshold; it carries the data and opens the order screen prefilled.
  5. *Context.* 24-hour change per row, pool liquidity and the 7-day chart.
- **Curation.** The thin tokens were chosen with CoinGecko's on-chain pool data (liquidity and volume filters) and measured premiums. Method and caveats: `docs/CURATION.md`.
- **Attribution.** "Price data by CoinGecko" (linking to CoinGecko) is shown at the top and bottom of the home screen, with the chart and prices on the order screen, on the Alerts screen and in alert text. The app states that for tokenized stocks the reference is CoinGecko's price for the Solana token, not an exchange quote for the underlying share.
- **Budget.** The proxy caches responses (reference 30 s, market data 5 min) and caps its own CoinGecko calls at 400 per minute, under the plan's 500.

## How does your app use Solana (Mobile Wallet Adapter or Seeker Connect)?

Mobile Wallet Adapter 2.0, through `@solana-mobile/mobile-wallet-adapter-protocol` (code: `app/lib/wallet.ts`). The app was scaffolded from the official template (`npx solana-mobile@latest create`, `expo-kit-minimal`). Any MWA wallet app can connect. The app does not use Seeker Connect or SKR. Which wallets have been tested is stated in `docs/VERIFICATION.md`.

- **Connect:** `authorize` on `solana:mainnet`, plus `getCapabilities` to see whether the wallet reports `signTransactions`. The auth token is saved and reused; if the wallet later reports a different account, the app stops.
- **Verify wallet, no funds needed:** right after connecting, `signMessages` signs Jupiter Trigger V2's ownership challenge (the app first checks the challenge contains the user's own address). Jupiter returns an access token and the card shows "Wallet verified". This is the real signing flow a judge with an empty wallet can complete.
- **Place an order:** Jupiter crafts a USDC deposit transaction into the user's Jupiter-managed vault. The wallet signs it with `signTransactions`, and Jupiter lands the deposit and creates the order. This needs at least $11 USDC and a little SOL on mainnet; Jupiter's limit orders have no devnet.
- **Cancel an order:** Jupiter crafts a withdrawal transaction. The wallet signs it with `signTransactions`, and the USDC returns to the user's wallet.
- **Local verification before signing:** `app/lib/txguard.ts` decodes each deposit and withdrawal transaction and refuses to ask the wallet to sign unless it matches (fee payer, allowed programs, exact amount and destination for deposits; tokens only to the user's own accounts for withdrawals).
- **Onchain data:** SOL and USDC balances (`getBalance`, `getAccountInfo`) are read through the proxy to block an unfunded order before anything is signed.
- **Seeker:** a read-only check for a Seeker Genesis Token (Token-2022 group membership, following `@solana-mobile/skr-genesis-token`) shows a "Seeker verified" badge and raises the alert watch limit from 5 to 8. It never blocks anything: on a non-Seeker phone the app is identical.

Custody note for judges: the deposit goes to a Jupiter-managed (Privy) vault until the order fills, expires or is cancelled. AnchorLimit never holds keys or funds.

## Team members' X handles

<X_HANDLE>

## Any feedback on building with CoinGecko API? (optional)

What worked:

- `simple/token_price/solana` took all the mint addresses in one request and returned price, 24-hour change and last-updated time for tokenized stocks and thin tokens alike. A 30-second cache kept us far below the rate limit.
- `precision=full` fixed a real problem: without it a token priced at about $0.0000018 came back with 3 significant figures, a rounding step larger than the premium we were measuring.
- The on-chain endpoints (top pools, hourly OHLCV) were on the Analyst plan and gave the order screen something real to show. Header-key authentication made it easy to keep the key on a server and out of the APK.

What was missing or hard:

- **Tokenized stocks have no underlying reference.** The Solana-token price is aggregated across venues. The `/rwas` endpoints we looked at do not return the underlying exchange price of the share either. We therefore cannot say "this token trades X% off NYSE spot" and label the number as CoinGecko's price for the token. A field with the underlying price and whether its market is open would allow a true premium or discount.
- **Reference and pool prices disagree on volatile tokens.** On fast-moving thin tokens (for example AU79 and OpiumBird, which we measured and then removed from the app) CoinGecko's reference lagged the top pool by roughly 1 to 3% in our measurements, which looks like a premium when buying. The simple-price response gives `last_updated_at` but no per-source breakdown, so we could not tell a real cost from a stale reference. A price age or a pool-based price field would help.
- **Pool listing order is not liquidity order.** `/tokens/{mint}/pools` did not return the deepest pool first for some tokens, so we sort by `reserve_in_usd` ourselves. Documenting the ordering or offering a sort parameter would save a call.
- **Candles come newest first, and the price side depends on the pool.** For pools where our token is the quote token you must pass `token=quote` (or the mint) or you get the other token's price. This is documented but easy to miss.

## Links

- Repository: https://github.com/Rachasumanth/anchorlimit
- APK: https://github.com/Rachasumanth/anchorlimit/releases/latest
- Demo video: <DEMO_VIDEO_URL>
- Verification log: https://github.com/Rachasumanth/anchorlimit/blob/master/docs/VERIFICATION.md
- Asset curation: https://github.com/Rachasumanth/anchorlimit/blob/master/docs/CURATION.md
- Public proxy health check: https://anchorlimit-api.100-49-174-38.sslip.io/v1/health

## Existing-project note

The first commit in the repository is dated Dec 10, 2026, inside the hackathon window (Dec 1 to Dec 15). Everything in it was built during the hackathon on top of the official Solana Mobile template. The README has a section "Built during the hackathon".
