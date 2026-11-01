CREATE TABLE IF NOT EXISTS purchase_request_sources (
 request_id TEXT PRIMARY KEY NOT NULL REFERENCES purchase_requests(id),
 source_type TEXT NOT NULL CHECK(source_type='production_shortage')
);
CREATE TABLE IF NOT EXISTS purchase_shortage_claims (
 request_id TEXT NOT NULL REFERENCES purchase_request_sources(request_id),
 line_id TEXT NOT NULL, order_id TEXT NOT NULL, catalog_item_id TEXT NOT NULL,
 unit TEXT NOT NULL, bom_revision_id TEXT NOT NULL,
 expected_shortage REAL NOT NULL CHECK(expected_shortage>0),
 read_revision INTEGER NOT NULL, active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)),
 PRIMARY KEY(request_id,line_id,order_id)
);
CREATE UNIQUE INDEX IF NOT EXISTS purchase_shortage_open_order ON purchase_shortage_claims(catalog_item_id,unit,order_id) WHERE active=1;
CREATE INDEX IF NOT EXISTS purchase_shortage_request ON purchase_shortage_claims(request_id);
CREATE TRIGGER IF NOT EXISTS purchase_supply_bom_lines_insert AFTER INSERT ON bom_lines BEGIN UPDATE production_supply_revision SET revision=revision+1 WHERE id=1; END;
CREATE TRIGGER IF NOT EXISTS purchase_supply_bom_lines_update AFTER UPDATE ON bom_lines BEGIN UPDATE production_supply_revision SET revision=revision+1 WHERE id=1; END;
CREATE TRIGGER IF NOT EXISTS purchase_supply_bom_lines_delete AFTER DELETE ON bom_lines BEGIN UPDATE production_supply_revision SET revision=revision+1 WHERE id=1; END;
CREATE TRIGGER IF NOT EXISTS purchase_supply_bom_revisions_insert AFTER INSERT ON bom_revisions BEGIN UPDATE production_supply_revision SET revision=revision+1 WHERE id=1; END;
CREATE TRIGGER IF NOT EXISTS purchase_supply_bom_revisions_update AFTER UPDATE ON bom_revisions BEGIN UPDATE production_supply_revision SET revision=revision+1 WHERE id=1; END;
CREATE TRIGGER IF NOT EXISTS purchase_supply_bom_revisions_delete AFTER DELETE ON bom_revisions BEGIN UPDATE production_supply_revision SET revision=revision+1 WHERE id=1; END;
CREATE TRIGGER IF NOT EXISTS purchase_supply_assembly_flow_versions_insert AFTER INSERT ON assembly_flow_versions BEGIN UPDATE production_supply_revision SET revision=revision+1 WHERE id=1; END;
CREATE TRIGGER IF NOT EXISTS purchase_supply_assembly_flow_versions_update AFTER UPDATE ON assembly_flow_versions BEGIN UPDATE production_supply_revision SET revision=revision+1 WHERE id=1; END;
CREATE TRIGGER IF NOT EXISTS purchase_supply_assembly_flow_versions_delete AFTER DELETE ON assembly_flow_versions BEGIN UPDATE production_supply_revision SET revision=revision+1 WHERE id=1; END;
CREATE TRIGGER IF NOT EXISTS purchase_supply_assembly_flow_entities_insert AFTER INSERT ON assembly_flow_entities BEGIN UPDATE production_supply_revision SET revision=revision+1 WHERE id=1; END;
CREATE TRIGGER IF NOT EXISTS purchase_supply_assembly_flow_entities_update AFTER UPDATE ON assembly_flow_entities BEGIN UPDATE production_supply_revision SET revision=revision+1 WHERE id=1; END;
CREATE TRIGGER IF NOT EXISTS purchase_supply_assembly_flow_entities_delete AFTER DELETE ON assembly_flow_entities BEGIN UPDATE production_supply_revision SET revision=revision+1 WHERE id=1; END;
CREATE TRIGGER IF NOT EXISTS purchase_supply_assembly_flow_inputs_insert AFTER INSERT ON assembly_flow_inputs BEGIN UPDATE production_supply_revision SET revision=revision+1 WHERE id=1; END;
CREATE TRIGGER IF NOT EXISTS purchase_supply_assembly_flow_inputs_update AFTER UPDATE ON assembly_flow_inputs BEGIN UPDATE production_supply_revision SET revision=revision+1 WHERE id=1; END;
CREATE TRIGGER IF NOT EXISTS purchase_supply_assembly_flow_inputs_delete AFTER DELETE ON assembly_flow_inputs BEGIN UPDATE production_supply_revision SET revision=revision+1 WHERE id=1; END;
CREATE TRIGGER IF NOT EXISTS purchase_supply_assembly_flow_stock_entities_insert AFTER INSERT ON assembly_flow_stock_entities BEGIN UPDATE production_supply_revision SET revision=revision+1 WHERE id=1; END;
CREATE TRIGGER IF NOT EXISTS purchase_supply_assembly_flow_stock_entities_update AFTER UPDATE ON assembly_flow_stock_entities BEGIN UPDATE production_supply_revision SET revision=revision+1 WHERE id=1; END;
CREATE TRIGGER IF NOT EXISTS purchase_supply_assembly_flow_stock_entities_delete AFTER DELETE ON assembly_flow_stock_entities BEGIN UPDATE production_supply_revision SET revision=revision+1 WHERE id=1; END;
CREATE TRIGGER IF NOT EXISTS purchase_supply_assembly_module_washes_insert AFTER INSERT ON assembly_module_washes BEGIN UPDATE production_supply_revision SET revision=revision+1 WHERE id=1; END;
CREATE TRIGGER IF NOT EXISTS purchase_supply_assembly_module_washes_update AFTER UPDATE ON assembly_module_washes BEGIN UPDATE production_supply_revision SET revision=revision+1 WHERE id=1; END;
CREATE TRIGGER IF NOT EXISTS purchase_supply_assembly_module_washes_delete AFTER DELETE ON assembly_module_washes BEGIN UPDATE production_supply_revision SET revision=revision+1 WHERE id=1; END;
CREATE TRIGGER IF NOT EXISTS purchase_supply_production_stock_allocations_insert AFTER INSERT ON production_stock_allocations BEGIN UPDATE production_supply_revision SET revision=revision+1 WHERE id=1; END;
CREATE TRIGGER IF NOT EXISTS purchase_supply_production_stock_allocations_update AFTER UPDATE ON production_stock_allocations BEGIN UPDATE production_supply_revision SET revision=revision+1 WHERE id=1; END;
CREATE TRIGGER IF NOT EXISTS purchase_supply_production_stock_allocations_delete AFTER DELETE ON production_stock_allocations BEGIN UPDATE production_supply_revision SET revision=revision+1 WHERE id=1; END;
CREATE TRIGGER IF NOT EXISTS purchase_supply_production_reservation_usage_insert AFTER INSERT ON production_reservation_usage BEGIN UPDATE production_supply_revision SET revision=revision+1 WHERE id=1; END;
CREATE TRIGGER IF NOT EXISTS purchase_supply_production_reservation_usage_update AFTER UPDATE ON production_reservation_usage BEGIN UPDATE production_supply_revision SET revision=revision+1 WHERE id=1; END;
CREATE TRIGGER IF NOT EXISTS purchase_supply_production_reservation_usage_delete AFTER DELETE ON production_reservation_usage BEGIN UPDATE production_supply_revision SET revision=revision+1 WHERE id=1; END;
CREATE TRIGGER IF NOT EXISTS purchase_supply_master_definitions_insert AFTER INSERT ON master_definitions BEGIN UPDATE production_supply_revision SET revision=revision+1 WHERE id=1; END;
CREATE TRIGGER IF NOT EXISTS purchase_supply_master_definitions_update AFTER UPDATE ON master_definitions WHEN OLD.id IS NOT NEW.id OR OLD.category IS NOT NEW.category OR OLD.code IS NOT NEW.code OR OLD.name IS NOT NEW.name OR OLD.is_active IS NOT NEW.is_active BEGIN UPDATE production_supply_revision SET revision=revision+1 WHERE id=1; END;
CREATE TRIGGER IF NOT EXISTS purchase_supply_master_definitions_delete AFTER DELETE ON master_definitions BEGIN UPDATE production_supply_revision SET revision=revision+1 WHERE id=1; END;
CREATE TRIGGER IF NOT EXISTS purchase_supply_warehouses_insert AFTER INSERT ON warehouses BEGIN UPDATE production_supply_revision SET revision=revision+1 WHERE id=1; END;
CREATE TRIGGER IF NOT EXISTS purchase_supply_warehouses_update AFTER UPDATE ON warehouses WHEN OLD.id IS NOT NEW.id OR OLD.code IS NOT NEW.code OR OLD.name IS NOT NEW.name OR OLD.is_active IS NOT NEW.is_active OR OLD.keeper_user_id IS NOT NEW.keeper_user_id BEGIN UPDATE production_supply_revision SET revision=revision+1 WHERE id=1; END;
CREATE TRIGGER IF NOT EXISTS purchase_supply_warehouses_delete AFTER DELETE ON warehouses BEGIN UPDATE production_supply_revision SET revision=revision+1 WHERE id=1; END;
CREATE TRIGGER IF NOT EXISTS purchase_supply_warehouse_user_access_insert AFTER INSERT ON warehouse_user_access BEGIN UPDATE production_supply_revision SET revision=revision+1 WHERE id=1; END;
CREATE TRIGGER IF NOT EXISTS purchase_supply_warehouse_user_access_update AFTER UPDATE ON warehouse_user_access WHEN OLD.warehouse_id IS NOT NEW.warehouse_id OR OLD.user_id IS NOT NEW.user_id OR OLD.can_view IS NOT NEW.can_view BEGIN UPDATE production_supply_revision SET revision=revision+1 WHERE id=1; END;
CREATE TRIGGER IF NOT EXISTS purchase_supply_warehouse_user_access_delete AFTER DELETE ON warehouse_user_access BEGIN UPDATE production_supply_revision SET revision=revision+1 WHERE id=1; END;
CREATE TRIGGER IF NOT EXISTS purchase_supply_module_records_insert AFTER INSERT ON module_records WHEN NEW.record_mode='operational' BEGIN UPDATE production_supply_revision SET revision=revision+1 WHERE id=1; END;
CREATE TRIGGER IF NOT EXISTS purchase_supply_module_records_update AFTER UPDATE ON module_records WHEN OLD.record_mode='operational' OR NEW.record_mode='operational' BEGIN UPDATE production_supply_revision SET revision=revision+1 WHERE id=1; END;
CREATE TRIGGER IF NOT EXISTS purchase_supply_module_records_delete AFTER DELETE ON module_records WHEN OLD.record_mode='operational' BEGIN UPDATE production_supply_revision SET revision=revision+1 WHERE id=1; END;

-- Repeated publication must reject an unrelated or partial sidecar schema atomically.
SELECT CASE WHEN
 (SELECT COUNT(*) FROM pragma_table_info('purchase_request_sources'))=2
 AND (SELECT COUNT(*) FROM pragma_table_info('purchase_request_sources') WHERE name IN ('request_id','source_type') AND type='TEXT' AND "notnull"=1)=2
 AND EXISTS(SELECT 1 FROM pragma_table_info('purchase_request_sources') WHERE name='request_id' AND pk=1)
 AND EXISTS(SELECT 1 FROM pragma_foreign_key_list('purchase_request_sources') WHERE "table"='purchase_requests' AND "from"='request_id' AND "to"='id')
 AND (SELECT COUNT(*) FROM pragma_table_info('purchase_shortage_claims'))=9
 AND (SELECT COUNT(*) FROM pragma_table_info('purchase_shortage_claims') WHERE name IN ('request_id','line_id','order_id','catalog_item_id','unit','bom_revision_id') AND type='TEXT' AND "notnull"=1)=6
 AND EXISTS(SELECT 1 FROM pragma_table_info('purchase_shortage_claims') WHERE name='expected_shortage' AND type='REAL' AND "notnull"=1)
 AND (SELECT COUNT(*) FROM pragma_table_info('purchase_shortage_claims') WHERE name IN ('read_revision','active') AND type='INTEGER' AND "notnull"=1)=2
 AND EXISTS(SELECT 1 FROM pragma_table_info('purchase_shortage_claims') WHERE name='request_id' AND pk=1)
 AND EXISTS(SELECT 1 FROM pragma_table_info('purchase_shortage_claims') WHERE name='line_id' AND pk=2)
 AND EXISTS(SELECT 1 FROM pragma_table_info('purchase_shortage_claims') WHERE name='order_id' AND pk=3)
 AND EXISTS(SELECT 1 FROM pragma_foreign_key_list('purchase_shortage_claims') WHERE "table"='purchase_request_sources' AND "from"='request_id' AND "to"='request_id')
 AND EXISTS(SELECT 1 FROM pragma_index_list('purchase_shortage_claims') i WHERE i.name='purchase_shortage_open_order' AND i."unique"=1 AND i.partial=1 AND (SELECT group_concat(name) FROM pragma_index_info(i.name))='catalog_item_id,unit,order_id')
 AND EXISTS(SELECT 1 FROM sqlite_schema WHERE type='index' AND name='purchase_shortage_open_order' AND lower(replace(replace(sql,' ',''),char(10),'')) LIKE '%whereactive=1')
 THEN 1 ELSE json('PURCHASE_SOURCE_SCHEMA_MISMATCH') END;
