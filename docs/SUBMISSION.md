# Submission draft: Superteam Earn

Listing: "Long Tail: Seeker Mobile Apps with Coingecko Data". Deadline 2026-12-15 23:59 UTC.
Copy each answer into the matching form field.

## Placeholders you must fill before submitting

Search this file for these literal strings and replace them:

| Placeholder | Where it appears | What to put |
| :- | :- | :- |
| `<DEMO_VIDEO_URL>` | "Demo video" section and the links list at the end | YouTube (unlisted is fine), Loom or X link that opens without an account |
| `<X_HANDLE>` | "Team members' X handles" section | Your X handle(s), for example `@yourname` |

Nothing else in this file needs your input.

## Public GitHub repository

https://github.com/Rachasumanth/anchorlimit

## Link to your installable APK

https://github.com/Rachasumanth/anchorlimit/releases/tag/v1.0.0 (asset `anchorlimit.apk`, release-signed arm64, package `com.anchorlimit.app`)

Before submitting: open this link in a private browser window and confirm the APK downloads without logging in.

## Demo video (up to 3 minutes)

<DEMO_VIDEO_URL>

The shot list is in [TEST_PLAN_PHONE.md](TEST_PLAN_PHONE.md#demo-video-shot-list-under-3-minutes). The link must open for anyone without an account (YouTube unlisted, Loom, or X).

## Project name and one-line pitch

**AnchorLimit**

> See the hidden spread on Solana instant-buy swaps versus CoinGecko's reference price, then sign a limit order below fair value.

(Length: 127 characters. Limit: 140.)

## What role does CoinGecko API play in your project?

CoinGecko is the fair-value reference the whole product is built on. Without it there is no spread to show and no price to anchor to.

- **Endpoint:** `GET /api/v3/simple/token_price/solana` on the Pro API (Analyst plan) with `vs_currencies=usd`, `include_24hr_change=true` and `include_last_updated_at=true`. One batched call covers all 12 supported mint addresses: 8 tokenized stocks and ETFs (TSLAx, NVDAx, SPYx, AAPLx, CRCLx, COINx, QQQx, GOOGLx) and 4 long-tail SPL tokens (JUP, BONK, WIF, JTO).
- **Access:** a small proxy we run holds the API key and calls CoinGecko. The app only talks to the proxy, so no key is in the APK or the repo. The proxy caches the response for 30 seconds and caps its own upstream calls at 400 per minute, under the plan's 500.
- **What the data drives:**
  1. *The spread.* The home screen and the order screen compare Jupiter's executable buy price for the user's trade size with CoinGecko's global reference price, and show the difference in percent and dollars. For long-tail tokens it is labelled "Slippage & Spread Penalty Avoided".
  2. *The order itself.* The user picks an offset below the reference with a slider. The trigger price is `reference x (1 - offset%)`, computed from a fresh CoinGecko price right before the wallet signs, then sent to Jupiter Trigger V2 as a limit buy. The order is labelled "Fair-Value Snapshot Limit (locked at signing)".
  3. *Re-Anchor.* An open order's trigger can be moved to the live reference price.
  4. *Alerts.* Local push notifications fire when a watched asset's spread penalty crosses the user's threshold (they use the same reference price).
  5. *Context.* Each row shows the 24-hour change from the same response.
- **Attribution:** "Reference prices powered by CoinGecko" is shown on every screen that displays CoinGecko data. The app also states that the reference is CoinGecko's global price and not an exchange quote for the underlying stock.

## How does your app use Solana (Mobile Wallet Adapter or Seeker Connect)?

Mobile Wallet Adapter 2.0, through `@solana-mobile/mobile-wallet-adapter-protocol` (code: `app/lib/wallet.ts`). The app was scaffolded from the official template (`npx solana-mobile@latest create`, `expo-kit-minimal`). It works with Phantom and Solflare on any Android phone, and with the Seeker's wallet. It does not use Seeker Connect or SKR.

- **Connect:** `authorize` on `solana:mainnet`. The auth token is saved and reused. If the wallet later reports a different account, the app stops.
- **Sign in to Jupiter:** `signMessages` signs Jupiter Trigger V2's ownership challenge (the app first checks that the challenge contains the user's own address). Jupiter returns a 15-minute access token and a refresh token.
- **Place an order:** Jupiter crafts a USDC deposit transaction into the user's Jupiter-managed vault. The wallet signs it with `signTransactions`, and Jupiter lands the deposit and creates the order.
- **Cancel an order:** Jupiter crafts a withdrawal transaction. The wallet signs it with `signTransactions`, and the USDC returns to the user's wallet.
- **Local verification before signing:** `app/lib/txguard.ts` decodes each deposit and withdrawal transaction and refuses to ask the wallet to sign unless it matches. For a deposit: the user's wallet is fee payer, only the System, Token, Token-2022, Associated Token Account and Compute Budget programs appear, and the only transfer moves the exact USDC amount from the user's USDC account into a new account owned by the user's vault. For a withdrawal: tokens may only go to the user's own token accounts and refunds only to the user. The app also compares Jupiter's reported vault and amount with the order before decoding.
- **Onchain reads:** the app reads the wallet's SOL and USDC balance (`getBalance`, `getAccountInfo`) through the proxy to warn about an unfunded wallet before signing.
- **Seeker:** no Seeker-specific features. The app runs the same on a Seeker and on any other Android phone.

Custody note for judges: the deposit goes to a Jupiter-managed (Privy) vault until the order fills, expires or is cancelled. AnchorLimit never holds keys or funds.

## Team members' X handles

<X_HANDLE>

## Any feedback on building with CoinGecko API? (optional)

What worked:

- `simple/token_price/solana` took the 12 mint addresses in one request and returned price, 24-hour change and last-updated time for tokenized stocks and long-tail tokens alike. That made a 30-second cache enough to stay well below the rate limit.
- Header-key authentication (`x-cg-pro-api-key`) made it easy to keep the key on a server and out of the APK.
- Every one of the 12 shipped assets had a CoinGecko price, which let us use a single reference source for the whole app.

What was missing or hard:

- **Tokenized stocks have no underlying reference.** `simple/token_price/solana` returns the price of the Solana token, aggregated across venues. The `/rwas` endpoints we looked at do not return the underlying exchange price of the share either. Because of this, we cannot say "this token trades X% off NYSE spot", and the app labels the number "CoinGecko Global Reference Price" instead. A field with the underlying price and whether the market is open would let apps show a true premium or discount.
- **Reference and executable prices differ.** In our tests, Jupiter's executable price for $50 was between about 0.05% and 0.85% above CoinGecko's price on the listed assets. Part of that is the cost of buying and part is differences between price sources, and the API does not let us tell the two apart. Order-book depth for the token's top pool would help.

## Links

- Repository: https://github.com/Rachasumanth/anchorlimit
- APK: https://github.com/Rachasumanth/anchorlimit/releases/tag/v1.0.0
- Demo video: <DEMO_VIDEO_URL>
- Test log: https://github.com/Rachasumanth/anchorlimit/blob/master/docs/VERIFICATION.md
- Public proxy health check: https://anchorlimit-api.100-49-174-38.sslip.io/v1/health

## Existing-project note

AnchorLimit was started on Dec 1, 2026 for this hackathon. The README has a section "Built during the hackathon (from Dec 1)".
