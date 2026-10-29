CREATE TABLE IF NOT EXISTS daily_report_reviews (
 report_id TEXT PRIMARY KEY NOT NULL, score INTEGER NOT NULL CHECK(score BETWEEN 0 AND 100),
 revision INTEGER NOT NULL DEFAULT 1, reviewed_by_user_id TEXT NOT NULL, reviewed_by_name TEXT NOT NULL,
 reviewed_at TEXT NOT NULL, last_request_id TEXT NOT NULL
);
