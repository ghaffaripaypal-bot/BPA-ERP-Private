-- Historical sessions retain their expiry and credential-policy version.
-- No device, activity or network history can be inferred retroactively.
ALTER TABLE app_sessions ADD COLUMN device_label TEXT NOT NULL DEFAULT '';
ALTER TABLE app_sessions ADD COLUMN browser_label TEXT NOT NULL DEFAULT '';
ALTER TABLE app_sessions ADD COLUMN last_active_at TEXT;
ALTER TABLE app_sessions ADD COLUMN revoked_at TEXT NOT NULL DEFAULT '';
CREATE INDEX IF NOT EXISTS idx_app_sessions_user_active ON app_sessions(user_id,revoked_at,expires_at);
