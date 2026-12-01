CREATE TABLE IF NOT EXISTS goods_requests (
 id TEXT PRIMARY KEY NOT NULL,
 requester_id TEXT NOT NULL,
 requester_name TEXT NOT NULL,
 catalog_item_id TEXT NOT NULL DEFAULT '',
 item_name TEXT NOT NULL,
 unit TEXT NOT NULL,
 quantity REAL NOT NULL CHECK(quantity > 0),
 delivered REAL NOT NULL DEFAULT 0 CHECK(delivered >= 0 AND delivered <= quantity),
 notes TEXT NOT NULL DEFAULT '',
 revision INTEGER NOT NULL DEFAULT 0,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_goods_request_owner ON goods_requests(requester_id,created_at,id);
CREATE TABLE IF NOT EXISTS goods_request_deliveries (
 movement_id TEXT PRIMARY KEY NOT NULL REFERENCES inventory_movements(id) ON DELETE RESTRICT,
 goods_request_id TEXT NOT NULL REFERENCES goods_requests(id) ON DELETE RESTRICT,
 revision INTEGER NOT NULL,
 delivered_by TEXT NOT NULL,
 UNIQUE(goods_request_id,revision)
);
CREATE TABLE IF NOT EXISTS goods_request_purchases (
 purchase_id TEXT PRIMARY KEY NOT NULL REFERENCES purchase_requests(id) ON DELETE RESTRICT,
 goods_request_id TEXT NOT NULL REFERENCES goods_requests(id) ON DELETE RESTRICT,
 revision INTEGER NOT NULL,
 quantity REAL NOT NULL CHECK(quantity > 0),
 created_by TEXT NOT NULL,
 UNIQUE(goods_request_id,revision)
);
