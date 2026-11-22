CREATE TABLE IF NOT EXISTS daily_work_reports (
    id TEXT PRIMARY KEY NOT NULL, user_id TEXT NOT NULL, report_date TEXT NOT NULL,
    author_name TEXT NOT NULL, author_role TEXT NOT NULL, recipient_user_id TEXT NOT NULL,
    title TEXT NOT NULL DEFAULT '', body TEXT NOT NULL DEFAULT '', attachments TEXT NOT NULL DEFAULT '[]',
    status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','submitted')), submitted_at TEXT NOT NULL DEFAULT '',
    seen_at TEXT NOT NULL DEFAULT '', revision INTEGER NOT NULL DEFAULT 1,
    last_request_id TEXT NOT NULL, request_hash TEXT NOT NULL,
    created_at TEXT NOT NULL, updated_at TEXT NOT NULL, UNIQUE(user_id, report_date)
  );
CREATE INDEX IF NOT EXISTS idx_daily_reports_recipient_date ON daily_work_reports(recipient_user_id,report_date,status);
CREATE TABLE IF NOT EXISTS daily_report_workdays (
    user_id TEXT NOT NULL, report_date TEXT NOT NULL, is_required INTEGER NOT NULL CHECK(is_required IN (0,1)),
    deadline_at TEXT NOT NULL, configured_by TEXT NOT NULL, configured_at TEXT NOT NULL,
    PRIMARY KEY(user_id,report_date)
  );
CREATE INDEX IF NOT EXISTS idx_daily_workdays_deadline ON daily_report_workdays(is_required,deadline_at);
CREATE TABLE IF NOT EXISTS daily_report_breaches (
    id TEXT PRIMARY KEY NOT NULL,user_id TEXT NOT NULL,report_date TEXT NOT NULL,deadline_at TEXT NOT NULL,
    detected_at TEXT NOT NULL,status TEXT NOT NULL DEFAULT 'pending_rule',UNIQUE(user_id,report_date)
  );
CREATE TABLE IF NOT EXISTS daily_report_reviews (
 report_id TEXT PRIMARY KEY NOT NULL, score INTEGER NOT NULL CHECK(score BETWEEN 0 AND 100),
 revision INTEGER NOT NULL DEFAULT 1, reviewed_by_user_id TEXT NOT NULL, reviewed_by_name TEXT NOT NULL,
 reviewed_at TEXT NOT NULL, last_request_id TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS daily_report_review_bands (
 report_id TEXT PRIMARY KEY NOT NULL REFERENCES daily_report_reviews(report_id), band INTEGER NOT NULL CHECK(band IN (1,2,3,4,5))
);
CREATE TABLE IF NOT EXISTS daily_report_approvals (report_id TEXT PRIMARY KEY NOT NULL,approved_by TEXT NOT NULL,approved_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS daily_report_review_receipts (request_id TEXT PRIMARY KEY NOT NULL,report_id TEXT NOT NULL,request_hash TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS daily_report_messages (id TEXT PRIMARY KEY NOT NULL,report_id TEXT NOT NULL,sender_user_id TEXT NOT NULL,sender_name TEXT NOT NULL,body TEXT NOT NULL CHECK(length(body) BETWEEN 1 AND 5000),request_hash TEXT NOT NULL,created_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS idx_daily_report_messages_page ON daily_report_messages(report_id,created_at,id);
CREATE TABLE IF NOT EXISTS daily_report_message_reads (user_id TEXT NOT NULL,message_id TEXT NOT NULL,read_at TEXT NOT NULL,PRIMARY KEY(user_id,message_id));
CREATE TABLE IF NOT EXISTS user_notifications(id TEXT PRIMARY KEY NOT NULL,dedupe_key TEXT NOT NULL UNIQUE,user_id TEXT NOT NULL,title TEXT NOT NULL,detail TEXT NOT NULL DEFAULT '',target_view TEXT NOT NULL DEFAULT 'dashboard',is_read INTEGER NOT NULL DEFAULT 0,read_at TEXT NOT NULL DEFAULT '',created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS audit_events(id TEXT PRIMARY KEY NOT NULL,area TEXT NOT NULL,action TEXT NOT NULL,entity_type TEXT NOT NULL,entity_id TEXT NOT NULL DEFAULT '',summary TEXT NOT NULL,before_data TEXT NOT NULL DEFAULT '{}',after_data TEXT NOT NULL DEFAULT '{}',created_by_user_id TEXT NOT NULL,created_by_name TEXT NOT NULL,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS daily_report_penalty_links(user_id TEXT PRIMARY KEY,personnel_id TEXT NOT NULL UNIQUE,source TEXT NOT NULL,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS daily_report_penalties(id TEXT PRIMARY KEY,user_id TEXT NOT NULL,personnel_id TEXT NOT NULL DEFAULT '',report_date TEXT NOT NULL,period_label TEXT NOT NULL,ordinal INTEGER NOT NULL,amount_rial INTEGER NOT NULL,status TEXT NOT NULL,created_at TEXT NOT NULL,UNIQUE(user_id,report_date),UNIQUE(user_id,period_label,ordinal));
CREATE TABLE IF NOT EXISTS maintenance_backup_history (
      id TEXT PRIMARY KEY NOT NULL, action TEXT NOT NULL, file_name TEXT NOT NULL DEFAULT '',
      schema_version INTEGER NOT NULL DEFAULT 0, table_count INTEGER NOT NULL DEFAULT 0,
      record_count INTEGER NOT NULL DEFAULT 0, detail TEXT NOT NULL DEFAULT '',
      created_by_user_id TEXT NOT NULL, created_by_name TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
CREATE INDEX IF NOT EXISTS idx_maintenance_backup_history_created ON maintenance_backup_history(created_at);
