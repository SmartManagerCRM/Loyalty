# Free trial, e-mail sign-in and online payments (v1.1.0)

SmartManager Loyalty now has the same account system as SmartManager Installments, and shares the **same activation backend** (a Cloudflare Worker, see `backend/` and `docs/BACKEND_DEPLOY.md`). The offline license (License Manager) still works and always has priority.

## How a customer experiences it
1. First launch: a **7-day free trial starts immediately** (no sign-up needed). The app works fully.
2. The trial is confirmed by the server the first time the phone is online (the trial is keyed to the device, so reinstalling or changing the clock does not restart it).
3. Reminders: a banner at 3 days left, 1 day left, and when it ends. After the end the app becomes **read-only** (view, export, back up) - data is never deleted.
4. **More → Account & plan**: sign in with an e-mail (a 6-digit code is sent, no password), see the plans from the server, pay in the browser through **Dodo Payments**, and the app unlocks automatically when the signed payment confirmation arrives. "Restore purchase" re-attaches a purchase after a reinstall/new phone (sign in with the same e-mail).
5. Customers who already have an offline license, or who prefer one: "I have a license key" on the lock screen opens the existing activation flow.

## What is checked where
* The server signs an entitlement (ES256) bound to one installation and the product `smartmanager.loyalty`. The app verifies it with the public key compiled in (`app/activation-public-key.pem`); a tampered, wrong-product or wrong-device entitlement is rejected.
* Opening the checkout page grants nothing. Only a verified Dodo webhook (HMAC) + a server-side payment lookup activates access.
* The phone clock cannot revive an expired entitlement (last-seen + server-time floors).
* Writes are allowed when **either** the offline license is active **or** the trial/paid entitlement is granted.

## Data sent to the server (nothing else)
Anonymous installation id, a random device key, app version, platform, and - only if you sign in - your e-mail. Customer data never goes to this server.

## Configure
`app/access.config.json` holds `activationUrl` and `productId`; the entitlement public key is `app/activation-public-key.pem`. Overrides at build time: `SMLOYALTY_ACTIVATION_URL` (empty = feature off), `SMLOYALTY_ACTIVATION_PUBLIC_KEY_FILE`, `SMLOYALTY_PRODUCT_ID`. If the URL or key is missing the app behaves exactly like v1.0.1 (offline license only).

## What you must do once (not done automatically)
See `docs/BACKEND_DEPLOY.md`: apply the migration, add Loyalty plans (prices + Dodo product ids), set Resend and Dodo secrets, and register the Dodo webhook.

## Honest limits
* Tested in automation against the real Worker code (trial, reinstall, OTP, checkout, webhook, restore, suspend). **Not tested against live Dodo/Resend, and not on a physical phone.**
* A user who wipes app data AND uses another e-mail can get a fresh provisional local trial until the server sees the device; server-side keying makes repeat trials hard but not impossible (best effort).
