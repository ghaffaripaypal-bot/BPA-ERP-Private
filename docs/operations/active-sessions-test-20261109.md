# Active sessions diagnostic — 2026-11-09

Issue `bpa_erp-4ki.5.1` remains in progress. The previous uninstrumented run was cancelled at 90 seconds; its cause remains unknown. A local fixture-only copy retained its 90-second timeout and all assertions.

- Candidate: one pass, zero failures, cancellations or skips; exit 0; 14.6 seconds. Both 1440 and 390 widths and cleanup completed. Evidence: `output/active-sessions-diag-20261109/candidate2.log`.
- Baseline snapshot `2310a032`: one pass, zero failures, cancellations or skips; exit 0; 6.5 seconds. Both widths and cleanup completed. Evidence: `output/active-sessions-diag-20261109/baseline.log`.
- The output-only test copy and fixture screenshots are in the same output folder. The original Tehran-time assertion remains, but its separate breadcrumb was not recorded. Page navigation, session visibility, actions and cleanup have breadcrumbs.
- The first instrumented run failed at a click timeout after approximately 80 seconds while unlimited repeated WebSocket errors flooded the log. Instrumentation could itself have affected timing, so this is not a reliable reproduction of the earlier timeout. Its log was sanitized to remove a temporary token; encoding conversion damaged some text. The next two runs capped error logging without changing assertions or timeout.

These passes do not establish the cause of the previous cancellation, repeatability, or results of other browser tests. No fixture or product fix was made. The full suite and lint are not claimed green. Causal diagnosis and independent baseline-delta review remain before closing the issue.

Live acceptance of the version and backup catalog in two widths was blocked: the built-in browser did not answer and restart failed; Local VM was unavailable and this delegated turn could not switch computers. No page, login state, backup catalog or download metadata was observed. Deployment, backup, restore and production data were not repeated or changed. Earlier release evidence remains in `docs/operations/release-04016-20261109.html`.

## Follow-up independent of browser access

The original uninstrumented test was run once with Node 24.22.1 and the local Microsoft Edge channel: one pass, zero failures, cancellations or skips, exit 0, 13.85 seconds. It completed both widths. The previous 90-second cancellation was **not reproduced**; its cause remains unknown. This single run does not establish stability or a full-suite result.

An AST comparison found the same ten ordered `assert.*` calls in the original and the diagnostic copy; both sources retain the 90-second timeout. The separate Tehran breadcrumb was absent, although the original Tehran wait was retained. The main agent separately reviewed the source and the two successful probe logs with those same limited conclusions. Machine-readable hashes, paths, commands, observed exit codes and explicit unknown provenance are in `output/active-sessions-diag-20261109/evidence.json`; the uninstrumented output is `original.log` there.

The existing browser on this computer was also inspected without foreground activation. Its only window was minimized, showing a network-error page; the ERP name appeared only in a bookmark. Access to inspect the browser page was refused by the computer's current access configuration. Therefore an authorized ERP account, the version, backup catalog and download metadata in either width remain NOT_EXERCISED. Neither a bookmark nor the local fixture proves live acceptance. No foreground retry, navigation, production write, backup, restore or deployment occurred. Both issues and their parent remain open.
