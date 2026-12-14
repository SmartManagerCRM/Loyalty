-- Example plans for SmartManager Loyalty. EDIT the prices/ids, then run:
--   wrangler d1 execute smartmanager-activation --remote --file=migrations/plans.loyalty.example.sql
-- provider_product_id = the product id you created in the Dodo Payments dashboard (test mode first!).
-- price_minor is in the smallest currency unit (cents): 9900 = 99.00. The app shows exactly what the server returns.
-- type: 'lifetime' | 'monthly' | 'annual' | 'fixed' (fixed needs duration_days).
INSERT OR REPLACE INTO plans (id, product_id, name, type, duration_days, price_minor, currency, provider, provider_product_id, active) VALUES
  ('loyalty-monthly',  'smartmanager.loyalty', 'Monthly',  'monthly',  NULL, 1900,  'USD', 'dodo', 'pdt_REPLACE_ME_MONTHLY',  1),
  ('loyalty-annual',   'smartmanager.loyalty', 'Annual',   'annual',   NULL, 14900, 'USD', 'dodo', 'pdt_REPLACE_ME_ANNUAL',   1),
  ('loyalty-lifetime', 'smartmanager.loyalty', 'Lifetime', 'lifetime', NULL, 29900, 'USD', 'dodo', 'pdt_REPLACE_ME_LIFETIME', 1);
