# SmartManager activation backend (shared by Installments and Loyalty)

Cloudflare Worker + D1, no dependencies. Provides: passwordless e-mail accounts (6-digit code), a **server-authoritative 7-day free trial**, signed entitlements, hosted-checkout payments (**Dodo Payments**, behind a provider interface), webhook processing, the **free AI business assistant** (Cloudflare Workers AI) and the **Application Activations** admin API/page.

This is the same service the Installments app uses, extended so **one deployment serves several products**: `smartmanager.installments` and `smartmanager.loyalty`. Trial length, plans, entitlements and the AI assistant's tool set are all per product.

**It never receives business data** (customers, purchases, points). Only: e-mail, installation id, a random per-app device key (stored hashed), app version, plan/payment records. The AI assistant is the one exception, by the owner's explicit consent in the app: the small text results of read-only queries the assistant asks the phone to run are relayed to the AI model and nothing is stored (see `docs/ASSISTANT.md`).

## What changed compared with the Installments copy
* `smartmanager.loyalty` product row (`schema.sql`; for an existing database run `migrations/001_add_loyalty_product.sql` once).
* `ASSISTANT_PROFILES`: a tool whitelist + system prompt **per product** (Loyalty tools in `LOYALTY_TOOLS`); Installments behaviour is unchanged.
* Admin page: product selector for the trial length.
* `tools/keygen.mjs` (entitlement key pair, new deployments only), `migrations/plans.loyalty.example.sql`.
* Tests: `test/loyalty.test.js` (+ the original 24).

Backwards compatible: deploying this over the existing Installments Worker changes nothing for Installments.

## Deploy (one-time, you do this)
Existing Worker (`smartmanager-activation`): 
1. `wrangler d1 execute smartmanager-activation --remote --file=migrations/001_add_loyalty_product.sql`
2. Create the Loyalty plans: edit `migrations/plans.loyalty.example.sql` (prices, your Dodo product ids) and run it the same way.
3. `wrangler deploy` (or run the **Deploy backend** GitHub workflow; needs `CLOUDFLARE_API_TOKEN` + `CLOUDFLARE_ACCOUNT_ID` repository secrets). Secrets already set on the Worker are kept.
4. Still required if not done for Installments: `RESEND_API_KEY` + `MAIL_FROM` (sign-in e-mails), `DODO_API_KEY`, `DODO_WEBHOOK_SECRET`; Dodo webhook → `https://<worker>/v1/webhooks/dodo`.

New deployment: `wrangler d1 create`, copy `wrangler.toml.example`, `wrangler d1 execute ... --file=schema.sql`, `node tools/keygen.mjs` (private → `wrangler secret put ENTITLEMENT_SIGNING_KEY`, public → the app), set the secrets listed in `worker.js`.

## API
| Endpoint | Auth | Purpose |
|---|---|---|
| `POST /v1/installations/register` | – | start the trial (first call per device+product) / get a signed entitlement |
| `POST /v1/entitlement/refresh` | device key | refresh the signed entitlement |
| `POST /v1/auth/otp/request`, `/verify` | – | passwordless sign-in (verify links the installation) |
| `POST /v1/auth/signout`, `GET /v1/account` | session | |
| `GET /v1/plans?productId=`, `POST /v1/checkout`, `GET /v1/payments/:ref` | session (plans: none) | hosted checkout |
| `POST /v1/purchases/restore` | session | restore the PLAN on a new phone |
| `POST /v1/webhooks/dodo` | signature | payment events |
| `POST /v1/assistant/chat` | device key | AI assistant turn (tool profile chosen by product) |
| `GET /admin`, `/admin/api/*` | admin token | Application Activations |

Security: OTP 6 digits, hashed, 10 min, 5 attempts, 1/min and 5/h per e-mail, per-IP limits; webhook = Standard Webhooks HMAC + 5 min window + **server-side verification with the provider** + idempotency; entitlements signed ES256 and bound to one installation id and one product; admin tokens compared by hash in constant time; every admin write is audited in the same DB transaction.

Tests: `npm test` (Node 22; the real SQL runs on SQLite via `node:sqlite`).
