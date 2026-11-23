CREATE TABLE IF NOT EXISTS injection_receipt_variances (
  release_id TEXT PRIMARY KEY NOT NULL REFERENCES injection_output_handoffs(release_id),
  expected_quantity INTEGER NOT NULL CHECK(typeof(expected_quantity)='integer' AND expected_quantity>=0),
  counted_quantity INTEGER NOT NULL CHECK(typeof(counted_quantity)='integer' AND counted_quantity>=0),
  reason TEXT NOT NULL CHECK(length(trim(reason)) BETWEEN 1 AND 1000),
  status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','closed')),
  actor_id TEXT NOT NULL,
  actor_name TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  closed_by TEXT,
  closed_by_name TEXT,
  closed_at TEXT,
  resolution TEXT,
  CHECK(counted_quantity<>expected_quantity),
  CHECK((status='open' AND closed_by IS NULL AND closed_by_name IS NULL AND closed_at IS NULL AND resolution IS NULL)
     OR (status='closed' AND closed_by IS NOT NULL AND length(closed_by)>0 AND closed_by_name IS NOT NULL AND closed_at IS NOT NULL
         AND resolution IS NOT NULL AND length(trim(resolution)) BETWEEN 1 AND 1000))
);
