CREATE TABLE IF NOT EXISTS production_consumption_receipts (
 id TEXT PRIMARY KEY NOT NULL,
 record_id TEXT NOT NULL,
 source_type TEXT NOT NULL CHECK(source_type IN ('module','workflow')),
 revision INTEGER NOT NULL CHECK(revision>0),
 policy TEXT NOT NULL CHECK(policy='if_available'),
 status TEXT NOT NULL CHECK(status IN ('applied','skipped','not_required','reversed')),
 reason TEXT NOT NULL,
 message TEXT NOT NULL,
 source_kind TEXT NOT NULL DEFAULT '',
 source_id TEXT NOT NULL DEFAULT '',
 authority_version TEXT NOT NULL DEFAULT '',
 actor_id TEXT NOT NULL,
 actor_name TEXT NOT NULL,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 UNIQUE(record_id,revision)
);
CREATE TABLE IF NOT EXISTS production_consumption_lines (
 id TEXT PRIMARY KEY NOT NULL,
 receipt_id TEXT NOT NULL REFERENCES production_consumption_receipts(id),
 item_id TEXT NOT NULL,
 warehouse_id TEXT NOT NULL,
 item_name TEXT NOT NULL,
 unit TEXT NOT NULL,
 quantity REAL NOT NULL CHECK(quantity>0),
 lot_number TEXT NOT NULL DEFAULT '',
 catalog_item_id TEXT NOT NULL DEFAULT '',
 entity_key TEXT NOT NULL DEFAULT '',
 assembly_consumption_id TEXT NOT NULL DEFAULT '',
 movement_id TEXT NOT NULL UNIQUE
);
CREATE TRIGGER IF NOT EXISTS consumption_receipt_immutable_update BEFORE UPDATE ON production_consumption_receipts BEGIN SELECT RAISE(ABORT,'CONSUMPTION_RECEIPT_IMMUTABLE'); END;
CREATE TRIGGER IF NOT EXISTS consumption_receipt_immutable_delete BEFORE DELETE ON production_consumption_receipts BEGIN SELECT RAISE(ABORT,'CONSUMPTION_RECEIPT_IMMUTABLE'); END;
CREATE TRIGGER IF NOT EXISTS consumption_line_immutable_update BEFORE UPDATE ON production_consumption_lines BEGIN SELECT RAISE(ABORT,'CONSUMPTION_RECEIPT_IMMUTABLE'); END;
CREATE TRIGGER IF NOT EXISTS consumption_line_immutable_delete BEFORE DELETE ON production_consumption_lines BEGIN SELECT RAISE(ABORT,'CONSUMPTION_RECEIPT_IMMUTABLE'); END;
