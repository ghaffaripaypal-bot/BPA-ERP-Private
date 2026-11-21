# Local browser tests

Run from the repository with Node 24 and the project dependencies installed:

```powershell
pnpm test:browser
pnpm test:browser --files chat-history.browser.test.mjs --output output/browser-smoke
```

Focused area runs, changed-file selection, shared browser reuse, and parallel
workers are available on the same runner:

```powershell
pnpm test:browser:area -- leave
pnpm test:browser -- --changed
pnpm test:browser -- --changed v0.47.0 --jobs 3
pnpm test:browser -- --files chat-history.browser.test.mjs --no-shared-browser --jobs 1
```

`--area leave` runs tests whose file name is or starts with that area
(`leave-*.browser.test.mjs`). `--changed` uses the same mapping as the release
gate, including working-tree and untracked files, against `master` unless a ref
is given. The runner starts one shared Chromium server and reuses it across
files; `--no-shared-browser` or `BPA_BROWSER_SHARED=0` restores a fresh browser
per file. Up to two files run in parallel by default (`--jobs` or
`BPA_BROWSER_JOBS`). Each file still runs in its own process. Special fixtures
that bind a fixed port stay isolated by that port; use `--jobs 1` if a run
contends for a local resource.

The runner owns local fixture previews on `127.0.0.1:4185` and `63337`. It fails
if either port is already in use. Stop the previous preview through its owning
terminal before starting another run. Special fixtures such as report-plan-scope
start their own server with their required SQLite middleware; the runner does
not replace that server with a generic preview.

Playwright must be installed, or `BPA_PLAYWRIGHT_MODULE` must name its importable
module. The Codex desktop runtime is discovered when available. On Windows,
tests without an explicit browser use installed Edge, then Chrome;
`BPA_BROWSER_CHANNEL` can select another installed channel. With --no-shared-browser, tests with an explicit channel retain it;
shared-browser runs use the runner's detected channel. Historical raw-CDP tests also require installed Chrome.

Each file runs in a separate process. By default up to two files run in parallel and share one Chromium server. Its declared test timeouts
are preserved. The default lifecycle watchdog is at least 15 minutes and is
extended beyond the sum of numeric declared timeouts, including the 30-minute
Azizi acceptance. `--timeout-ms` increases that minimum. A timeout, skipped test,
empty report, changed test source, or nonzero exit fails the run. Node's
`--test-force-exit` ends completed test processes after their test hooks and TAP
report; it does not convert failures or incomplete tests into passes.

Logs and `summary.json` are written under the selected repository `output/`
directory. Historical release-document screenshots are redirected to that run's
artifact folder. No screenshot, database, or cache is written into tracked
release evidence.

## Private historical database inputs

The two tests below deliberately exercise exact issued historical data. Do not
substitute a newer backup or alter assertions to accommodate different rows.
Supply these existing sources through environment variables when the original
relative output paths are absent:

| Variable | Required source | SHA-256 |
| --- | --- | --- |
| `BPA_BOM_STAGE_SOURCE` | `output/items1-4-copy/source.sqlite`, validated against its `source-proof.private.json` | `6bf9e4cd2b1d12309d29e92c8eaa1e94e7b294308a4e6e81ed6f7b3d769cec3c` |
| `BPA_READY_COPY_SOURCE` | `output/liara-migration/release-0.22.68-offinstance-1792964455781/restored/erp.sqlite` | `9403889b9c41bb0af4400544bb63118682d34d938a07f3a32bc15a0497669f98` |

Both tests verify source identity and immutability. BOM-stage copies its older
source into `output/bom-stage-02262/`, then applies the existing additive
`0097_production_record_modes.sql` migration only to that copy before querying
the current projection. The original source remains unchanged. Ready-product
packing also writes only isolated copies and retains its existing local scenario
rows and all browser/database assertions. These inputs are private prerequisites,
not generated catalog or BOM data. Other private acceptance fixtures keep their
existing prerequisite checks; a missing fixture is a failed suite gate.
