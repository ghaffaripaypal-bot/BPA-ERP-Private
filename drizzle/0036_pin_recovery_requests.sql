CREATE TABLE IF NOT EXISTS pin_recovery_requests (
  id TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL,
  requested_contact TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  requested_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  handled_at TEXT NOT NULL DEFAULT '',
  handled_by_user_id TEXT NOT NULL DEFAULT '',
  handled_by_name TEXT NOT NULL DEFAULT ''
);

CREATE INDEX IF NOT EXISTS idx_pin_recovery_requests_status
  ON pin_recovery_requests(status, requested_at);
