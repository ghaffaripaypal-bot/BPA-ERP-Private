-- Physical return receipts preserve unknown supplier Lot independently of book settlement.
CREATE TABLE IF NOT EXISTS injection_return_stock_origins (
 item_id TEXT PRIMARY KEY NOT NULL REFERENCES inventory_items(id) ON DELETE RESTRICT,
 return_audit_id TEXT NOT NULL REFERENCES audit_events(id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS idx_injection_return_stock_origins_receipt ON injection_return_stock_origins(return_audit_id);
CREATE TRIGGER IF NOT EXISTS injection_return_origin_no_update BEFORE UPDATE ON injection_return_stock_origins
 BEGIN SELECT RAISE(ABORT,'INJECTION_RETURN_ORIGIN_IMMUTABLE'); END;
CREATE TRIGGER IF NOT EXISTS injection_return_origin_no_delete BEFORE DELETE ON injection_return_stock_origins
 BEGIN SELECT RAISE(ABORT,'INJECTION_RETURN_ORIGIN_IMMUTABLE'); END;
CREATE TRIGGER IF NOT EXISTS injection_return_origin_physical_identity BEFORE UPDATE OF lot_number,supplier,catalog_item_id,unit ON inventory_items
 WHEN EXISTS(SELECT 1 FROM injection_return_stock_origins o WHERE o.item_id=OLD.id)
  AND (NEW.lot_number<>'' OR NEW.supplier<>'' OR NEW.catalog_item_id<>OLD.catalog_item_id OR NEW.unit<>OLD.unit)
 BEGIN SELECT RAISE(ABORT,'INJECTION_RETURN_PHYSICAL_IDENTITY'); END;
