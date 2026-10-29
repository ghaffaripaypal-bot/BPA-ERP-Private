-- FIN13: pending proposals never enter canonical attendance_records.
-- Payroll month closure policy is owner-deferred (apk.8.10); production
-- monthly_closings are intentionally not treated as payroll locks.
CREATE TABLE IF NOT EXISTS attendance_manual_requests (
 id TEXT PRIMARY KEY NOT NULL,
 kind TEXT NOT NULL CHECK(kind IN ('manual','device-correction')),
 personnel_id TEXT NOT NULL REFERENCES personnel(id),
 personnel_name TEXT NOT NULL,
 work_date TEXT NOT NULL,
 first_in TEXT NOT NULL,
 last_out TEXT NOT NULL,
 worked_minutes INTEGER NOT NULL CHECK(worked_minutes>0 AND worked_minutes<1440),
 reason TEXT NOT NULL CHECK(reason IN ('mission','forgot','device-failure')),
 notes TEXT NOT NULL DEFAULT '',
 source_id TEXT NOT NULL DEFAULT '',
 original_data TEXT NOT NULL,
 status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','rejected')),
 revision INTEGER NOT NULL DEFAULT 0,
 attendance_id TEXT NOT NULL DEFAULT '',
 created_by TEXT NOT NULL,
 created_by_name TEXT NOT NULL,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 reviewed_by TEXT NOT NULL DEFAULT '',
 reviewed_by_name TEXT NOT NULL DEFAULT '',
 reviewed_at TEXT NOT NULL DEFAULT '',
 review_note TEXT NOT NULL DEFAULT ''
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_manual_attendance_pending ON attendance_manual_requests(personnel_id,work_date) WHERE status='pending';
CREATE INDEX IF NOT EXISTS idx_manual_attendance_history ON attendance_manual_requests(personnel_id,work_date,created_at);
CREATE INDEX IF NOT EXISTS idx_manual_attendance_source ON attendance_manual_requests(attendance_id,status);
CREATE TABLE IF NOT EXISTS attendance_manual_audit (
 id TEXT PRIMARY KEY NOT NULL,
 request_id TEXT NOT NULL REFERENCES attendance_manual_requests(id),
 action TEXT NOT NULL CHECK(action IN ('requested','approved','rejected')),
 before_data TEXT NOT NULL,
 after_data TEXT NOT NULL,
 actor_id TEXT NOT NULL,
 actor_name TEXT NOT NULL,
 note TEXT NOT NULL DEFAULT '',
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TRIGGER IF NOT EXISTS manual_attendance_audit_no_update BEFORE UPDATE ON attendance_manual_audit
 BEGIN SELECT RAISE(ABORT,'manual attendance audit immutable'); END;
CREATE TRIGGER IF NOT EXISTS manual_attendance_audit_no_delete BEFORE DELETE ON attendance_manual_audit
 BEGIN SELECT RAISE(ABORT,'manual attendance audit immutable'); END;
CREATE TRIGGER IF NOT EXISTS manual_attendance_original_immutable BEFORE UPDATE OF
 id,kind,personnel_id,personnel_name,work_date,first_in,last_out,worked_minutes,reason,notes,source_id,original_data,created_by,created_by_name,created_at
 ON attendance_manual_requests BEGIN SELECT RAISE(ABORT,'manual attendance request original immutable'); END;
CREATE TRIGGER IF NOT EXISTS manual_attendance_request_no_delete BEFORE DELETE ON attendance_manual_requests
 BEGIN SELECT RAISE(ABORT,'manual attendance request immutable'); END;
