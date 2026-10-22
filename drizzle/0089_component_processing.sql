CREATE TABLE IF NOT EXISTS component_processing_policy (
 id INTEGER PRIMARY KEY CHECK(id=1), activated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
INSERT OR IGNORE INTO component_processing_policy(id) VALUES(1);
CREATE TABLE IF NOT EXISTS component_processing_batches (
 release_id TEXT PRIMARY KEY REFERENCES quality_releases(id), catalog_code TEXT NOT NULL,
 item_name TEXT NOT NULL, unit TEXT NOT NULL, lot_number TEXT NOT NULL, source_quantity REAL NOT NULL CHECK(source_quantity>0),
 context_json TEXT NOT NULL, stages_json TEXT NOT NULL, rule_version TEXT NOT NULL,
 created_by_id TEXT NOT NULL, created_by_name TEXT NOT NULL, reason TEXT NOT NULL,work_date TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS component_processing_events (
 id TEXT PRIMARY KEY, release_id TEXT NOT NULL REFERENCES component_processing_batches(release_id),
 stage TEXT NOT NULL CHECK(stage IN ('wash','print','laser')), expected_version INTEGER NOT NULL CHECK(expected_version>=0),
 good REAL NOT NULL CHECK(good>=0), scrap REAL NOT NULL CHECK(scrap>=0), stage_capacity REAL NOT NULL CHECK(stage_capacity>0),
 reason TEXT NOT NULL CHECK(length(trim(reason))>=5),work_date TEXT NOT NULL, actor_id TEXT NOT NULL,actor_name TEXT NOT NULL,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, CHECK(good+scrap>0),UNIQUE(release_id,stage,expected_version)
);
CREATE TRIGGER IF NOT EXISTS component_processing_event_guard BEFORE INSERT ON component_processing_events BEGIN
 SELECT CASE WHEN NEW.expected_version!=(SELECT COUNT(*) FROM component_processing_events WHERE release_id=NEW.release_id AND stage=NEW.stage)
 OR NEW.stage_capacity<(SELECT COALESCE(SUM(good+scrap),0) FROM component_processing_events WHERE release_id=NEW.release_id AND stage=NEW.stage)+NEW.good+NEW.scrap
 OR NOT EXISTS(SELECT 1 FROM component_processing_batches b JOIN quality_releases q ON q.id=b.release_id
 WHERE b.release_id=NEW.release_id AND q.status NOT IN ('received','qc_rejected','cancelled') AND q.quantity=b.source_quantity AND q.item_name=b.item_name AND q.unit=b.unit AND q.lot_number=b.lot_number)
 THEN RAISE(ABORT,'PROCESSING_CONFLICT') END;
END;
CREATE TRIGGER IF NOT EXISTS component_processing_batch_immutable BEFORE UPDATE ON component_processing_batches BEGIN SELECT RAISE(ABORT,'PROCESSING_IMMUTABLE');END;
CREATE TRIGGER IF NOT EXISTS component_processing_batch_no_delete BEFORE DELETE ON component_processing_batches BEGIN SELECT RAISE(ABORT,'PROCESSING_IMMUTABLE');END;
CREATE TRIGGER IF NOT EXISTS component_processing_event_immutable BEFORE UPDATE ON component_processing_events BEGIN SELECT RAISE(ABORT,'PROCESSING_IMMUTABLE');END;
CREATE TRIGGER IF NOT EXISTS component_processing_event_no_delete BEFORE DELETE ON component_processing_events BEGIN SELECT RAISE(ABORT,'PROCESSING_IMMUTABLE');END;
CREATE TABLE IF NOT EXISTS component_processing_receipts (
 release_id TEXT PRIMARY KEY REFERENCES quality_releases(id), declared_quantity REAL NOT NULL,
 received_quantity REAL NOT NULL CHECK(received_quantity>=0),scrap_quantity REAL NOT NULL CHECK(scrap_quantity>=0),
 actor_id TEXT NOT NULL,actor_name TEXT NOT NULL,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CHECK(abs(declared_quantity-received_quantity-scrap_quantity)<0.000001)
);
