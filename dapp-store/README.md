# dApp Store submission kit

Everything needed to list AnchorLimit on the Solana dApp Store, except the items that only exist after the publisher account is set up.

## Placeholders to fill before submitting

These values cannot be known until the publisher account exists. Everything else in `config.yaml` is final for version 1.1.1 (version code 4).

| Token | Where it comes from |
|---|---|
| `<PUBLISHER_NAME>` | Your Publisher Portal profile (individual or organization name). |
| `<PUBLISHER_EMAIL>` | Your developer email. Also used as support email. `docs/PRIVACY.md` and `site/privacy.html` show the same placeholder in their Contact section; replace it there too (the issue tracker link already works). |
| `<PUBLISHER_WALLET_ADDRESS>` | The new wallet you connect in the portal. Needed for every future update. |
| `<APP_NFT_MINT_ADDRESS>` | Minted by the portal when you save the app. |
| `<RELEASE_NFT_MINT_ADDRESS>` | Created when the release is published. |
| `<APK_URI>` | Public HTTPS URL of the signed APK, or upload the file in the portal (or pass `--apk-file` to the CLI). `https://apk.100-49-174-38.sslip.io/anchorlimit.apk` always serves the newest build. |

Already set: website `https://anchorlimit.100-49-174-38.sslip.io`, privacy policy `.../privacy.html`, terms of use `.../terms.html` (pages in `site/`, deploy steps in `site/README.md`). Deploy the site before you submit: the portal checks each link.

Also pending: 4 to 8 real screenshots in `assets/screenshots/` (see the README there).

## What the official docs require (checked 2026-12-11)

Sources: https://docs.solanamobile.com/dapp-store/submit-new-app and https://docs.solanamobile.com/dapp-store/listing-page-guidelines.

- **Terms and privacy: both required.** "A terms of service and a privacy policy, each on its own publicly reachable HTTPS page." The portal checks every link, and broken links are a listed rejection reason. This is why `site/terms.html` exists.
- **Website: required.** Must be public and about the app, the company or you as the developer. Unreachable or off-topic sites are a listed rejection reason.
- **Screenshots: 4 to 8 images or videos.** JPG, PNG, GIF or WebP, up to 3 MB each. The first preview is portrait (9:16) or landscape (16:9); every other preview must have the same dimensions as the first. At least 1080 px in width and height is recommended (not required), for example 1080x1920. Videos: `.mp4`, up to 30 MB, 1080p recommended.
- **Icon:** exactly 512x512, with a background color (no transparency). **Banner:** exactly 1200x600.
- **Name:** at most 25 characters. **Short description:** at most 50 characters.
- **APK:** release-signed (debug builds are rejected), supports `arm64-v8a`, at most 2 GB.
- **Publisher:** identity verification (KYC for individuals, KYB for companies) before you can add a dApp, and a new wallet used only for publishing.

## About config.yaml

The current dApp Store docs describe a portal-backed flow (https://docs.solanamobile.com/dapp-store/submit-new-app). The `dapp-store` CLI (`npm i -g @solana-mobile/dapp-store-cli`, v1.0.1 at time of writing) only publishes new versions from an APK, reading the package name from the APK. It does not consume `config.yaml`. The file keeps the older publisher/app/release/catalog layout as a single reviewed source for the values you paste into the portal form.

## Listing limits checked

- Name: `AnchorLimit` (11 of 25 characters). Short description: 26 of 50 characters.
- Icon 512x512 with opaque background (`assets/icon-512.png`). Banner 1200x600 (`assets/banner-1200x600.png`).
- APK: arm64-v8a only, release-signed, minSdk 24, package `com.anchorlimit.app`, version 1.1.1 (versionCode 4).

## Publish

1. Build and sign with the release key (`scripts/build-apk.sh` from the repo root). The dApp Store key must differ from any Google Play key.
2. Create the app in the portal, using values from `config.yaml`.
3. Upload the APK as a new version, or run `dapp-store --apk-file dist-apk/anchorlimit.apk --keypair <keypair.json> --whats-new "..."` with `DAPP_STORE_API_KEY` set.
