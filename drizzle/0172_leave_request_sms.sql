CREATE TABLE IF NOT EXISTS leave_request_sms (
 leave_id TEXT PRIMARY KEY NOT NULL REFERENCES personnel_leaves(id) ON DELETE CASCADE,
 state TEXT NOT NULL DEFAULT 'queued' CHECK(state IN ('queued','sending','accepted','failed','unconfirmed')),
 attempts INTEGER NOT NULL DEFAULT 0 CHECK(attempts BETWEEN 0 AND 3),
 next_attempt_at TEXT NOT NULL DEFAULT '',
 attempted_at TEXT NOT NULL DEFAULT '',
 finished_at TEXT NOT NULL DEFAULT '',
 result_code TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_leave_request_sms_due ON leave_request_sms(state,next_attempt_at);
