CREATE TABLE IF NOT EXISTS erp_assistant_documents (
  owner_user_id TEXT NOT NULL REFERENCES factory_users(id) ON DELETE CASCADE,
  document_id TEXT NOT NULL,
  filename TEXT NOT NULL CHECK (length(filename) BETWEEN 1 AND 180),
  content_type TEXT NOT NULL CHECK (content_type NOT LIKE 'image/%' AND length(content_type) BETWEEN 1 AND 120),
  byte_count INTEGER NOT NULL CHECK (byte_count BETWEEN 1 AND 4194304),
  digest TEXT NOT NULL CHECK (length(digest)=64),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','ready')),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  PRIMARY KEY (owner_user_id, document_id)
);
CREATE INDEX IF NOT EXISTS erp_assistant_documents_daily ON erp_assistant_documents(owner_user_id,created_at);
CREATE TABLE IF NOT EXISTS erp_assistant_document_turns (
  owner_user_id TEXT NOT NULL,
  request_id TEXT NOT NULL,
  PRIMARY KEY (owner_user_id, request_id),
  FOREIGN KEY (owner_user_id, request_id) REFERENCES erp_assistant_turns(owner_user_id, request_id) ON DELETE CASCADE,
  FOREIGN KEY (owner_user_id, request_id) REFERENCES erp_assistant_documents(owner_user_id, document_id) ON DELETE CASCADE
);
