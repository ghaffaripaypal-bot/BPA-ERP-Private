CREATE INDEX IF NOT EXISTS idx_audit_report_created_id ON audit_events(created_at DESC,id DESC);
CREATE INDEX IF NOT EXISTS idx_audit_report_area_created_id ON audit_events(area,created_at DESC,id DESC);
CREATE INDEX IF NOT EXISTS idx_audit_report_user_created_id ON audit_events(created_by_name,created_at DESC,id DESC);
