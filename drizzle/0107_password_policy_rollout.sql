-- Existing sessions retain version 0; only a new authentication requires the
-- current password policy. Do not force active sessions or infer hash strength.
ALTER TABLE factory_users ADD COLUMN password_policy_version INTEGER NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE app_sessions ADD COLUMN password_policy_version INTEGER NOT NULL DEFAULT 0;
