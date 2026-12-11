# AnchorLimit app

Native Android app (Expo 58, React Native 0.88) that compares Solana token prices with the CoinGecko reference price and signs limit orders through Mobile Wallet Adapter. Package `com.anchorlimit.app`. Created from the official `solana-mobile create` template (`expo-kit-minimal`). Project overview, features and verification notes are in the repository README: [../README.md](../README.md).

## Run

```bash
npm install
npx expo start --web              # UI in a browser at phone width (wallet signing is Android only)
npx expo prebuild -p android      # generates android/ (git-ignored)
```

Build the signed release APK from the repository root: `scripts/build-apk.sh`. The app ships release builds only, so there is no dev client.

## Configuration

`EXPO_PUBLIC_PROXY_URL` is the base URL of the AnchorLimit proxy (see `../proxy`). It defaults to the hosted proxy in `constants/`. API keys live only in the proxy and are never bundled into the app.

```bash
EXPO_PUBLIC_PROXY_URL=https://proxy.example.com npx expo start --web
```

## Checks

```bash
npx tsc --noEmit
npm test            # vitest
```

## Layout

- `app/` screens (expo-router)
- `components/` UI and wallet context
- `lib/` API client, wallet, alerts, math, transaction guard
- `plugins/with-release-hardening.js` config plugin: R8 off and keep rules for the release launch crash (do not remove)
