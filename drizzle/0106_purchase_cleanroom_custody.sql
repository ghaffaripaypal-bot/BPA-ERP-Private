-- Custody sidecars only. Historical purchase receipts remain unchanged.
CREATE TABLE IF NOT EXISTS purchase_cleanroom_custody (
 receipt_line_id TEXT PRIMARY KEY NOT NULL REFERENCES purchase_receipt_lines(id),
 source_warehouse_id TEXT NOT NULL REFERENCES warehouses(id),
 target_warehouse_id TEXT NOT NULL REFERENCES warehouses(id),
 CHECK(source_warehouse_id<>target_warehouse_id)
);
CREATE TABLE IF NOT EXISTS purchase_cleanroom_handoffs (
 transfer_id TEXT PRIMARY KEY NOT NULL REFERENCES warehouse_transfers(id),
 receipt_line_id TEXT NOT NULL REFERENCES purchase_cleanroom_custody(receipt_line_id),
 dispatch_movement_id TEXT NOT NULL UNIQUE REFERENCES inventory_movements(id)
);
CREATE TABLE IF NOT EXISTS purchase_cleanroom_counts (
 id TEXT PRIMARY KEY NOT NULL,
 transfer_id TEXT NOT NULL REFERENCES purchase_cleanroom_handoffs(transfer_id),
 quantity REAL NOT NULL CHECK(quantity>0 AND quantity<=9007199254740991),
 quantity_text TEXT NOT NULL,
 inventory_item_id TEXT NOT NULL REFERENCES inventory_items(id),
 movement_id TEXT NOT NULL UNIQUE REFERENCES inventory_movements(id),
 completes_handoff INTEGER NOT NULL DEFAULT 0 CHECK(completes_handoff IN (0,1)),
 reason TEXT NOT NULL DEFAULT '',
 counted_by_user_id TEXT NOT NULL,
 counted_by_name TEXT NOT NULL,
 counted_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 movement_date TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS purchase_cleanroom_handoffs_line ON purchase_cleanroom_handoffs(receipt_line_id);
CREATE INDEX IF NOT EXISTS purchase_cleanroom_counts_transfer ON purchase_cleanroom_counts(transfer_id);

CREATE TRIGGER IF NOT EXISTS purchase_cleanroom_custody_no_update BEFORE UPDATE ON purchase_cleanroom_custody BEGIN SELECT RAISE(ABORT,'PURCHASE_CLEANROOM_IMMUTABLE'); END;
CREATE TRIGGER IF NOT EXISTS purchase_cleanroom_handoffs_no_update BEFORE UPDATE ON purchase_cleanroom_handoffs BEGIN SELECT RAISE(ABORT,'PURCHASE_CLEANROOM_IMMUTABLE'); END;
CREATE TRIGGER IF NOT EXISTS purchase_cleanroom_counts_no_update BEFORE UPDATE ON purchase_cleanroom_counts BEGIN SELECT RAISE(ABORT,'PURCHASE_CLEANROOM_IMMUTABLE'); END;
CREATE UNIQUE INDEX IF NOT EXISTS purchase_cleanroom_one_completion ON purchase_cleanroom_counts(transfer_id) WHERE completes_handoff=1;
CREATE TRIGGER IF NOT EXISTS purchase_cleanroom_transfer_identity BEFORE UPDATE ON warehouse_transfers
WHEN EXISTS(SELECT 1 FROM purchase_cleanroom_handoffs WHERE transfer_id=OLD.id)
 AND (NEW.id<>OLD.id OR NEW.source_warehouse_id<>OLD.source_warehouse_id OR NEW.target_warehouse_id<>OLD.target_warehouse_id OR NEW.item_id<>OLD.item_id OR NEW.item_name<>OLD.item_name OR NEW.unit<>OLD.unit OR NEW.quantity<>OLD.quantity OR NEW.lot_number<>OLD.lot_number OR NEW.supplier<>OLD.supplier OR NEW.dispatched_by_user_id<>OLD.dispatched_by_user_id OR NEW.dispatched_by_name<>OLD.dispatched_by_name OR NEW.dispatched_at<>OLD.dispatched_at OR NEW.transfer_no<>OLD.transfer_no)
BEGIN SELECT RAISE(ABORT,'PURCHASE_CLEANROOM_IMMUTABLE'); END;
CREATE TRIGGER IF NOT EXISTS purchase_cleanroom_transfer_count_required BEFORE UPDATE OF status ON warehouse_transfers
WHEN EXISTS(SELECT 1 FROM purchase_cleanroom_handoffs WHERE transfer_id=OLD.id) AND NEW.status='received'
 AND (NEW.received_by_user_id<>'usr-vahedi' OR NOT EXISTS(SELECT 1 FROM purchase_cleanroom_counts c JOIN inventory_movements m ON m.id=c.movement_id JOIN inventory_items i ON i.id=c.inventory_item_id
 WHERE c.transfer_id=OLD.id AND c.completes_handoff=1 AND c.counted_by_user_id='usr-vahedi' AND m.created_by_user_id='usr-vahedi' AND m.movement_type='in' AND m.warehouse_id=OLD.target_warehouse_id AND m.item_id=i.id AND i.warehouse_id=OLD.target_warehouse_id AND m.quantity=c.quantity AND m.lot_number=OLD.lot_number AND m.unit=OLD.unit))
BEGIN SELECT RAISE(ABORT,'PURCHASE_CLEANROOM_COUNT_REQUIRED'); END;

-- A custody hold reserves only the unallocated new receipt quantity. It never issues stock.
-- One exact, CAS-projected REAL amount per physical item avoids SQLite SUM/subtraction epsilon leaks.
CREATE TRIGGER IF NOT EXISTS purchase_cleanroom_protected_stock BEFORE UPDATE OF current_qty ON inventory_items
WHEN EXISTS(SELECT 1 FROM stock_reservations r WHERE r.source_type='purchase_cleanroom' AND r.source_line_id=OLD.id AND r.status='active' AND (NEW.current_qty<r.quantity OR NEW.current_qty NOT BETWEEN -9007199254740991 AND 9007199254740991))
BEGIN SELECT RAISE(ABORT,'STOCK_TRANSACTION_CONFLICT: purchase cleanroom custody reserved'); END;
CREATE TRIGGER IF NOT EXISTS purchase_cleanroom_protected_identity BEFORE UPDATE OF id,warehouse_id,catalog_item_id,unit,lot_number,supplier,item_name ON inventory_items
WHEN EXISTS(SELECT 1 FROM stock_reservations r WHERE r.source_type='purchase_cleanroom' AND r.source_line_id=OLD.id AND r.status='active')
 AND (NEW.id<>OLD.id OR NEW.warehouse_id<>OLD.warehouse_id OR COALESCE(NEW.catalog_item_id,'')<>COALESCE(OLD.catalog_item_id,'') OR NEW.unit<>OLD.unit OR NEW.lot_number<>OLD.lot_number OR NEW.supplier<>OLD.supplier OR (COALESCE(OLD.catalog_item_id,'')='' AND NEW.item_name<>OLD.item_name))
BEGIN SELECT RAISE(ABORT,'STOCK_TRANSACTION_CONFLICT: purchase cleanroom custody identity'); END;
CREATE TRIGGER IF NOT EXISTS purchase_cleanroom_protected_delete BEFORE DELETE ON inventory_items
WHEN EXISTS(SELECT 1 FROM stock_reservations r WHERE r.source_type='purchase_cleanroom' AND r.source_line_id=OLD.id AND r.status='active')
BEGIN SELECT RAISE(ABORT,'STOCK_TRANSACTION_CONFLICT: purchase cleanroom custody reserved'); END;
-- Exact free-quantity validation and balance/hold CAS run in the generic API transaction.
-- A requested document does not issue stock. The global physical floor above still protects every writer.
DROP TRIGGER IF EXISTS purchase_cleanroom_generic_create_available;
CREATE TRIGGER IF NOT EXISTS purchase_cleanroom_generic_dispatch_available BEFORE UPDATE OF status ON warehouse_transfers
WHEN OLD.status='requested' AND NEW.status='dispatched' AND EXISTS(SELECT 1 FROM stock_reservations r JOIN inventory_items i ON i.id=r.source_line_id WHERE r.source_type='purchase_cleanroom' AND r.status='active' AND i.id=NEW.item_id AND i.current_qty<r.quantity)
BEGIN SELECT RAISE(ABORT,'STOCK_TRANSACTION_CONFLICT: purchase cleanroom custody reserved'); END;
CREATE TRIGGER IF NOT EXISTS purchase_cleanroom_hold_shape_insert BEFORE INSERT ON stock_reservations
WHEN NEW.source_type='purchase_cleanroom' AND (NEW.source_id<>NEW.source_line_id OR NEW.fulfilled_qty<>0 OR NEW.quantity NOT BETWEEN 0 AND 9007199254740991 OR NEW.status<>CASE WHEN NEW.quantity>0 THEN 'active' ELSE 'fulfilled' END)
BEGIN SELECT RAISE(ABORT,'STOCK_TRANSACTION_CONFLICT: purchase cleanroom custody hold'); END;
CREATE TRIGGER IF NOT EXISTS purchase_cleanroom_hold_shape_update BEFORE UPDATE ON stock_reservations
WHEN OLD.source_type='purchase_cleanroom' AND (NEW.source_type<>OLD.source_type OR NEW.source_id<>OLD.source_id OR NEW.source_line_id<>OLD.source_line_id OR NEW.warehouse_id<>OLD.warehouse_id OR NEW.catalog_item_id<>OLD.catalog_item_id OR NEW.fulfilled_qty<>0 OR NEW.quantity NOT BETWEEN 0 AND 9007199254740991 OR NEW.status<>CASE WHEN NEW.quantity>0 THEN 'active' ELSE 'fulfilled' END)
BEGIN SELECT RAISE(ABORT,'STOCK_TRANSACTION_CONFLICT: purchase cleanroom custody hold'); END;
CREATE TRIGGER IF NOT EXISTS purchase_cleanroom_hold_delete BEFORE DELETE ON stock_reservations
WHEN OLD.source_type='purchase_cleanroom' AND EXISTS(SELECT 1 FROM purchase_cleanroom_custody c JOIN purchase_receipt_lines l ON l.id=c.receipt_line_id WHERE l.inventory_item_id=OLD.source_line_id)
BEGIN SELECT RAISE(ABORT,'STOCK_TRANSACTION_CONFLICT: purchase cleanroom custody hold'); END;
