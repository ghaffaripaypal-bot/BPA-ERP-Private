CREATE TABLE IF NOT EXISTS android_push_devices (
  id TEXT PRIMARY KEY,
  installation_id TEXT NOT NULL UNIQUE,
  user_id TEXT NOT NULL REFERENCES factory_users(id),
  session_id TEXT NOT NULL REFERENCES app_sessions(id) ON DELETE CASCADE,
  token TEXT NOT NULL UNIQUE,
  enrolled_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS android_push_devices_user ON android_push_devices(user_id);
CREATE TABLE IF NOT EXISTS android_push_events (
  id TEXT PRIMARY KEY,
  device_id TEXT NOT NULL REFERENCES android_push_devices(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES factory_users(id),
  notice_key TEXT NOT NULL,
  category TEXT NOT NULL CHECK (category IN ('action','approval')),
  expires_at INTEGER NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('pending','suppressed','sent','expired','failed')),
  attempts INTEGER NOT NULL DEFAULT 0,
  retry_at INTEGER NOT NULL DEFAULT 0,
  lease_until INTEGER NOT NULL DEFAULT 0,
  lease_owner TEXT NOT NULL DEFAULT '',
  UNIQUE(device_id,notice_key)
);
CREATE INDEX IF NOT EXISTS android_push_due ON android_push_events(status,retry_at,lease_until);
