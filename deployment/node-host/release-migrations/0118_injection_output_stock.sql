-- New production receipts only. No historical stock, release or workflow backfill.
CREATE TABLE IF NOT EXISTS injection_output_receipts (
 workflow_record_id TEXT PRIMARY KEY NOT NULL REFERENCES workflow_records(id),
 warehouse_id TEXT NOT NULL REFERENCES warehouses(id),
 catalog_item_id TEXT NOT NULL REFERENCES inventory_catalog(id),
 inventory_item_id TEXT NOT NULL UNIQUE REFERENCES inventory_items(id),
 quantity INTEGER NOT NULL CHECK(quantity>=0 AND quantity<=9007199254740991) CHECK(typeof(quantity)='integer'),
 created_movement_id TEXT UNIQUE REFERENCES inventory_movements(id),
 created_by_user_id TEXT NOT NULL,created_by_name TEXT NOT NULL,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS injection_output_handoffs (
 workflow_record_id TEXT PRIMARY KEY NOT NULL REFERENCES injection_output_receipts(workflow_record_id),
 release_id TEXT NOT NULL UNIQUE REFERENCES quality_releases(id),
 transfer_id TEXT UNIQUE REFERENCES warehouse_transfers(id),
 source_movement_id TEXT UNIQUE REFERENCES inventory_movements(id),
 scrap_movement_id TEXT UNIQUE REFERENCES inventory_movements(id),
 received_quantity INTEGER NOT NULL CHECK(received_quantity>=0 AND received_quantity<=9007199254740991),
 scrap_quantity INTEGER NOT NULL CHECK(scrap_quantity>=0 AND scrap_quantity<=9007199254740991),
 actor_id TEXT NOT NULL,actor_name TEXT NOT NULL,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CHECK(received_quantity+scrap_quantity>0),
 CHECK(typeof(received_quantity)='integer' AND typeof(scrap_quantity)='integer'),
 CHECK((received_quantity=0 AND transfer_id IS NULL AND source_movement_id IS NULL) OR (received_quantity>0 AND transfer_id IS NOT NULL AND source_movement_id IS NOT NULL)),
 CHECK((scrap_quantity=0 AND scrap_movement_id IS NULL) OR (scrap_quantity>0 AND scrap_movement_id IS NOT NULL))
);
CREATE TRIGGER IF NOT EXISTS injection_output_receipt_identity BEFORE UPDATE OF workflow_record_id,warehouse_id,catalog_item_id,inventory_item_id,created_movement_id,created_by_user_id,created_by_name,created_at ON injection_output_receipts
BEGIN SELECT RAISE(ABORT,'INJECTION_OUTPUT_IDENTITY_IMMUTABLE'); END;
CREATE TRIGGER IF NOT EXISTS injection_output_receipt_no_delete BEFORE DELETE ON injection_output_receipts
BEGIN SELECT RAISE(ABORT,'INJECTION_OUTPUT_IMMUTABLE'); END;
CREATE TRIGGER IF NOT EXISTS injection_output_handoff_no_update BEFORE UPDATE ON injection_output_handoffs
BEGIN SELECT RAISE(ABORT,'INJECTION_OUTPUT_IMMUTABLE'); END;
CREATE TRIGGER IF NOT EXISTS injection_output_handoff_no_delete BEFORE DELETE ON injection_output_handoffs
BEGIN SELECT RAISE(ABORT,'INJECTION_OUTPUT_IMMUTABLE'); END;

-- Exact existing active cleanroom keeper only. Empty schema fixtures may not yet
-- contain masters; the publisher additionally requires the actual custody below.
INSERT INTO warehouses(id,code,name,warehouse_type,keeper_user_id,keeper_name,created_by_user_id)
 SELECT 'WHS-WH-INJECTION','WH-INJECTION','انبار تزریق','injection',u.id,u.display_name,'migration-0118'
 FROM warehouses w JOIN factory_users u ON u.id=w.keeper_user_id
 WHERE w.code='WH-CLEAN' AND w.is_active=1 AND u.id='usr-vahedi' AND u.is_active=1
 AND NOT EXISTS(SELECT 1 FROM warehouses WHERE code='WH-INJECTION');
INSERT OR IGNORE INTO audit_events(id,area,action,entity_type,entity_id,summary,before_data,after_data,created_by_user_id,created_by_name)
 SELECT 'migration-0118-injection-warehouse','inventory','create-warehouse','warehouse',id,'تعریف انبار مستقل تزریق با مسئولیت واحدی','{}',json_object('code',code,'keeperUserId',keeper_user_id),'migration-0118','سامانه'
 FROM warehouses WHERE code='WH-INJECTION' AND changes()>0;
INSERT INTO warehouse_user_access(id,warehouse_id,user_id,can_view,can_record,can_edit,can_approve,updated_by_user_id)
 SELECT 'INJOUT-VIEW-'||w.id,w.id,u.id,1,0,0,0,'migration-0118'
 FROM warehouses w JOIN factory_users u ON u.id='usr-arefnia' AND u.is_active=1
 WHERE w.code='WH-INJECTION' AND w.is_active=1
 AND NOT EXISTS(SELECT 1 FROM warehouse_user_access a WHERE a.warehouse_id=w.id AND a.user_id=u.id);
INSERT OR IGNORE INTO audit_events(id,area,action,entity_type,entity_id,summary,before_data,after_data,created_by_user_id,created_by_name)
 SELECT 'migration-0118-arefnia-readonly','access','update','user','usr-arefnia','مشاهدهٔ موجودی تزریق برای عارف‌نیا بدون گردش دستی',
 COALESCE((SELECT json_object('canView',can_view,'canRecord',can_record,'canEdit',can_edit,'canApprove',can_approve) FROM user_permission_overrides WHERE user_id='usr-arefnia' AND view_id='warehouse'),'{}'),
 '{"canView":1,"canRecord":0,"canEdit":0,"canApprove":0}','migration-0118','سامانه'
 FROM factory_users WHERE id='usr-arefnia' AND is_active=1 AND NOT EXISTS(SELECT 1 FROM user_permission_overrides WHERE user_id='usr-arefnia' AND view_id='warehouse' AND can_view=1 AND can_record=0 AND can_edit=0 AND can_approve=0);
INSERT INTO user_permission_overrides(user_id,view_id,can_view,can_record,can_edit,can_approve,updated_by_user_id)
 SELECT id,'warehouse',1,0,0,0,'migration-0118' FROM factory_users WHERE id='usr-arefnia' AND is_active=1
 ON CONFLICT(user_id,view_id) DO UPDATE SET can_view=1,can_record=0,can_edit=0,can_approve=0,updated_by_user_id='migration-0118',updated_at=CURRENT_TIMESTAMP
 WHERE can_view<>1 OR can_record<>0 OR can_edit<>0 OR can_approve<>0;
INSERT INTO access_subject_versions(subject_type,subject_id,revision)
 SELECT 'user','usr-arefnia',1 WHERE changes()>0
 ON CONFLICT(subject_type,subject_id) DO UPDATE SET revision=revision+1;

-- Refuse an unrelated preexisting sidecar instead of marking it as installed.
SELECT CASE WHEN
 (SELECT COUNT(*) FROM pragma_table_info('injection_output_receipts'))=9
 AND (SELECT COUNT(*) FROM pragma_table_info('injection_output_receipts') WHERE name IN ('workflow_record_id','warehouse_id','catalog_item_id','inventory_item_id','created_by_user_id','created_by_name','created_at') AND type='TEXT' AND "notnull"=1)=7
 AND EXISTS(SELECT 1 FROM pragma_table_info('injection_output_receipts') WHERE name='workflow_record_id' AND pk=1)
 AND EXISTS(SELECT 1 FROM pragma_table_info('injection_output_receipts') WHERE name='quantity' AND type='INTEGER' AND "notnull"=1)
 AND EXISTS(SELECT 1 FROM pragma_foreign_key_list('injection_output_receipts') WHERE "from"='workflow_record_id' AND "table"='workflow_records' AND "to"='id')
 AND EXISTS(SELECT 1 FROM pragma_foreign_key_list('injection_output_receipts') WHERE "from"='inventory_item_id' AND "table"='inventory_items' AND "to"='id')
 AND EXISTS(SELECT 1 FROM pragma_foreign_key_list('injection_output_receipts') WHERE "from"='catalog_item_id' AND "table"='inventory_catalog' AND "to"='id')
 AND EXISTS(SELECT 1 FROM pragma_foreign_key_list('injection_output_receipts') WHERE "from"='warehouse_id' AND "table"='warehouses' AND "to"='id')
 AND EXISTS(SELECT 1 FROM pragma_foreign_key_list('injection_output_receipts') WHERE "from"='created_movement_id' AND "table"='inventory_movements' AND "to"='id')
 AND EXISTS(SELECT 1 FROM pragma_index_list('injection_output_receipts') i WHERE i."unique"=1 AND (SELECT group_concat(name) FROM pragma_index_info(i.name))='inventory_item_id')
 AND EXISTS(SELECT 1 FROM pragma_index_list('injection_output_receipts') i WHERE i."unique"=1 AND (SELECT group_concat(name) FROM pragma_index_info(i.name))='created_movement_id')
 AND (SELECT COUNT(*) FROM pragma_table_info('injection_output_handoffs'))=10
 AND EXISTS(SELECT 1 FROM pragma_table_info('injection_output_handoffs') WHERE name='workflow_record_id' AND pk=1 AND "notnull"=1)
 AND (SELECT COUNT(*) FROM pragma_table_info('injection_output_handoffs') WHERE name IN ('received_quantity','scrap_quantity') AND type='INTEGER' AND "notnull"=1)=2
 AND EXISTS(SELECT 1 FROM pragma_foreign_key_list('injection_output_handoffs') WHERE "from"='workflow_record_id' AND "table"='injection_output_receipts' AND "to"='workflow_record_id')
 AND EXISTS(SELECT 1 FROM pragma_foreign_key_list('injection_output_handoffs') WHERE "from"='release_id' AND "table"='quality_releases' AND "to"='id')
 AND EXISTS(SELECT 1 FROM pragma_foreign_key_list('injection_output_handoffs') WHERE "from"='transfer_id' AND "table"='warehouse_transfers' AND "to"='id')
 AND EXISTS(SELECT 1 FROM pragma_foreign_key_list('injection_output_handoffs') WHERE "from"='source_movement_id' AND "table"='inventory_movements' AND "to"='id')
 AND EXISTS(SELECT 1 FROM pragma_foreign_key_list('injection_output_handoffs') WHERE "from"='scrap_movement_id' AND "table"='inventory_movements' AND "to"='id')
 AND EXISTS(SELECT 1 FROM pragma_index_list('injection_output_handoffs') i WHERE i."unique"=1 AND (SELECT group_concat(name) FROM pragma_index_info(i.name))='release_id')
 AND EXISTS(SELECT 1 FROM pragma_index_list('injection_output_handoffs') i WHERE i."unique"=1 AND (SELECT group_concat(name) FROM pragma_index_info(i.name))='transfer_id')
 AND EXISTS(SELECT 1 FROM pragma_index_list('injection_output_handoffs') i WHERE i."unique"=1 AND (SELECT group_concat(name) FROM pragma_index_info(i.name))='source_movement_id')
 AND EXISTS(SELECT 1 FROM pragma_index_list('injection_output_handoffs') i WHERE i."unique"=1 AND (SELECT group_concat(name) FROM pragma_index_info(i.name))='scrap_movement_id')
 AND EXISTS(SELECT 1 FROM sqlite_schema WHERE name='injection_output_receipts' AND replace(replace(replace(lower(sql),' ',''),char(10),''),'"','') LIKE '%check(quantity>=0andquantity<=9007199254740991)%')
 AND EXISTS(SELECT 1 FROM sqlite_schema WHERE name='injection_output_handoffs' AND replace(replace(replace(lower(sql),' ',''),char(10),''),'"','') LIKE '%check(received_quantity+scrap_quantity>0)%')
 AND EXISTS(SELECT 1 FROM sqlite_schema WHERE name='injection_output_receipts' AND replace(replace(replace(lower(sql),' ',''),char(10),''),'"','') LIKE '%check(typeof(quantity)=''integer'')%')
 AND EXISTS(SELECT 1 FROM sqlite_schema WHERE name='injection_output_handoffs' AND replace(replace(replace(lower(sql),' ',''),char(10),''),'"','') LIKE '%check(typeof(received_quantity)=''integer''andtypeof(scrap_quantity)=''integer'')%')
 AND (SELECT COUNT(*) FROM sqlite_schema WHERE type='trigger' AND name IN ('injection_output_receipt_identity','injection_output_receipt_no_delete','injection_output_handoff_no_update','injection_output_handoff_no_delete'))=4
 THEN 1 ELSE json('INJECTION_OUTPUT_SCHEMA_MISMATCH') END;
SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM warehouses WHERE code='WH-INJECTION') OR EXISTS(
 SELECT 1 FROM warehouses i JOIN warehouses c ON c.code='WH-CLEAN' JOIN factory_users u ON u.id=c.keeper_user_id
 WHERE i.code='WH-INJECTION' AND i.is_active=1 AND c.is_active=1 AND i.keeper_user_id=c.keeper_user_id
 AND u.id='usr-vahedi' AND u.is_active=1
) THEN 1 ELSE json('INJECTION_OUTPUT_CUSTODY_MISMATCH') END;
