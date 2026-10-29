-- FIN-05: imported evidence and explicit confirmations only; never changes the ledger.
CREATE TABLE IF NOT EXISTS bank_reconciliation_settings (
 account_id TEXT PRIMARY KEY NOT NULL REFERENCES finance_accounts(id) ON DELETE RESTRICT,
 date_tolerance_days INTEGER NOT NULL DEFAULT 3 CHECK(typeof(date_tolerance_days)='integer' AND date_tolerance_days BETWEEN 0 AND 366),
 amount_tolerance INTEGER NOT NULL DEFAULT 0 CHECK(typeof(amount_tolerance)='integer' AND amount_tolerance BETWEEN 0 AND 10000000000000),
 version INTEGER NOT NULL DEFAULT 1,
 updated_by_user_id TEXT NOT NULL, updated_by_name TEXT NOT NULL,
 updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS bank_statement_imports (
 id TEXT PRIMARY KEY NOT NULL,
 account_id TEXT NOT NULL REFERENCES finance_accounts(id) ON DELETE RESTRICT,
 content_hash TEXT NOT NULL, source_name TEXT NOT NULL,
 created_by_user_id TEXT NOT NULL, created_by_name TEXT NOT NULL,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 UNIQUE(account_id,content_hash), UNIQUE(id,account_id)
);
CREATE TABLE IF NOT EXISTS bank_statement_rows (
 id TEXT PRIMARY KEY NOT NULL, account_id TEXT NOT NULL,
 import_id TEXT NOT NULL, row_ordinal INTEGER NOT NULL CHECK(typeof(row_ordinal)='integer' AND row_ordinal>0),
 canonical_date TEXT NOT NULL, epoch_day INTEGER NOT NULL,
 amount INTEGER NOT NULL CHECK(typeof(amount)='integer' AND amount<>0 AND abs(amount)<=10000000000000),
 description TEXT NOT NULL DEFAULT '', reference_no TEXT NOT NULL DEFAULT '',
 FOREIGN KEY(import_id,account_id) REFERENCES bank_statement_imports(id,account_id) ON DELETE RESTRICT,
 UNIQUE(import_id,row_ordinal), UNIQUE(id,account_id)
);
CREATE INDEX IF NOT EXISTS idx_bank_statement_account_id ON bank_statement_rows(account_id,id);
CREATE TABLE IF NOT EXISTS bank_reconciliation_matches (
 id TEXT PRIMARY KEY NOT NULL, account_id TEXT NOT NULL,
 bank_row_id TEXT NOT NULL,
 bank_snapshot TEXT NOT NULL, settings_snapshot TEXT NOT NULL,
 confirmed_by_user_id TEXT NOT NULL, confirmed_by_name TEXT NOT NULL,
 confirmed_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 audit_event_id TEXT NOT NULL UNIQUE REFERENCES audit_events(id) ON DELETE RESTRICT,
 revoked_at TEXT, revoked_by_user_id TEXT, revoked_by_name TEXT,
 revocation_reason TEXT, revocation_audit_id TEXT UNIQUE REFERENCES audit_events(id) ON DELETE RESTRICT,
 FOREIGN KEY(bank_row_id,account_id) REFERENCES bank_statement_rows(id,account_id) ON DELETE RESTRICT,
 UNIQUE(id,account_id),
 CHECK((revoked_at IS NULL AND revocation_reason IS NULL AND revocation_audit_id IS NULL) OR (revoked_at IS NOT NULL AND length(trim(revocation_reason))>0 AND revocation_audit_id IS NOT NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_bank_active_row ON bank_reconciliation_matches(bank_row_id) WHERE revoked_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_bank_matches_account ON bank_reconciliation_matches(account_id,bank_row_id,id);
CREATE TABLE IF NOT EXISTS bank_reconciliation_match_members (
 match_id TEXT NOT NULL, account_id TEXT NOT NULL,
 transaction_id TEXT NOT NULL REFERENCES finance_transactions(id) ON DELETE RESTRICT,
 ledger_snapshot TEXT NOT NULL,
 revoked_at TEXT,
 PRIMARY KEY(match_id,transaction_id),
 FOREIGN KEY(match_id,account_id) REFERENCES bank_reconciliation_matches(id,account_id) ON DELETE RESTRICT
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_bank_active_transaction ON bank_reconciliation_match_members(transaction_id) WHERE revoked_at IS NULL;
