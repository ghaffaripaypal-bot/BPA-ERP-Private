CREATE TABLE IF NOT EXISTS erp_assistant_aliases (
  owner_user_id TEXT NOT NULL REFERENCES factory_users(id) ON DELETE CASCADE,
  alias_key TEXT NOT NULL CHECK (length(alias_key) BETWEEN 2 AND 64),
  alias TEXT NOT NULL CHECK (length(alias) BETWEEN 2 AND 64),
  alias_id TEXT NOT NULL UNIQUE CHECK (length(alias_id)=36),
  target_kind TEXT NOT NULL CHECK (target_kind IN ('products','inventory-catalog','master-definitions','payroll-people','leave-people','finance-accounts')),
  target_id TEXT NOT NULL CHECK (length(trim(target_id)) BETWEEN 1 AND 160),
  confirmed_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  PRIMARY KEY (owner_user_id, alias_key)
);
