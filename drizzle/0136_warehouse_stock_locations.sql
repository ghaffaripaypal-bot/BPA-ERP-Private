CREATE TABLE IF NOT EXISTS warehouse_stock_locations (
  warehouse_id TEXT NOT NULL REFERENCES warehouses(id) ON DELETE CASCADE,
  catalog_item_id TEXT NOT NULL REFERENCES inventory_catalog(id) ON DELETE CASCADE,
  location TEXT NOT NULL,
  PRIMARY KEY (warehouse_id, catalog_item_id),
  CONSTRAINT warehouse_stock_location_length CHECK(length(trim(location)) BETWEEN 1 AND 80)
);
