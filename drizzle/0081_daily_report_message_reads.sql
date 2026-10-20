CREATE TABLE IF NOT EXISTS daily_report_message_reads (user_id TEXT NOT NULL,message_id TEXT NOT NULL,read_at TEXT NOT NULL,PRIMARY KEY(user_id,message_id));
