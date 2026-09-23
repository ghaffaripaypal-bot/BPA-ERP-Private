-- One product QC form with progressive operation saves and explicit finalization.
-- Existing inspections are untouched; new links append auditably.
CREATE TABLE IF NOT EXISTS qc_product_reports (
  id TEXT PRIMARY KEY NOT NULL,
  request_id TEXT NOT NULL UNIQUE,
  payload_hash TEXT NOT NULL,
  product_id TEXT NOT NULL,
  product_code TEXT NOT NULL,
  product_name TEXT NOT NULL,
  work_date TEXT NOT NULL,
  lot_number TEXT NOT NULL DEFAULT '',
  required_operations_json TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','final')),
  overall_result TEXT NOT NULL DEFAULT '' CHECK(overall_result IN ('','pass','fail')),
  created_by_user_id TEXT NOT NULL,
  created_by_name TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  finalized_by_user_id TEXT NOT NULL DEFAULT '',
  finalized_by_name TEXT NOT NULL DEFAULT '',
  finalized_at TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_qc_product_reports_product_date ON qc_product_reports(product_id,work_date,status);
CREATE TABLE IF NOT EXISTS qc_product_report_inspections (
  report_id TEXT NOT NULL,
  operation_name TEXT NOT NULL,
  revision INTEGER NOT NULL CHECK(revision >= 1),
  inspection_id TEXT NOT NULL UNIQUE,
  request_id TEXT NOT NULL UNIQUE,
  payload_hash TEXT NOT NULL,
  created_by_user_id TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY(report_id,operation_name,revision)
);
CREATE INDEX IF NOT EXISTS idx_qc_product_report_links_report ON qc_product_report_inspections(report_id,operation_name,revision DESC);
CREATE TRIGGER IF NOT EXISTS qc_product_report_draft_link
BEFORE INSERT ON qc_product_report_inspections
WHEN NOT EXISTS(SELECT 1 FROM qc_product_reports r WHERE r.id=NEW.report_id AND r.status='draft'
  AND EXISTS(SELECT 1 FROM json_each(r.required_operations_json) item WHERE item.value=NEW.operation_name)
  AND EXISTS(SELECT 1 FROM qc_inspections q WHERE q.id=NEW.inspection_id AND q.stage='in_process'
    AND q.product_name=r.product_name AND q.module_name=NEW.operation_name))
BEGIN SELECT RAISE(ABORT,'QC_REPORT_FINALIZED'); END;
CREATE TRIGGER IF NOT EXISTS qc_product_report_final_lock
BEFORE UPDATE ON qc_product_reports WHEN OLD.status='final'
BEGIN SELECT RAISE(ABORT,'QC_REPORT_FINALIZED'); END;
CREATE TRIGGER IF NOT EXISTS qc_product_report_complete
BEFORE UPDATE OF status ON qc_product_reports
WHEN NEW.status='final' AND OLD.status='draft' AND EXISTS (
  SELECT 1 FROM json_each(OLD.required_operations_json) required
  WHERE NOT EXISTS (
    SELECT 1 FROM qc_product_report_inspections link
    WHERE link.report_id=OLD.id AND link.operation_name=required.value
  )
)
BEGIN SELECT RAISE(ABORT,'QC_REPORT_INCOMPLETE'); END;
CREATE TRIGGER IF NOT EXISTS qc_product_report_final_audit
AFTER UPDATE OF status ON qc_product_reports
WHEN OLD.status='draft' AND NEW.status='final'
BEGIN
 INSERT INTO audit_events(id,area,action,entity_type,entity_id,summary,before_data,after_data,created_by_user_id,created_by_name)
 VALUES(lower(hex(randomblob(16))),'qc','finalize','qc_product_report',NEW.id,
   'نهایی‌سازی فرم QC محصول: ' || NEW.product_name,'draft',NEW.overall_result,
   NEW.finalized_by_user_id,NEW.finalized_by_name);
END;
