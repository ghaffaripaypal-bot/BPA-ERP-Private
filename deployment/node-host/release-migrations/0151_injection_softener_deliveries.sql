CREATE TABLE IF NOT EXISTS injection_softener_deliveries (
  request_id TEXT PRIMARY KEY NOT NULL REFERENCES injection_material_requests(id),
  grams REAL NOT NULL CHECK (grams >= 0),
  stock_item_id TEXT REFERENCES inventory_items(id),
  item_name TEXT NOT NULL DEFAULT '',
  lot_number TEXT NOT NULL DEFAULT '',
  CHECK ((grams = 0 AND stock_item_id IS NULL) OR (grams > 0 AND stock_item_id IS NOT NULL))
);
