-- Durable deduplication. No factory rows, identities or quantities are rewritten.
-- Claims are inserted in the same D1 batch as the complete document transaction.
CREATE TABLE IF NOT EXISTS operation_requests (
  user_id TEXT NOT NULL,
  scope TEXT NOT NULL,
  request_key TEXT NOT NULL,
  payload_hash TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY(user_id, scope, request_key)
);
