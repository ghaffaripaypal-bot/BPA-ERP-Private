CREATE TABLE IF NOT EXISTS injection_changeover_times (
  machine_id TEXT NOT NULL,
  machine_definition_code TEXT NOT NULL,
  machine_name TEXT NOT NULL,
  mold_id TEXT NOT NULL,
  mold_code TEXT NOT NULL,
  mold_name TEXT NOT NULL,
  remove_minutes INTEGER NOT NULL CHECK (typeof(remove_minutes) = 'integer' AND remove_minutes >= 0),
  setup_minutes INTEGER NOT NULL CHECK (typeof(setup_minutes) = 'integer' AND setup_minutes >= 0),
  revision INTEGER NOT NULL CHECK (typeof(revision) = 'integer' AND revision > 0),
  actor_user_id TEXT NOT NULL,
  actor_name TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (machine_id, mold_id, revision)
);
