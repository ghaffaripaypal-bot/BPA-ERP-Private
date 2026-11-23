CREATE TABLE IF NOT EXISTS attendance_personnel_aliases (
  id TEXT PRIMARY KEY NOT NULL,
  source_key TEXT NOT NULL UNIQUE,
  printed_name TEXT NOT NULL,
  personnel_id TEXT NOT NULL REFERENCES personnel(id),
  created_by_user_id TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_attendance_personnel_alias_target ON attendance_personnel_aliases(personnel_id);
