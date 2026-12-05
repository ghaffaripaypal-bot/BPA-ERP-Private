CREATE TABLE IF NOT EXISTS hr_request_amendments (
  id TEXT PRIMARY KEY NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('leave','overtime')),
  entity_id TEXT NOT NULL,
  personnel_id TEXT NOT NULL,
  base_revision TEXT NOT NULL,
  fields_json TEXT NOT NULL CHECK (json_valid(fields_json) AND json_type(fields_json)='object'),
  reason TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('pending_supervisor','pending_manager','approved','rejected')),
  revision INTEGER NOT NULL DEFAULT 1 CHECK (revision>0),
  submitted_by_user_id TEXT NOT NULL,
  supervisor_user_id TEXT NOT NULL DEFAULT '',
  final_user_id TEXT NOT NULL DEFAULT '',
  rejection_reason TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_hr_request_amendments_entity ON hr_request_amendments(kind,entity_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_hr_request_amendments_pending ON hr_request_amendments(kind,entity_id)
  WHERE status IN ('pending_supervisor','pending_manager');
