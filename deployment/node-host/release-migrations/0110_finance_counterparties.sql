-- FIN-03: no seeds, name matching, legacy reclassification or text rewrites.
CREATE TABLE IF NOT EXISTS finance_counterparties (
 id TEXT PRIMARY KEY NOT NULL,
 name TEXT NOT NULL CHECK(length(trim(name)) BETWEEN 1 AND 160),
 name_key TEXT NOT NULL,
 kind TEXT NOT NULL DEFAULT '' CHECK(kind IN ('','personnel','supplier','customer','other')),
 code TEXT NOT NULL DEFAULT '',
 code_key TEXT NOT NULL DEFAULT '',
 is_active INTEGER NOT NULL DEFAULT 1 CHECK(is_active IN (0,1)),
 canonical_id TEXT NOT NULL REFERENCES finance_counterparties(id) ON DELETE RESTRICT,
 version INTEGER NOT NULL DEFAULT 1,
 created_by_user_id TEXT NOT NULL,
 created_by_name TEXT NOT NULL,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 UNIQUE(kind,name_key,code_key)
);
CREATE INDEX IF NOT EXISTS idx_finance_counterparties_canonical ON finance_counterparties(canonical_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_finance_counterparties_kind_code ON finance_counterparties(kind,code_key) WHERE code_key<>'';
ALTER TABLE finance_transactions ADD COLUMN counterparty_id TEXT REFERENCES finance_counterparties(id) ON DELETE RESTRICT;
CREATE INDEX IF NOT EXISTS idx_finance_transactions_counterparty ON finance_transactions(counterparty_id,id);
