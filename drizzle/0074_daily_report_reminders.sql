CREATE TABLE IF NOT EXISTS daily_report_reminders(
 id TEXT PRIMARY KEY,user_id TEXT NOT NULL,report_date TEXT NOT NULL,kind TEXT NOT NULL,status TEXT NOT NULL,
 attempted_at TEXT NOT NULL,finished_at TEXT NOT NULL DEFAULT '',provider TEXT NOT NULL DEFAULT '',reason TEXT NOT NULL DEFAULT '',
 UNIQUE(user_id,report_date,kind));
