-- Owner-reviewed standards are separate from production and inventory events.
CREATE TABLE IF NOT EXISTS injection_weight_batches (
 id TEXT PRIMARY KEY NOT NULL,
 manifest_hash TEXT NOT NULL,
 source_sha256 TEXT NOT NULL,
 source_name TEXT NOT NULL,
 actor_id TEXT NOT NULL,
 actor_name TEXT NOT NULL,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS injection_weight_standards (
 id TEXT PRIMARY KEY NOT NULL,
 part_id TEXT NOT NULL REFERENCES inventory_catalog(id),
 material_id TEXT NOT NULL REFERENCES inventory_catalog(id),
 mold_code TEXT NOT NULL,
 grams_per_piece REAL NOT NULL CHECK(grams_per_piece>0 AND grams_per_piece<=1000000),
 effective_date TEXT NOT NULL,
 revision INTEGER NOT NULL CHECK(revision>0),
 batch_id TEXT NOT NULL REFERENCES injection_weight_batches(id),
 reason TEXT NOT NULL,
 note TEXT NOT NULL DEFAULT '',
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 UNIQUE(part_id,revision),
 CHECK(part_id<>material_id)
);
CREATE INDEX IF NOT EXISTS idx_injection_weight_part_revision ON injection_weight_standards(part_id,revision DESC);
CREATE TRIGGER IF NOT EXISTS injection_weight_standards_no_update BEFORE UPDATE ON injection_weight_standards BEGIN
 SELECT RAISE(ABORT,'INJECTION_WEIGHT_IMMUTABLE');
END;
CREATE TRIGGER IF NOT EXISTS injection_weight_standards_no_delete BEFORE DELETE ON injection_weight_standards BEGIN
 SELECT RAISE(ABORT,'INJECTION_WEIGHT_IMMUTABLE');
END;
CREATE TRIGGER IF NOT EXISTS injection_weight_batches_no_update BEFORE UPDATE ON injection_weight_batches BEGIN
 SELECT RAISE(ABORT,'INJECTION_WEIGHT_IMMUTABLE');
END;
CREATE TRIGGER IF NOT EXISTS injection_weight_batches_no_delete BEFORE DELETE ON injection_weight_batches BEGIN
 SELECT RAISE(ABORT,'INJECTION_WEIGHT_IMMUTABLE');
END;
