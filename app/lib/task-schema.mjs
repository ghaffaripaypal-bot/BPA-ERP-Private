// Tasks & projects (phase 1). Purely additive: new tables and indexes only.
// The same statements are shipped as drizzle/0143_tasks_projects.sql and are
// replayed idempotently by the API before first use (CREATE ... IF NOT EXISTS).
export const TASK_SCHEMA_STATEMENTS=Object.freeze([
`CREATE TABLE IF NOT EXISTS task_projects (
 id TEXT PRIMARY KEY NOT NULL,
 title TEXT NOT NULL,
 description TEXT NOT NULL DEFAULT '',
 owner_user_id TEXT NOT NULL,
 status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','archived')),
 due_date TEXT NOT NULL DEFAULT '',
 escalation_json TEXT NOT NULL DEFAULT '[]',
 created_by_user_id TEXT NOT NULL,
 created_by_name TEXT NOT NULL,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
)`,
`CREATE INDEX IF NOT EXISTS idx_task_projects_status ON task_projects(status, updated_at)`,
`CREATE TABLE IF NOT EXISTS task_project_members (
 project_id TEXT NOT NULL,
 user_id TEXT NOT NULL,
 role TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('owner','member')),
 last_seen_at TEXT NOT NULL DEFAULT '',
 added_by_user_id TEXT NOT NULL,
 added_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 PRIMARY KEY (project_id, user_id)
)`,
`CREATE INDEX IF NOT EXISTS idx_task_project_members_user ON task_project_members(user_id, project_id)`,
`CREATE TABLE IF NOT EXISTS tasks (
 id TEXT PRIMARY KEY NOT NULL,
 project_id TEXT NOT NULL DEFAULT '',
 title TEXT NOT NULL,
 description TEXT NOT NULL DEFAULT '',
 status TEXT NOT NULL DEFAULT 'todo' CHECK (status IN ('todo','doing','waiting','done')),
 priority TEXT NOT NULL DEFAULT 'normal' CHECK (priority IN ('low','normal','high','urgent')),
 assignee_user_id TEXT NOT NULL DEFAULT '',
 assignee_position_id TEXT NOT NULL DEFAULT '',
 due_date TEXT NOT NULL DEFAULT '',
 waiting_on TEXT NOT NULL DEFAULT '',
 origin TEXT NOT NULL DEFAULT 'manual',
 origin_ref TEXT NOT NULL DEFAULT '',
 sort_order INTEGER NOT NULL DEFAULT 0,
 escalation_level INTEGER NOT NULL DEFAULT 0,
 escalated_at TEXT NOT NULL DEFAULT '',
 conversation_id TEXT NOT NULL DEFAULT '',
 revision INTEGER NOT NULL DEFAULT 1,
 created_by_user_id TEXT NOT NULL,
 created_by_name TEXT NOT NULL,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 completed_at TEXT NOT NULL DEFAULT '',
 completed_by_user_id TEXT NOT NULL DEFAULT ''
)`,
`CREATE INDEX IF NOT EXISTS idx_tasks_project_status ON tasks(project_id, status, sort_order)`,
`CREATE INDEX IF NOT EXISTS idx_tasks_assignee_user ON tasks(assignee_user_id, status)`,
`CREATE INDEX IF NOT EXISTS idx_tasks_assignee_position ON tasks(assignee_position_id, status)`,
`CREATE INDEX IF NOT EXISTS idx_tasks_due ON tasks(status, due_date)`,
`CREATE UNIQUE INDEX IF NOT EXISTS idx_tasks_origin_ref ON tasks(origin, origin_ref) WHERE origin <> 'manual' AND origin_ref <> ''`,
`CREATE TABLE IF NOT EXISTS task_followers (
 task_id TEXT NOT NULL,
 user_id TEXT NOT NULL,
 reason TEXT NOT NULL DEFAULT 'manual' CHECK (reason IN ('manual','creator','supervisor','mention')),
 added_by_user_id TEXT NOT NULL,
 added_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 PRIMARY KEY (task_id, user_id)
)`,
`CREATE INDEX IF NOT EXISTS idx_task_followers_user ON task_followers(user_id, task_id)`,
`CREATE TABLE IF NOT EXISTS task_checklist_items (
 id TEXT PRIMARY KEY NOT NULL,
 task_id TEXT NOT NULL,
 title TEXT NOT NULL,
 assignee_user_id TEXT NOT NULL DEFAULT '',
 due_date TEXT NOT NULL DEFAULT '',
 is_done INTEGER NOT NULL DEFAULT 0 CHECK (is_done IN (0,1)),
 done_by_user_id TEXT NOT NULL DEFAULT '',
 done_by_name TEXT NOT NULL DEFAULT '',
 done_at TEXT NOT NULL DEFAULT '',
 sort_order INTEGER NOT NULL DEFAULT 0,
 created_by_user_id TEXT NOT NULL,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
)`,
`CREATE INDEX IF NOT EXISTS idx_task_checklist_task ON task_checklist_items(task_id, sort_order)`,
`CREATE TABLE IF NOT EXISTS task_links (
 id TEXT PRIMARY KEY NOT NULL,
 task_id TEXT NOT NULL,
 kind TEXT NOT NULL,
 ref_id TEXT NOT NULL,
 label TEXT NOT NULL DEFAULT '',
 created_by_user_id TEXT NOT NULL,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
)`,
`CREATE UNIQUE INDEX IF NOT EXISTS idx_task_links_unique ON task_links(task_id, kind, ref_id)`,
`CREATE TABLE IF NOT EXISTS task_reports (
 id TEXT PRIMARY KEY NOT NULL,
 task_id TEXT NOT NULL,
 author_user_id TEXT NOT NULL,
 author_name TEXT NOT NULL,
 body TEXT NOT NULL,
 progress_percent INTEGER NOT NULL DEFAULT -1 CHECK (progress_percent BETWEEN -1 AND 100),
 add_to_daily INTEGER NOT NULL DEFAULT 1 CHECK (add_to_daily IN (0,1)),
 report_date TEXT NOT NULL,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
)`,
`CREATE INDEX IF NOT EXISTS idx_task_reports_task ON task_reports(task_id, created_at)`,
`CREATE INDEX IF NOT EXISTS idx_task_reports_daily ON task_reports(author_user_id, report_date, add_to_daily)`,
`CREATE TABLE IF NOT EXISTS task_events (
 id TEXT PRIMARY KEY NOT NULL,
 task_id TEXT NOT NULL,
 project_id TEXT NOT NULL DEFAULT '',
 actor_user_id TEXT NOT NULL,
 actor_name TEXT NOT NULL,
 action TEXT NOT NULL,
 detail TEXT NOT NULL DEFAULT '',
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
)`,
`CREATE INDEX IF NOT EXISTS idx_task_events_task ON task_events(task_id, created_at)`,
`CREATE TABLE IF NOT EXISTS task_mentions (
 id TEXT PRIMARY KEY NOT NULL,
 user_id TEXT NOT NULL,
 actor_user_id TEXT NOT NULL,
 actor_name TEXT NOT NULL,
 source TEXT NOT NULL CHECK (source IN ('chat','task-report')),
 conversation_id TEXT NOT NULL DEFAULT '',
 message_id TEXT NOT NULL DEFAULT '',
 task_id TEXT NOT NULL DEFAULT '',
 report_id TEXT NOT NULL DEFAULT '',
 via_position_id TEXT NOT NULL DEFAULT '',
 excerpt TEXT NOT NULL DEFAULT '',
 seen_at TEXT NOT NULL DEFAULT '',
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
)`,
`CREATE INDEX IF NOT EXISTS idx_task_mentions_user ON task_mentions(user_id, seen_at, created_at)`,
`CREATE UNIQUE INDEX IF NOT EXISTS idx_task_mentions_unique ON task_mentions(user_id, source, message_id, report_id)`,
`CREATE TABLE IF NOT EXISTS task_reminders (
 id TEXT PRIMARY KEY NOT NULL,
 dedupe_key TEXT NOT NULL UNIQUE,
 user_id TEXT NOT NULL,
 task_id TEXT NOT NULL,
 kind TEXT NOT NULL CHECK (kind IN ('due','overdue','escalation')),
 level INTEGER NOT NULL DEFAULT 0,
 detail TEXT NOT NULL DEFAULT '',
 status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','done','snoozed')),
 snooze_until TEXT NOT NULL DEFAULT '',
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 acted_at TEXT NOT NULL DEFAULT ''
)`,
`CREATE INDEX IF NOT EXISTS idx_task_reminders_user ON task_reminders(user_id, status, created_at)`,
]);
export const taskMigrationSql=()=>TASK_SCHEMA_STATEMENTS.join(';\n')+';\n';

// Task report log, phase 2 (drizzle/0144_task_report_threads.sql): attachments, author edits with history,
// and one-level replies. New tables only, so the 0143 tables stay untouched.
export const TASK_REPORT_SCHEMA_STATEMENTS=Object.freeze([
`CREATE TABLE IF NOT EXISTS task_report_attachments (
 id TEXT PRIMARY KEY NOT NULL,
 report_id TEXT NOT NULL,
 task_id TEXT NOT NULL,
 name TEXT NOT NULL,
 type TEXT NOT NULL DEFAULT '',
 data TEXT NOT NULL,
 size INTEGER NOT NULL DEFAULT 0,
 created_by_user_id TEXT NOT NULL,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
)`,
`CREATE INDEX IF NOT EXISTS idx_task_report_attachments_report ON task_report_attachments(report_id)`,
`CREATE INDEX IF NOT EXISTS idx_task_report_attachments_data ON task_report_attachments(data)`,
`CREATE TABLE IF NOT EXISTS task_report_edits (
 id TEXT PRIMARY KEY NOT NULL,
 report_id TEXT NOT NULL,
 task_id TEXT NOT NULL,
 previous_body TEXT NOT NULL,
 editor_user_id TEXT NOT NULL,
 editor_name TEXT NOT NULL,
 edited_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
)`,
`CREATE INDEX IF NOT EXISTS idx_task_report_edits_report ON task_report_edits(report_id, edited_at)`,
`CREATE TABLE IF NOT EXISTS task_report_replies (
 report_id TEXT PRIMARY KEY NOT NULL,
 parent_report_id TEXT NOT NULL,
 task_id TEXT NOT NULL,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
)`,
`CREATE INDEX IF NOT EXISTS idx_task_report_replies_parent ON task_report_replies(parent_report_id, created_at)`,
]);
export const taskReportMigrationSql=()=>TASK_REPORT_SCHEMA_STATEMENTS.join(';\n')+';\n';
