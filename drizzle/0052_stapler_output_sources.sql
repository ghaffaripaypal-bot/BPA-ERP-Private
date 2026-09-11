-- A production declaration allocates existing module output, not raw parts.
CREATE TABLE IF NOT EXISTS workflow_module_outputs (
  workflow_record_id TEXT PRIMARY KEY NOT NULL REFERENCES workflow_records(id) ON DELETE RESTRICT,
  module_record_id TEXT NOT NULL REFERENCES module_records(id) ON DELETE RESTRICT,
  quantity INTEGER NOT NULL CHECK(quantity>0 AND quantity=CAST(quantity AS INTEGER)),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS idx_workflow_module_outputs_module ON workflow_module_outputs(module_record_id);
--> statement-breakpoint
CREATE VIEW IF NOT EXISTS stapler_output_sources AS
 SELECT m.id,m.product_name,m.module_name,m.work_date,m.work_order,m.healthy_count,
 COALESCE((SELECT SUM(o.quantity) FROM workflow_module_outputs o WHERE o.module_record_id=m.id),0) AS declared_quantity,
 COALESCE((SELECT SUM(q.quantity) FROM quality_releases q WHERE q.source_type='module_stapler_packaging' AND q.source_record_id=m.id),0) AS legacy_quantity,
 m.healthy_count-COALESCE((SELECT SUM(o.quantity) FROM workflow_module_outputs o WHERE o.module_record_id=m.id),0)
 -COALESCE((SELECT SUM(q.quantity) FROM quality_releases q WHERE q.source_type='module_stapler_packaging' AND q.source_record_id=m.id),0) AS remaining_quantity
 FROM module_records m WHERE replace(replace(m.module_name,char(8204),''),' ','')='بستهبندی'
 AND lower(replace(m.product_name,' ',''))='استپلر60p';
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS stapler_output_capacity_insert BEFORE INSERT ON workflow_module_outputs
WHEN NOT EXISTS (SELECT 1 FROM stapler_output_sources s JOIN workflow_records w ON w.id=NEW.workflow_record_id
 WHERE s.id=NEW.module_record_id AND s.product_name=w.product_name AND w.form_type='production'
 AND w.total_count=NEW.quantity AND s.remaining_quantity>=NEW.quantity AND (s.work_order='' OR s.work_order=w.work_order_code))
BEGIN SELECT RAISE(ABORT,'STAPLER_OUTPUT_CONFLICT'); END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS stapler_output_capacity_update BEFORE UPDATE ON workflow_module_outputs
BEGIN SELECT RAISE(ABORT,'STAPLER_OUTPUT_IMMUTABLE'); END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS revision_workflow_module_outputs_insert AFTER INSERT ON workflow_module_outputs
BEGIN UPDATE operation_revision SET revision=revision+1 WHERE id=1; END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS revision_workflow_module_outputs_delete AFTER DELETE ON workflow_module_outputs
BEGIN UPDATE operation_revision SET revision=revision+1 WHERE id=1; END;
