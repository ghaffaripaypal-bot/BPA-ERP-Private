# 0.50.0 release delays

Release: 0.50.0, commit `37a4a6fa8eaab29fddacd0b2c88925f3c9dbd98c`, Liara release `6b0282e107e7dc9fb9823d87` (READY, health 200). Dispatched 2026-11-22 09:21 Asia/Tehran; verified 09:24 Asia/Tehran.

1. **CRLF working copy in the release clone.** The system Git config has `core.autocrlf=true`, so the release clone wrote 3,379 tracked text files with CRLF. 25 preservation tests failed (`RELEASE_0280_SQL_BYTES`, `RELEASE_0250_SOURCE`) because the working bytes differed. The committed blobs were unchanged. Fix: `core.autocrlf=false` in the clone, then a fresh checkout. No frozen hash or test was changed. See the note in `docs/operations/development-and-deployment.md`.
2. **Gate resume needs a green unit tap.** `--resume-from` refused (`RESUME_UNIT_RESULTS_INVALID`) after the CRLF failures, so the focused gate re-ran: 1,083 tests, 1,082 passed, 1 skipped.
3. **`scheduler.mjs` was missing from the runtime allowlist.** Seal stopped with `UNEXPECTED_RUNTIME_DELTA`. Fix: commit `40e95edc` adds it to `expectedRuntimeChanges`.
4. **The live 0.48.1 stage was built from a CRLF checkout.** Its copies of the registered migrations 0141/0142 had CRLF, so seal reported them as changed. Fix: commit `37a4a6fa` makes seal accept a registered migration only when its bytes match after CRLF->LF, and it lists those files. Any real content change still stops the deploy. A unit test covers both cases.
5. **Verify ran before Liara finished building.** The one-shot deploy ended with `EXACT_RELEASE_NOT_READY` right after dispatch. Verification alone was re-run with the same intent id, with no re-dispatch: READY, publication locks released.
