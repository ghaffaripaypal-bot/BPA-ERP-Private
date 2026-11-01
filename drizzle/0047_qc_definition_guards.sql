-- Additive, repeatable release migration. Existing definitions are never rewritten.
CREATE TABLE IF NOT EXISTS qc_definition_requests (
  request_id TEXT PRIMARY KEY NOT NULL, user_id TEXT NOT NULL, action TEXT NOT NULL,
  payload_hash TEXT NOT NULL, entity_id TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS qc_template_versions (
  template_id TEXT PRIMARY KEY NOT NULL, source_template_id TEXT NOT NULL DEFAULT '',
  source_reference TEXT NOT NULL DEFAULT '', approved_by_user_id TEXT NOT NULL DEFAULT '',
  approved_by_name TEXT NOT NULL DEFAULT '', approved_at TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_qc_inprocess_template ON production_in_process_inspections(criteria_template_id);
CREATE INDEX IF NOT EXISTS idx_qc_inspections_template ON qc_inspections(template_id);
CREATE TRIGGER IF NOT EXISTS qc_template_lock_update
BEFORE UPDATE OF id, name, stage, product_pattern, module_pattern, source_type, product_id, product_family, governance_status, erp_ready, created_by_user_id, created_by_name, created_at ON qc_templates WHEN EXISTS(SELECT 1 FROM qc_templates t WHERE t.id = OLD.id AND
  (t.governance_status = 'Official Controlled Current'
   OR EXISTS(SELECT 1 FROM qc_inspections q WHERE q.template_id = t.id)
   OR EXISTS(SELECT 1 FROM production_in_process_inspections p WHERE p.criteria_template_id = t.id)))
BEGIN SELECT RAISE(ABORT, 'QC_DEFINITION_LOCKED'); END;
CREATE TRIGGER IF NOT EXISTS qc_template_lock_delete
BEFORE DELETE ON qc_templates WHEN EXISTS(SELECT 1 FROM qc_templates t WHERE t.id = OLD.id AND
  (t.governance_status = 'Official Controlled Current'
   OR EXISTS(SELECT 1 FROM qc_inspections q WHERE q.template_id = t.id)
   OR EXISTS(SELECT 1 FROM production_in_process_inspections p WHERE p.criteria_template_id = t.id)))
BEGIN SELECT RAISE(ABORT, 'QC_DEFINITION_LOCKED'); END;
CREATE TRIGGER IF NOT EXISTS qc_criterion_lock_insert
BEFORE INSERT ON qc_template_items WHEN EXISTS(SELECT 1 FROM qc_templates t WHERE t.id = NEW.template_id AND
  (t.governance_status = 'Official Controlled Current'
   OR EXISTS(SELECT 1 FROM qc_inspections q WHERE q.template_id = t.id)
   OR EXISTS(SELECT 1 FROM production_in_process_inspections p WHERE p.criteria_template_id = t.id))) OR NOT EXISTS(SELECT 1 FROM qc_templates WHERE id = NEW.template_id)
BEGIN SELECT RAISE(ABORT, 'QC_DEFINITION_LOCKED'); END;
CREATE TRIGGER IF NOT EXISTS qc_criterion_lock_update
BEFORE UPDATE ON qc_template_items WHEN EXISTS(SELECT 1 FROM qc_templates t WHERE t.id = OLD.template_id AND
  (t.governance_status = 'Official Controlled Current'
   OR EXISTS(SELECT 1 FROM qc_inspections q WHERE q.template_id = t.id)
   OR EXISTS(SELECT 1 FROM production_in_process_inspections p WHERE p.criteria_template_id = t.id))) OR EXISTS(SELECT 1 FROM qc_templates t WHERE t.id = NEW.template_id AND
  (t.governance_status = 'Official Controlled Current'
   OR EXISTS(SELECT 1 FROM qc_inspections q WHERE q.template_id = t.id)
   OR EXISTS(SELECT 1 FROM production_in_process_inspections p WHERE p.criteria_template_id = t.id))) OR NOT EXISTS(SELECT 1 FROM qc_templates WHERE id = NEW.template_id)
BEGIN SELECT RAISE(ABORT, 'QC_DEFINITION_LOCKED'); END;
CREATE TRIGGER IF NOT EXISTS qc_criterion_lock_delete
BEFORE DELETE ON qc_template_items WHEN EXISTS(SELECT 1 FROM qc_templates t WHERE t.id = OLD.template_id AND
  (t.governance_status = 'Official Controlled Current'
   OR EXISTS(SELECT 1 FROM qc_inspections q WHERE q.template_id = t.id)
   OR EXISTS(SELECT 1 FROM production_in_process_inspections p WHERE p.criteria_template_id = t.id)))
BEGIN SELECT RAISE(ABORT, 'QC_DEFINITION_LOCKED'); END;
CREATE TRIGGER IF NOT EXISTS qc_template_approval_validation
BEFORE UPDATE OF governance_status, erp_ready ON qc_templates
WHEN NEW.governance_status = 'Official Controlled Current' AND NEW.erp_ready = 1
 AND (NEW.is_active <> 1
 OR ((NEW.stage = 'in_process' OR NEW.product_id <> '') AND NOT EXISTS(SELECT 1 FROM products p WHERE p.id = NEW.product_id AND p.family = NEW.product_family AND p.is_active = 1))
 OR (NEW.product_id = '' AND (TRIM(NEW.product_pattern) = '' OR NEW.product_pattern = '*'))
 OR NOT EXISTS(SELECT 1 FROM qc_template_items i WHERE i.template_id = NEW.id)
 OR EXISTS(SELECT 1 FROM qc_template_items i WHERE i.template_id = NEW.id AND
   (TRIM(i.specification) = '' OR i.result_type NOT IN ('pass_fail', 'number', 'text')
   OR (i.result_type = 'number' AND i.min_value IS NULL AND i.max_value IS NULL)
   OR (i.min_value IS NOT NULL AND i.max_value IS NOT NULL AND i.min_value > i.max_value)))
 OR NOT EXISTS(SELECT 1 FROM qc_template_versions v WHERE v.template_id = NEW.id AND TRIM(v.source_reference) <> '' AND v.approved_by_user_id <> ''))
BEGIN SELECT RAISE(ABORT, 'QC_APPROVAL_INCOMPLETE'); END;
CREATE TRIGGER IF NOT EXISTS qc_version_lock_update BEFORE UPDATE ON qc_template_versions
WHEN EXISTS(SELECT 1 FROM qc_templates t WHERE t.id = OLD.template_id AND t.governance_status = 'Official Controlled Current')
BEGIN SELECT RAISE(ABORT, 'QC_DEFINITION_LOCKED'); END;
CREATE TRIGGER IF NOT EXISTS qc_version_lock_delete BEFORE DELETE ON qc_template_versions
WHEN EXISTS(SELECT 1 FROM qc_templates t WHERE t.id = OLD.template_id AND t.governance_status = 'Official Controlled Current')
BEGIN SELECT RAISE(ABORT, 'QC_DEFINITION_LOCKED'); END;
