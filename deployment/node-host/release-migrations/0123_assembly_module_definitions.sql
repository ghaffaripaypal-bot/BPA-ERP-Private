-- Empty structures only. No opening inventory, master data or historical rewrites.
CREATE TABLE IF NOT EXISTS assembly_module_revisions (
 id TEXT PRIMARY KEY NOT NULL,
 parent_revision_id TEXT NOT NULL,
 definitions_json TEXT NOT NULL CHECK(json_valid(definitions_json)),
 reason TEXT NOT NULL,
 created_by_user_id TEXT NOT NULL,
 created_by_name TEXT NOT NULL,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS assembly_module_head (
 singleton INTEGER PRIMARY KEY CHECK(singleton=1),
 revision_id TEXT NOT NULL REFERENCES assembly_module_revisions(id)
);
CREATE TRIGGER IF NOT EXISTS assembly_module_revision_immutable_update
 BEFORE UPDATE ON assembly_module_revisions BEGIN SELECT RAISE(ABORT,'ASSEMBLY_REVISION_IMMUTABLE'); END;
CREATE TRIGGER IF NOT EXISTS assembly_module_revision_immutable_delete
 BEFORE DELETE ON assembly_module_revisions BEGIN SELECT RAISE(ABORT,'ASSEMBLY_REVISION_IMMUTABLE'); END;
CREATE TABLE IF NOT EXISTS assembly_module_receipts (
 id TEXT PRIMARY KEY NOT NULL,
 record_id TEXT NOT NULL,
 revision_no INTEGER NOT NULL CHECK(revision_no>0),
 definition_revision_id TEXT NOT NULL,
 definition_json TEXT NOT NULL CHECK(json_valid(definition_json)),
 receipt_json TEXT NOT NULL CHECK(json_valid(receipt_json)),
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 UNIQUE(record_id,revision_no)
);
CREATE TRIGGER IF NOT EXISTS assembly_module_receipt_immutable_update
 BEFORE UPDATE ON assembly_module_receipts BEGIN SELECT RAISE(ABORT,'ASSEMBLY_RECEIPT_IMMUTABLE'); END;
CREATE TRIGGER IF NOT EXISTS assembly_module_receipt_immutable_delete
 BEFORE DELETE ON assembly_module_receipts BEGIN SELECT RAISE(ABORT,'ASSEMBLY_RECEIPT_IMMUTABLE'); END;
CREATE TABLE IF NOT EXISTS assembly_module_output_links (
 item_id TEXT PRIMARY KEY NOT NULL REFERENCES inventory_items(id),
 receipt_id TEXT NOT NULL REFERENCES assembly_module_receipts(id),
 family TEXT NOT NULL CHECK(family IN('stapler','trocar','clips')),
 module_id TEXT NOT NULL,
 output_name TEXT NOT NULL,
 disposition TEXT NOT NULL CHECK(disposition IN('wip','reusable','repair'))
);
CREATE TABLE IF NOT EXISTS assembly_module_trace_identities (
 id TEXT PRIMARY KEY NOT NULL, role TEXT NOT NULL CHECK(role IN('holder','anvil')),
 code TEXT NOT NULL CHECK(length(trim(code)) BETWEEN 1 AND 120),
 root_item_id TEXT NOT NULL REFERENCES inventory_items(id),
 created_record_id TEXT NOT NULL, UNIQUE(role,code)
);
CREATE TABLE IF NOT EXISTS assembly_module_trace_pairs (
 pair_code TEXT PRIMARY KEY NOT NULL,
 holder_identity_id TEXT NOT NULL REFERENCES assembly_module_trace_identities(id),
 anvil_identity_id TEXT NOT NULL REFERENCES assembly_module_trace_identities(id),
 holder_source_item_id TEXT NOT NULL REFERENCES inventory_items(id),
 anvil_source_item_id TEXT NOT NULL REFERENCES inventory_items(id),
 record_id TEXT NOT NULL, reason TEXT NOT NULL,
 replaced_pairs_json TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(replaced_pairs_json)),
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS assembly_module_trace_bindings (
 identity_id TEXT PRIMARY KEY NOT NULL REFERENCES assembly_module_trace_identities(id),
 pair_code TEXT NOT NULL REFERENCES assembly_module_trace_pairs(pair_code)
);
CREATE TABLE IF NOT EXISTS assembly_module_trace_positions (
 identity_id TEXT PRIMARY KEY NOT NULL REFERENCES assembly_module_trace_identities(id),
 item_id TEXT NOT NULL REFERENCES inventory_items(id),
 receipt_id TEXT NOT NULL DEFAULT '',
 movement_count INTEGER NOT NULL CHECK(movement_count>=0)
);
CREATE TABLE IF NOT EXISTS assembly_module_trace_uses (
 id TEXT PRIMARY KEY NOT NULL, record_id TEXT NOT NULL,
 receipt_id TEXT NOT NULL DEFAULT '', pair_code TEXT NOT NULL REFERENCES assembly_module_trace_pairs(pair_code),
 cartridge_code TEXT NOT NULL DEFAULT '', event TEXT NOT NULL CHECK(event IN('use','release','mark')),
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS assembly_module_brand_marks (
 record_id TEXT PRIMARY KEY NOT NULL, brand_text TEXT NOT NULL CHECK(length(trim(brand_text)) BETWEEN 1 AND 200),
 quantity INTEGER NOT NULL CHECK(quantity>0), created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TRIGGER IF NOT EXISTS assembly_trace_identity_immutable_update BEFORE UPDATE ON assembly_module_trace_identities BEGIN SELECT RAISE(ABORT,'ASSEMBLY_TRACE_IMMUTABLE'); END;
CREATE TRIGGER IF NOT EXISTS assembly_trace_identity_immutable_delete BEFORE DELETE ON assembly_module_trace_identities BEGIN SELECT RAISE(ABORT,'ASSEMBLY_TRACE_IMMUTABLE'); END;
CREATE TRIGGER IF NOT EXISTS assembly_trace_pair_immutable_update BEFORE UPDATE ON assembly_module_trace_pairs BEGIN SELECT RAISE(ABORT,'ASSEMBLY_TRACE_IMMUTABLE'); END;
CREATE TRIGGER IF NOT EXISTS assembly_trace_pair_immutable_delete BEFORE DELETE ON assembly_module_trace_pairs BEGIN SELECT RAISE(ABORT,'ASSEMBLY_TRACE_IMMUTABLE'); END;
CREATE TRIGGER IF NOT EXISTS assembly_trace_use_immutable_update BEFORE UPDATE ON assembly_module_trace_uses BEGIN SELECT RAISE(ABORT,'ASSEMBLY_TRACE_IMMUTABLE'); END;
CREATE TRIGGER IF NOT EXISTS assembly_trace_use_immutable_delete BEFORE DELETE ON assembly_module_trace_uses BEGIN SELECT RAISE(ABORT,'ASSEMBLY_TRACE_IMMUTABLE'); END;
CREATE TRIGGER IF NOT EXISTS assembly_brand_mark_immutable_update BEFORE UPDATE ON assembly_module_brand_marks BEGIN SELECT RAISE(ABORT,'ASSEMBLY_TRACE_IMMUTABLE'); END;
CREATE TRIGGER IF NOT EXISTS assembly_brand_mark_immutable_delete BEFORE DELETE ON assembly_module_brand_marks BEGIN SELECT RAISE(ABORT,'ASSEMBLY_TRACE_IMMUTABLE'); END;
CREATE TABLE IF NOT EXISTS assembly_module_reuse_claims (
 id TEXT PRIMARY KEY NOT NULL,
 item_id TEXT NOT NULL REFERENCES inventory_items(id),
 source_receipt_id TEXT NOT NULL REFERENCES assembly_module_receipts(id),
 record_id TEXT NOT NULL,
 execution_receipt_id TEXT NOT NULL REFERENCES assembly_module_receipts(id),
 movement_id TEXT NOT NULL UNIQUE REFERENCES inventory_movements(id),
 quantity INTEGER NOT NULL CHECK(quantity<>0),
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TRIGGER IF NOT EXISTS assembly_module_reuse_claim_immutable_update BEFORE UPDATE ON assembly_module_reuse_claims BEGIN SELECT RAISE(ABORT,'ASSEMBLY_CUSTODY_IMMUTABLE'); END;
CREATE TRIGGER IF NOT EXISTS assembly_module_reuse_claim_immutable_delete BEFORE DELETE ON assembly_module_reuse_claims BEGIN SELECT RAISE(ABORT,'ASSEMBLY_CUSTODY_IMMUTABLE'); END;
