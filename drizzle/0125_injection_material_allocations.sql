-- New evidence only: existing delivery and production rows are not rewritten.
CREATE TABLE IF NOT EXISTS injection_material_allocations (
 id TEXT PRIMARY KEY NOT NULL,
 workflow_record_id TEXT NOT NULL REFERENCES workflow_records(id),
 request_id TEXT NOT NULL REFERENCES injection_material_requests(id),
 revision_no INTEGER NOT NULL CHECK(revision_no >= 0),
 quantity_delta_kg REAL NOT NULL CHECK(quantity_delta_kg <> 0),
 material_item_id TEXT NOT NULL,
 material_lot TEXT NOT NULL DEFAULT '',
 created_by_user_id TEXT NOT NULL,
 created_by_name TEXT NOT NULL,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 UNIQUE(workflow_record_id,request_id,revision_no)
);
CREATE INDEX IF NOT EXISTS idx_injection_material_allocations_request ON injection_material_allocations(request_id,workflow_record_id);
CREATE TRIGGER IF NOT EXISTS injection_material_allocations_immutable_update BEFORE UPDATE ON injection_material_allocations BEGIN SELECT RAISE(ABORT,'INJECTION_ALLOCATION_IMMUTABLE'); END;
CREATE TRIGGER IF NOT EXISTS injection_material_allocations_immutable_delete BEFORE DELETE ON injection_material_allocations BEGIN SELECT RAISE(ABORT,'INJECTION_ALLOCATION_IMMUTABLE'); END;
