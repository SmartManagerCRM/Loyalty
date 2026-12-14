-- Applied to the production D1 database on 2026-12-14 (Loyalty lifetime plan, one-time payment, USD 99.00).
-- Dodo product: "SmartManager Loyalty" (pdt_0Nu5AomFuLJdJLD2GVPa2). Change the price in BOTH Dodo and here (price_minor) if you change it.
INSERT OR IGNORE INTO plans (id, product_id, name, type, duration_days, price_minor, currency, provider, provider_product_id, active)
VALUES ('loyalty-lifetime', 'smartmanager.loyalty', 'Lifetime access', 'lifetime', NULL, 9900, 'USD', 'dodo', 'pdt_0Nu5AomFuLJdJLD2GVPa2', 1);
