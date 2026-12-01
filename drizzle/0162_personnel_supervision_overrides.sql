CREATE TABLE IF NOT EXISTS personnel_supervision_overrides (
  personnel_id TEXT PRIMARY KEY NOT NULL REFERENCES personnel(id),
  direct_supervisor_user_id TEXT REFERENCES factory_users(id),
  acting_supervisor_user_id TEXT REFERENCES factory_users(id),
  revision INTEGER NOT NULL CHECK (revision > 0),
  updated_by_user_id TEXT NOT NULL REFERENCES factory_users(id),
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
