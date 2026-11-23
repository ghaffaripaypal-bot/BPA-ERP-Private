CREATE TABLE IF NOT EXISTS payroll_overtime_sources (
  entry_id TEXT PRIMARY KEY NOT NULL REFERENCES payroll_entries(id) ON DELETE CASCADE,
  monthly_base_rial REAL CHECK(monthly_base_rial >= 0),
  legacy_hold INTEGER NOT NULL DEFAULT 0 CHECK(legacy_hold IN (0,1)),
  agreed_basis INTEGER NOT NULL CHECK(agreed_basis IN (0,1)),
  source_minutes INTEGER NOT NULL CHECK(source_minutes >= 0),
  source_amount_rial REAL NOT NULL CHECK(source_amount_rial >= 0)
);
