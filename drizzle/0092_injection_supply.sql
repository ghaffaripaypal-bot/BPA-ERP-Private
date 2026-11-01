CREATE TABLE IF NOT EXISTS injection_supply_links (
 program_row_id TEXT PRIMARY KEY REFERENCES injection_weekly_plans(id),
 order_id TEXT NOT NULL REFERENCES production_orders(id),bom_revision_id TEXT NOT NULL,
 catalog_item_id TEXT NOT NULL REFERENCES inventory_catalog(id),source_shortage REAL NOT NULL CHECK(source_shortage>0),
 source_lines TEXT NOT NULL,source_snapshot TEXT NOT NULL,created_by_user_id TEXT NOT NULL,created_by_name TEXT NOT NULL,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS injection_supply_links_source ON injection_supply_links(order_id,catalog_item_id);
CREATE TRIGGER IF NOT EXISTS injection_supply_link_immutable BEFORE UPDATE ON injection_supply_links BEGIN SELECT RAISE(ABORT,'INJECTION_SUPPLY_IMMUTABLE'); END;
CREATE TRIGGER IF NOT EXISTS injection_supply_link_no_delete BEFORE DELETE ON injection_supply_links BEGIN SELECT RAISE(ABORT,'INJECTION_SUPPLY_IMMUTABLE'); END;
CREATE TABLE IF NOT EXISTS injection_material_program_links (
 request_id TEXT PRIMARY KEY REFERENCES injection_material_requests(id),program_row_id TEXT NOT NULL REFERENCES injection_weekly_plans(id),
 created_by_user_id TEXT NOT NULL,created_by_name TEXT NOT NULL,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TRIGGER IF NOT EXISTS injection_material_program_immutable BEFORE UPDATE ON injection_material_program_links BEGIN SELECT RAISE(ABORT,'INJECTION_SUPPLY_IMMUTABLE'); END;
CREATE TRIGGER IF NOT EXISTS injection_material_program_no_delete BEFORE DELETE ON injection_material_program_links BEGIN SELECT RAISE(ABORT,'INJECTION_SUPPLY_IMMUTABLE'); END;
CREATE TRIGGER IF NOT EXISTS production_supply_injection_insert AFTER INSERT ON injection_weekly_plans BEGIN UPDATE production_supply_revision SET revision=revision+1 WHERE id=1; END;
CREATE TRIGGER IF NOT EXISTS production_supply_injection_update AFTER UPDATE ON injection_weekly_plans BEGIN UPDATE production_supply_revision SET revision=revision+1 WHERE id=1; END;
CREATE TRIGGER IF NOT EXISTS production_supply_injection_delete AFTER DELETE ON injection_weekly_plans BEGIN UPDATE production_supply_revision SET revision=revision+1 WHERE id=1; END;
CREATE TRIGGER IF NOT EXISTS production_supply_release_insert AFTER INSERT ON quality_releases BEGIN UPDATE production_supply_revision SET revision=revision+1 WHERE id=1; END;
CREATE TRIGGER IF NOT EXISTS production_supply_release_update AFTER UPDATE ON quality_releases BEGIN UPDATE production_supply_revision SET revision=revision+1 WHERE id=1; END;
CREATE TRIGGER IF NOT EXISTS production_supply_release_delete AFTER DELETE ON quality_releases BEGIN UPDATE production_supply_revision SET revision=revision+1 WHERE id=1; END;
