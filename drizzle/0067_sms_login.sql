CREATE TABLE IF NOT EXISTS sms_login_settings (
 user_id TEXT PRIMARY KEY NOT NULL, mobile TEXT NOT NULL, enabled INTEGER NOT NULL DEFAULT 0,
 verified_at TEXT NOT NULL DEFAULT '', updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS sms_login_challenges (
 id TEXT PRIMARY KEY NOT NULL, user_id TEXT NOT NULL, mobile TEXT NOT NULL, purpose TEXT NOT NULL CHECK(purpose IN ('enable','login')),
 code_hash TEXT NOT NULL, code_salt TEXT NOT NULL, expires_at TEXT NOT NULL,
 attempt_count INTEGER NOT NULL DEFAULT 0, used_at TEXT NOT NULL DEFAULT '', requested_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_sms_login_challenges_user ON sms_login_challenges(user_id,requested_at);
