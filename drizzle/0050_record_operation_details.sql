CREATE TABLE IF NOT EXISTS record_operation_details (
  record_id TEXT PRIMARY KEY NOT NULL,
  record_type TEXT NOT NULL CHECK(record_type IN ('module','production')),
  details_json TEXT NOT NULL DEFAULT '{}'
);
