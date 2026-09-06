-- Fresh installations. Existing runtime-bootstrapped databases use the
-- column-aware scripts/prepare-qc-schema.mjs during release deployment.
ALTER TABLE qc_inspections ADD COLUMN part_name TEXT NOT NULL DEFAULT '';
ALTER TABLE qc_inspections ADD COLUMN trace_reference TEXT NOT NULL DEFAULT '';
