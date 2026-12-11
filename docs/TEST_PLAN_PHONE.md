# Phone test plan (real wallet, about $15)

This plan is for you, on a normal Android phone, with Phantom or Solflare. It covers the parts a script cannot test: connecting a wallet, signing, a real $11 order, Re-Anchor, cancel with funds coming back, and notifications. Plan on 45 to 60 minutes, plus a wait for the background-alert test.

Wording of buttons and messages below comes from the app code. If something reads slightly different on your screen, that is fine. Report only differences in behaviour.

## What you need

| Item | Amount | Why |
|---|---|---|
| USDC on Solana, in the wallet you will test with | about $12 | The app's minimum order is **$11**. Jupiter's own minimum is $10, and the app adds a $1 margin so a small price move cannot push the order under it. |
| SOL in the same wallet | about 0.01 SOL | Solana network fees and a small deposit for the token account that holds your order. The app stops you below 0.003 SOL. |
| Phantom or Solflare, set up with that wallet | | Both use Mobile Wallet Adapter. Run the whole plan with one, then repeat steps 3 to 5 with the other. |
| An Android phone with arm64 (almost every phone made since about 2017) | | The APK is arm64 only. It will not install on most emulators. |

Two things that trip people up:

- **The USDC and the SOL must be in the same wallet account.** The account the app connects to is the one that pays. Check the address in the wallet matches the one you sent funds to.
- **It must be USDC on the Solana network.** USDC on Ethereum, Base or another chain is not usable. If you buy USDC on an exchange, withdraw it to your wallet address choosing the **Solana** network.

Your $11 is not spent. It sits in a Jupiter-managed vault while the order is open and comes back to your wallet when you cancel (step 9). A few thousandths of a SOL go to fees and account rent. An order set 0.4% below the market price is unlikely to fill during the test. If it does fill, you hold the token you chose instead of USDC. That is the normal outcome of a limit order, not a bug.

## Steps

Write down the time of each step if something fails. It helps with the logs.

### Part A. Install and first launch

1. **Download the APK.** On the phone, open https://github.com/Rachasumanth/anchorlimit/releases/tag/v1.0.0 and tap `anchorlimit.apk`.
   *Expected:* the file downloads. Android may warn that this type of file can harm your device. That is the standard warning for any APK outside Google Play.
2. **Install it.** Open the file. If Android says your browser (or file manager) is not allowed to install apps, tap Settings, switch on **Allow from this source** (also called Install unknown apps), go back and tap Install.
   *Expected:* "App installed". If Play Protect asks to scan the app, choose Scan or Install anyway. Turn the unknown-sources switch off again afterwards if you like.
3. **First launch with no wallet.** Open AnchorLimit. Do not connect anything.
   *Expected:* within a few seconds the home screen lists 12 assets (TSLAx, NVDAx, SPYx, AAPLx, CRCLx, COINx, QQQx, GOOGLx, JUP, BONK, WIF, JTO). Each row shows a Reference price, the 24-hour change and a spread in percent with a dollar amount for the order size you picked. The long-tail tokens say "Slippage & spread penalty avoided". At the bottom: "Reference prices powered by CoinGecko". The top-right button says **Connect**. Tap different order sizes ($25, $50, $100, $250); the spreads update. Pull down to refresh.
   *If rows say "Quoting…" for more than 30 seconds or show an error:* check your internet and see "If something fails".

3b. **Run the self-test.** Tap **Alerts**, scroll to the bottom and tap **Run self-test**. It sends nothing and spends nothing.
   *Expected:* a dialog "Self-test passed" listing a tick for Crypto (address derivation), Proxy reachable, CoinGecko reference via proxy (12 prices), Secure storage, then the notification permission and wallet status. If it says "Self-test found a problem", screenshot the dialog and stop: the failing line says which part of the phone runtime is broken (for example the crypto library), and an order would fail for the same reason.

### Part B. Connect and sign in

4. **Connect Phantom.** Tap **Connect**.
   *Expected:* Phantom opens with a request to connect AnchorLimit. Approve it. You return to AnchorLimit and the button shows your address as `abcd…wxyz`.
5. **Check that the connection is remembered.** Close AnchorLimit from the recent apps list and open it again.
   *Expected:* the address is still shown without a new prompt.
6. **Repeat with Solflare.** Forget the Phantom connection: tap your address, scroll to the bottom of **Your orders** and tap **Disconnect wallet**. Back on the home screen tap **Connect**. With both wallets installed, Android lists the wallet apps; pick **Solflare** (or uninstall Phantom while testing).
   *Expected:* Solflare opens with a connect request, you approve it and return connected. Then repeat steps 7 to 11 with Solflare if you have the money and time. If not, at least repeat the connect and the sign-in message in step 8, then cancel at the "Place order?" dialog. The sign-in message is only asked when you first place an order or open Your orders.

### Part C. A real $11 order

7. **Open an asset.** On the home screen tap **TSLAx** (or SPYx, a liquid asset).
   *Expected:* the order screen shows "CoinGecko Global Reference Price", "Instant buy now (Jupiter, $...)" and a spread penalty row, with the CoinGecko attribution. Under "Amount to spend" it shows your wallet balance, for example "Wallet: 12.00 USDC, 0.010 SOL". Enter **11** as the amount.
   Choose how far below the reference price to anchor (default 0.4%; use the slider, you should feel small haptic ticks as it moves). The line "CoinGecko Reference ($X) − 0.4% → Fixed Trigger: $Y" shows your trigger. Leave expiry at 1 or 7 days and slippage at 1%.
8. **Place it.** Tap **Sign & place order**.
   *Expected, in this order:*
   1. A dialog titled **Place order?**. It says you will buy the asset with $11.00 USDC when its price falls to the trigger, that your USDC moves into **your Jupiter-managed vault** until the order fills, expires or you cancel, and that **fill price is not guaranteed** (slippage applies). Check the numbers, then tap **Sign & place**.
   2. The wallet opens and asks you to **sign a message**. This is Jupiter's sign-in challenge and it contains your wallet address. It does not move money. Approve.
   3. You return to AnchorLimit for a moment, then the wallet opens again with a **transaction** to sign. This is the $11 USDC deposit. Phantom or Solflare may show a balance change of about −11 USDC and a small SOL amount. Approve.
   4. AnchorLimit waits (this can take up to about 40 seconds) and then shows **Order placed**, with an order id and a "View deposit on Solscan" button.
   *If you are told "Refusing to sign: ...":* the app's own safety check rejected the transaction before it reached your wallet. Do not retry. Take a screenshot and report it.
9. **See the open order.** Tap **View your orders**.
   *Expected:* the **Open** tab shows a card "Buy TSLAx", state **Open**, Amount $11.00, the Trigger price and the expiry date. Right after placing it may briefly say "Pending deposit". Pull down to refresh. Your wallet's USDC balance is now about $11 lower. The deposit transaction is in the wallet's activity list, and the "View deposit on Solscan" button on the "Order placed" screen opens it.
10. **Re-Anchor.** On the order card tap **Re-Anchor to Live Fair Value**, leave 0.4 (or type another value between 0.1 and 20), and tap **Preview new trigger**.
    *Expected:* a line "CoinGecko Reference ($X) − 0.4% → Fixed Trigger: $Y". Tap **Apply new trigger**, then confirm in the **Re-anchor order?** dialog. The wallet normally does not open for this step, because it only edits the trigger. If it asks for a sign-in message, approve it. The card now shows the new trigger. Your deposit stays in the vault.
11. **Cancel and get funds back.** Tap **Cancel order**.
    *Expected:* a dialog "Cancel order?" saying your $11.00 USDC returns from the vault to your wallet and you approve one transaction. Tap **Cancel order**. The wallet opens with a withdrawal transaction. Approve. Back in the app the order leaves the Open tab. Check **History**: the order shows **Cancelled** (it can show "Cancelling" or "Withdrawing" for a short time, so pull to refresh).
    **Verify the money:** open the wallet. USDC should be back to about what it was before step 8 (about $12). The SOL balance is a little lower than before because of network fees. Write down the before and after numbers.

### Part D. Notifications

The Alerts screen is the newest part of the app. The controls may be laid out differently from the description here. The goal is what matters: permission granted, a threshold saved for an asset, a notification arrives while the app is closed.

12. **Allow notifications.** On the home screen tap **Alerts**, then tap **Watch** next to SPYx. On Android 13 or newer, Android asks "Allow AnchorLimit to send you notifications?". Tap **Allow**.
    *Expected:* the permission prompt appears once, SPYx shows **Watching** with threshold chips 0.3%, 0.5% and 1%. If you tapped "Don't allow", go to Settings > Apps > AnchorLimit > Notifications and switch them on, then tap Watch again.
13. **Test alert now.** Tap **Send test alert and check now** at the bottom of the Alerts screen.
    *Expected:* a notification "AnchorLimit test alert" arrives immediately, and a dialog says how many spread alerts and fills were sent. Then pick the lowest threshold that the current spread has already crossed (the smallest is 0.3%; long-tail tokens like BONK or WIF usually have the widest spread). A real spread alert arrives within a minute while the app is open. An alert for the same asset is not repeated for 6 hours.
14. **Background test.** Turn the screen off, swipe AnchorLimit out of the recent apps list, and wait. Do not open the app.
    *Expected:* within roughly 15 to 60 minutes you receive a notification saying the asset's spread crossed your threshold.
    - Android only runs background work at intervals of **15 minutes or more**, and often later when the phone is idle (Doze), on battery saver, or when the manufacturer restricts background apps (common on Xiaomi, Oppo, Vivo, Samsung and others). A late alert is not a failure. No alert after about 2 hours is worth reporting.
    - To give it the best chance: Settings > Apps > AnchorLimit > Battery > **Unrestricted** (name varies by phone), and keep the phone online.
    - If the spread stays under your threshold the whole time, no alert is correct. Check the spread in the app, and set a lower threshold.
    - A second alert type fires when an open order fills. You can only test that if an order fills, so do not count on it.
15. **Order-fill alert (only if an order fills).** The Alerts screen has an **Order fills** switch (on by default). It stores a Jupiter sign-in token in the phone's encrypted storage so the app can check your orders without opening the wallet. Tapping **Disconnect wallet** deletes it. You can only see a fill notification if an order actually fills.

### If you only have time for the minimum

Do steps 1 to 3 (install, spreads without a wallet) and 7 to 11 (order, Re-Anchor, cancel) with one wallet. That covers what judges will do.

## What an unfunded wallet looks like

You can test these safely by trying an order with less money than you have.

| You try | You should see |
|---|---|
| Order smaller than $11 | "Minimum order is $11." The place button stays disabled. |
| Order larger than your USDC balance | "Wallet holds only X.XX USDC." The button stays disabled. If the balance changed since the screen loaded, tapping the button shows "Your wallet holds X.XX USDC, less than the $N order. Add USDC or lower the amount." before anything is signed. |
| Less than 0.005 SOL in the wallet | A yellow warning: "Wallet has under 0.005 SOL; the deposit may fail for network fees." Below 0.003 SOL the button shows "Your wallet holds 0.00XX SOL. Add about 0.01 SOL to pay network fees." and nothing is signed. |
| Wallet balance cannot be read | "Could not check your wallet balance. Check your connection and try again." Nothing is signed. |
| Trigger at or above the live buy price | "Trigger is at or above the live buy price, so it would fill immediately. Lower the trigger." |
| You decline in the wallet | "Request was declined in the wallet." or "Wallet connection was declined." Nothing is spent. |
| No wallet app installed | "No Solana wallet app found. Install Phantom or Solflare, then try again." |
| Wallet does not answer | "The wallet did not respond in time. Open it and try again." |
| No internet | "Network error. Check your connection and try again." |

If the balance check missed something and Jupiter itself rejects a deposit from an empty or underfunded wallet, you may see a dialog "Order not placed" after about 40 seconds with:

> Deposit not confirmed yet. Do not place the order again. Open Your orders in a few minutes to check it, and check your wallet balance.

(Jupiter's own text is "Deposit confirmation timed out..."; the app replaces it with the sentence above.)

Do **not** tap retry. Open **Orders** and look. Two cases:

- Your wallet shows the USDC left and the order appears later as **Open**: it worked, just slowly.
- Your wallet's USDC did not move and an order sits at **Pending deposit**: the deposit never landed. This was observed with an unfunded test wallet (see `docs/VERIFICATION.md`). The pending order has no cancel button in the app. It holds no money. Report it with a screenshot.

## If something fails

Stop, do not retry a money step, and capture:

1. A **screenshot** of the error dialog or screen. The wording matters.
2. The **time** (to the minute), which wallet (Phantom or Solflare), which asset, the amount.
3. A screenshot of the **Orders** screen (Open and History tabs) and of the wallet's activity list.
4. The **Solscan link** from the "Order placed" screen, if you got that far.
5. Optional, if you can use a computer: turn on Developer options > USB debugging, connect the phone and run `adb logcat -d > anchorlimit-log.txt` right after the failure (add `| grep -i -E "anchorlimit|ReactNative"` to shorten it). Do not share the file publicly without reading it first.

Quick fixes worth trying once, for non-money steps: pull to refresh, force-stop and reopen the app, check the internet, check the wallet app is up to date. A message "busy, try again shortly" or "rate limited" means the proxy is rate limiting. Wait a minute.

## Risks

| Risk | What happens | What to do |
|---|---|---|
| Unfunded or underfunded wallet | The app blocks most cases before you sign. If Jupiter cannot confirm the deposit (the app says "Deposit not confirmed yet"), the order may exist as "Pending deposit" (HTTP 500 after about 40 seconds). | Do not retry. Check Orders and your wallet balance. Report with screenshots. |
| USDC in a different wallet account than the connected one | The app shows "Wallet holds only 0.00 USDC". | Send USDC to the connected address, or reconnect with the funded account. |
| USDC on the wrong network | It will not show up. | Withdraw again, choosing the Solana network. |
| Order fills during the test | You end up holding the token, not USDC. | Normal for a limit order. Sell it in the wallet if you want USDC back. |
| Wallet switches accounts mid-session | "The wallet switched accounts. Disconnect and connect again." | Reconnect. |
| Background alert is late or never comes | Android Doze, battery saver or manufacturer limits delay the task. | Set battery to Unrestricted, wait up to 2 hours, then report. |
| Jupiter and CoinGecko prices differ | The app triggers on Jupiter's feed but anchors on CoinGecko's price, so the real trigger can be a little different from what you expect. | Expected behaviour, explained in the README under Limitations. |
| Proxy is down or rate limited | Spreads show "Quoting…" or "Reference prices unavailable", and orders fail to load. | Retry after a minute. Funds in an open order are not affected. |
| Cancel does not show as finished | State "Cancelling" or "Withdrawing" for a while. | Pull to refresh. Check the wallet balance. If USDC is back, it worked. |
| A recording blocks a wallet screen | Some wallet screens can show black in screen recordings. | Do a 10-second test recording first (see below). |

## Demo video shot list (under 3 minutes)

The submission needs a video of at most 3 minutes that **shows the wallet flow on screen**. The plan below ends at about 2:50.

Prepare: run the whole test once first. Start with the wallet **disconnected** and with about $12 USDC and 0.01 SOL, so the connect step happens on camera. Pick TSLAx or SPYx. Have the order amount typed in advance (11).

| Time | On screen | Voiceover |
|---|---|---|
| 0:00 to 0:15 | Home screen with the live spread list, no wallet connected. Scroll slowly. | "Instant-buy swaps on thin Solana markets hide a spread. AnchorLimit shows it before you trade, with no wallet needed." |
| 0:15 to 0:30 | Tap the $50 order size, then scroll to the bottom to show "Reference prices powered by CoinGecko". | "Each row compares Jupiter's executable price for your trade size with CoinGecko's global reference price. Reference prices powered by CoinGecko." |
| 0:30 to 0:50 | Tap TSLAx. On the order screen show the reference price, the instant-buy price and the spread penalty, and the CoinGecko attribution under them. | "Here is Tesla on Solana. CoinGecko says fair value is this. Buying instantly costs this much more." |
| 0:50 to 1:10 | Drag the anchor slider slowly. The Fixed Trigger line updates. Show your thumb (turn on Developer options > Show taps). | "I anchor a limit order below fair value with one thumb. Every tick gives a haptic click. The trigger is a snapshot of CoinGecko's price at signing." |
| 1:10 to 1:35 | Tap "Connect wallet & place order". The wallet app opens. Show the connect request and tap Approve. | "Now the wallet flow. The app uses Mobile Wallet Adapter. I connect Phantom." |
| 1:35 to 1:50 | Back in the app, the "Place order?" dialog. Hold on it so the vault and "fill not guaranteed" text can be read. Tap Sign & place. | "Before signing, the app tells me my USDC goes into a Jupiter-managed vault, and the fill price is not guaranteed." |
| 1:50 to 2:20 | The wallet opens: the sign-in message screen (approve), then the deposit transaction screen (approve). Then "Order placed". | "First I sign Jupiter's sign-in message. Then I sign the USDC deposit. The app checked that transaction itself before my wallet saw it. AnchorLimit never holds my keys." |
| 2:20 to 2:35 | Tap "View your orders". The open order card: asset, trigger, expiry. | "My order is open. Funds sit in the vault until it fills, expires, or I cancel." |
| 2:35 to 2:50 | Tap Re-Anchor to Live Fair Value, Preview, Apply. Show the new trigger on the card. If time allows, show the Alerts screen for 3 seconds. | "If the market moves, I re-anchor to the live CoinGecko price. Alerts tell me when the spread gets worse or when an order fills. AnchorLimit, built on CoinGecko data and Solana Mobile." |

Cancel with a signed withdrawal is the stronger demo of funds coming back. If you can keep the whole video under 3 minutes, replace the Re-Anchor beat with the Cancel flow (wallet signs, History shows Cancelled, balance returns). Otherwise do the cancel off camera in the test plan.

Must be visible in the final cut: the wallet app approving the connection, the sign-in message and the deposit; the spread screen; the slider; "Order placed" and the open order list; Re-Anchor (or Cancel); the "Reference prices powered by CoinGecko" line.

### Recording tips

- Use Android's built-in **Screen recorder** (swipe down twice, tap Screen record; if it is not there, edit the quick-settings tiles). Turn on microphone audio if you want to talk live.
- Turn on Do Not Disturb first so notifications do not cover the screen. Charge the phone and clear the recent apps list.
- Record a 10-second test, including a wallet screen, before the real take. If the wallet screen is black, try the other wallet.
- Hide anything private: do not open the wallet's seed phrase or settings. A visible address and balance are fine for a test wallet.
- Keep the first take under 3 minutes. If you add a voiceover afterwards in a phone editor, keep the screen recording at normal speed so the wallet flow is readable.
- Upload to **YouTube as Unlisted**, **Loom**, or **X**. Open the link in a private window with no login to confirm anyone can watch it. Put the link in `docs/SUBMISSION.md`.
