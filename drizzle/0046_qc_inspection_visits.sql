CREATE TABLE IF NOT EXISTS qc_inspection_visits (
  inspection_id TEXT NOT NULL REFERENCES qc_inspections(id),
  row_no INTEGER NOT NULL CHECK(row_no >= 0),
  inspection_date TEXT NOT NULL,
  inspection_time TEXT NOT NULL,
  sample_size INTEGER NOT NULL CHECK(sample_size > 0),
  PRIMARY KEY (inspection_id, row_no)
);

-- Exact observed account plus verified Personnel Master identity; preserve any
-- name that a manager has already corrected and all historic actor snapshots.
UPDATE factory_users SET display_name = 'فاطمه رستمی'
WHERE username = 'rostami' AND display_name = 'rostami'
AND EXISTS (SELECT 1 FROM personnel WHERE full_name = 'فاطمه رستمی' AND is_active = 1);
