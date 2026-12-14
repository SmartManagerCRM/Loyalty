# Deploying the shared activation backend for Loyalty

The Loyalty app talks to `https://smartmanager-activation.smartmanagers.workers.dev` (the Installments Worker). **That deployed Worker must be updated with the code in `backend/`** (it adds the `smartmanager.loyalty` product, the Loyalty AI tools and CORS for the app's WebView). I cannot deploy to your Cloudflare account from here, so these steps are yours.

## 1. Update the Worker
```bash
cd backend
cp wrangler.toml.example wrangler.toml     # already contains the D1 id and the [ai] binding
npx wrangler d1 execute <your-d1-name> --remote --file=migrations/001_add_loyalty_product.sql
npx wrangler deploy
```
(Or use the GitHub workflow `.github/workflows/backend.yml` with the secrets `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`: Actions → "Deploy activation backend" → Run workflow.)

## 2. Add Loyalty plans
Copy `backend/migrations/plans.loyalty.example.sql`, replace the prices and the `pdt_...` Dodo product ids with your real ones, and run it with `wrangler d1 execute ... --file=`. Until at least one plan exists the Upgrade screen shows "No plans are available".

## 3. Secrets (if not already set for Installments)
`RESEND_API_KEY`, `MAIL_FROM`, `DODO_API_KEY`, `DODO_WEBHOOK_SECRET`, `DODO_ENV` (`live_mode`/`test_mode`), `PUBLIC_URL`. Dodo webhook URL: `https://<worker>/v1/webhooks/dodo`. Never put these in the repository.

## 4. Check
`GET /health`, then `GET /v1/plans?productId=smartmanager.loyalty` must list your plans. Install the app, sign in, buy with a Dodo **test-mode** product first.

Admin page: `https://<worker>/admin` (trial length can be set per product).
