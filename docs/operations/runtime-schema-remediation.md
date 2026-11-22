# اصلاح کنترل‌شده‌ی schema زمان اجرا

این runbook مرز `UX-015` و راهبرد دو baseline برای migrationهای `0043` و `0044` را ثبت می‌کند. GET/Auth عادی نباید DDL، seed یا bootstrap اجرا کند. هر اجرای Production/D1 یک اقدام مستقل و نیازمند مجوز صریح است؛ این بسته فقط Source، Migration، Test و Doc محلی را تغییر می‌دهد.


## سازگاری شاخهٔ محلی release-next — ۲ نوامبر ۲۰۲۶

در زنجیرهٔ ادغام‌شده، مالک ایجاد `bom_revisions.bom_name` و `bom_lines.catalog_item_id` فقط migration `0118` است؛ دو ALTER تکراری از `0044` fresh حذف شدند. فایل `0118` و مسیر production-drift تغییر نکرده‌اند. شرح Fresh در بخش تاریخی زیر مربوط به baseline اولیه است؛ در زنجیرهٔ فعلی، 0044 نُه ستون قدیمی دیگر و مرز idempotency را نصب می‌کند و دو ستون BOM در 0118 اضافه می‌شوند. fixture مسیر drift همچنان وجود تمام یازده ستون تاریخی را شبیه‌سازی و حفظ هشت ردیف تجاری را بررسی می‌کند.

این اصلاح فقط محلی است؛ migration، بکاپ، push یا انتشار روی محیط واقعی اجرا نشده است.

## علت و راهبرد

یازده ستون زیر در migrationهای `0000` تا `0042` وجود نداشتند و فقط توسط DDL قدیمی زمان اجرا ساخته می‌شدند:

| جدول | ستون‌های runtime-only |
|---|---|
| `factory_users` | `mobile`، `last_seen_at` |
| `bom_revisions` | `bom_name` |
| `bom_lines` | `catalog_item_id` |
| `production_orders` | `completed_date`، `completed_by_name`، `closed_at` |
| `purchase_requests` | `approval_comment`، `attachment_name`، `attachment_type`، `attachment_data` |

SQLite/D1 دستور قابل اتکای `ADD COLUMN IF NOT EXISTS` یا DDL شرطی پویا ندارد. خطای duplicate نیز نباید catch/ignore شود. بنابراین دو مسیر صریح و نسخه‌دار داریم:

- **Fresh:** مسیر استاندارد `drizzle/`؛ فایل 0044 همه‌ی یازده ستون، `idempotency_key`، index جزئی و marker برابر `fresh-chain` را اضافه می‌کند.
- **Production-drift:** مسیر `drizzle-production-drift/` با config اختصاصی `wrangler.migrations.production-drift.jsonc`؛ 0043 آن بایت‌به‌بایت با 0043 canonical یکسان است و 0044 فقط `idempotency_key`، index جزئی و marker برابر `production-runtime-drift` را اضافه می‌کند.

هر دو marker در جدول `schema_migration_baselines` با logical version یکسان `0044-controlled-runtime-schema` ثبت می‌شوند. نام migration ثبت‌شده توسط Wrangler به‌علاوه‌ی این metadata مشخص می‌کند کدام baseline اعمال شده است. اجرای دوباره‌ی مستقیم SQL قرارداد نیست؛ Wrangler migration اعمال‌شده را بر اساس نام دوباره اجرا نمی‌کند.

## Preflight فقط‌خواندنی و انتخاب مسیر

پیش از هر backup یا apply، نام DB، فهرست migrationهای اعمال‌شده/pending، ستون‌های پنج جدول، indexها، marker و count جدول‌های تجاری باید فقط با `migrations list`، `PRAGMA` و `SELECT` خوانده و در evidence ثبت شوند. مسیر هرگز در Production به‌صورت خودکار حدس زده نمی‌شود.

قانون انتخاب:

- اگر یازده ستون runtime-only، `idempotency_key` و index همگی غایب‌اند و زنجیره از ابتدا ساخته می‌شود: **Fresh**.
- اگر migrationهای framework تا `0042` اعمال شده‌اند، هر یازده ستون runtime-only حاضرند و فقط `purchase_requests.idempotency_key` و `idx_purchase_request_requester_idempotency` غایب‌اند: **Production-drift**.
- هر ترکیب دیگر، marker موجود/متناقض، pending غیرمنتظره یا اختلاف count: **STOP**؛ نه apply، نه ویرایش `d1_migrations` و نه catch/ignore.

Production فعلی طبق preflight تأییدشده در baseline دوم است؛ بنابراین فقط config drift برای آن مجاز است و `drizzle/0044_controlled_runtime_schema.sql` خام هرگز نباید روی Production فعلی اعمال شود.

## Local Preflight ایزوله

برای Fresh یک state یکتای جدید بسازید، apply و rerun/list را با config استاندارد اجرا کنید و state را برای evidence حذف نکنید:

```powershell
$BpaFreshState = Join-Path $env:TEMP ("bpa-0044-fresh-" + [guid]::NewGuid().ToString("N"))
pnpm exec wrangler d1 migrations apply bpa-erp-db --local --config wrangler.jsonc --persist-to $BpaFreshState
pnpm exec wrangler d1 migrations apply bpa-erp-db --local --config wrangler.jsonc --persist-to $BpaFreshState
pnpm exec wrangler d1 migrations list bpa-erp-db --local --config wrangler.jsonc --persist-to $BpaFreshState
pnpm exec wrangler d1 execute bpa-erp-db --local --config wrangler.jsonc --persist-to $BpaFreshState --command "PRAGMA table_info(factory_users); PRAGMA table_info(bom_revisions); PRAGMA table_info(bom_lines); PRAGMA table_info(production_orders); PRAGMA table_info(purchase_requests); PRAGMA index_list(purchase_requests); SELECT logical_version, baseline_marker FROM schema_migration_baselines;"
```

برای Production-like drift، در یک state یکتای دیگر ابتدا فقط `0000` تا `0042` را با migration directory/config موقت اعمال کنید. سپس دقیقاً یازده `ALTER` canonical را بدون `idempotency_key` اجرا کنید، فقط هشت ردیف synthetic معتبر خرید و candidate مصنوعی `ITM-E72434FC` با barcode خالی بسازید، و config drift را اعمال کنید. هیچ clone یا داده‌ی Production استفاده نمی‌شود؛ فایل‌های temp و state برای evidence حذف نشوند.

```powershell
$BpaDriftState = Join-Path $env:TEMP ("bpa-0044-drift-" + [guid]::NewGuid().ToString("N"))
# temp config/directory contains canonical 0000..0042 only
pnpm exec wrangler d1 migrations apply bpa-erp-db --local --config $BpaThrough0042Config --persist-to $BpaDriftState
# execute the eleven canonical runtime ALTER statements and synthetic INSERT statements only
pnpm exec wrangler d1 migrations apply bpa-erp-db --local --config wrangler.migrations.production-drift.jsonc --persist-to $BpaDriftState
pnpm exec wrangler d1 migrations apply bpa-erp-db --local --config wrangler.migrations.production-drift.jsonc --persist-to $BpaDriftState
pnpm exec wrangler d1 migrations list bpa-erp-db --local --config wrangler.migrations.production-drift.jsonc --persist-to $BpaDriftState
```

پذیرش Local شامل این موارد است: pending خالی؛ حفظ دقیق هشت ردیف و ستون‌های تجاری؛ no-op بودن 0043 برای barcode خالی؛ حضور یازده ستون قدیمی، idempotency و index؛ marker صحیح؛ هم‌زیستی کلیدهای خالی؛ رد کلید غیرخالی تکراری برای requester یکسان؛ و پذیرش همان کلید برای requester متفاوت.

## ترتیب اجرای آینده در Production

این ترتیب قابل جابه‌جایی نیست:

1. **Schema preflight:** فقط‌خواندنی؛ migration list، `PRAGMA`، marker و countها ثبت شوند.
2. **Choose track:** نتیجه‌ی preflight با قواعد بالا تطبیق و انتخاب Fresh یا Production-drift به‌صورت صریح ثبت شود. برای Production فعلی فقط `wrangler.migrations.production-drift.jsonc`.
3. **Backup gate:** export کامل schema+data در مسیر امن خارج Git، اندازه‌ی غیرصفر، SHA-256، timestamp و امکان بازیابی تأیید شود. بدون backup معتبر STOP.
4. **Apply 0043/0044:** فقط با مجوز جدید Production/D1 و config انتخاب‌شده. `d1_migrations` هرگز دستی تغییر نکند.
5. **Schema/count verification:** migration list، marker، ستون/default/index، count همه‌ی جدول‌های درگیر و نمونه‌های ازپیش‌ثبت‌شده با preflight تطبیق داده شوند.
6. **Source deploy:** اقدامی مستقل؛ فقط commit تأییدشده و config عادی deploy، نه config migration-only.
7. **Smoke:** Login/Auth و routeهای allowlist با نقش و viewport مقرر؛ نبود `RUNTIME_SCHEMA_MISSING`، خطای 5xx، DDL یا seed زمان خواندن ثبت شود.

فرمان apply آینده برای Production فعلی، فقط پس از مجوز صریح و عبور gateها:

```powershell
pnpm exec wrangler d1 migrations apply bpa-erp-db --remote --config wrangler.migrations.production-drift.jsonc
pnpm exec wrangler d1 migrations list bpa-erp-db --remote --config wrangler.migrations.production-drift.jsonc
```

## Backup و Rollback / recovery

قبل از apply، export کامل باید خارج از repository نگه‌داری شود و hash/size/timestamp آن در evidence عملیاتی ثبت شود. 0044ها فقط schema را توسعه می‌دهند؛ `DROP COLUMN`، `DROP TABLE`، حذف داده، ویرایش دستی `d1_migrations` یا نادیده‌گرفتن duplicate مجاز نیست.

- اگر migration داخل transaction شکست خورد، اجرای source/deploy متوقف و وضعیت Wrangler/marker/countها فقط‌خواندنی ثبت شود.
- اگر apply موفق بود ولی verification یا smoke رد شد، writeها متوقف و deployment قبلی سازگار حفظ می‌شود.
- recovery داده فقط از export تأییدشده در یک D1 جایگزین یا Time Travel با مجوز مستقل انجام می‌شود؛ binding تنها پس از تطبیق schema، count و نمونه‌ها تغییر می‌کند.

## Data bootstrap و محدوده deferred

GET/Auth عادی هیچ seed یا اصلاح Master Data انجام نمی‌دهد. مقداردهی کاتالوگ خالی فقط از action صریح و مجاز `initialize-catalog-v1` با audit انجام می‌شود. routeهای خارج allowlist که runtime DDL یا seed دارند deferred و خارج از این batch هستند. این سند مجوز deploy، reset، R2/D1 write، backup remote یا هیچ اقدام Production نیست.


## پاک‌سازی fixtureهای ستون‌های موجود و مقدار ردیف BOM — ۲ نوامبر ۲۰۲۶

fixtureهای پس از زنجیرهٔ کامل migration دیگر mobile، last_seen_at یا تاریخ‌های تکمیل سفارش را با ALTER دوباره نمی‌سازند؛ مالک schema همان migrationهای موجود است و هیچ فایل migration در این اصلاح تغییر نکرد. در مسیر افزودن ردیف BOM، مقدار اعتبارسنجی‌شده با همان متن ورودی ذخیره می‌شود؛ کسر، ارقام فارسی/عربی و دقت اعشار حفظ می‌شوند، همانند مسیر ویرایش. کنترل مقدار مثبت، قفل نسخه، تعارض و تاریخچه تغییر نکردند. ۱۲۰ آزمون مرتبط محلی موفق شدند؛ این یادداشت مجوز push، انتشار یا عملیات زنده نیست.

مهاجرت ۰۱۴۲ جدول‌های گزارش و جریمه را فراهم می‌کند. مهاجرت ۰۱۴۵ جدول یادآور را در میزبان‌های قبلی تکمیل می‌کند و در صورت نیاز، ستون جریمهٔ روزانه را با مقدار اولیهٔ صفر به جدول موجود حقوق می‌افزاید. ثبت و دریافت فایل گزارش و کارهای زمان‌بندی گزارش به این ساختار تکیه دارند.
