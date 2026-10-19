CREATE TABLE IF NOT EXISTS push_preferences (
 user_id TEXT PRIMARY KEY REFERENCES factory_users(id), action INTEGER NOT NULL DEFAULT 1,
 approval INTEGER NOT NULL DEFAULT 1, purchase INTEGER NOT NULL DEFAULT 1, ncr INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS push_subscriptions (
 id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES factory_users(id), endpoint TEXT NOT NULL UNIQUE,
 p256dh TEXT NOT NULL, auth TEXT NOT NULL, session_hash TEXT NOT NULL, device_label TEXT NOT NULL DEFAULT '',
 enabled INTEGER NOT NULL DEFAULT 1, enabled_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS push_subscription_user ON push_subscriptions(user_id,enabled);
CREATE TRIGGER IF NOT EXISTS push_subscription_limit BEFORE INSERT ON push_subscriptions
 WHEN (SELECT COUNT(*) FROM push_subscriptions WHERE user_id=NEW.user_id AND enabled=1 AND endpoint<>NEW.endpoint)>=10
 BEGIN SELECT RAISE(ABORT,'PUSH_DEVICE_LIMIT'); END;
CREATE TRIGGER IF NOT EXISTS push_subscription_owner BEFORE UPDATE ON push_subscriptions
 WHEN OLD.user_id<>NEW.user_id AND OLD.enabled=1
 BEGIN SELECT RAISE(ABORT,'PUSH_DEVICE_OWNED'); END;
CREATE TABLE IF NOT EXISTS push_events (
 id TEXT PRIMARY KEY, user_id TEXT NOT NULL, category TEXT NOT NULL, notice_key TEXT NOT NULL,
 target TEXT NOT NULL, created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL,
 UNIQUE(user_id,notice_key)
);
CREATE TABLE IF NOT EXISTS push_outbox (
 id TEXT PRIMARY KEY, event_id TEXT NOT NULL REFERENCES push_events(id), subscription_id TEXT NOT NULL REFERENCES push_subscriptions(id),
 status TEXT NOT NULL DEFAULT 'pending', attempts INTEGER NOT NULL DEFAULT 0, retry_at INTEGER NOT NULL DEFAULT 0,
 lease_until INTEGER NOT NULL DEFAULT 0, lease_owner TEXT NOT NULL DEFAULT '', error_code TEXT NOT NULL DEFAULT '',
 sent_at INTEGER, UNIQUE(event_id,subscription_id)
);
CREATE INDEX IF NOT EXISTS push_outbox_due ON push_outbox(status,retry_at,lease_until);
CREATE TABLE IF NOT EXISTS push_seen (
 subscription_id TEXT NOT NULL REFERENCES push_subscriptions(id),notice_key TEXT NOT NULL,
 PRIMARY KEY(subscription_id,notice_key)
);
