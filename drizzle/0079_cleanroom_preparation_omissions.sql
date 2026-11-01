CREATE TABLE IF NOT EXISTS cleanroom_material_request_omissions (
  line_id TEXT PRIMARY KEY NOT NULL,
  request_id TEXT NOT NULL,
  created_by_user_id TEXT NOT NULL,
  created_by_name TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
