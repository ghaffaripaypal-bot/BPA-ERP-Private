CREATE TABLE IF NOT EXISTS hr_positions (
 id TEXT PRIMARY KEY,
 title TEXT NOT NULL,
 department TEXT NOT NULL DEFAULT '',
 parent_id TEXT NOT NULL DEFAULT '',
 is_final_approver INTEGER NOT NULL DEFAULT 0,
 sort_order INTEGER NOT NULL DEFAULT 0,
 is_active INTEGER NOT NULL DEFAULT 1,
 created_by_user_id TEXT NOT NULL DEFAULT 'system-org-seed',
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 updated_by_user_id TEXT NOT NULL DEFAULT 'system-org-seed',
 updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_hr_positions_parent ON hr_positions(parent_id, is_active);

CREATE TABLE IF NOT EXISTS hr_position_assignments (
 id TEXT PRIMARY KEY,
 position_id TEXT NOT NULL,
 personnel_id TEXT NOT NULL,
 starts_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 ends_at TEXT NOT NULL DEFAULT '',
 assigned_by_user_id TEXT NOT NULL DEFAULT 'system-org-seed',
 assigned_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_hr_assignments_current ON hr_position_assignments(personnel_id, ends_at);
CREATE INDEX IF NOT EXISTS idx_hr_assignments_position ON hr_position_assignments(position_id, ends_at);
