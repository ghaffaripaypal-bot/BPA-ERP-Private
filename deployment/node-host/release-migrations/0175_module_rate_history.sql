CREATE TABLE IF NOT EXISTS module_rate_history (
  id TEXT PRIMARY KEY NOT NULL,
  product_key TEXT NOT NULL,
  product_name TEXT NOT NULL,
  module_name TEXT NOT NULL,
  revision INTEGER NOT NULL CHECK (revision > 0),
  effective_from TEXT NOT NULL,
  min_per_hour REAL NOT NULL CHECK (min_per_hour > 0),
  max_per_hour REAL NOT NULL CHECK (max_per_hour >= min_per_hour),
  created_by_user_id TEXT NOT NULL,
  created_by_name TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (product_key, module_name, revision),
  UNIQUE (product_key, module_name, effective_from)
);
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS module_rate_history_no_update
BEFORE UPDATE ON module_rate_history BEGIN
  SELECT RAISE(ABORT, 'MODULE_RATE_IMMUTABLE');
END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS module_rate_history_no_delete
BEFORE DELETE ON module_rate_history BEGIN
  SELECT RAISE(ABORT, 'MODULE_RATE_IMMUTABLE');
END;
