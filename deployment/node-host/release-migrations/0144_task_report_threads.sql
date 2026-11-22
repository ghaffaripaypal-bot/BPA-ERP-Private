CREATE TABLE IF NOT EXISTS task_report_attachments (
 id TEXT PRIMARY KEY NOT NULL,
 report_id TEXT NOT NULL,
 task_id TEXT NOT NULL,
 name TEXT NOT NULL,
 type TEXT NOT NULL DEFAULT '',
 data TEXT NOT NULL,
 size INTEGER NOT NULL DEFAULT 0,
 created_by_user_id TEXT NOT NULL,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_task_report_attachments_report ON task_report_attachments(report_id);
CREATE INDEX IF NOT EXISTS idx_task_report_attachments_data ON task_report_attachments(data);
CREATE TABLE IF NOT EXISTS task_report_edits (
 id TEXT PRIMARY KEY NOT NULL,
 report_id TEXT NOT NULL,
 task_id TEXT NOT NULL,
 previous_body TEXT NOT NULL,
 editor_user_id TEXT NOT NULL,
 editor_name TEXT NOT NULL,
 edited_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_task_report_edits_report ON task_report_edits(report_id, edited_at);
CREATE TABLE IF NOT EXISTS task_report_replies (
 report_id TEXT PRIMARY KEY NOT NULL,
 parent_report_id TEXT NOT NULL,
 task_id TEXT NOT NULL,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_task_report_replies_parent ON task_report_replies(parent_report_id, created_at);
