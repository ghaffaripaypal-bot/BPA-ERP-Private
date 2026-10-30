# Release operator readiness — 0.24.0

Local preparation only. Production remains 0.23.1; no release phase has been executed.

The explicit phase operator uses existing reviewed maintenance, intent, migration and quota helpers. It adds independent restore BEFORE CLI, immutable run/intent/context/backup checkpoints, exclusive operation lock, provider terminal binding and raw test evidence validation. It preserves the original 0.23.1 max115 recovery contract. Normal publication permits only reviewed0116/0117 changes.

Independent reviews are recorded in release-ops-independent-review.md and round1–round4 reports. The final scoped review approves the prior critical fixes. Focused offline pure tests total24 (preservation5/provider7/rollback6/evidence3/TAP3), all pass. Actual master/CI/artifact/full-unit/browser/maintenance-backup/production checks remain pending and cannot be replaced by this review.

Rollback before first enable requires original backup cells/objects; schema equality alone is insufficient. After an enable attempt, a run-bound previously successful preservation proof is required, and the newly drained baseline preserves legitimate later writes. Every rollback is code-only on the SAME disks; database restore is never silently performed. Unknown provider outcome or mismatch retains maintenance for inspection. A failed enable/restart does not prove that maintenance remains active; inspect actual environment/provider/API state before further action.

Local rehearsal used a disposable copy of the previously independently restored pre0.23.1 backup, first reproducing reviewed0114/0115 publisher migrations. Old0.23.1 startup, candidate0.24.0 startup and old-code startup against the added schema passed; independent original-column, exact schema, full typed-cell, existing-marker and object hashes matched. The full SQLite capture includes internal tables (175), distinct from the operational backup count. This is not a fresh production backup. Copy-only synthetic access gate and Windows native dependency junction were used; the frozen Linux archive/native proof is a separate prerequisite. The first rehearsal failures (missing copy gate and historical pre114/115 setup) remain as raw failed attempts.

Run --prepare only after exact master integration and packaging. All mutating phases require the completed release-gates.json, exact source/file/evidence hashes, exact successful CI commit, frozen artifact and ordered checkpoints. No bulk staging of output: this directory also contains private databases, session cookies and backups.
