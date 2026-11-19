CREATE TABLE IF NOT EXISTS personnel_leave_supervisors (
 personnel_id TEXT PRIMARY KEY REFERENCES personnel(id),
 supervisor_user_id TEXT NOT NULL REFERENCES factory_users(id),
 updated_by_user_id TEXT NOT NULL,
 updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_leave_supervisors_account ON personnel_leave_supervisors(supervisor_user_id, personnel_id);

CREATE TABLE IF NOT EXISTS personnel_leave_approvals (
 leave_id TEXT PRIMARY KEY REFERENCES personnel_leaves(id),
 supervisor_user_id TEXT NOT NULL DEFAULT '',
 supervisor_approved_at TEXT NOT NULL DEFAULT '',
 final_user_id TEXT NOT NULL DEFAULT '',
 final_reviewed_at TEXT NOT NULL DEFAULT '',
 rejection_reason TEXT NOT NULL DEFAULT ''
);
