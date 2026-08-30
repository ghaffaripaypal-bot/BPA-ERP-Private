# اصلاح کنترل‌شده schema زمان اجرا

این runbook مرز `UX-015` را برای routeهای allowlist ثبت می‌کند. هدف migration
`drizzle/0044_controlled_runtime_schema.sql` انتقال آخرین تغییرات schema از مسیر
درخواست عادی به زنجیره migration نسخه‌دار است. جدول‌ها و indexهای قبلی این
routeها در migrationهای `0000` تا `0043` وجود دارند؛ `0044` فقط ستون‌های
runtime-only باقیمانده، default ثابت آن‌ها و index یکتای idempotency خرید را
اضافه می‌کند.

## دامنه migration

| جدول | افزوده‌های 0044 |
|---|---|
| `factory_users` | `mobile TEXT NOT NULL DEFAULT ''`، `last_seen_at TEXT NOT NULL DEFAULT ''` |
| `bom_revisions` | `bom_name TEXT NOT NULL DEFAULT ''` |
| `bom_lines` | `catalog_item_id TEXT NOT NULL DEFAULT ''` |
| `production_orders` | `completed_date`، `completed_by_name` و `closed_at` همگی `TEXT NOT NULL DEFAULT ''` |
| `purchase_requests` | `approval_comment`، `attachment_name`، `attachment_type`، `attachment_data` و `idempotency_key` همگی `TEXT NOT NULL DEFAULT ''` |
| index | `idx_purchase_request_requester_idempotency` روی requester و کلید غیرخالی |

`ALTER TABLE ... ADD COLUMN` با default ثابت، ردیف‌های موجود را حذف یا بازنویسی
نمی‌کند و برای ردیف‌های قبلی مقدار سازگار ایجاد می‌کند. SQLite/D1 دستور قابل
اتکای `ADD COLUMN IF NOT EXISTS` ندارد؛ بنابراین شرط ادامه، تأیید schema دقیق
در Preflight است. اگر حتی یکی از ستون‌های بالا از قبل وجود داشت، apply متوقف
می‌شود و 0044 نباید دستی ویرایش، تکه‌تکه یا با نادیده‌گرفتن خطا اجرا شود.

## Data bootstrap boundary

GET/Auth عادی هیچ Seed یا اصلاح Master Data اجرا نمی‌کند. مقداردهی کاتالوگ خالی
فقط از POST صریح `initialize-catalog-v1` در Route کاتالوگ، با Session معتبر،
مجوز و Audit انجام می‌شود؛ این Action در Batch حاضر اجرا نشده است. Helper ابتدا
تعداد Product را می‌خواند و روی Catalog غیرخالی کاملاً no-op است؛ تست Optical
هم empty و non-empty را از Helper واقعی پوشش می‌دهد.

Provisioning کاربران در Database کاملاً خالی عمداً به این Migration اضافه نشده
است، چون PIN/Identity/Role Master نیازمند Approval و منبع تأییدشده جداست. محیط‌های
موجود ردیف‌های User را حفظ می‌کنند و Auth read دیگر آن‌ها را Seed/Update نمی‌کند؛
برای نصب کاملاً تازه، Identity bootstrap یک Controlled Batch مستقل است.

## Local Preflight

این مراحل باید در checkout تمیز و در یک state محلی جدا انجام شوند. مسیر
`--persist-to` خارج از state روزمره پروژه است؛ حذف state موجود لازم نیست.

```powershell
pnpm exec wrangler --version
$Bpa0044Local = Join-Path $env:TEMP "bpa-erp-0044-preflight"
pnpm exec wrangler d1 migrations list bpa-erp-db --local --config wrangler.jsonc --persist-to $Bpa0044Local
pnpm exec wrangler d1 migrations apply bpa-erp-db --local --config wrangler.jsonc --persist-to $Bpa0044Local
pnpm exec wrangler d1 migrations list bpa-erp-db --local --config wrangler.jsonc --persist-to $Bpa0044Local
pnpm exec wrangler d1 execute bpa-erp-db --local --config wrangler.jsonc --persist-to $Bpa0044Local --command "PRAGMA table_info(factory_users); PRAGMA table_info(bom_revisions); PRAGMA table_info(bom_lines); PRAGMA table_info(production_orders); PRAGMA table_info(purchase_requests); PRAGMA index_list(purchase_requests);"
```

پذیرش local یعنی migrationها بدون خطا اعمال شوند، فهرست pending خالی شود، تمام
ستون‌های جدول بالا با `notnull=1` و default مورد انتظار دیده شوند و index خرید
وجود داشته باشد. سپس پنج تست متمرکز، suite کامل، lint هدفمند و build اجرا می‌شوند.

## Backup prerequisite برای اجرای remote آینده

اجرای remote یک اقدام مستقل و نیازمند مجوز صریح است. پیش از آن، operator باید
هویت حساب و نام DB را تأیید کند، pending migrationها را ببیند و export کامل
schema+data را در مسیر امن خارج از Git بگیرد:

```powershell
pnpm exec wrangler whoami
pnpm exec wrangler d1 migrations list bpa-erp-db --remote --config wrangler.production.jsonc
$BpaD1BackupRoot = Join-Path $env:USERPROFILE "BPA-Backups\D1"
New-Item -ItemType Directory -Force -Path $BpaD1BackupRoot
$BpaD1Backup = Join-Path $BpaD1BackupRoot "bpa-erp-db-before-0044.sql"
pnpm exec wrangler d1 export bpa-erp-db --remote --config wrangler.production.jsonc --output $BpaD1Backup
Get-Item $BpaD1Backup
Get-FileHash -Algorithm SHA256 $BpaD1Backup
```

فایل export، اندازه غیرصفر و SHA-256 آن باید در evidence عملیاتی خارج از Git
ثبت شوند. همچنین schema remote باید جداگانه خوانده شود. اگر هر ستون هدف 0044
از قبل وجود داشت یا `0044` تنها pending migration نبود، forward apply ممنوع است
تا migration سازگار با همان snapshot در batch جدا طراحی و دوباره local آزمایش شود.

## Forward apply در batch مجاز آینده

فقط پس از PASS شدن Preflight، تأیید backup و مجوز صریح Production/D1:

```powershell
pnpm exec wrangler d1 migrations apply bpa-erp-db --remote --config wrangler.production.jsonc
pnpm exec wrangler d1 migrations list bpa-erp-db --remote --config wrangler.production.jsonc
pnpm exec wrangler d1 execute bpa-erp-db --remote --config wrangler.production.jsonc --command "PRAGMA table_info(factory_users); PRAGMA table_info(bom_revisions); PRAGMA table_info(bom_lines); PRAGMA table_info(production_orders); PRAGMA table_info(purchase_requests); PRAGMA index_list(purchase_requests);"
```

پس از apply باید count ردیف پنج جدول با preflight برابر باشد، ستون‌ها/defaultها و
index تأیید شوند و routeهای allowlist فقط با نقش و viewport مقرر smoke شوند.

## Rollback / restore strategy

0044 فقط ستون و index اضافه می‌کند؛ rollback با `DROP COLUMN` یا ویرایش دستی
`d1_migrations` مجاز نیست. اگر apply شکست بخورد، Wrangler همان migration ناموفق
را rollback می‌کند و migrationهای موفق قبلی باقی می‌مانند. اگر apply موفق شود
ولی صحت داده یا routeها رد شود، نوشتن برنامه متوقف، deployment سازگار قبلی حفظ
و recovery از export کاملِ prerequisite در یک D1 جایگزین انجام می‌شود. سپس binding
فقط پس از تطبیق schema، count و نمونه داده، در اقدام Production مستقل جابه‌جا
می‌شود. Time Travel یا restore مستقیم نیز فقط با مجوز صریح و ثبت timestamp قبل
از migration قابل استفاده است؛ export مستقل همچنان prerequisite باقی می‌ماند.

## Deferred routes و مرز این batch

routeهای خارج از allowlist که هنوز runtime DDL یا seed دارند deferred هستند و
در این batch تغییر نمی‌کنند. این سند مجوز پاک‌سازی آن‌ها، تغییر master data،
reset، deploy یا migration دیگری نیست.

در این batch زنجیره migration `0000` تا `0044` یک‌بار روی state موقت و ایزوله
Local اجرا شد و PASS گرفت؛ سپس فقط با `SELECT` و `PRAGMA` ستون/idempotency index
بررسی شد. هیچ فرمان remote، Production/D1 write، backup remote، deploy، stage،
commit یا push انجام نشد. فرمان‌های بخش remote صرفاً runbook اجرای آینده‌اند.
