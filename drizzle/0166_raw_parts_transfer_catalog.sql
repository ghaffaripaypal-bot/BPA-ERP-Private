ALTER TABLE warehouse_transfers ADD COLUMN raw_parts_catalog_id TEXT REFERENCES inventory_catalog(id) ON DELETE RESTRICT;
