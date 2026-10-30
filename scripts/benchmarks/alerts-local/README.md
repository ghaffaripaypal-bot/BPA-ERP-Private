# Local alerts benchmark — 30 October 2026

## Canonical follow-up runner

The historical measurements below retain their original artifact/data scope.
The follow-up uses a newly pinned canonical stage, the verified ECD expected
database copy, and five repeats for each 1440/390 × cold/warm cell. Cold still
uses a fresh context with cache disabled; warm still excludes one recorded prime
per width and uses normal HTTP cache. No Playwright routing is used for timing.

The original observer `completeMs` and `skeletonMs` stay at their original DOM
events. After freezing them, the runner reuses the reports collector's bounded
15-second network-idle/body drain, including headers arriving late. A separate
`requiredBodyEndMs` is the latest browser Resource Timing `responseEnd` of all
five successful alert sources. `fullBodyDomCompleteMs` is their maximum with raw
DOM completion; the unchanged full-body/DOM target is strictly below 2000 ms and
skeleton strictly below 200 ms. The drain and font proof never enter either
timestamp. Timing failures remain raw samples; runtime/collector failures save
an invalid diagnostic and cannot produce a complete passing cohort.

All five fresh JSON bodies are checked against counts/cards from the actual
production `SystemAlertsView` through the existing source adapter, after timing.
No copied business predicate or manufactured UI is used. API no-store headers,
unblocked real reads, font faces actually loaded as Vazir/BPA-Vazir, active CSS,
visibility, no overflow, and zero browser/console/CSP errors are required.

Source snapshots before/after bind all app files, both build helpers, the shell
sync script, Vite/package/lock/font inputs, the runner and its actual helper
imports, and the exact Git HEAD. Read-only typed row/schema fingerprints exclude
only test sessions/host jobs and must remain equal. Original DB/archive SHA and
separate served-artifact binding are also required. Public evidence contains
hashes/counts; copies, credentials and raw data stay private and local.

This directory is local profiling evidence. No Liara command, push, production
session, external business request or publication was used. The two native hosts
and two read-only proxies have been stopped. The original encrypted archive and
independently restored SQLite file have the same SHA-256 after the measurements.

## Inputs and observed scope

The disposable copies came from the verified pre-release archive (172 operational
tables, 37,537 rows). Source cardinalities: inventory_items 1353,
inventory_movements 1761, products 14, bom_revisions 32, bom_lines 583,
production_orders 11, purchase_requests 64, quality_releases 37. A synthetic
session for the existing manager was added only to each disposable copy; no user
or business/master row was fabricated. `liara-copy` disables external fetch and
scheduled jobs. Do not publish the copies, original provenance, sessions or logs.

The baseline is the frozen production bundle for commit 2652c092. The optimized
runtime is the final reviewed production build, packaged into
`local-stage-reviewed` after the frontend dependency/privacy correction. It is
not the earlier intermediate `local-stage` directory. Native routes are bundled
with the same environment adapter and better-sqlite3 runtime used by the host.

The proxy forwards GET only to the fixed loopback upstream. It locally fulfils
POST auth/activity without forwarding it, and rejects other writes and unrelated
API reads. Baseline's unneeded production-plans GET was deliberately blocked
(403); this is a guarded-ancillary-read benchmark, not an unrestricted browser
session. The five alert sources are all real local handlers with real copied
data. Proxies translate only the matching local Origin header to the upstream's
configured local Origin so the native host's origin guard remains effective.

## Repeating the same frozen-artifact measurements

Run at the repository root, with the original local verified-backup metadata
available. Choose fresh disposable labels; `prepare.mjs` refuses existing labels.
No deletion or overwrite of a previous clone is needed.

```powershell
node scripts/benchmarks/alerts-local/prepare.mjs baseline-rerun
node scripts/benchmarks/alerts-local/prepare.mjs optimized-rerun (Join-Path (Get-Location) 'output/alerts-performance-20261030/local-stage-reviewed')
```

In a dedicated terminal for the baseline native host:

```powershell
$env:BPA_ENVIRONMENT='liara-copy'
$env:BPA_PRODUCTION_ENABLED='0'
$env:BPA_DATA_DIR=(Join-Path (Get-Location) 'output/alerts-performance-20261030/baseline-rerun/data')
$env:PUBLIC_ORIGIN='http://127.0.0.1:43205'
$env:PORT='43205'
node output/alerts-performance-20261030/baseline-rerun/host/server.mjs
```

For the optimized native host, use the same flags with label `optimized-rerun`,
PUBLIC_ORIGIN `http://127.0.0.1:43207`, and PORT `43207`. Start the two proxies in
separate terminals:

```powershell
node scripts/benchmarks/alerts-local/proxy.mjs 43205 43206
node scripts/benchmarks/alerts-local/proxy.mjs 43207 43208
```

Run each measurement sequentially without builds or tests competing for CPU:

```powershell
node scripts/benchmarks/alerts-local/browser-benchmark.mjs baseline-rerun 43206 5 localhost
node scripts/benchmarks/alerts-local/browser-benchmark.mjs optimized-rerun 43208 5 localhost
node scripts/benchmarks/alerts-local/raw-http.mjs baseline-rerun 43206
node scripts/benchmarks/alerts-local/raw-http.mjs optimized-rerun 43208 '?alerts=1'
node scripts/benchmarks/alerts-local/browser-benchmark.mjs baseline-rerun 43206 5 8mbps-80ms
node scripts/benchmarks/alerts-local/browser-benchmark.mjs optimized-rerun 43208 5 8mbps-80ms
```

The browser command uses Edge via the installed Playwright runtime. Cold means a
fresh browser context and disabled browser cache; server and OS caches are not
cold. Warm uses an excluded priming navigation and then the same context with
normal HTTP cache. There is no Playwright routing: it disables cache globally and
would invalidate a warm-cache claim. A first prototype that used routing is kept
as diagnostic evidence, not a valid warm-cache measurement.

For a new source build, first run the normal production build and produce a NEW
local stage with the same `bundle-local-reviewed.mjs` procedure under a unique
output directory. Do not silently reuse the frozen stage after changing code.
The packager only compiles/copies local code; it has no Liara API/CLI capability.

## Interpretation and limits

All 80 formal measurements had matching counts/card-ID/badge fingerprints,
completed all five required API bodies, and had zero page JavaScript errors.
Optimized localhost full navigation-to-populated-content is 291–541 ms across
20 runs (1440/390, five cold and five warm each). Baseline localhost was already
under two seconds; this does not reproduce the live 5.25-second latency locally.
For optimized localhost, DOM completion was after the final required network body
in every sample (minimum margin about 2.01 ms), and first/final DOM counts match.

The environment's browser network relay transparently decompresses gzip and adds
`x-content-encoding-over-network: gzip`, removing actual Content-Encoding and
Content-Length before the response reaches the browser. `--no-proxy-server` does
not remove that relay. CDP encodedDataLength therefore is NOT original wire bytes.
The controlled profile (8 Mbps, 80 ms, CPU 1x) throttles this POST-RELAY body flow;
it is not true compressed-wire 8 Mbps and not an equivalence claim about the live
factory network. The same profile was applied to both versions. Controlled cold
remains about 3.04–3.14 seconds after the fix, driven by bootstrap assets; controlled
warm is 0.747–0.841 seconds. Do not hide the cold failure or call it an all-AC pass.

`raw-http.mjs` instead uses native Node HTTP bytes before decoding. Warehouses
already gzip-compress; static gzip caching already existed and was not missing.
The five source responses drop from 1,131,498 actual raw body bytes to 98,247,
and from 2,242,230 decoded bytes to 208,981. Warehouse gzip-versus-identity decoded
SHA matches. Baseline purchase's two separate identity responses differ in their
requests field; no SHA equality for that dynamic response is asserted.

Navigation-to-skeleton is reported separately and often exceeds 200 ms. It is not
component-mount-to-skeleton, and a component-only skeleton test cannot prove a
navigation-wide budget. Production acceptance and weak-network acceptance remain
separate, unperformed gates. No further publication is authorized by this evidence.

## Safe handoff/staging list

Safe code/methodology artifacts: `prepare.mjs`, `bundle-local.mjs`,
`bundle-local-reviewed.mjs`, `proxy.mjs`, `browser-benchmark.mjs`, `raw-http.mjs`,
`summarize.mjs`, this README, `benchmark-summary.json`, `cleanup-proof.json`, and
baseline/optimized `raw-http.json` (technical sizes/digests only).

Never stage either clone, any `private-session.json`, private-config.json,
provenance.json with private paths, copied backup/database/object files, browser
HTML/screenshots or unreviewed raw browser metrics. The sanitized summary excludes
raw business values, personal data, credentials and private local paths.

SQL read-core reproduction: `node scripts/benchmarks/alerts-local/profile-sql.mjs` reads the local verified-backup manifest and creates a timestamped disposable SQLite copy in output/alerts-read-profile. It replaces the aggregate summary there, so preserve prior evidence before rerunning. No production connection exists in this script.

## Rebuilding the cold-bootstrap follow-up without replacing evidence

The source now physically separates operational workspace bodies from the alert
entry. The initial requested-alert placeholder explicitly says that the session is
being checked and data has not arrived. It has no protected counts or actions;
the real login/error/authorized view replaces it. Critical loading styles are
inline, workspace styles download without blocking parsing, and the actual
hydration entry receives high preload priority. These are loading states, never
the populated-content completion marker.

Optional arguments allow a fresh worktree and fresh evidence directory. Use a new
label/output each time. The packager and preparer refuse an existing directory;
browser metrics now use timestamped exclusive-create filenames. They do not
replace historical raw JSON. The fourth prepare argument is the verified local
backup manifest, which can remain in the original worktree.

```powershell
$evidenceRoot = 'output/alerts-bootstrap-rerun'
$stage = Join-Path $evidenceRoot 'stage'
$verifiedManifest = 'C:/Users/milad/.codex/worktrees/reports-apk4/BPA ERP/output/release-0240/maintenance-backup-verified.json'
pnpm run build
node scripts/benchmarks/alerts-local/bundle-local-reviewed.mjs $stage
node scripts/benchmarks/alerts-local/prepare.mjs rerun $stage $evidenceRoot $verifiedManifest
```

Start the native host as above with its data/host paths under
`$evidenceRoot/rerun`, `PUBLIC_ORIGIN=http://127.0.0.1:43227`, and `PORT=43227`.
Start the read-only proxy with ports `43227 43228`. Then, without concurrent
builds, tests or other browser work:

```powershell
node scripts/benchmarks/alerts-local/browser-benchmark.mjs rerun 43228 5 8mbps-80ms $evidenceRoot
node scripts/benchmarks/alerts-local/browser-benchmark.mjs rerun 43228 5 localhost $evidenceRoot
```

The original definitions, five completed API bodies, DOM completion marker,
thresholds and cold/warm cache protocol are unchanged. Additional fields record
whether the first skeleton was actually visible and whether Vazir was loaded at
the final snapshot; they do not move the completion time or wait for fonts before
recording it. Font loading at the first skeleton can still be pending.

After timing has finished, the separate functional verifier uses actual Home and
the packaged bundle for pending-auth, native 401/login, injected 500/retry and
403/retry, and real navigation to the lazy profile at 1440/390. It checks loaded
styles/font and actual CDP `High` priority. It routes only injected failures and
is explicitly **not** a cache/performance measurement:

```powershell
node scripts/benchmarks/alerts-local/verify-bootstrap.mjs http://127.0.0.1:43228/ (Join-Path $evidenceRoot 'rerun/private-session.json') (Join-Path $evidenceRoot 'functional-unique.json') alerts
```

The `workspaces` verification scope additionally checks that the fixed
performance/report/audit JavaScript assets finish loading while authentication
is held, while **no private API request** is made. It also checks native 401 and
injected 500 without mounting a protected report. Run that scope through the
separate reports-content-local read-only proxy, which permits the actual
performance/audit GETs. All outputs use exclusive-create filenames.

Only explicit `view=performance` and `view=reports` intent selects code importers;
`report=audit` additionally selects the audit component. Missing/unknown views
select none. The selector uses the same URL fields as Home and adds no default
or local-storage inference. Import URLs come from three fixed production
manifest entries. Three stable public-code wrappers retain only the module's
component/error/promise and are primed before authentication completes. A wrapper
either suspends before creating its child or returns that same actual component;
it never renders a Lazy child and later swaps its type. The preloader never calls
an API or caches user data. Other workspace lazy loading remains unchanged.
The preloader follows only each selected entry's static production-manifest
imports and marks that public code closure with high modulepreload priority.
Dynamic imports, workbook libraries and unselected workspace entries remain
deferred. Individual workspace functions live in separate physical modules;
Home never dynamically imports the compatibility barrel containing all names.

Keep the session, copied database, provenance and browser raw metrics private.
Hash source inputs and the original verified backup/database before/after. This
is localhost evidence under the post-relay controlled profile; it grants no
production publication or live acceptance.
