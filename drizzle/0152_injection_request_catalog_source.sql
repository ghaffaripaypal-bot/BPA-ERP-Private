ALTER TABLE injection_material_requests ADD COLUMN requested_material_catalog_id TEXT REFERENCES inventory_catalog(id) ON DELETE RESTRICT;
