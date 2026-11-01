-- Append-only QC scope decisions; no inferred categories or stock movements.
CREATE TABLE IF NOT EXISTS qc_incoming_policy_events (
 id TEXT PRIMARY KEY NOT NULL,
 catalog_item_id TEXT NOT NULL REFERENCES inventory_catalog(id),
 revision INTEGER NOT NULL CHECK(revision > 0),
 status TEXT NOT NULL CHECK(status IN ('required','not_required','unclassified')),
 reason TEXT NOT NULL,
 created_by_user_id TEXT NOT NULL,
 created_by_name TEXT NOT NULL,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 UNIQUE(catalog_item_id,revision)
);
