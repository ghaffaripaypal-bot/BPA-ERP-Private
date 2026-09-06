# BPA ERP 0.19.51 — module personnel selection

Date: 2026-09-06

## Changes

- Moved helper personnel directly below primary personnel and shift inside work details.
- Replaced primary/helper native dropdowns with controlled, searchable personnel buttons. Selection calls React state directly and preserves personnel IDs and names from master data.
- Disabled duplicate primary/helper choices in both directions; empty helper rows produce a clear validation error before submission.
- No database schema, inventory, production quantity or labor-accounting changes.

## Evidence and limits

- Previous live 0.19.50 programmatic native selection succeeded, but did not reproduce the user's mouse-selection complaint. Its precise cause is not established.
- New local browser regression uses actual CDP pointer press/release on personnel choices at widths 1440 and 390. Search, selected name, submitted primary/helper IDs, duplicate prevention, helper removal, placement before time section and horizontal bounds passed.
- 17 focused tests passed, including the two-viewport browser scenario. TypeScript, production build and Wrangler dry-run passed. Mobile screenshot inspected.
- Browser submissions use isolated fictional local fixture records only. No production records created.
- Evidence: output/module-picker-01951/module-helper-390.png and module-helper-1440.png; audit-01951-tests.log, audit-01951-typecheck.log, audit-01951-build.log, audit-01951-dryrun.log.
- Cloudflare deployment and authenticated live 0.19.51 interaction verification remain pending. A dry-run is not deployment. Last observed live version was 0.19.50.
