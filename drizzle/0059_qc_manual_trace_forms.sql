-- FR-QC-04 is entered manually by QC, independently of inventory Lot tracing.
-- Corrections append a new revision; earlier signed entries are never rewritten.
CREATE TABLE IF NOT EXISTS qc_manual_trace_forms (
  id TEXT PRIMARY KEY NOT NULL,
  root_id TEXT NOT NULL,
  revision INTEGER NOT NULL CHECK(revision >= 1),
  request_id TEXT NOT NULL UNIQUE,
  payload_hash TEXT NOT NULL,
  source_sheet TEXT NOT NULL,
  source_sha256 TEXT NOT NULL,
  product_id TEXT NOT NULL,
  product_code TEXT NOT NULL,
  product_name TEXT NOT NULL,
  lot_number TEXT NOT NULL,
  production_date TEXT NOT NULL,
  plan_no TEXT NOT NULL,
  counter TEXT NOT NULL,
  values_json TEXT NOT NULL,
  created_by_user_id TEXT NOT NULL,
  created_by_name TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(root_id,revision)
);
CREATE INDEX IF NOT EXISTS idx_qc_manual_trace_product_lot ON qc_manual_trace_forms(product_code,lot_number,created_at);
CREATE INDEX IF NOT EXISTS idx_qc_manual_trace_root_revision ON qc_manual_trace_forms(root_id,revision DESC);
CREATE UNIQUE INDEX IF NOT EXISTS idx_qc_manual_trace_identity ON qc_manual_trace_forms(product_code,lot_number,counter) WHERE revision=1;
