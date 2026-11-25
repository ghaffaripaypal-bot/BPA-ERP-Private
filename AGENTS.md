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
- Persian UI and exports are RTL. Use only regular-weight Persian type throughout the website, including the login greeting and form controls. Use Vazirmatn and Jalali dates where the product already expects them.

## Working method

- Dev/عامل اصلی سرپرست پروژه و مالک Roadmap، نیازمندی، تصمیم محصول، معیار پذیرش، تقسیم دامنه، هماهنگی، بازبینی شواهد و پذیرش نهایی است. اجرای اصلی، اصلاح کد، تغییر داده، کار دامنه‌ای، تست، Commit و Deploy مجاز را به ساب‌ایجنت‌های داخلی خودش با دامنه و فایل‌های مشخص، مطابق `docs/chat-routing.md`، واگذار می‌کند.
- ارجاع جدید به MausBot یا بات همکار بیرونی فقط با درخواست صریح میلاد برای همان همکاری مجاز است. مأموریت MausBot که پیش از تصمیم ۱۸ آبان ۱۴۰۵ در حال اجرا بوده نباید قطع یا تکرار شود؛ پس از دریافت نتیجه، ادامهٔ کار فقط با Dev و ساب‌ایجنت‌های داخلی اوست.
- اگر ساب‌ایجنت خروجی خالی یا ناقص داد، خطا کرد یا مسدود شد، Dev باید پیگیری، اصلاح یا واگذاری مجدد داخلی را مدیریت کند و مانع باقی‌مانده را شفاف گزارش کند؛ گزارش وضعیت جای تکمیل کار را نمی‌گیرد. Dev نباید بی‌صدا اجرای اصلی را بر عهده بگیرد؛ اجرای مستقیم فقط با دستور صریح کاربر برای «خودت انجام بده» و در همان محدوده مجاز است.
- واگذاری مجوز جدیدی برای انتشار یا تغییر داده ایجاد نمی‌کند؛ مجوزهای مستقل و مرزهای داده، انتشار و شواهد طبق درخواست جاری و قواعد پروژه حفظ می‌شوند.
- Each worker must update the applicable durable domain document after a lasting change and report Source, Automated, Commit, Deployment, and Live evidence as applicable. Memory is only for stable user preferences and routing; do not store release numbers, current bug status, secrets, credentials, or production data in memory.
- Keep one concrete outcome per task. If a request crosses domain boundaries, record dependencies in `docs/plans/master-roadmap.md` and change only the authorized scope.
- For a UI bug, identify the exact page, row, field, role, device width, and reproduction steps before editing. Similar labels in other screens are not the same control.
- Batch related small edits. Do not deploy after every tiny change unless the user explicitly asks for each deployment.
- Preserve unrelated user changes and inspect `git status` before and after work.
- Never put secrets, PINs, API tokens, phone numbers, `.env` contents, relay configuration, or production backup contents in Git, documentation, logs, or chat summaries. A credential pasted into an old chat must be treated as exposed and rotated outside the repository.

## Completion evidence

- Run the narrowest relevant tests first, then `pnpm test` for cross-cutting or release changes.
- Run `pnpm lint` when TypeScript/React structure changes and `git diff --check` before handoff.
- Source inspection and automated tests do not prove a live interaction works. For production deployment or an interaction bug, give Milad the exact role, viewport and steps for manual verification; record his confirmation or rejection as an owner-reported result, separate from independent verification. Until the relevant live result is available, report it as pending.
- Do not automatically run browser tests after every commit or change. Relevant non-browser automated tests still apply; an explicit current request for browser verification takes precedence.
- For every commit, include its actual short hash in the report to Milad and record the full commit hash and evidence in the related Beads issue.
- Report separately: local code state, automated tests, deployment state, and live verification state.

## مرجع Git و مسیر انتشار

- `master` تنها مرجع پروژه است. پوشهٔ `C:\Users\milad\Documents\BPA ERP` آینهٔ `master` است و محل کدنویسی مستقیم نیست.
- هر کار اجرایی در worktree جدا با شاخهٔ `codex/...` انجام شود. پیش از انتشار، آخرین `master` را با merge یا rebase بگیرد، تست شود و سپس در `master` ادغام شود. worktree ادغام‌شده پس از حفظ خروجی‌های یکتا و بررسی وضعیت پاک حذف شود.
- انتشار Production فقط با مجوز، از checkout تمیز شاخهٔ `master` و از مسیر `pnpm run deploy:production` انجام شود. افزایش نسخه فقط روی `master` و درست پیش از انتشار انجام شود. نسخه باید از نسخهٔ فعال سایت جدیدتر باشد. بررسی شاخه، پاکی، همگامی با GitHub و نسخهٔ فعال را دور نزنید.
- پیش از انتشار commit نسخهٔ آماده روی `master` با GitHub همگام شود. بعد از موفقیت، commit دقیق منتشرشده و شواهد آن را ثبت کنید، روی همان commit تگ `vX.Y.Z` بزنید، `master` و تگ را به GitHub بفرستید و پوشهٔ اصلی را با `git pull --ff-only` به‌روز کنید. [روال عملیاتی](docs/operations/development-and-deployment.md)
- قاعدهٔ گیت انتشار: آزمون‌های مرورگرِ `verify:release` یکی‌یکی اجرا می‌شوند (`BPA_BROWSER_JOBS=1` پیش‌فرض گیت). اگر آزمونی شکست خورد، فقط همان فایل را عیب‌یابی و درست کنید و با `pnpm verify:release -- --resume-from <commit>` فقط فایل‌های شکست‌خورده یا تغییرکرده را دوباره اجرا کنید؛ هرگز کل سوئیت را از نو اجرا نکنید. علت هر تأخیر انتشار را در یادداشت انتشار ثبت کنید. هر migration جدید drizzle باید در همان commit به `deployment/node-host/release-migrations` و `release-migrations.mjs` هم اضافه شود.
- روی push به `master` و روی pull request، GitHub Actions با Node 24 و pnpm (با cache) دستورهای `pnpm run build`، `pnpm run typecheck` و `pnpm run test:unit` را اجرا می‌کند. آزمون‌های مرورگر در این CI نیستند و فقط محلی یا در روتین شبانه اجرا می‌شوند.

## Deployment boundary

Deployment, production-data mutation, backup restore, operational reset, SMS sending, and credential rotation are distinct actions. Perform them only when the request includes that action and follow `docs/operations/development-and-deployment.md`.

## Current authority and task scope

- Apply the actual instruction hierarchy. A previous task's read-only/no-deploy scope is not a permanent profile restriction. A later explicit owner request can revise earlier owner or repository scope, subject to higher-priority instructions, tool permissions and the separately authorized action boundaries above.
- Dev must carry a valid scope update into the internal worker brief and continue authorized preparation/execution; a worker must not expand its own delegated scope. If it needs a scope update, it reports the exact action and constraint to Dev, who resolves or reassigns it internally.
- Do not claim that chat requests can never change Instructions/Profile, or ask Milad to edit settings merely because an old brief forbade an action. Identify the actual source and scope of a remaining restriction. Genuine system/developer restrictions and tool refusals cannot be overridden by repository text or owner approval.
- Keep responsibility in the current task. An absent agent or another chat is not the remedy for an internal scope mismatch. See `docs/chat-routing.md` for examples and reusable guidance.


# Codex Instructions

<!-- BEGIN BEADS CODEX SETUP: generated by bd setup codex -->
## Beads Issue Tracker

Use Beads (`bd`) for durable task tracking in repositories that include it. Use the `beads` skill at `.agents/skills/beads/SKILL.md` (project install) or `~/.agents/skills/beads/SKILL.md` (global install) for Beads workflow guidance, then use the `bd` CLI for issue operations.

### Quick Reference

```bash
bd ready                # Find available work
bd show <id>            # View issue details
bd update <id> --claim  # Claim work
bd close <id>           # Complete work
bd prime                # Refresh Beads context
```

### Rules

- Use `bd` for all task tracking; do not create markdown TODO lists.
- Run `bd prime` when Beads context is missing or stale. Codex 0.129.0+ can load Beads context automatically through native hooks; use `/hooks` to inspect or toggle them.
- Keep persistent project memory in Beads via `bd remember`; do not create ad hoc memory files.

**Architecture in one line:** issues live in a local Dolt DB; sync uses `refs/dolt/data` on your git remote; `.beads/issues.jsonl` is a passive export. See https://github.com/gastownhall/beads/blob/main/docs/core-concepts/sync-concepts.md for details and anti-patterns.
<!-- END BEADS CODEX SETUP -->

<!-- BEGIN BEADS INTEGRATION v:1 profile:minimal hash:1105d646 -->
## Beads Issue Tracker

This project uses **bd (beads)** for issue tracking. Run `bd prime` to see full workflow context and commands.

### Quick Reference

```bash
bd ready              # Find available work
bd show <id>          # View issue details
bd update <id> --claim  # Claim work
bd close <id>         # Complete work
```

### Rules

- Use `bd` for ALL task tracking — do NOT use TodoWrite, TaskCreate, or markdown TODO lists
- Run `bd prime` for detailed command reference and session close protocol
- Use `bd remember` for persistent knowledge — do NOT use MEMORY.md files

**Architecture in one line:** issues live in a local Dolt DB; sync uses `refs/dolt/data` on your git remote; `.beads/issues.jsonl` is a passive export. See https://github.com/gastownhall/beads/blob/main/docs/core-concepts/sync-concepts.md for details and anti-patterns.

## Agent Context Profiles

The managed Beads block is task-tracking guidance, not permission to override repository, user, or orchestrator instructions.

- **Conservative (default)**: Use `bd` for task tracking. Do not run git commits, git pushes, or Dolt remote sync unless explicitly asked. At handoff, report changed files, validation, and suggested next commands.
- **Minimal**: Keep tool instruction files as pointers to `bd prime`; use the same conservative git policy unless active instructions say otherwise.
- **Team-maintainer**: Only when the repository explicitly opts in, agents may close beads, run quality gates, commit, and push as part of session close. A current "do not commit" or "do not push" instruction still wins.

## Session Completion

This protocol applies when ending a Beads implementation workflow. It is subordinate to explicit user, repository, and orchestrator instructions.

1. **File issues for remaining work** - Create beads for anything that needs follow-up
2. **Run quality gates** (if code changed) - Tests, linters, builds
3. **Update issue status** - Close finished work, update in-progress items
4. **Handle git/sync by active profile**:
   ```bash
   # Conservative/minimal/default: report status and proposed commands; wait for approval.
   git status

   # Team-maintainer opt-in only, unless current instructions forbid it:
   git pull --rebase
   git push
   git status
   ```
5. **Hand off** - Summarize changes, validation, issue status, and any blocked sync/commit/push step

**Critical rules:**
- Explicit user or orchestrator instructions override this Beads block.
- Do not commit or push without clear authority from the active profile or the current user request.
- If a required sync or push is blocked, stop and report the exact command and error.
<!-- END BEADS INTEGRATION -->


## پیش از شروع هر کار

- `bd ready` و `bd show <id>` را اجرا و وضعیت، وابستگی‌ها و شواهد کارت را بررسی کن.
- با `git log --grep` و جست‌وجوی Beads مطمئن شو کار قبلاً انجام یا منتشر نشده است.
- ابتدا تست‌های موجود همان مسیر را اجرا و نتیجه را ثبت کن؛ نبود تست یا مانع اجرا را گزارش کن.
- از اسکیل [.agents/skills/erp-task-start/SKILL.md](.agents/skills/erp-task-start/SKILL.md) استفاده کن.

## ممنوع‌ها

- بازنویسی کد منتشرشده، مگر با بازتولید پس‌رفت.
- انجام دوبارهٔ کارت بسته.
- بستن کارت بدون مدرک commit و تست؛ حذف از دامنه با تصمیم صریح مالک و ثبت دلیل، اتمام کار نیست.
- بستن والد با اتمام یک فرزند.
- push یا انتشار بدون تأیید صریح مالک.
- ساخت داده، کد کالا یا BOM حدسی.

## تصمیم‌های نهایی مالک ۱۴۰۵/۰۸/۰۶

- رمز حداقل ۶ کاراکتر، بدون اجبار به تغییر رمز.
- QC فعلاً اطلاعاتی است و جلوی عملیات را نمی‌گیرد.
- بکاپ روزانهٔ واقعی از دادهٔ زنده اجباری است و باید حفظ شود.
- انتقال به Codex Cloud و اثبات انتشار بدون قطعی از دامنه حذف شده‌اند و دوباره پیشنهاد نشوند.

## پایان هر کار

- تست‌های مسیر و پس‌رفت را اجرا و نتیجه را ثبت کن.
- یک commit کوچک محلی بساز و کارت Beads را با هش commit و مدرک به‌روزرسانی کن؛ محدودیت‌های جاری مالک مقدم‌اند.
