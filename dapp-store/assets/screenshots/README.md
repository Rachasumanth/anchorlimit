# Screenshots (pending)

No screenshots are committed yet on purpose. The dApp Store needs 4 to 8 real device screenshots, and they will be captured from the APK on a phone during the Device Farm run.

Requirements (https://docs.solanamobile.com/dapp-store/listing-page-guidelines):

- PNG, JPG, GIF or WebP, up to 3 MB each.
- First image portrait (9:16) or landscape (16:9). Every other image has the same dimensions as the first.
- At least 1080 px wide and tall is recommended, for example 1080x1920.

Filenames that `../../config.yaml` expects:

1. `01-spreads.png`: home, live spread list
2. `02-longtail.png`: long-tail rows with CoinGecko attribution
3. `03-order-slider.png`: order screen with the anchor slider
4. `04-alerts.png`: alerts settings

Add up to four more (for example Orders and wallet connect) and list them in `config.yaml`.
The web-build images in `docs/screenshots/` are 412 px wide and must not be used for the store.
