CREATE TABLE IF NOT EXISTS goods_request_approvals (
 goods_request_id TEXT PRIMARY KEY NOT NULL REFERENCES goods_requests(id) ON DELETE RESTRICT,
 reviewer_id TEXT NOT NULL,
 status TEXT NOT NULL CHECK(status IN ('pending','approved','rejected')),
 decided_by TEXT NOT NULL DEFAULT '',
 decided_name TEXT NOT NULL DEFAULT '',
 decided_at TEXT NOT NULL DEFAULT '',
 reason TEXT NOT NULL DEFAULT '',
 CHECK((status='pending' AND decided_by='' AND decided_name='' AND decided_at='' AND reason='') OR
       (status IN ('approved','rejected') AND decided_by=reviewer_id AND decided_name<>'' AND decided_at<>'' AND (status<>'rejected' OR length(trim(reason))>0)))
);
CREATE INDEX IF NOT EXISTS idx_goods_approvals_queue ON goods_request_approvals(reviewer_id,status,goods_request_id);
CREATE TABLE IF NOT EXISTS goods_approval_sms (
 goods_request_id TEXT PRIMARY KEY NOT NULL REFERENCES goods_request_approvals(goods_request_id) ON DELETE RESTRICT,
 state TEXT NOT NULL DEFAULT 'queued' CHECK(state IN ('queued','sending','accepted','failed','unconfirmed','cancelled')),
 attempts INTEGER NOT NULL DEFAULT 0 CHECK(attempts BETWEEN 0 AND 3),
 next_attempt_at TEXT NOT NULL DEFAULT '',
 attempted_at TEXT NOT NULL DEFAULT '',
 finished_at TEXT NOT NULL DEFAULT '',
 result_code TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_goods_approval_sms_queue ON goods_approval_sms(state,goods_request_id);
