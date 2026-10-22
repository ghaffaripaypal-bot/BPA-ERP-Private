-- Source-backed provisional opening, distinct from production and warehouse
-- receipt history. No historical operational record is manufactured here.
CREATE TABLE IF NOT EXISTS assembly_opening_batches (
 id TEXT PRIMARY KEY NOT NULL,
 cutoff TEXT NOT NULL UNIQUE,
 manifest_hash TEXT NOT NULL UNIQUE,
 policy TEXT NOT NULL,
 actor_id TEXT NOT NULL,
 actor_name TEXT NOT NULL,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS assembly_opening_rows (
 item_key TEXT PRIMARY KEY NOT NULL,
 batch_id TEXT NOT NULL REFERENCES assembly_opening_batches(id),
 family TEXT NOT NULL,
 name TEXT NOT NULL,
 unit TEXT NOT NULL DEFAULT '',
 raw_quantity REAL NOT NULL,
 quantity REAL NOT NULL CHECK(quantity>=0),
 source_file TEXT NOT NULL,
 source_sha256 TEXT NOT NULL,
 source_sheet TEXT NOT NULL,
 source_cell TEXT NOT NULL,
 source_formula TEXT NOT NULL DEFAULT '',
 CHECK(quantity=CASE WHEN raw_quantity<0 THEN 0 ELSE raw_quantity END)
);
CREATE TABLE IF NOT EXISTS assembly_stock_events (
 id TEXT PRIMARY KEY NOT NULL,
 item_key TEXT NOT NULL REFERENCES assembly_opening_rows(item_key),
 expected_version INTEGER NOT NULL CHECK(expected_version>=0),
 before_quantity REAL NOT NULL CHECK(before_quantity>=0),
 after_quantity REAL NOT NULL CHECK(after_quantity>=0),
 reason TEXT NOT NULL CHECK(length(reason)>=5),
 work_date TEXT NOT NULL,
 actor_id TEXT NOT NULL,
 actor_name TEXT NOT NULL,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 UNIQUE(item_key,expected_version)
);
CREATE VIEW IF NOT EXISTS assembly_stock_balances AS
 SELECT r.*,b.cutoff,
 r.quantity AS opening_quantity,
 COALESCE((SELECT e.after_quantity FROM assembly_stock_events e WHERE e.item_key=r.item_key ORDER BY e.expected_version DESC LIMIT 1),r.quantity) AS current_quantity,
 (SELECT COUNT(*) FROM assembly_stock_events e WHERE e.item_key=r.item_key) AS version
 FROM assembly_opening_rows r JOIN assembly_opening_batches b ON b.id=r.batch_id;
CREATE TRIGGER IF NOT EXISTS assembly_count_guard BEFORE INSERT ON assembly_stock_events
 WHEN NOT EXISTS(SELECT 1 FROM assembly_stock_balances s WHERE s.item_key=NEW.item_key
 AND s.version=NEW.expected_version AND ABS(s.current_quantity-NEW.before_quantity)<0.00000001
 AND NEW.work_date>s.cutoff)
 BEGIN SELECT RAISE(ABORT,'ASSEMBLY_COUNT_CONFLICT'); END;
CREATE TRIGGER IF NOT EXISTS assembly_opening_rows_no_update BEFORE UPDATE ON assembly_opening_rows
 BEGIN SELECT RAISE(ABORT,'ASSEMBLY_OPENING_IMMUTABLE'); END;
CREATE TRIGGER IF NOT EXISTS assembly_opening_rows_no_delete BEFORE DELETE ON assembly_opening_rows
 BEGIN SELECT RAISE(ABORT,'ASSEMBLY_OPENING_IMMUTABLE'); END;
CREATE TRIGGER IF NOT EXISTS assembly_events_no_update BEFORE UPDATE ON assembly_stock_events
 BEGIN SELECT RAISE(ABORT,'ASSEMBLY_HISTORY_IMMUTABLE'); END;
CREATE TRIGGER IF NOT EXISTS assembly_events_no_delete BEFORE DELETE ON assembly_stock_events
 BEGIN SELECT RAISE(ABORT,'ASSEMBLY_HISTORY_IMMUTABLE'); END;
