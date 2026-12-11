# dApp Store submission kit

Everything needed to list AnchorLimit on the Solana dApp Store, except the items that only exist after the publisher account is set up.

## Placeholders to fill before submitting

| Token | Where it comes from |
|---|---|
| `<PUBLISHER_NAME>`, `<PUBLISHER_WEBSITE>`, `<PUBLISHER_EMAIL>` | Your Publisher Portal profile. The website must be public and about the app or you as developer. The same email is used in `docs/PRIVACY.md`. |
| `<PUBLISHER_WALLET_ADDRESS>` | The new wallet you connect in the portal. Needed for every future update. |
| `<TERMS_OF_USE_URL>` | A public HTTPS terms of use page. The portal requires one and checks the link. None exists in the repo yet. |
| `<APP_NFT_MINT_ADDRESS>` | Minted by the portal when you save the app. |
| `<RELEASE_NFT_MINT_ADDRESS>` | Created when the release is published. |
| `<APK_URI>` | Public URL of the signed APK, or pass `--apk-file` to the CLI. |

Also pending: 4 to 8 real screenshots in `assets/screenshots/` (see the README there). `PRIVACY.md` also contains `<PUBLISHER_EMAIL>` and must be filled in before the policy URL is submitted.

## About config.yaml

The current dApp Store docs describe a portal-backed flow (https://docs.solanamobile.com/dapp-store/submit-new-app). The `dapp-store` CLI (`npm i -g @solana-mobile/dapp-store-cli`, v1.0.1 at time of writing) only publishes new versions from an APK, reading the package name from the APK. It does not consume `config.yaml`. The file keeps the older publisher/app/release/catalog layout as a single reviewed source for the values you paste into the portal form.

## Listing limits checked

- Name: `AnchorLimit` (11 of 25 characters). Short description: 26 of 50 characters.
- Icon 512x512 with opaque background. Banner 1200x600.
- APK: arm64-v8a only, release-signed, minSdk 24, package `com.anchorlimit.app`, versionCode 2.

## Publish

1. Build and sign with the release key (`scripts/build-apk.sh` from the repo root). The dApp Store key must differ from any Google Play key.
2. Create the app in the portal, using values from `config.yaml`.
3. Upload the APK as a new version, or run `dapp-store --apk-file dist-apk/anchorlimit.apk --keypair <keypair.json> --whats-new "..."` with `DAPP_STORE_API_KEY` set.
