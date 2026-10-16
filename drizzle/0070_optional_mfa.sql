CREATE TABLE IF NOT EXISTS user_mfa (
 user_id TEXT PRIMARY KEY NOT NULL,
 method TEXT NOT NULL DEFAULT 'none' CHECK(method IN ('none','totp','sms')),
 secret_cipher TEXT NOT NULL DEFAULT '', mobile TEXT NOT NULL DEFAULT '',
 revision INTEGER NOT NULL DEFAULT 0, last_totp_step INTEGER NOT NULL DEFAULT -1,
 recovery_hashes TEXT NOT NULL DEFAULT '[]', failed_attempts INTEGER NOT NULL DEFAULT 0,
 locked_until TEXT NOT NULL DEFAULT '', updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS mfa_challenges (
 id TEXT PRIMARY KEY NOT NULL, user_id TEXT NOT NULL,
 purpose TEXT NOT NULL CHECK(purpose IN ('enroll','login','disable')),
 method TEXT NOT NULL CHECK(method IN ('totp','sms')), revision INTEGER NOT NULL,
 credential_hash TEXT NOT NULL, secret_cipher TEXT NOT NULL DEFAULT '', mobile TEXT NOT NULL DEFAULT '', code_hash TEXT NOT NULL DEFAULT '',
 expires_at TEXT NOT NULL, attempts INTEGER NOT NULL DEFAULT 0, used_at TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_mfa_challenges_user ON mfa_challenges(user_id,created_at);
