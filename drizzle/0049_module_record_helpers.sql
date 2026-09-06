-- No historic assistance is inferred or backfilled.
CREATE TABLE IF NOT EXISTS module_record_helpers (
  id TEXT PRIMARY KEY NOT NULL,
  module_record_id TEXT NOT NULL REFERENCES module_records(id) ON DELETE CASCADE,
  personnel_id TEXT NOT NULL REFERENCES personnel(id) ON DELETE RESTRICT,
  name_snapshot TEXT NOT NULL,
  start_time TEXT NOT NULL,
  end_time TEXT NOT NULL,
  downtime_minutes INTEGER NOT NULL DEFAULT 0 CHECK(downtime_minutes >= 0),
  actual_minutes INTEGER NOT NULL CHECK(actual_minutes > 0),
  created_by_user_id TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(module_record_id, personnel_id)
);
