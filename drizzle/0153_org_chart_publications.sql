CREATE TABLE IF NOT EXISTS org_chart_publications (
  source_hash TEXT PRIMARY KEY NOT NULL,
  revision TEXT NOT NULL,
  holders_json TEXT NOT NULL CHECK (json_valid(holders_json)),
  created_by_user_id TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
