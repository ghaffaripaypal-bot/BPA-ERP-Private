-- Explicit per-order purchase coverage; legacy claims remain unchanged/unallocated.
CREATE TABLE IF NOT EXISTS purchase_shortage_coverage (
 request_id TEXT NOT NULL,line_id TEXT NOT NULL,order_id TEXT NOT NULL,
 quantity_text TEXT NOT NULL,received_quantity_text TEXT NOT NULL DEFAULT '0',
 PRIMARY KEY(request_id,line_id,order_id),
 FOREIGN KEY(request_id,line_id,order_id) REFERENCES purchase_shortage_claims(request_id,line_id,order_id) ON DELETE CASCADE,
 CHECK(CAST(quantity_text AS REAL)>=0),CHECK(CAST(received_quantity_text AS REAL)>=0)
);
DROP INDEX IF EXISTS purchase_shortage_open_order;
CREATE INDEX IF NOT EXISTS purchase_shortage_open_order_coverage ON purchase_shortage_claims(catalog_item_id,unit,order_id) WHERE active=1;
CREATE TABLE IF NOT EXISTS purchase_shortage_receipt_coverage (
 receipt_line_id TEXT NOT NULL REFERENCES purchase_receipt_lines(id),order_id TEXT NOT NULL,
 quantity_text TEXT NOT NULL,CHECK(CAST(quantity_text AS REAL)>=0),
 PRIMARY KEY(receipt_line_id,order_id)
);
CREATE TRIGGER IF NOT EXISTS purchase_receipt_coverage_immutable BEFORE UPDATE ON purchase_shortage_receipt_coverage BEGIN SELECT RAISE(ABORT,'PURCHASE_COVERAGE_IMMUTABLE');END;
DROP TRIGGER IF EXISTS purchase_coverage_claim_insert;
DROP TRIGGER IF EXISTS purchase_coverage_claim_update;
DROP TRIGGER IF EXISTS purchase_coverage_claim_delete;
DROP TRIGGER IF EXISTS purchase_coverage_insert;
DROP TRIGGER IF EXISTS purchase_coverage_update;
DROP TRIGGER IF EXISTS purchase_coverage_delete;
DROP TRIGGER IF EXISTS purchase_receipt_coverage_insert;
DROP TRIGGER IF EXISTS purchase_receipt_coverage_delete;
