CREATE TABLE IF NOT EXISTS hr_register_grants (
 personnel_id TEXT NOT NULL REFERENCES personnel(id),
 registrar_user_id TEXT NOT NULL REFERENCES factory_users(id),
 can_register_leave INTEGER NOT NULL DEFAULT 0,
 can_register_overtime INTEGER NOT NULL DEFAULT 0,
 updated_by_user_id TEXT NOT NULL,
 updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 PRIMARY KEY (personnel_id, registrar_user_id)
);
CREATE INDEX IF NOT EXISTS idx_hr_register_grants_registrar ON hr_register_grants(registrar_user_id, personnel_id);

CREATE TABLE IF NOT EXISTS personnel_work_approvals (
 work_id TEXT PRIMARY KEY REFERENCES personnel_work_records(id),
 status TEXT NOT NULL DEFAULT 'pending_supervisor',
 supervisor_user_id TEXT NOT NULL DEFAULT '',
 supervisor_approved_at TEXT NOT NULL DEFAULT '',
 final_user_id TEXT NOT NULL DEFAULT '',
 final_reviewed_at TEXT NOT NULL DEFAULT '',
 rejection_reason TEXT NOT NULL DEFAULT ''
);
