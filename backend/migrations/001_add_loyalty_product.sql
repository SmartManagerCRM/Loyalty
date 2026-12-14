-- Run ONCE on an existing database that already serves SmartManager Installments:
--   wrangler d1 execute smartmanager-activation --remote --file=migrations/001_add_loyalty_product.sql
-- Idempotent (INSERT OR IGNORE). Nothing existing is changed.
INSERT OR IGNORE INTO products (id, name) VALUES ('smartmanager.loyalty', 'SmartManager Loyalty');
