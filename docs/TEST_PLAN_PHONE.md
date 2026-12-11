# Phone test plan (empty wallet first, three wallets, funded order optional)

This plan is for a normal Android phone. It tests three wallet apps: Phantom, Solflare and Solana Mobile's Mock MWA Wallet (the "Fake Wallet" the hackathon rules mention). **Parts A to D need no money at all.** They cover everything a judge can check without funds: install, live data, the chart, connecting a wallet, signing a message, alerts, and the notification that opens a prefilled order. Part E is the only part that needs funds (about $15). Skip it if you have none: the app then shows, in plain words, what a real order needs and that nothing was signed.

Wording of buttons and messages comes from the app code. If something reads slightly different on your screen, that is fine. Report only differences in behaviour.

Expect Parts A to D to take 20 to 30 minutes, plus a wait for the background-alert check.

## What you need

| Item | Needed for | Amount |
|---|---|---|
| An Android phone (arm64, almost every phone since about 2017) | everything | none |
| Phantom, Solflare and the Solana Mobile **Mock MWA Wallet** (Part C), set up with any wallet, **empty is fine** | Parts B to D | none |
| USDC on Solana in that wallet | Part E only | about $12 (the app's minimum order is $11) |
| SOL in the same wallet | Part E only | about 0.01 SOL for fees |

For Part E: the USDC and the SOL must be in the **same wallet account** the app is connected to, and the USDC must be on the **Solana** network. Your $11 is not spent: it sits in a Jupiter-managed vault while the order is open and returns to your wallet when you cancel. A few thousandths of a SOL go to fees and account rent. An order set 0.4% below the market is unlikely to fill during the test; if it does fill, you hold the token instead of USDC, which is the normal outcome of a limit order.

## Steps

Write down the time of any step that fails. It helps with the logs.

### Part A. Install and first launch

1. **Download the APK.** On the phone, open the latest release at https://github.com/Rachasumanth/anchorlimit/releases/latest and tap `anchorlimit.apk`. (If you were given a direct download link, use that.)
   *Expected:* the file downloads. Android may warn that this type of file can harm your device. That is the standard warning for any APK outside Google Play.
2. **Install it.** Open the file. If Android says your browser (or file manager) is not allowed to install apps, tap Settings, switch on **Allow from this source**, go back and tap Install. If an older AnchorLimit is installed, this updates it.
   *Expected:* "App installed". If Play Protect asks to scan the app, choose Scan or Install anyway.
3. **First launch, no wallet.** Open AnchorLimit.
   *Expected:* the home screen opens (a dark screen with the title "AnchorLimit", a "Wallet" card, order-size chips and a list). Within a few seconds 11 assets appear: TSLAx, NVDAx, SPYx, AAPLx, CRCLx, COINx, QQQx, GOOGLx, AVGOx, then CBUCKS (tagged "Thin market") and YZY. Each row shows a Reference price, the 24-hour change, and an **Instant-buy premium** in percent with a dollar amount for the chosen size. "Price data by CoinGecko" appears near the top and at the bottom. Tap $25, $100 and $250: the numbers update (a size other than $50 can take up to about 15 seconds to fill because the proxy paces Jupiter requests). Pull down to refresh.
   *If rows say "Quoting…" for more than 30 seconds, or you see an error:* check your internet and see "If something fails".
4. **Run the self-test.** Tap **Alerts**, scroll to the bottom and tap **Run self-test**. It sends nothing and spends nothing.
   *Expected:* "Self-test passed", with a tick for Crypto (address derivation), Proxy reachable, CoinGecko reference via proxy (11 prices), CoinGecko pool and hourly chart, and Secure storage, then the notification permission and wallet status. If it says "Self-test found a problem", screenshot the dialog and stop: the failing line says which part of the phone runtime is broken.

### Part B. Market data and the anchor slider (no wallet)

5. **Open an asset.** Go back and tap **CBUCKS** (or any thin token).
   *Expected:* the order screen shows the CoinGecko reference price, the instant-buy price from Jupiter and the premium. Below it a card "Last 7 days on CoinGecko" shows the top pool (name, DEX, liquidity, 24-hour volume), an hourly chart with a line labelled "trigger $…", and a sentence such as "Price traded at or below this trigger on 3 of the last 7 days." followed by "History only: it says nothing about whether this order will fill." "Chart data by CoinGecko" is shown under the chart.
6. **Drag the slider.** Drag the green thumb left and right in the card "Fair-Value Snapshot Limit (locked at signing)".
   *Expected:* you feel a small haptic tick at each step; the offset (for example 1.3%), the line "CoinGecko Reference ($X) − 1.3% → Fixed Trigger: $Y" and the trigger line on the chart move together; the "touched this trigger" sentence changes; a line says how many more tokens you would get if the order filled at the trigger instead of buying now.

### Part C. Connect and verify, with an empty wallet (repeat for each wallet)

**Get the three wallets.** Phantom and Solflare are in the Play Store. The Mock MWA Wallet is Solana Mobile's development wallet (the "Fake Wallet" the hackathon rules mention): https://github.com/solana-mobile/mock-mwa-wallet. The project publishes no prebuilt release and says to build it in Android Studio; the project owner can give you a prebuilt debug APK built from that unmodified source (it is for testing only: no real funds or keys). After installing it, open it once and press **Authenticate**, which enables signing for 15 minutes; it keeps no keys between runs and can simulate errors, so it is the safest way to see decline and error behaviour. If Android keeps asking which wallet to use, pick the one you are testing in the chooser, or install one wallet at a time.

For **each** wallet do steps 7 to 11. Write down the wallet name and version, and what you saw.

7. **Connect.** On the home screen tap **Connect wallet** in the Wallet card.
   *Expected:* the wallet app opens **once** with a connect request for "AnchorLimit". Approve it. Then, in the same wallet screen or right after, the wallet asks you to **sign a message** (it contains your wallet address and says it only proves ownership). Approve it. You return to AnchorLimit.
8. **Check the result.** *Expected:* the Wallet card shows your address, **Wallet verified ✓**, and either "Signed in to Jupiter with a message signature. No funds moved." or, if Jupiter could not be reached, "Signature checked on this phone". If the wallet shows an error instead, copy its exact text (for example anything mentioning "identity", "icon" or a code such as -32602): that points at the app identity the wallet is validating.
9. **Run the self-test.** Alerts → **Run self-test**. *Expected:* the Wallet line says "connected abcd…wxyz" and one of "can sign transactions", "signTransactions not reported", or "CANNOT sign transactions (orders need this)". Write down which one, for each wallet.
10. **Close and reopen the app.** Swipe AnchorLimit out of the recent apps list and open it again. *Expected:* your address is still shown with **Wallet verified ✓** ("You signed earlier…") and a **Sign again** button, without any wallet prompt. Tap **Sign again** and approve: the wallet asks for the signature once.
11. **Disconnect and reconnect.** Tap **Disconnect**. *Expected:* the card returns to "Wallet" with a Connect button, and **the wallet app does not open**. Tap **Connect wallet** again and approve: it works the same as step 7.

**Cases that must not break the app** (do these once, with any wallet; the Mock MWA Wallet can simulate them):

12. **Decline the connection.** Tap Connect wallet, then decline in the wallet. *Expected:* a dialog "Wallet connection was declined." and the Wallet card still offers Connect. Nothing is stored.
13. **Connect, then decline the signature.** Approve the connection, decline the message. *Expected:* the wallet stays connected and the card says "Not verified: Request was declined in the wallet." with a **Verify wallet (free signature)** button. Tap it and approve: it becomes **Wallet verified ✓**.
14. **Back out.** Tap Connect wallet and press Back or close the wallet without choosing. *Expected:* "Cancelled." (or the wallet-closed message), and the app is usable again.
15. **Wallet not responding.** Force-stop the wallet app, then tap Connect wallet. *Expected:* if the wallet takes too long the app retries once by itself; if it still fails it says "The wallet did not respond in time. Open your wallet app once, then tap the button again." After opening the wallet once, connecting works.
16. **Order screen while disconnected.** Open any asset. *Expected:* the button at the bottom reads **Connect wallet** (not "place order"); tapping it connects and signs as in step 7, and no error dialog appears behind the wallet screen.

### Part D. Alerts and the notification that opens a prefilled order

17. **Allow notifications and watch assets.** Tap **Alerts**, then tap **Watch** next to CBUCKS. On Android 13 or newer, Android asks "Allow AnchorLimit to send you notifications?". Tap **Allow**.
    *Expected:* CBUCKS shows **Watching** with threshold chips 0.3%, 0.5% and 1%. You can watch up to 5 assets (8 if the wallet holds a Seeker Genesis Token, which shows a "Seeker verified" badge on the Wallet card).
18. **Send a test alert.** Tap **Send test alert and check now**.
    *Expected:* a notification "AnchorLimit test alert" arrives (with the button **Anchor an order**), and a dialog says how many premium alerts and fills were sent. The test alert always links to an asset, so step 19 works even if no real premium crosses your threshold. If the current premium of CBUCKS is above your threshold, a second notification "CBUCKS instant-buy premium +x.xx%" arrives as well.
19. **Tap the notification.** Pull down the notification shade and tap the "premium" notification (or its **Anchor an order** button). Do this **twice**: once with AnchorLimit in the background (warm start), and once after swiping AnchorLimit out of the recent apps list (cold start). Send a fresh test alert before each try.
    *Expected:* AnchorLimit opens on the CBUCKS order screen with the amount and the offset already filled in (the offset is about the size of the premium). Nothing is placed or signed.
20. **See the honest "needs funds" step.** On that screen, scroll to the bottom (with an empty wallet connected).
    *Expected:* a yellow card "This wallet cannot place the order yet" explains that a real order needs at least $11 USDC and about 0.01 SOL, shows what the wallet holds, and says nothing was signed. The place-order button is disabled. This is the end of the empty-wallet path.
21. **Background check (optional).** Turn the screen off, swipe AnchorLimit out of the recent apps list, and wait.
    *Expected:* if the premium of a watched asset stays above your threshold, a notification can arrive within roughly 15 to 60 minutes (Android runs background work at intervals of 15 minutes or more, later when the phone is idle or on battery saver). An alert for the same asset is not repeated for 6 hours. No alert after about 2 hours is worth reporting, together with the premium you saw in the app.

### Part E. A real $11 order (only with funds)

Do this only if the wallet holds about $12 USDC and 0.01 SOL. Use SPYx or TSLAx (liquid assets). The Mock MWA Wallet has no funds and cannot place a real order; use Phantom or Solflare.

22. **Open the asset and enter 11** as the amount. Leave expiry at 7 days and slippage at 1%.
23. **Place it.** Tap **Sign & place order**.
    *Expected, in this order:* (a) a dialog **Place order?** saying you will buy with $11.00 USDC when the price falls to the trigger, that your USDC moves into **your Jupiter-managed vault**, and that **fill price is not guaranteed**. Tap **Sign & place**. (b) The wallet opens and asks you to sign the USDC **deposit transaction** (the sign-in message was already done in Part C, so this is usually the only prompt; after a relaunch the app first asks for one free message signature again). Approve. (c) AnchorLimit waits (up to about 40 seconds) and shows **Order placed**, with an order id and a "View deposit on Solscan" button.
    *If you see "Refusing to sign: ...":* the app's own safety check rejected the transaction before it reached your wallet. Do not retry. Take a screenshot and report it.
24. **See the open order.** Tap **View your orders**.
    *Expected:* the **Open** tab shows "Buy SPYx", state **Open**, Amount $11.00, the Trigger price and the expiry. Right after placing it may briefly say "Waiting for deposit (no funds moved yet)". Pull down to refresh.
25. **Re-Anchor.** Tap **Re-Anchor to Live Fair Value**, leave 0.4, tap **Preview new trigger**, then **Apply new trigger** and confirm. The wallet normally does not open for this step.
    *Expected:* the card shows the new trigger. Your deposit stays in the vault.
26. **Cancel and get funds back.** Tap **Cancel order**, confirm, and approve the withdrawal in the wallet.
    *Expected:* the order leaves the Open tab and History shows **Cancelled** (it may show "Cancelling" or "Withdrawing" for a short time; pull to refresh). Your USDC is back in the wallet, a little SOL lower for fees. Write down the before and after numbers.
    *If this step shows "Refusing to sign: ...":* the withdrawal check has never been run against a real Jupiter withdrawal transaction. Take a screenshot and report it; your $11 stays safely in the vault and can be withdrawn on jup.ag.

## What an unfunded wallet looks like

You can test these safely by trying an order with less money than you have.

| You try | You should see |
|---|---|
| Any order, with a wallet holding under $11 USDC or under 0.003 SOL | The yellow card "This wallet cannot place the order yet" with the balances. The button is disabled. Nothing is signed. |
| Order smaller than $11 | "Minimum order is $11." The place button stays disabled. |
| Order larger than your USDC balance | "Wallet holds only X.XX USDC." The button stays disabled. |
| Less than 0.005 SOL in the wallet | A yellow warning. Below 0.003 SOL the order is blocked with "Add about 0.01 SOL to pay network fees." |
| Wallet balance cannot be read | "Could not check your wallet balance. Check your connection and try again." Nothing is signed. |
| Trigger at or above the live buy price | "Trigger is at or above the live buy price, so it would fill immediately. Lower the trigger." |
| You decline in the wallet | "Request was declined in the wallet." or "Wallet connection was declined." Nothing is spent. |
| You back out of the wallet screen | "Cancelled." |
| No wallet app installed | "No Solana wallet app found. Install Phantom or Solflare, then try again." |
| Wallet does not answer | "The wallet did not respond in time. Open it and try again." |
| No internet | "Network error. Check your connection and try again." |
| Jupiter cannot confirm a deposit | "Deposit not confirmed yet. Do not place the order again. Open Your orders in a few minutes to check it, and check your wallet balance." Do **not** retry. |

## If something fails

Stop, do not retry a money step, and capture:

1. A **screenshot** of the error dialog or screen. The wording matters.
2. The **time** (to the minute), which wallet (Phantom or Solflare), which asset, and the amount.
3. A screenshot of the result of **Alerts → Run self-test**.
4. For money steps: a screenshot of the **Orders** screen (Open and History tabs) and of the wallet's activity list, and the **Solscan link** from the "Order placed" screen if you got that far.
5. Optional, with a computer: turn on Developer options > USB debugging, connect the phone and run `adb logcat -d | grep -i -E "anchorlimit|ReactNative"` right after the failure. Do not share the output publicly without reading it first.

Quick fixes worth trying once, for non-money steps: pull to refresh, force-stop and reopen the app, check the internet, update the wallet app. A message "busy, try again shortly" or "rate limited" means the proxy is rate limiting. Wait a minute.

## Risks

| Risk | What happens | What to do |
|---|---|---|
| The wallet rejects the app identity (an error mentioning "identity", "icon" or code -32602) | Connecting fails before any prompt. The app shows the wallet's code. | Copy the exact text and the wallet name and version. The identity is name AnchorLimit, uri https://anchorlimit.100-49-174-38.sslip.io, icon `icon.png` (relative), which is what walletlib-based wallets require. |
| Wallet reports no `signTransactions` support | Connecting and verifying work, but a real order cannot be signed. The self-test and the order screen say so. | Try the other wallet. Report which wallet and version. |
| Unfunded or underfunded wallet | The app blocks it before you sign. If Jupiter itself cannot confirm a deposit, the order can sit as "Waiting for deposit (no funds moved yet)" and disappears from the list after 10 minutes. | Do not retry. Check Orders and your wallet balance. |
| USDC in a different wallet account than the connected one | The app shows 0.00 USDC. | Send USDC to the connected address, or reconnect with the funded account. |
| USDC on the wrong network | It will not show up. | Withdraw again, choosing the Solana network. |
| Order fills during the test | You end up holding the token, not USDC. | Normal for a limit order. |
| Wallet switches accounts mid-session | "The wallet switched accounts. Disconnect and connect again." | Reconnect. |
| Background alert is late or never comes | Android Doze, battery saver or manufacturer limits delay the task. | Set battery to Unrestricted, wait up to 2 hours, then report. |
| Jupiter and CoinGecko prices differ | The app anchors on CoinGecko's price but Jupiter triggers on its own feed, so the effective trigger can differ a little. | Expected, explained in the README under Limitations. |
| Proxy is down or rate limited | Premiums show "Quoting…" or the lists do not load. | Retry after a minute. Funds in an open order are not affected. |
| A recording blocks a wallet screen | Some wallet screens can show black in screen recordings. | Do a 10-second test recording first. |

## Demo video shot list (under 3 minutes, no funds needed)

The submission needs a video of at most 3 minutes that **shows the wallet flow on screen**. The plan below uses an **empty wallet** and ends at about 2:50.

Prepare: install the latest APK, clear the app's data (so the wallet is disconnected), have notifications allowed in advance if you want to skip the permission dialog, and turn on Developer options > **Show taps** so your touches are visible. Pick CBUCKS.

| Time | On screen | Voiceover |
|---|---|---|
| 0:00 to 0:15 | Home screen with the live premium list, no wallet connected. Scroll slowly past the stocks to the "Thin market" rows. | "Buying a Solana token instantly costs more than its fair price, and on thin tokens it can be a couple of percent. AnchorLimit shows that premium live." |
| 0:15 to 0:30 | Tap the $50 chip, then scroll to the bottom to show "Price data by CoinGecko". | "Each row compares what Jupiter charges for my trade size with CoinGecko's reference price. Price data by CoinGecko." |
| 0:30 to 0:55 | Tap CBUCKS. Show the reference, the instant-buy price and the premium, then the pool card and the 7-day chart. | "CoinGecko's on-chain data gives the top pool, its liquidity and seven days of hourly prices." |
| 0:55 to 1:15 | Drag the anchor slider slowly. The trigger line on the chart and the "traded at or below this trigger on N of 7 days" sentence change. | "I anchor a limit order below fair value with one thumb. Each step gives a haptic tick, and the chart shows how often the price reached that level." |
| 1:15 to 1:50 | Back on Home, tap **Connect wallet**. The wallet app opens: show the connect request and tap Approve. Then show the **message signature** request and approve it. Back in the app, hold on **Wallet verified ✓**. | "Now the wallet flow. The app uses Mobile Wallet Adapter. I connect Phantom and sign one message. Jupiter checks it, so I am verified, and this wallet is empty: no funds and no transaction were needed." |
| 1:50 to 2:20 | Open **Alerts**, tap **Watch** on CBUCKS (allow notifications), tap **Send test alert and check now**. Pull down the shade and tap the notification. The order screen opens prefilled. | "I watch CBUCKS. When its premium crosses my threshold a notification arrives, and tapping it opens the order, already filled in." |
| 2:20 to 2:50 | Scroll to the yellow "This wallet cannot place the order yet" card. Then show Alerts → Run self-test passing. | "A real order needs at least eleven dollars of USDC on mainnet, so with an empty wallet the app says so honestly and signs nothing. AnchorLimit, built on CoinGecko data and Solana Mobile." |

If you do Part E with funds, replace the last beat with: place the order, approve the deposit in the wallet, open Your orders, Re-Anchor, then Cancel and show the USDC returning. That is the stronger demo if you can keep it under 3 minutes.

Must be visible in the final cut: the wallet app approving the connection and the message; "Wallet verified ✓"; the premium list; the chart and slider; the notification opening a prefilled order; the "Price data by CoinGecko" line.

### Recording tips

- Use Android's built-in **Screen recorder** (swipe down twice, tap Screen record; if it is not there, edit the quick-settings tiles). Turn on microphone audio if you want to talk live.
- Turn on Do Not Disturb first so unrelated notifications do not cover the screen (the AnchorLimit alert still needs to show, so test this first). Charge the phone and clear the recent apps list.
- Record a 10-second test, including a wallet screen, before the real take. If the wallet screen is black, try the other wallet.
- Hide anything private: do not open the wallet's seed phrase or settings. A visible address and balance are fine for a test wallet.
- Keep the first take under 3 minutes. If you add a voiceover afterwards, keep the screen recording at normal speed so the wallet flow is readable.
- Upload to **YouTube as Unlisted**, **Loom**, or **X**. Open the link in a private window with no login to confirm anyone can watch it. Put the link in `docs/SUBMISSION.md`.
