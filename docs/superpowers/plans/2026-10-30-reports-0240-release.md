# Reports 0.24.0 release implementation plan

> For agentic workers: use superpowers:subagent-driven-development for scoped changes, independent review, and TDD. Root owns production coordination.

Goal: publish authorized codex/reports-apk4 dd3b8636 as 0.24.0, with a strict 0116/0117 publisher guard, fresh independently restored backup, rollback readiness and read-only RPT01–08 live acceptance.

Spec: current user release instruction; Beads bpa_erp-lov; RPT01–08 acceptance contracts; current deployment scripts and active-platform policy.

## Global constraints

- No real business data writes, guessed data, history backfill, master/BOM creation, SMS or new paid resources. Exact additive DDL/markers 0116/0117 are authorized.
- Preserve 0.23.1 guard and older recovery contracts. New 0.24.0 permission is exact-version only. Do not admit future versions, migrations or unrelated schema/data changes.
- First actual failing tests, then narrow implementation and independent review. No arbitrary policy bypass or weakened hash/schema checks.
- Re-run all unit files with concurrency 2, typecheck/build and all browser files. Distinguish unavailable private fixtures, skips, real failures and reruns. Preserve raw results.
- Merge into master only after validation; no unrelated dirty-worktree changes. User now authorizes Git publication and Liara deployment.
- Before production mutation: inspect current live identity, freeze rollback artifact, verify rollback capacity, fresh encrypted full backup and independent restore. Existing active-platform is backup-gated-maintenance; do not weaken its checks.
- On deployment/live-acceptance failure, execute verified rollback. Never overwrite current business data blindly; prefer verified old code over backward-compatible added schema, and stop on any unknown preservation condition.
- Persian RTL HTML with exact Vazir. Close cards only when all their actual acceptance gates are evidenced; missing owner/live/data-dependent acceptance stays open.

## Review focus

- 0117 changes table SQL and adds NULL cells: preserve original-column values and old schema except the exact reviewed nullable FK addition.
- Marker exemption cannot hide mutation of any already-existing marker, even 0116/0117.
- 0116 permits exactly three reviewed indexes; reject unexpected index/trigger/table changes.
- Startup-before-publisher and idempotent replay must preserve the same data, schema and receipt guarantees.
- Rollback identity must come from independently accepted current live release, not candidate-derived manifests; receipt/hash/maintenance/quota gates remain enforced.

## Tasks

1. bpa_erp-lov strict 0.24.0 0116/0117 preservation gate: actual positive/negative SQLite and serialized publisher tests; independent review.
2. Freeze and verify current live/rollback identity; add exact recovery contract only if required, TDD/review. Bump all required version surfaces to 0.24.0.
3. Full unit/browser/build gates on final source; resolve real failures without fabricating private inputs or weakening tests. Prepare exact read-only live AC matrix.
4. Integrate master, freeze candidate and old artifact. Fresh backup/restore and rollback rehearsal on disposable copy. Publish with existing fail-closed protocol.
5. Read-only exact live acceptance RPT01–08, hash/data preservation, version/assets/API checks; rollback on failure. Update Beads and Persian HTML evidence, preserve all outputs.
