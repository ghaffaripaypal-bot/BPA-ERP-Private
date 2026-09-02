# Durable implementation handoff — `hotfix/auth-read-boundary-v01916`

## نتیجه

وضعیت این بسته پیش از Final Review: **PASS محلی**. مبنای شاخه پیش از correction برابر `a576e14aef14525b12cdb93b84a50ecaf8142e08` بود. هیچ push، deploy، Production/Cloudflare، remote D1، migration execution، backup، Kavkan، master، reset یا version bump انجام نشده است.

## دامنه اصلاح A–E

- `app/api/catalog/route.ts`: فقط insert تصمیم تجاریِ `f17d57f` برای شناسه/کد بدون خط تیره‌ی `PRD-BPO12` / `BPO12` حذف شد. seedهای legacy موجود `BPO-5`, `BPO-10`, `BPO-12` و action صریح و admin-onlyِ `initialize-catalog-v1` حفظ شدند؛ GET همچنان authenticated و read-only است.
- `app/api/production-orders/route.ts`, `production-plans/route.ts`, `warehouses/route.ts`: فقط importهای مرده‌ی `getD1` حذف شدند.
- `app/api/workflow-records/route.ts`: helper و SQLهای runtime schema مرده که پس از مهاجرت GET/POST به `getRuntimeD1()` دیگر هیچ caller نداشتند حذف شدند. رفتار normalized Inspection و migration `0045` دست‌نخورده است.
- `tests/runtime-schema-boundary.test.mjs`: regression دقیق عدم حضور `PRD-BPO12`/`BPO12` و بقای سه seed legacy و action مجاز افزوده شد؛ RED روی HEAD اولیه و GREEN پس از اصلاح ثبت شد.
- `tests/purchase-focus.browser.test.mjs`: fixture از `vite.config.ts` production جدا شد (`configFile: false`) تا به‌جای redirect برنامه، HTML fixture واقعی را تست کند؛ دو browser test در یک اجرای serial پاس شدند.

## INCLUDE / EXCLUDE / SUPERSEDED

- ۹ منبع INCLUDE پیاده‌سازی قبلی حفظ شده‌اند: `45816ef`, `90f0fdf`, `e39126a`, `a9c84bc`, `b10f091`, `5af293e`, `ab9c461`, `7411d0f` و رفتار shell تأییدشده‌ای که اکنون با `a5f0a3b` اعمال شده است. تست‌های approved از `4177ff9` نیز در `05418cc` باقی مانده‌اند.
- EXCLUDE دقیق `f17d57f`: هیچ literal دقیق `PRD-BPO12` یا `BPO12` در `app/api/catalog/route.ts` نیست؛ هیچ `tests/catalog-optical-bootstrap.test.mjs` و هیچ Product-code migration fixture به candidate افزوده نشده است.
- SUPERSEDED: مسیر SSR قدیمی `4177ff9` دوباره port نشده و نتیجه‌ی asset-first موجود `a5f0a3b` حفظ شده است. hotfix قدیمی `03f4576` نیز re-port نشده؛ مرز جدید `ab93a9d` و bounded notification read در `a576e14` مرجع candidate هستند.
- اثبات ماشینی: تست `excluded f17d57 BPO12 bootstrap decision is absent without removing legacy Optical seeds` و تست `UX-015 six Dossier GETs and Auth reads contain no DDL or bootstrap seed` هر دو PASS هستند.

## Lint

- gate کاندید tracked: ESLint روی `git ls-files` با پسوندهای source، به‌علاوه دو فایل جدید candidate؛ **۰ error**. warningهای موجود `<img>` تغییر نکردند.
- اجرای script عمومی `npm run lint` به‌علت scan کردن artifactهای local/untracked که در ignore فعلی نیستند، baseline noise دارد: `.tmp-bpa-audit/**` و `.wrangler-upload-fixed/**`. این artifactها و دو فایل untracked اولیه (`IDEA.md`, `app/lib/production-inspection.d.mts`) ویرایش یا حذف نشدند. چهار خطای tracked گزارش‌شده رفع شدند.
- مدیر بسته `pnpm` در PATH این terminal موجود نبود؛ script یکسان repository با `npm run lint` و اجرای مستقیم ESLint روی candidate اجرا شد. dependencyها از lock/store موجود استفاده شدند.

## A/B محلی — روش

- A: commit `649d46b` (current-master/0045 base پیش از hotfix). B: working tree اصلاح‌شده.
- runner قابل تکرار: `node scripts/benchmark-auth-read-boundary.mjs`؛ خروجی خام: `docs/operations/auth-read-boundary-v01916-benchmark.json`.
- Node `v22.23.2`, Windows x64. handler واقعی GET هر شش route با D1 instrumented synthetic اجرا شد. auth برای هر request دو read statement دارد. اعداد sequential، median از ۲۱ batch پس از warm-up هستند؛ هر batch representative شامل ۵۰ request است تا granularity شمارنده CPU ویندوز به ازای request کاهش یابد.
- write یعنی statement با verb تغییر‌دهنده؛ rows مجموع rowهای بازگردانده‌شده از D1 mock است؛ response bytes طول UTF-8 body است.

### Representative A

| endpoint | CPU ms | wall ms | D1 statements | writes | rows | response bytes | HTTP |
|---|---:|---:|---:|---:|---:|---:|---:|
| `notifications` | 0 | 0.149 | 8 | 3 | 101 | 12299 | 200 |
| `production-plans` | 0.300 | 0.183 | 7 | 3 | 81 | 30221 | 200 |
| `production-orders` | 0.320 | 0.360 | 12 | 7 | 101 | 34146 | 200 |
| `workflow-records` | 0.640 | 0.649 | 36 | 26 | 401 | 105527 | 200 |
| `warehouses` | 1.240 | 1.229 | 129 | 117 | 406 | 96739 | 200 |
| `catalog` | 0.620 | 0.596 | 278 | 266 | 266 | 42548 | 200 |
| **six-concurrent aggregate** | 0 | 2.594 | 470 | 422 | 1356 | 321480 | 200,200,200,200,200,200 |

### Representative B (patched)

| endpoint | CPU ms | wall ms | D1 statements | writes | rows | response bytes | HTTP |
|---|---:|---:|---:|---:|---:|---:|---:|
| `notifications` | 0 | 0.076 | 3 | 0 | 101 | 12299 | 200 |
| `production-plans` | 0 | 0.140 | 3 | 0 | 81 | 30221 | 200 |
| `production-orders` | 0.320 | 0.264 | 4 | 0 | 101 | 34146 | 200 |
| `workflow-records` | 0.620 | 0.570 | 9 | 0 | 401 | 105527 | 200 |
| `warehouses` | 1.240 | 1.167 | 9 | 0 | 325 | 96739 | 200 |
| `catalog` | 0.320 | 0.415 | 5 | 0 | 261 | 42548 | 200 |
| **six-concurrent aggregate** | 0 | 2.610 | 33 | 0 | 1270 | 321480 | 200,200,200,200,200,200 |

### Synthetic large A

| endpoint | CPU ms | wall ms | D1 statements | writes | rows | response bytes | HTTP |
|---|---:|---:|---:|---:|---:|---:|---:|
| `notifications` | 0 | 0.074 | 8 | 3 | 101 | 12299 | 200 |
| `production-plans` | 15 | 13.035 | 7 | 3 | 8001 | 3068681 | 200 |
| `production-orders` | 0 | 2.665 | 12 | 7 | 2301 | 306066 | 200 |
| `workflow-records` | 63 | 67.550 | 36 | 26 | 36201 | 9201329 | 200 |
| `warehouses` | 1000 | 994.863 | 8049 | 8037 | 30652 | 5073379 | 200 |
| `catalog` | 62 | 57.836 | 278 | 266 | 26006 | 4477388 | 200 |
| **six-concurrent aggregate** | 1468 | 1397.952 | 8390 | 8342 | 103262 | 22139142 | 200,200,200,200,200,200 |

### Synthetic large B

| endpoint | CPU ms | wall ms | D1 statements | writes | rows | response bytes | HTTP |
|---|---:|---:|---:|---:|---:|---:|---:|
| `notifications` | 0 | 0.080 | 3 | 0 | 101 | 12299 | 200 |
| `production-plans` | 16 | 12.641 | 3 | 0 | 8001 | 3068681 | 200 |
| `production-orders` | 0 | 2.967 | 4 | 0 | 2301 | 306066 | 200 |
| `workflow-records` | 62 | 58.729 | 9 | 0 | 36201 | 9201329 | 200 |
| `warehouses` | 985 | 1012.021 | 9 | 0 | 22651 | 5073379 | 200 |
| `catalog` | 109 | 46.456 | 5 | 0 | 26001 | 4477388 | 200 |
| **six-concurrent aggregate** | 1423 | 1367.754 | 33 | 0 | 95256 | 22139142 | 200,200,200,200,200,200 |

## محدودیت stress بزرگ

fixture بزرگ، ۱۰۰ برابر synthetic و عمداً خارج از اندازه representative است. در B، endpointهای unbounded/large-payload شامل `production-plans`, `workflow-records`, `warehouses`, و `catalog` از ۱۰ms عبور کردند؛ این نتیجه محدودیت ظرفیت/صفحه‌بندی را نشان می‌دهد و ادعای Cloudflare ندارد. **Cloudflare error 1102 نه محلی و نه remote اجرا یا بازتولید نشده است.** این آزمایش D1 واقعی، network latency، Worker isolate billing یا production data را اندازه‌گیری نمی‌کند.

## Gateهای نهایی

- combined full suite: `node --test --test-concurrency=1 tests/*.test.mjs`
- browser proof در همان run: `production-interaction.browser.test.mjs` و `purchase-focus.browser.test.mjs`
- repository tests/build: `npm run test` و final `npm run build`
- tracked candidate lint: direct ESLint file set
- whitespace: `git diff --check`

نتیجه gateها: combined full suite برابر `97/97 PASS` (هر دو browser test در همان run)، repository test برابر `63/63 PASS`، benchmark موفق، و corrective commit با عنوان `fix: close auth read boundary review blockers` ایجاد می‌شود. شاخه عمداً push نشده است.
