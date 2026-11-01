# Independent review round 2

Static review only, no production phase, network, credentials or private database. Offline pure tests: 18 passed. Findings are based on the source observed during review and require rechecking subsequent edits.

## P0 — block maintenance/deploy until fixed

1. `gate()` iterates over `source.files` without checking the required exact source path set or count: an empty object passes. Its `evidence` accepts any six files and does not require and bind the specific CI, source manifest, unit/browser/build/typecheck evidence to the integrated commit. Reject empty/missing/extra or traversal paths, prove exact source set against tested freeze and commit, and validate required named evidence and CI identity rather than self-asserted booleans. Actual integration/CI evidence remains an explicit open gate.
2. `--intent` writes `expected-preservation.json` before `persistPreparedIntent`; `--dispatch` checks expected but no successful persistence checkpoint. A remote persistence failure/timeout can be followed by dispatch, and startup migrations then occur without proven independent intent. Persist a run-bound immutable checkpoint only after confirmed exact remote intent; require it at dispatch. For ambiguous persistence, prove the existing remote intent before moving on.
3. Exclusive file creation for individual journals does not serialize distinct phases/processes. `--recover-predispatch` can check dispatch journal absence while another process starts dispatch. Add a single process-wide exclusive lock or an atomic run state transition covering the complete operation; do not recover an old runtime until no deployment can be in flight. `wx` prevents repeated same-journal creation but is not a complete state machine.

## P1 — finish verification boundaries

4. Pre-enable rollback takes `before` and `checked` as separate probes and compares objects only from `before`; ensure `checked.objects` agrees and the full data/objects being checked form one stable drained state. Prefer one probe producing full and projected views in one transaction plus stable object snapshots. A mismatch must fail closed.
5. Immutable journals need a reviewed resume path for a process crash after journal creation or terminal candidate/rollback, based on unique provider state and no duplicate deploy. A previously written journal cannot by itself establish success or failure. Ensure rollback terminal proof is independently bound.
6. Activation attempts precede actual provider response: an enable-attempt event alone cannot prove the environment became active or remained in maintenance. The conservative post-enable data policy is appropriate for ambiguity, but do not report active/maintenance without fresh independent provider/runtime proof; preserve legitimate writes. Confirm terminal state and readiness after environment/restart.
7. Check actual rollback and predispatch recovery command budget with real run inputs, and verify source files stayed unchanged during rehearsal. A full provider history reaching an anchor needs explicit completeness and ordering assumptions. Fail closed on uncertain admission or history.

## Improvements verified in source

Rollback compares old data against independent backup before activation and uses a drained baseline after an enable attempt; the original max115 recovery contract is unchanged. Expected and preservation records are run-bound; unique messages include run and intent; frozen old runtime hashes derive from the frozen artifact. The independently restored directory is hashed after restore and verified before/after expected-state construction. These reduce earlier gaps but do not establish actual backup, CI or live acceptance.
