CREATE TABLE IF NOT EXISTS production_stock_allocations (
 reservation_id TEXT PRIMARY KEY REFERENCES stock_reservations(id),
 item_id TEXT NOT NULL REFERENCES inventory_items(id),
 bom_revision_id TEXT NOT NULL,
 kind TEXT NOT NULL CHECK(kind IN ('raw','module','ready')),
 entity_key TEXT NOT NULL DEFAULT '',
 created_record_id TEXT NOT NULL DEFAULT '',
 unit TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS production_stock_allocations_item ON production_stock_allocations(item_id);
CREATE TABLE IF NOT EXISTS production_reservation_usage (
 id TEXT PRIMARY KEY,record_id TEXT NOT NULL,reservation_id TEXT NOT NULL REFERENCES stock_reservations(id),
 quantity REAL NOT NULL CHECK(quantity>0),reversed INTEGER NOT NULL DEFAULT 0 CHECK(reversed IN (0,1)),
 actor_id TEXT NOT NULL,actor_name TEXT NOT NULL,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS production_reservation_usage_record ON production_reservation_usage(record_id,reversed);
CREATE TABLE IF NOT EXISTS production_supply_revision(id INTEGER PRIMARY KEY CHECK(id=1),revision INTEGER NOT NULL DEFAULT 0);
INSERT OR IGNORE INTO production_supply_revision(id,revision) VALUES(1,0);
CREATE TRIGGER IF NOT EXISTS production_supply_catalog_insert AFTER INSERT ON inventory_catalog BEGIN UPDATE production_supply_revision SET revision=revision+1 WHERE id=1; END;
CREATE TRIGGER IF NOT EXISTS production_supply_catalog_update AFTER UPDATE ON inventory_catalog BEGIN UPDATE production_supply_revision SET revision=revision+1 WHERE id=1; END;
CREATE TRIGGER IF NOT EXISTS production_supply_catalog_delete AFTER DELETE ON inventory_catalog BEGIN UPDATE production_supply_revision SET revision=revision+1 WHERE id=1; END;
CREATE TRIGGER IF NOT EXISTS production_supply_inventory_insert AFTER INSERT ON inventory_items BEGIN UPDATE production_supply_revision SET revision=revision+1 WHERE id=1; END;
CREATE TRIGGER IF NOT EXISTS production_supply_inventory_update AFTER UPDATE ON inventory_items BEGIN UPDATE production_supply_revision SET revision=revision+1 WHERE id=1; END;
CREATE TRIGGER IF NOT EXISTS production_supply_inventory_delete AFTER DELETE ON inventory_items BEGIN UPDATE production_supply_revision SET revision=revision+1 WHERE id=1; END;
CREATE TRIGGER IF NOT EXISTS production_supply_reservation_insert AFTER INSERT ON stock_reservations BEGIN UPDATE production_supply_revision SET revision=revision+1 WHERE id=1; END;
CREATE TRIGGER IF NOT EXISTS production_supply_reservation_update AFTER UPDATE ON stock_reservations BEGIN UPDATE production_supply_revision SET revision=revision+1 WHERE id=1; END;
CREATE TRIGGER IF NOT EXISTS production_supply_reservation_delete AFTER DELETE ON stock_reservations BEGIN UPDATE production_supply_revision SET revision=revision+1 WHERE id=1; END;
CREATE TRIGGER IF NOT EXISTS production_supply_order_insert AFTER INSERT ON production_orders BEGIN UPDATE production_supply_revision SET revision=revision+1 WHERE id=1; END;
CREATE TRIGGER IF NOT EXISTS production_supply_order_update AFTER UPDATE ON production_orders BEGIN UPDATE production_supply_revision SET revision=revision+1 WHERE id=1; END;
CREATE TRIGGER IF NOT EXISTS production_supply_order_delete AFTER DELETE ON production_orders BEGIN UPDATE production_supply_revision SET revision=revision+1 WHERE id=1; END;
CREATE TRIGGER IF NOT EXISTS production_supply_actual_insert AFTER INSERT ON workflow_records BEGIN UPDATE production_supply_revision SET revision=revision+1 WHERE id=1; END;
CREATE TRIGGER IF NOT EXISTS production_supply_actual_update AFTER UPDATE ON workflow_records BEGIN UPDATE production_supply_revision SET revision=revision+1 WHERE id=1; END;
CREATE TRIGGER IF NOT EXISTS production_supply_actual_delete AFTER DELETE ON workflow_records BEGIN UPDATE production_supply_revision SET revision=revision+1 WHERE id=1; END;
CREATE TRIGGER IF NOT EXISTS production_supply_wash_insert AFTER INSERT ON assembly_module_washes BEGIN UPDATE production_supply_revision SET revision=revision+1 WHERE id=1; END;
CREATE TRIGGER IF NOT EXISTS production_reserved_stock_guard BEFORE UPDATE OF current_qty ON inventory_items
 WHEN NEW.current_qty+0.0000001 < COALESCE((SELECT SUM(MAX(0,r.quantity-r.fulfilled_qty)) FROM production_stock_allocations a JOIN stock_reservations r ON r.id=a.reservation_id WHERE a.item_id=OLD.id AND r.status='active'),0)
 BEGIN SELECT RAISE(ABORT,'PRODUCTION_RESERVATION_CONFLICT'); END;
CREATE TRIGGER IF NOT EXISTS production_reserved_identity_guard BEFORE UPDATE OF warehouse_id,catalog_item_id,unit,item_name ON inventory_items
 WHEN (NEW.warehouse_id<>OLD.warehouse_id OR NEW.catalog_item_id<>OLD.catalog_item_id OR NEW.unit<>OLD.unit OR NEW.item_name<>OLD.item_name)
 AND EXISTS(SELECT 1 FROM production_stock_allocations a JOIN stock_reservations r ON r.id=a.reservation_id WHERE a.item_id=OLD.id AND r.status='active')
 BEGIN SELECT RAISE(ABORT,'PRODUCTION_RESERVATION_IDENTITY_CONFLICT'); END;
CREATE TRIGGER IF NOT EXISTS production_reserved_delete_guard BEFORE DELETE ON inventory_items
 WHEN EXISTS(SELECT 1 FROM production_stock_allocations a JOIN stock_reservations r ON r.id=a.reservation_id WHERE a.item_id=OLD.id AND r.status='active')
 BEGIN SELECT RAISE(ABORT,'PRODUCTION_RESERVATION_CONFLICT'); END;
