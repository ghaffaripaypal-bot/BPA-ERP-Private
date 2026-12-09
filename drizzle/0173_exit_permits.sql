CREATE TABLE IF NOT EXISTS exit_permit_types (
 id TEXT PRIMARY KEY NOT NULL,
 code TEXT NOT NULL UNIQUE,
 name TEXT NOT NULL,
 requires_return INTEGER NOT NULL DEFAULT 0 CHECK(requires_return IN (0,1)),
 sort_order INTEGER NOT NULL DEFAULT 0,
 is_active INTEGER NOT NULL DEFAULT 1 CHECK(is_active IN (0,1)),
 created_by_user_id TEXT NOT NULL DEFAULT 'system',
 created_by_name TEXT NOT NULL DEFAULT 'سیستم',
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS exit_permit_removed_seeds (
 id TEXT PRIMARY KEY NOT NULL,
 removed_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS exit_permits (
 id TEXT PRIMARY KEY NOT NULL,
 permit_no TEXT NOT NULL UNIQUE,
 exit_type_id TEXT NOT NULL,
 exit_type_code TEXT NOT NULL,
 exit_type_name TEXT NOT NULL,
 requires_return INTEGER NOT NULL DEFAULT 0 CHECK(requires_return IN (0,1)),
 reason TEXT NOT NULL,
 recipient_name TEXT NOT NULL,
 destination TEXT NOT NULL DEFAULT '',
 planned_exit_date TEXT NOT NULL,
 expected_return_date TEXT NOT NULL DEFAULT '',
 notes TEXT NOT NULL DEFAULT '',
 status TEXT NOT NULL CHECK(status IN ('pending_warehouse','pending_security','pending_management','approved_for_exit','exited','returned','rejected')),
 revision INTEGER NOT NULL DEFAULT 0 CHECK(revision >= 0),
 requester_user_id TEXT NOT NULL,
 requester_name TEXT NOT NULL,
 warehouse_reviewer_id TEXT NOT NULL DEFAULT '',
 warehouse_reviewer_name TEXT NOT NULL DEFAULT '',
 warehouse_reviewed_at TEXT NOT NULL DEFAULT '',
 warehouse_note TEXT NOT NULL DEFAULT '',
 security_reviewer_id TEXT NOT NULL DEFAULT '',
 security_reviewer_name TEXT NOT NULL DEFAULT '',
 security_reviewed_at TEXT NOT NULL DEFAULT '',
 security_note TEXT NOT NULL DEFAULT '',
 management_reviewer_id TEXT NOT NULL DEFAULT '',
 management_reviewer_name TEXT NOT NULL DEFAULT '',
 management_reviewed_at TEXT NOT NULL DEFAULT '',
 management_note TEXT NOT NULL DEFAULT '',
 gate_actor_id TEXT NOT NULL DEFAULT '',
 gate_actor_name TEXT NOT NULL DEFAULT '',
 actual_exit_date TEXT NOT NULL DEFAULT '',
 actual_exit_at TEXT NOT NULL DEFAULT '',
 gate_note TEXT NOT NULL DEFAULT '',
 return_actor_id TEXT NOT NULL DEFAULT '',
 return_actor_name TEXT NOT NULL DEFAULT '',
 actual_return_date TEXT NOT NULL DEFAULT '',
 actual_return_at TEXT NOT NULL DEFAULT '',
 return_note TEXT NOT NULL DEFAULT '',
 rejection_stage TEXT NOT NULL DEFAULT '',
 rejection_reason TEXT NOT NULL DEFAULT '',
 rejected_by_id TEXT NOT NULL DEFAULT '',
 rejected_by_name TEXT NOT NULL DEFAULT '',
 rejected_at TEXT NOT NULL DEFAULT '',
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_exit_permits_status ON exit_permits(status,created_at,id);
CREATE INDEX IF NOT EXISTS idx_exit_permits_requester ON exit_permits(requester_user_id,created_at,id);
CREATE INDEX IF NOT EXISTS idx_exit_permits_return_tracking ON exit_permits(requires_return,status,expected_return_date);
CREATE TABLE IF NOT EXISTS exit_permit_items (
 id TEXT PRIMARY KEY NOT NULL,
 permit_id TEXT NOT NULL REFERENCES exit_permits(id) ON DELETE RESTRICT,
 line_no INTEGER NOT NULL CHECK(line_no > 0),
 warehouse_id TEXT NOT NULL REFERENCES warehouses(id) ON DELETE RESTRICT,
 warehouse_name TEXT NOT NULL,
 inventory_item_id TEXT NOT NULL REFERENCES inventory_items(id) ON DELETE RESTRICT,
 catalog_item_id TEXT NOT NULL DEFAULT '',
 item_name TEXT NOT NULL,
 unit TEXT NOT NULL,
 lot_number TEXT NOT NULL DEFAULT '',
 requested_qty REAL NOT NULL CHECK(requested_qty > 0),
 approved_qty REAL NOT NULL CHECK(approved_qty > 0),
 out_movement_id TEXT NOT NULL DEFAULT '',
 return_movement_id TEXT NOT NULL DEFAULT '',
 notes TEXT NOT NULL DEFAULT '',
 UNIQUE(permit_id,line_no)
);
CREATE INDEX IF NOT EXISTS idx_exit_permit_items_permit ON exit_permit_items(permit_id,line_no);
CREATE TABLE IF NOT EXISTS exit_permit_history (
 id TEXT PRIMARY KEY NOT NULL,
 permit_id TEXT NOT NULL REFERENCES exit_permits(id) ON DELETE RESTRICT,
 stage TEXT NOT NULL,
 action TEXT NOT NULL,
 actor_user_id TEXT NOT NULL,
 actor_name TEXT NOT NULL,
 note TEXT NOT NULL DEFAULT '',
 details_json TEXT NOT NULL DEFAULT '{}',
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_exit_permit_history_permit ON exit_permit_history(permit_id,created_at,id);
