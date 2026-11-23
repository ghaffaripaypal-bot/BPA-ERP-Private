CREATE TABLE IF NOT EXISTS warehouse_catalog_assignments (
  warehouse_id TEXT NOT NULL REFERENCES warehouses(id),
  catalog_item_id TEXT NOT NULL REFERENCES inventory_catalog(id),
  PRIMARY KEY (warehouse_id, catalog_item_id)
);
