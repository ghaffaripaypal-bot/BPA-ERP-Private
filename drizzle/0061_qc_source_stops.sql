ALTER TABLE qc_inspections ADD COLUMN stop_events_json TEXT NOT NULL DEFAULT '[]';
CREATE TABLE IF NOT EXISTS qc_source_catalog_links (
  source_key TEXT PRIMARY KEY NOT NULL,
  catalog_item_id TEXT NOT NULL,
  linked_by_user_id TEXT NOT NULL,
  linked_by_name TEXT NOT NULL,
  linked_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
