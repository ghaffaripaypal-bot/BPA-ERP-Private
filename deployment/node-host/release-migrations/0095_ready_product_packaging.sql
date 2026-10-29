CREATE TABLE IF NOT EXISTS ready_packaging_evidence (
 packaging_batch_id TEXT PRIMARY KEY NOT NULL,product_code TEXT NOT NULL,rule_version TEXT NOT NULL,
 width15_count INTEGER NOT NULL DEFAULT 0,width20_count INTEGER NOT NULL DEFAULT 0,
 authenticity_label_count INTEGER NOT NULL,snapshot_json TEXT NOT NULL,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
