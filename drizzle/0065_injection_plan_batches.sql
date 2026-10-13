-- Additive only: historical single-row plans retain empty batch identity.
-- Existing deployments may already have these two columns from legacy runtime
-- preparation. Use scripts/prepare-injection-plan-schema.mjs for production;
-- it checks each column before adding and never rewrites existing values.
ALTER TABLE injection_weekly_plans ADD COLUMN replacement_target_count INTEGER NOT NULL DEFAULT 0;
ALTER TABLE injection_weekly_plans ADD COLUMN replacement_material_name TEXT NOT NULL DEFAULT '';
ALTER TABLE injection_weekly_plans ADD COLUMN batch_id TEXT NOT NULL DEFAULT '';
ALTER TABLE injection_weekly_plans ADD COLUMN batch_row_no INTEGER NOT NULL DEFAULT 0;
ALTER TABLE injection_weekly_plans ADD COLUMN estimated_minutes REAL NOT NULL DEFAULT 0;
ALTER TABLE injection_weekly_plans ADD COLUMN available_minutes REAL NOT NULL DEFAULT 0;
CREATE INDEX idx_injection_plans_batch ON injection_weekly_plans(batch_id,batch_row_no);
