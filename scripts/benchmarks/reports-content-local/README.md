# RPT06/RPT07 production-bundle local content benchmark

Prepared only; run after the coordinator freezes source, builds the final bundle,
and the Home benchmark owner releases the exclusive timing window. This is not a
production acceptance command and has no remote connection or publication code.

Reuse a NEW stage/copy made by the Home owner's documented
`scripts/benchmarks/alerts-local/prepare.mjs` process. The frozen stage must match
the final build; do not silently use an earlier intermediate stage. The copy
belongs under `output/reports-local-followup-20261030/performance/`, has
`localOnly:true` provenance, and uses the existing local-only synthetic session.
Do not modify copied business rows or original backup/source inputs.

Wait for the native host port allocation from the Home owner. Native host43217
and alerts proxy43218 were the intermediate lazy-panels experiment; they are NOT
automatically the final frozen build. Use a separate reports proxy, e.g.43223:

```powershell
node scripts/benchmarks/reports-content-local/proxy.mjs 43217 43223
node scripts/benchmarks/reports-content-local/browser-benchmark.mjs output/reports-local-followup-20261030/performance/FINAL-COPY 43223 reports-content-localhost 5 localhost
node scripts/benchmarks/reports-content-local/browser-benchmark.mjs output/reports-local-followup-20261030/performance/FINAL-COPY 43223 reports-content-controlled 5 8mbps-80ms
```

The uppercase FINAL-COPY is a placeholder. Confirm the actual final copied path
and source identity before execution. Output labels must be new; the runner
refuses an existing directory. No broad full suite or builds run concurrently.

The proxy binds127.0.0.1 and only forwards GET to a fixed127.0.0.1 upstream.
Unrelated APIs and writes are blocked; auth/activity is fulfilled locally rather
than forwarded. `/__local_reports_benchmark/status` reports safe request counts.
It permits only the narrow daily performance/unread and report audit branches
needed here plus existing bootstrap reads. Warehouses, production-plans and
module-records GETs from the actual bootstrap are forwarded to the same native
account, including real status, pagination and body sizes, so their competing
traffic is retained. An additional synthetic proxy denial fails current
acceptance and requires review of the missing read before a new measurement.
It is not the real-host readonly
preflight and supplies no production-readiness proof.

For each report,1440/390 and cold/warm contexts are separate. Cold means a fresh
browser context and disabled browser cache; server/OS caches remain unknown.
Warm excludes one priming navigation and reuses ordinary HTTP cache. No browser
routing is installed. The controlled8Mbps/80ms profile acts after this
environment's decompression relay, as in the Home benchmark; it is not measured
factory-network equivalence or true compressed-wire throttling.

RPT06 uses the real `/?view=performance` initial default scope and actual
`performance=1` body; all five aggregate KPI values plus person count and
displayed per-person numeric values must match that exact response. RPT07 uses
`/?view=reports&report=audit` and requires the real report body plus exact ordered
event IDs in the rendered first page, in its documented default chronological
client sort (derived independently from explicit API instants). Persian/Arabic
digit display is normalized for exact identifier comparison; the server page's
membership and every complete identifier stay unchanged. The mobile details
toggle adds a ninth cell, which is not an audit data column. Empty results are valid only when the
actual response is empty and the corresponding current report DOM is present.

The timer starts at browser navigation. Completion is the later of the required
body completion and observed matching DOM, not first paint, loader dismissal or
warm-filter latency. Raw `completeMs<2000` decides the local threshold; values
are not rounded before comparison. A failure is retained and is not replaced by
a warm sample. Fresh-body mismatch/error invalidates that sample. The script
records safe byte sizes/digests and numeric timing/counts; no private names, raw
response bodies, credentials, HTML or screenshots are persisted by this runner.
Exit0 means data collection completed; per-sample `under2000ms` remains the
threshold result, so a completed measurement process can contain timing FAILs.

Bind the actual served artifact before a formal cohort, using the same local
copy's synthetic session and fixed native/proxy ports. The verifier checks the
authenticated index and all referenced JS/CSS bytes against both native and
proxy responses and the staged public files. A supplied frozen source manifest
is also checked; omit it only for a clearly labelled prototype, never to claim
the previous stage's source binding applies to new files.

```powershell
node scripts/benchmarks/reports-content-local/verify-artifact.mjs output/reports-local-followup-20261030/performance/FINAL-COPY 43217 43223 reports-content-artifact-final output/reports-local-followup-20261030/performance/FINAL-SOURCE-COHORT.json
```

The final formal protocol uses five recorded samples in every report × viewport
× cache cell, separately for localhost and the controlled profile (40 samples
per profile). Every raw sample must be below 2000 ms; no tolerance, averaging,
or failed-sample removal is used. Warm prime navigations remain separately
printed and excluded by the declared protocol, with full raw metadata retained
under `excludedWarmPrimes`.

After saving the original complete-body + matching-DOM timestamps, the runner
separately records actual Vazir FontFace readiness, computed font/direction,
active stylesheet/media rules, panel visibility and overflow. It awaits only
fonts already requested by the page and never loads visual assets as a probe.
This later metadata does not redefine `completeMs`. JS/hydration/CSP and
unexpected console errors fail the run. Resource-console errors whose exact
403 response body is the local proxy's fixed readonly marker are recorded
separately and fail read-traffic acceptance. Genuine backend permission403
responses remain real network outcomes, separately counted from JS errors;
all actual API statuses are retained. Neither case is silently made200.
After freezing that original metric, the collector drains every started API
read, including late response headers and pagination, before closing the page.
Network idle requires500ms; the same hard15s deadline bounds both that idle wait
and all body collectors. Timeout fails the run and closes the page before
settling pending collectors. Full ancillary timings and failures remain raw;
this lifecycle check never enters `completeMs`.
The actual stylesheet registers Vazir as `BPA-Vazir`; its real loaded FontFace
must match the computed primary family. Empty actual rows are `UNAVAILABLE` and cannot
qualify as populated-data acceptance. Failure diagnostics preserve an already
captured original timing and the separate visual metadata.

Optional diagnostic filters after the network profile restrict one fresh trace
to a report, cache mode and viewport. These traces are separate from formal
samples. The runner records sanitized CDP request/finish/priority events,
resource start/end/decoded sizes and API timing/body barriers; it never stores
headers, cookies or raw API bodies. For example, append
`performance cold 1440` after `8mbps-80ms` with repeats1 and a NEW output label.

The benchmark tests only these bounded local scopes and current copied volume.
Blocked ancillary bootstrap responses are retained in each sample's API status
list; a matching required report is not described as all API requests succeeding.
Local success does not close live RPT06-AC09/RPT07-AC01; new publication needs its
own authorized backup/restore, preflight and live acceptance. Original source DB
and backup archive SHA are checked before/after. All copied tables and schema
are also fingerprinted before/after, excluding only `app_sessions` and
`host_jobs` metadata; mismatch fails the run. Dispose of only the owned
runtime processes through the coordinator; preserve all historical logs/copies.
