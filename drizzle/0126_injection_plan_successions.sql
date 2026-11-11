CREATE TABLE IF NOT EXISTS injection_plan_successions (
 old_program_id TEXT PRIMARY KEY REFERENCES injection_weekly_plans(id),
 new_program_id TEXT NOT NULL UNIQUE REFERENCES injection_weekly_plans(id),
 created_by_user_id TEXT NOT NULL,
 created_by_name TEXT NOT NULL,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CHECK(old_program_id <> new_program_id)
);
CREATE TRIGGER IF NOT EXISTS injection_plan_successions_immutable BEFORE UPDATE ON injection_plan_successions BEGIN SELECT RAISE(ABORT,'INJECTION_PLAN_SUCCESSION_IMMUTABLE'); END;
CREATE TRIGGER IF NOT EXISTS injection_plan_successions_no_delete BEFORE DELETE ON injection_plan_successions BEGIN SELECT RAISE(ABORT,'INJECTION_PLAN_SUCCESSION_IMMUTABLE'); END;
