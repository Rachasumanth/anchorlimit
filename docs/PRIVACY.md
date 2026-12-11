# AnchorLimit Privacy Policy

Last updated: 2026-12-11

AnchorLimit (package `com.anchorlimit.app`) is an Android app that compares Solana token prices with a CoinGecko reference price and helps you place limit orders. This page describes what data the app handles. It is also published at https://anchorlimit.100-49-174-38.sslip.io/privacy.html.

**Short version:** no accounts, no analytics, no ads, no tracking SDKs. The app keeps its settings on your phone and sends only what it needs to price data and Jupiter orders through the project's proxy server.

## Data stored on your device

| Data | Where | Why |
|---|---|---|
| Connected wallet address and Mobile Wallet Adapter authorization token | App storage (AsyncStorage) | Keep you connected between launches. |
| Jupiter refresh token | Android Keystore, through `expo-secure-store` | Check whether your orders were filled and send you a notification. |
| Alert settings, watched assets, notification history | App storage (AsyncStorage) | Run price and order-fill alerts. |
| Cached result of the Seeker device ownership check, per wallet address, for 10 minutes | App storage (AsyncStorage) | Decide how many assets you can watch. |

The app never sees your wallet's private keys. Signing happens inside your wallet app.

## Data sent off your device

All network requests go to the AnchorLimit proxy (a small server operated by the project). The proxy holds the API keys, so no keys ship inside the app.

- **Wallet address.** Sent to the proxy for balance lookups, order lists and the Seeker ownership check, and forwarded to Jupiter (order APIs) and Solana RPC.
- **Jupiter sign-in and order calls.** Authentication, order creation, edit, cancel and history requests are forwarded to Jupiter. Order deposits are signed by your wallet and submitted to Solana.
- **Asset prices.** The proxy requests prices from CoinGecko and Jupiter. These requests carry no personal data about you. The list of tokens the app shows is fixed in the app, so you do not enter token addresses.

The proxy keeps no database of requests. It holds short-lived price caches and rate-limit counters in memory. The web host in front of the proxy may log IP addresses and request paths for abuse prevention and operations, under that host's own retention rules.

## Third parties

- **CoinGecko**: reference prices. https://www.coingecko.com/en/privacy
- **Jupiter** (Trigger V2 orders; order funds are held in a Privy-managed vault during an open order): https://jup.ag and Privy's privacy policy at https://privy.io
- **Solana RPC provider**: balance and transaction submission. Blockchain data is public by nature, so transactions you sign are visible on-chain.
- **Your wallet app** (for example Phantom, Solflare, Seeker wallet): governed by its own policy.

AnchorLimit does not sell or share data for advertising.

## Notifications

Alerts are local notifications generated on your phone. The app asks for notification permission. It does not use Firebase Cloud Messaging or any push service. Tapping a notification follows a link that can open only the app's own screens (an asset's order screen, prefilled, or the Orders screen). It never places an order on its own.

## Deleting your data

- In the app, choose **Disconnect wallet**. This clears the wallet data stored on your phone (wallet address and Mobile Wallet Adapter authorization token) and the stored Jupiter token (the refresh token in the Android Keystore).
- Or clear the app's data (Android Settings > Apps > AnchorLimit > Storage > Clear data) or uninstall the app. This removes everything stored on your phone.
- Server-side, the proxy does not keep per-user data to delete. Orders and transactions live on Jupiter and on-chain, and you manage them with Jupiter or through the Orders screen (cancel returns your USDC).

## Children

The app is not directed at children under 13.

## Changes

Updates to this policy are published in this file, with the date above.

## Contact

<PUBLISHER_EMAIL>

You can also open an issue at https://github.com/Rachasumanth/anchorlimit/issues.
