ALTER TABLE personnel_leaves ADD COLUMN leave_category TEXT NOT NULL DEFAULT 'annual';
CREATE TABLE IF NOT EXISTS personnel_leave_openings (
 personnel_id TEXT PRIMARY KEY NOT NULL REFERENCES personnel(id),
 as_of_date TEXT NOT NULL,
 used_days REAL NOT NULL DEFAULT 0 CHECK(used_days>=0),
 used_minutes INTEGER NOT NULL DEFAULT 0 CHECK(used_minutes>=0),
 notes TEXT NOT NULL DEFAULT '',
 updated_by TEXT NOT NULL,
 updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
