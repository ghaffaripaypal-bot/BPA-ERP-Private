-- Existing rows retain operational meaning. The mode is never inferred from stock.
ALTER TABLE module_records ADD COLUMN record_mode TEXT NOT NULL DEFAULT 'operational' CHECK(record_mode IN ('operational','statistics_only'));
--> statement-breakpoint
ALTER TABLE workflow_records ADD COLUMN record_mode TEXT NOT NULL DEFAULT 'operational' CHECK(record_mode IN ('operational','statistics_only'));
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS module_record_mode_immutable BEFORE UPDATE OF record_mode ON module_records WHEN NEW.record_mode<>OLD.record_mode BEGIN SELECT RAISE(ABORT,'RECORD_MODE_IMMUTABLE'); END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS workflow_record_mode_immutable BEFORE UPDATE OF record_mode ON workflow_records WHEN NEW.record_mode<>OLD.record_mode BEGIN SELECT RAISE(ABORT,'RECORD_MODE_IMMUTABLE'); END;
--> statement-breakpoint
DROP VIEW IF EXISTS stapler_output_sources;
--> statement-breakpoint
CREATE VIEW stapler_output_sources AS
 SELECT m.id,m.product_name,m.module_name,m.work_date,m.work_order,m.healthy_count,
 COALESCE((SELECT SUM(o.quantity) FROM workflow_module_outputs o WHERE o.module_record_id=m.id),0) AS declared_quantity,
 COALESCE((SELECT SUM(q.quantity) FROM quality_releases q WHERE q.source_type='module_stapler_packaging' AND q.source_record_id=m.id),0) AS legacy_quantity,
 m.healthy_count-COALESCE((SELECT SUM(o.quantity) FROM workflow_module_outputs o WHERE o.module_record_id=m.id),0)
 -COALESCE((SELECT SUM(q.quantity) FROM quality_releases q WHERE q.source_type='module_stapler_packaging' AND q.source_record_id=m.id),0) AS remaining_quantity
 FROM module_records m WHERE m.record_mode='operational' AND replace(replace(m.module_name,char(8204),''),' ','')='بستهبندی'
 AND lower(replace(m.product_name,' ',''))='استپلر60p';
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS statistics_no_module_allocation BEFORE INSERT ON workflow_module_outputs
WHEN EXISTS(SELECT 1 FROM module_records WHERE id=NEW.module_record_id AND record_mode='statistics_only') OR EXISTS(SELECT 1 FROM workflow_records WHERE id=NEW.workflow_record_id AND record_mode='statistics_only') BEGIN SELECT RAISE(ABORT,'STAPLER_OUTPUT_CONFLICT'); END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS statistics_no_ready_allocation BEFORE INSERT ON assembly_ready_allocations
WHEN EXISTS(SELECT 1 FROM module_records WHERE id=NEW.module_id AND record_mode='statistics_only') OR EXISTS(SELECT 1 FROM workflow_records WHERE id=NEW.workflow_id AND record_mode='statistics_only') BEGIN SELECT RAISE(ABORT,'ASSEMBLY_STOCK_CONFLICT'); END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS statistics_no_quality_release BEFORE INSERT ON quality_releases
WHEN EXISTS(SELECT 1 FROM module_records WHERE id=NEW.source_record_id AND record_mode='statistics_only') OR EXISTS(SELECT 1 FROM workflow_records WHERE id=NEW.source_record_id AND record_mode='statistics_only') BEGIN SELECT RAISE(ABORT,'STATISTICS_NOT_PHYSICAL_SOURCE'); END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS statistics_no_module_inspection BEFORE INSERT ON qc_inspections
WHEN EXISTS(SELECT 1 FROM module_records WHERE 'module-record:'||id=NEW.trace_reference AND record_mode='statistics_only') BEGIN SELECT RAISE(ABORT,'STATISTICS_NOT_PHYSICAL_SOURCE'); END;
-- production_source_records deliberately retains statistics for closed-period guards.
--> statement-breakpoint
-- Statistics are real dated activity, but do not invalidate physical supply.
DROP TRIGGER IF EXISTS production_supply_actual_insert;
--> statement-breakpoint
DROP TRIGGER IF EXISTS production_supply_actual_update;
--> statement-breakpoint
DROP TRIGGER IF EXISTS production_supply_actual_delete;
--> statement-breakpoint
CREATE TRIGGER production_supply_actual_insert AFTER INSERT ON workflow_records WHEN NEW.record_mode='operational' BEGIN UPDATE production_supply_revision SET revision=revision+1 WHERE id=1; END;
--> statement-breakpoint
CREATE TRIGGER production_supply_actual_update AFTER UPDATE ON workflow_records WHEN OLD.record_mode='operational' OR NEW.record_mode='operational' BEGIN UPDATE production_supply_revision SET revision=revision+1 WHERE id=1; END;
--> statement-breakpoint
CREATE TRIGGER production_supply_actual_delete AFTER DELETE ON workflow_records WHEN OLD.record_mode='operational' BEGIN UPDATE production_supply_revision SET revision=revision+1 WHERE id=1; END;
