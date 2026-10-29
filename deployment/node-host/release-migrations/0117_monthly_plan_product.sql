-- Explicit identity for new monthly plans only; historical rows remain NULL.
-- Never infer from names, child orders or BOMs during schema migration.
ALTER TABLE production_plans ADD COLUMN product_id TEXT REFERENCES products(id) ON DELETE RESTRICT;
