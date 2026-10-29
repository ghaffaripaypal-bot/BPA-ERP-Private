CREATE TABLE IF NOT EXISTS catalog_identity_events (
 id TEXT PRIMARY KEY NOT NULL,
 catalog_item_id TEXT NOT NULL REFERENCES inventory_catalog(id),
 revision INTEGER NOT NULL CHECK(revision>0),
 product_id TEXT NOT NULL DEFAULT '',
 product_code TEXT NOT NULL DEFAULT '',
 product_name TEXT NOT NULL DEFAULT '',
 category TEXT NOT NULL DEFAULT '',
 reason TEXT NOT NULL,
 source_reference TEXT NOT NULL,
 created_by_user_id TEXT NOT NULL,
 created_by_name TEXT NOT NULL,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 UNIQUE(catalog_item_id,revision)
);
