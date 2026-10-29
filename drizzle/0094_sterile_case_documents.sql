-- Additive only: preserve existing dispatches and their historical status.
CREATE TABLE IF NOT EXISTS sterile_dispatch_documents (
  id TEXT PRIMARY KEY NOT NULL, dispatch_id TEXT NOT NULL REFERENCES sterile_dispatches(id),
  document_type TEXT NOT NULL, file_key TEXT NOT NULL UNIQUE, file_name TEXT NOT NULL,
  content_type TEXT NOT NULL, size_bytes INTEGER NOT NULL CHECK(size_bytes > 0),
  created_by_user_id TEXT NOT NULL, created_by_name TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_sterile_documents_dispatch ON sterile_dispatch_documents(dispatch_id,created_at);
CREATE TABLE IF NOT EXISTS sterile_dispatch_events (
  id TEXT PRIMARY KEY NOT NULL, dispatch_id TEXT NOT NULL REFERENCES sterile_dispatches(id),
  event_type TEXT NOT NULL, details_json TEXT NOT NULL DEFAULT '{}',
  created_by_user_id TEXT NOT NULL, created_by_name TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_sterile_events_dispatch ON sterile_dispatch_events(dispatch_id,created_at);
