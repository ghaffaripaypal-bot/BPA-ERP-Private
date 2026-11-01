# Local read-only report acceptance probes for v0.25.0

This folder is diagnostic tooling, never imported by the ERP application. The 2026-11-01 attempt is **PARTIAL_BLOCKED_LOCAL_OBSERVATION**. It is not a complete live-acceptance operator.

- `safety.mjs` and `safety.test.mjs`: GET-only URL decisions, safe error metadata, name/secret masking, and descriptive timing statistics. Passing these nine local tests does not prove a server request has no conditional DDL, or authorize a whole live run.
- `brave-preflight-expression.js`: a single owner-authorized GET `/api/auth/me` in the already logged-in ERP Brave tab. It prints only status, time header and permission booleans. The owner-account check is separately recorded in the raw installation evidence; the role-name regex is not used to infer ownership.
- `brave-kpi-probe.js` and `brave-state-probe.js`: bounded observations requiring the run-specific local guard already to exist. They fail if it is absent; they must not be used to bypass the observation gate.
- `Invoke-BraveReadProbe.ps1`: manually invoked, window-scoped input and result readback. It binds each result to a unique prefix, verifies supplied text before execution, preserves a non-observed result as a failure and never automatically replays a site request. A current explicit ERP window ID and a safe opportunity to use the console are required. Do not reuse the recorded window handle for another run.

The failed one-document guard/bootstrap/warm prototype is retained only under the ignored `output/reports-live-acceptance-v0250-20261101/forensic-local-sources/`, with the raw attempt evidence. It was **not** repaired into an acceptance tool. After a view change the current `window.__BPA_RO` was absent; document replacement is consistent with that observation, but there is no independent navigation trace. No timing sample was recovered. See Beads `bpa_erp-apk.4.9.4.1`.

Do not continue navigation with this approach. Future work needs independently reviewed browser-level interception before every new document, document/run binding and fresh body-to-DOM verification. That is a separate task. Do not use legacy 0.24.0 host preflight/remote staging as a shortcut for 0.25.0.

The owner chose to continue in the existing Brave session and mark genuine cold measurements NOT-TESTABLE. No password or cookie file was read or persisted. No publish, push, merge, maintenance, commercial write, SMS, settings save or database mutation command is authorized by these scripts.

## Local safety regression command

```powershell
node --test --test-reporter=tap scripts/operations/reports-live-acceptance-0250/safety.test.mjs
```

The original RED and GREEN logs, sanitized GET evidence, failure card and final browser state are in `output/reports-live-acceptance-v0250-20261101/`. The Persian report and machine-readable matrix are in `docs/operations/reports-live-acceptance-v0250-20261101.html` and the matching `.json`.
