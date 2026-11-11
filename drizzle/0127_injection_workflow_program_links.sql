CREATE TABLE IF NOT EXISTS injection_workflow_program_links (
 workflow_record_id TEXT PRIMARY KEY REFERENCES workflow_records(id),
 program_row_id TEXT NOT NULL REFERENCES injection_weekly_plans(id),
 created_by_user_id TEXT NOT NULL,
 created_by_name TEXT NOT NULL,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS injection_workflow_program_by_program ON injection_workflow_program_links(program_row_id,workflow_record_id);
CREATE TRIGGER IF NOT EXISTS injection_workflow_program_immutable BEFORE UPDATE ON injection_workflow_program_links BEGIN SELECT RAISE(ABORT,'INJECTION_WORKFLOW_PROGRAM_IMMUTABLE'); END;
CREATE TRIGGER IF NOT EXISTS injection_workflow_program_no_delete BEFORE DELETE ON injection_workflow_program_links BEGIN SELECT RAISE(ABORT,'INJECTION_WORKFLOW_PROGRAM_IMMUTABLE'); END;
