CREATE TABLE IF NOT EXISTS daily_report_approvals (report_id TEXT PRIMARY KEY NOT NULL,approved_by TEXT NOT NULL,approved_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS daily_report_review_receipts (request_id TEXT PRIMARY KEY NOT NULL,report_id TEXT NOT NULL,request_hash TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS daily_report_messages (id TEXT PRIMARY KEY NOT NULL,report_id TEXT NOT NULL,sender_user_id TEXT NOT NULL,sender_name TEXT NOT NULL,body TEXT NOT NULL CHECK(length(body) BETWEEN 1 AND 5000),request_hash TEXT NOT NULL,created_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS idx_daily_report_messages_page ON daily_report_messages(report_id,created_at,id);
