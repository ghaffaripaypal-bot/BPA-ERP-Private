ALTER TABLE purchase_requests ADD COLUMN receipt_tracking_version INTEGER NOT NULL DEFAULT 0 CHECK(receipt_tracking_version IN (0,1));

CREATE TABLE IF NOT EXISTS purchase_receipts (
 id TEXT PRIMARY KEY NOT NULL,
 request_id TEXT NOT NULL REFERENCES purchase_requests(id),
 receipt_no TEXT NOT NULL UNIQUE,
 operation_key TEXT NOT NULL,
 received_by_user_id TEXT NOT NULL,
 received_by_name TEXT NOT NULL,
 received_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 movement_date TEXT NOT NULL,
 UNIQUE(received_by_user_id,operation_key)
);
CREATE INDEX IF NOT EXISTS purchase_receipts_request ON purchase_receipts(request_id,received_at,id);
CREATE TABLE IF NOT EXISTS purchase_receipt_lines (
 id TEXT PRIMARY KEY NOT NULL,
 receipt_id TEXT NOT NULL REFERENCES purchase_receipts(id),
 request_id TEXT NOT NULL REFERENCES purchase_requests(id),
 request_line_id TEXT NOT NULL,
 catalog_item_id TEXT NOT NULL DEFAULT '',
 item_code TEXT NOT NULL DEFAULT '',
 item_name TEXT NOT NULL,
 unit TEXT NOT NULL,
 warehouse_id TEXT NOT NULL,
 supplier_name TEXT NOT NULL DEFAULT '',
 lot_number TEXT NOT NULL DEFAULT '',
 quantity REAL NOT NULL CHECK(quantity>0 AND quantity<=9007199254740991),
 quantity_text TEXT NOT NULL,
 inventory_item_id TEXT NOT NULL REFERENCES inventory_items(id),
 movement_id TEXT NOT NULL UNIQUE REFERENCES inventory_movements(id),
 UNIQUE(receipt_id,request_line_id)
);
CREATE INDEX IF NOT EXISTS purchase_receipt_lines_request ON purchase_receipt_lines(request_id,request_line_id);

-- Reject partial/unrelated preexisting ledger structures in the publisher transaction.
SELECT CASE WHEN
 EXISTS(SELECT 1 FROM pragma_table_info('purchase_requests') WHERE name='receipt_tracking_version' AND type='INTEGER' AND "notnull"=1 AND dflt_value='0')
 AND EXISTS(SELECT 1 FROM sqlite_schema WHERE type='table' AND name='purchase_requests' AND replace(lower(replace(replace(replace(sql,'"',''),' ',''),char(10),'')),'purchase_requests.','') LIKE '%check(receipt_tracking_versionin(0,1))%')
 AND (SELECT COUNT(*) FROM pragma_table_info('purchase_receipts'))=8
 AND (SELECT COUNT(*) FROM pragma_table_info('purchase_receipts') WHERE name IN ('id','request_id','receipt_no','operation_key','received_by_user_id','received_by_name','received_at','movement_date') AND type='TEXT' AND "notnull"=1)=8
 AND EXISTS(SELECT 1 FROM pragma_table_info('purchase_receipts') WHERE name='received_at' AND upper(dflt_value)='CURRENT_TIMESTAMP')
 AND EXISTS(SELECT 1 FROM pragma_table_info('purchase_receipts') WHERE name='id' AND pk=1)
 AND (SELECT COUNT(*) FROM pragma_table_info('purchase_receipt_lines'))=15
 AND (SELECT COUNT(*) FROM pragma_table_info('purchase_receipt_lines') WHERE name IN ('id','receipt_id','request_id','request_line_id','catalog_item_id','item_code','item_name','unit','warehouse_id','supplier_name','lot_number','quantity_text','inventory_item_id','movement_id') AND type='TEXT' AND "notnull"=1)=14
 AND EXISTS(SELECT 1 FROM pragma_table_info('purchase_receipt_lines') WHERE name='quantity' AND type='REAL' AND "notnull"=1)
 AND EXISTS(SELECT 1 FROM pragma_table_info('purchase_receipt_lines') WHERE name='id' AND pk=1)
 AND EXISTS(SELECT 1 FROM pragma_foreign_key_list('purchase_receipts') WHERE "table"='purchase_requests' AND "from"='request_id' AND "to"='id')
 AND EXISTS(SELECT 1 FROM pragma_foreign_key_list('purchase_receipt_lines') WHERE "table"='purchase_receipts' AND "from"='receipt_id' AND "to"='id')
 AND EXISTS(SELECT 1 FROM pragma_foreign_key_list('purchase_receipt_lines') WHERE "table"='purchase_requests' AND "from"='request_id' AND "to"='id')
 AND EXISTS(SELECT 1 FROM pragma_foreign_key_list('purchase_receipt_lines') WHERE "table"='inventory_items' AND "from"='inventory_item_id' AND "to"='id')
 AND EXISTS(SELECT 1 FROM pragma_foreign_key_list('purchase_receipt_lines') WHERE "table"='inventory_movements' AND "from"='movement_id' AND "to"='id')
 AND EXISTS(SELECT 1 FROM pragma_index_list('purchase_receipts') i WHERE i."unique"=1 AND (SELECT group_concat(name) FROM pragma_index_info(i.name))='received_by_user_id,operation_key')
 AND EXISTS(SELECT 1 FROM pragma_index_list('purchase_receipt_lines') i WHERE i."unique"=1 AND (SELECT group_concat(name) FROM pragma_index_info(i.name))='movement_id')
 AND EXISTS(SELECT 1 FROM pragma_index_list('purchase_receipts') i WHERE i."unique"=1 AND (SELECT group_concat(name) FROM pragma_index_info(i.name))='receipt_no')
 AND EXISTS(SELECT 1 FROM pragma_index_list('purchase_receipt_lines') i WHERE i."unique"=1 AND (SELECT group_concat(name) FROM pragma_index_info(i.name))='receipt_id,request_line_id')
 AND EXISTS(SELECT 1 FROM sqlite_schema WHERE type='table' AND name='purchase_receipt_lines' AND replace(lower(replace(replace(replace(sql,'"',''),' ',''),char(10),'')),'purchase_receipt_lines.','') LIKE '%check(quantity>0andquantity<=9007199254740991)%')
 THEN 1 ELSE json('PURCHASE_RECEIPT_SCHEMA_MISMATCH') END;
