-- Daily report records and explicitly configured workdays. No payroll deduction.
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
