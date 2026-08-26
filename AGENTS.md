# BPA ERP agent instructions

## Start here

Before changing code or data, read:

1. `docs/README.md`
2. `docs/project-state.md`
3. The domain document linked for the requested task

Treat repository files and current live evidence as authoritative. Memory and old chats are only routing aids and may be stale.

## Project invariants

- This is a connected medical-device factory ERP. Preserve the full chain from monthly planning through PPC, production, QC, inventory, packaging, reporting, and traceability; do not optimize one form in isolation.
- Use BPA source workbooks, PDFs, forms, and confirmed factory rules. Never invent product, item, mold, BOM, Lot, personnel, or warehouse codes.
- Keep master definitions separate from operational records. Resetting test transactions must not remove users, roles, warehouses, products, BOMs, catalog items, or form definitions.
- Preserve auditability: important edits, approvals, reversals, QC releases, and status changes need actor, timestamp, before/after context, or a linked history record.
- Permission checks must fail closed. Confirm the exact role, screen, action, and warehouse scope before changing access.
- Persian UI and exports are RTL. Use Vazirmatn and Jalali dates where the product already expects them.

## Working method

- The Master Plan/main agent owns the roadmap, requirements, product decisions, acceptance criteria, coordination, and review of evidence. It must delegate implementation, data mutation, domain work, tests, commits, and deployment to the owning worker named in `docs/chat-routing.md`.
- If a worker returns no result, fails, or is blocked, retry it, reassign the work, or report the blocker. The Master Plan/main agent must not silently take over execution. Direct execution is allowed only when the user explicitly says to do the work yourself.
- Each worker must update the applicable durable domain document after a lasting change and report Source, Automated, Commit, Deployment, and Live evidence as applicable. Memory is only for stable user preferences and routing; do not store release numbers, current bug status, secrets, credentials, or production data in memory.
- Keep one concrete outcome per task. If a request crosses domain boundaries, record dependencies in `docs/plans/master-roadmap.md` and change only the authorized scope.
- For a UI bug, identify the exact page, row, field, role, device width, and reproduction steps before editing. Similar labels in other screens are not the same control.
- Batch related small edits. Do not deploy after every tiny change unless the user explicitly asks for each deployment.
- Preserve unrelated user changes and inspect `git status` before and after work.
- Never put secrets, PINs, API tokens, phone numbers, `.env` contents, relay configuration, or production backup contents in Git, documentation, logs, or chat summaries. A credential pasted into an old chat must be treated as exposed and rotated outside the repository.

## Completion evidence

- Run the narrowest relevant tests first, then `pnpm test` for cross-cutting or release changes.
- Run `pnpm lint` when TypeScript/React structure changes and `git diff --check` before handoff.
- Source inspection and automated tests do not prove a live interaction works. When the request includes production deployment or an interaction bug, verify the exact live flow with the intended role and viewport before claiming completion.
- Report separately: local code state, automated tests, deployment state, and live verification state.

## Deployment boundary

Deployment, production-data mutation, backup restore, operational reset, SMS sending, and credential rotation are distinct actions. Perform them only when the request includes that action and follow `docs/operations/development-and-deployment.md`.
