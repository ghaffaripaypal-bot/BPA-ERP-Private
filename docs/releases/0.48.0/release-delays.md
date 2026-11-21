# 0.48.0 release notes: delay causes

The release gate ran several times before it passed. Each cause, and its fix:

1. Typecheck: 8 type errors in 0.48 code. Fixed in `485908e3` (types only).
2. Browser test `bom-stage` is always skipped (it needs private SQLite data), and the gate counted that skip as a failure. Fixed in `ac5be261` (`--allow-skips`).
3. With 2 parallel jobs on a loaded PC, browser tests timed out on clicks (`bank-reconciliation`, `bom-dialog-focus`). Fixed by `BPA_BROWSER_JOBS=1`, which is now the gate default.
4. With a shared Chromium server, `download.path()` is not available (`management-reports`, `payroll-input-template`). Fixed in `f49be96f`.
5. `monthly-product-id` overwrote tracked screenshots, which left the tree dirty. Fixed in `613bb3bd`.
6. `release-02220-auth`: Vite's shared dependency cache was re-optimized mid-test, which reloaded the page. Fixed in `ab2eed74` (the test now has its own cache), plus `verify:release --resume-from`.
7. Seal stopped with `UNEXPECTED_SCHEMA_OR_PLATFORM_DELTA`: `drizzle/0141` was never added to `deployment/node-host/release-migrations`. The owner chose to delete it, because the runtime adds the column (`18a2b46c`).
8. Route-source unit tests could not resolve the new `maintenance-reset-snapshot` import (`85d571e0`, `fbbcfabe`).
9. `purchase-audit`: antivirus (ESET) denied deleting the closed Chromium profile (`7891641f`).
10. Gate resume rules were too narrow for test-only edits: newly selected and changed files are now rerun instead of refused (`c76dc424`, `fce1d827`, `d4e6e679`, `07f5ad50`).
11. Deploy preflight could not find the 0.47 baseline stage. Set `BPA_RELEASE_BASELINE_DIR` to `Documents\BPA-ERP-releases\0.47.0\stage`.
12. After dispatch, `verify` returned `EXACT_RELEASE_NOT_READY` because Liara was still building. Re-ran `deploy:production -- verify <id>` once the build was ready.
