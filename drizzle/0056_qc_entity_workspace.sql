-- Additive only: retain all historical names, counters, Lots and summary results.
-- This existing runtime-owned master table is now also represented in migrations.
CREATE TABLE IF NOT EXISTS master_definitions (
  id TEXT PRIMARY KEY NOT NULL,category TEXT NOT NULL,code TEXT NOT NULL,name TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,is_active INTEGER NOT NULL DEFAULT 1,
  created_by_user_id TEXT NOT NULL DEFAULT 'system',created_by_name TEXT NOT NULL DEFAULT 'سیستم',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_master_definitions_category_code ON master_definitions(category,code);
ALTER TABLE qc_templates ADD COLUMN catalog_item_id TEXT NOT NULL DEFAULT '';
ALTER TABLE qc_templates ADD COLUMN layout_json TEXT NOT NULL DEFAULT '{}';
ALTER TABLE qc_inspections ADD COLUMN inventory_item_id TEXT NOT NULL DEFAULT '';
ALTER TABLE qc_inspections ADD COLUMN source_mold TEXT NOT NULL DEFAULT '';
ALTER TABLE qc_inspections ADD COLUMN repair_qty INTEGER NOT NULL DEFAULT 0 CHECK(repair_qty >= 0);
ALTER TABLE qc_inspections ADD COLUMN repair_corrected_qty INTEGER NOT NULL DEFAULT 0 CHECK(repair_corrected_qty >= 0);
ALTER TABLE qc_inspections ADD COLUMN scrap_details TEXT NOT NULL DEFAULT '[]';
-- NULL denotes the original report-level result, not a fabricated visit.
ALTER TABLE qc_inspection_results ADD COLUMN visit_no INTEGER CHECK(visit_no >= 0);
CREATE INDEX idx_qc_template_catalog ON qc_templates(stage, catalog_item_id, is_active);
CREATE INDEX idx_qc_inspection_inventory ON qc_inspections(inventory_item_id);
CREATE TRIGGER qc_template_entity_lock
BEFORE UPDATE OF catalog_item_id, layout_json ON qc_templates
WHEN OLD.governance_status = 'Official Controlled Current'
 OR EXISTS(SELECT 1 FROM qc_inspections WHERE template_id = OLD.id)
 OR EXISTS(SELECT 1 FROM production_in_process_inspections WHERE criteria_template_id = OLD.id)
BEGIN SELECT RAISE(ABORT, 'QC_DEFINITION_LOCKED'); END;
CREATE TRIGGER qc_template_catalog_approval
BEFORE UPDATE OF governance_status, erp_ready ON qc_templates
WHEN NEW.governance_status = 'Official Controlled Current' AND NEW.erp_ready = 1
 AND NEW.catalog_item_id <> '' AND NOT EXISTS(SELECT 1 FROM inventory_catalog WHERE id = NEW.catalog_item_id AND is_active = 1)
BEGIN SELECT RAISE(ABORT, 'QC_APPROVAL_INCOMPLETE'); END;
