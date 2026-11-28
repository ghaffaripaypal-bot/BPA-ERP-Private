CREATE TABLE IF NOT EXISTS erp_assistant_images (
  owner_user_id TEXT NOT NULL REFERENCES factory_users(id) ON DELETE CASCADE,
  image_id TEXT NOT NULL,
  content_type TEXT NOT NULL CHECK (content_type IN ('image/png','image/jpeg','image/webp')),
  byte_count INTEGER NOT NULL CHECK (byte_count BETWEEN 1 AND 4194304),
  digest TEXT NOT NULL CHECK (length(digest)=64),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','ready')),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  PRIMARY KEY (owner_user_id, image_id)
);
CREATE INDEX IF NOT EXISTS erp_assistant_images_daily ON erp_assistant_images(owner_user_id,created_at);
CREATE TABLE IF NOT EXISTS erp_assistant_turns (
  turn_no INTEGER PRIMARY KEY,
  owner_user_id TEXT NOT NULL REFERENCES factory_users(id) ON DELETE CASCADE,
  conversation_id TEXT NOT NULL DEFAULT 'default',
  request_id TEXT NOT NULL,
  mode TEXT NOT NULL DEFAULT 'erp' CHECK (mode IN ('erp','chat')),
  access_fingerprint TEXT,
  required_task_ids TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(required_task_ids) AND json_type(required_task_ids)='array' AND json_array_length(required_task_ids)<=12),
  question TEXT NOT NULL CHECK (length(question) BETWEEN 1 AND 1200),
  image_id TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','complete','failed')),
  lease_until INTEGER NOT NULL CHECK (lease_until>=0),
  answer TEXT CHECK (length(answer) BETWEEN 1 AND 16000),
  sources TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(sources) AND json_type(sources)='array' AND length(sources)<=8192),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE (owner_user_id,request_id),
  FOREIGN KEY (owner_user_id,image_id) REFERENCES erp_assistant_images(owner_user_id,image_id),
  CHECK ((mode='chat' AND access_fingerprint IS NULL AND required_task_ids='[]') OR (mode='erp' AND access_fingerprint IS NOT NULL
    AND length(access_fingerprint)=64 AND access_fingerprint NOT GLOB '*[^0-9a-f]*')),
  CHECK ((status='complete' AND answer IS NOT NULL) OR (status<>'complete' AND answer IS NULL))
);
CREATE INDEX IF NOT EXISTS erp_assistant_turns_conversation ON erp_assistant_turns(owner_user_id,conversation_id,turn_no);
CREATE INDEX IF NOT EXISTS erp_assistant_turns_daily ON erp_assistant_turns(owner_user_id,created_at);
CREATE INDEX IF NOT EXISTS erp_assistant_turns_pending ON erp_assistant_turns(owner_user_id,conversation_id,lease_until) WHERE status='pending';
