CREATE TABLE IF NOT EXISTS personnel_leave_entitlements (
  personnel_id TEXT PRIMARY KEY NOT NULL REFERENCES personnel(id),
  effective_from TEXT NOT NULL,
  opening_minutes INTEGER NOT NULL,
  annual_minutes INTEGER NOT NULL CHECK(annual_minutes>=0),
  carry_minutes INTEGER NOT NULL CHECK(carry_minutes>=0),
  revision INTEGER NOT NULL CHECK(revision>0),
  updated_by_user_id TEXT NOT NULL,
  updated_by_name TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS personnel_leave_allocations (
  leave_id TEXT PRIMARY KEY NOT NULL REFERENCES personnel_leaves(id),
  personnel_id TEXT NOT NULL REFERENCES personnel(id),
  known_basis INTEGER NOT NULL CHECK(known_basis IN (0,1)),
  annual_minutes INTEGER,
  unpaid_minutes INTEGER,
  portions TEXT NOT NULL DEFAULT '[]',
  basis_revision INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_leave_allocations_person ON personnel_leave_allocations(personnel_id);
