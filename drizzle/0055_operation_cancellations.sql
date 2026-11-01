-- A durable fence for a request whose HTTP response was lost. No document is deleted.
CREATE TABLE IF NOT EXISTS operation_cancellations (
  user_id TEXT NOT NULL,
  scope TEXT NOT NULL,
  request_key TEXT NOT NULL,
  payload_hash TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY(user_id, scope, request_key)
);
CREATE TRIGGER IF NOT EXISTS operation_request_cancellation_guard
BEFORE INSERT ON operation_requests
WHEN EXISTS (SELECT 1 FROM operation_cancellations c
  WHERE c.user_id=NEW.user_id AND c.scope=NEW.scope AND c.request_key=NEW.request_key)
BEGIN SELECT RAISE(ABORT, 'OPERATION_CANCELLED'); END;
CREATE TRIGGER IF NOT EXISTS operation_cancellation_commit_guard
BEFORE INSERT ON operation_cancellations
WHEN EXISTS (SELECT 1 FROM operation_requests r
  WHERE r.user_id=NEW.user_id AND r.scope=NEW.scope AND r.request_key=NEW.request_key)
BEGIN SELECT RAISE(ABORT, 'OPERATION_ALREADY_COMMITTED'); END;
