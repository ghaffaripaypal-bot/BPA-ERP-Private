-- Empty means legacy status-derived quality; received legacy rows remain approved.
ALTER TABLE quality_releases ADD COLUMN qc_status TEXT NOT NULL DEFAULT '';
CREATE TABLE IF NOT EXISTS qc_receipt_policies (
 id TEXT PRIMARY KEY NOT NULL,
 starts_at TEXT NOT NULL,
 expires_at TEXT NOT NULL,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
-- No activation here: production boot inserts the one-time seven-day window.
