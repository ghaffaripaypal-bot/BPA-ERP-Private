<div dir="rtl" style="font-family:Vazir,sans-serif;text-align:right">

## Spec Compliance

- **✅ Spec compliant — دامنه محلی کارت .4.2.3.** مبنا `84876ea8`، سر `b6d5fcaf`؛ دو commit بسته: `3cf77afb` و `b6d5fcaf`. الزام مستقل‌بودن هویت محصول از BOM در `app/page.tsx:5054` و `app/api/production-plans/route.ts:204`، `:222`، `:242` اجرا شده؛ نام ارسالی کلاینت مبنای انتخاب نیست.
- **✅ انتخاب موجود و فعال در ثبت جدید:** `app/api/production-plans/route.ts:38` و `:44` هم validation اولیه و هم guard نام/فعال‌بودن را دارند؛ guardهای گروهی `:210` و تکی/BOM `:240` داخل همان batch اعلان هستند. خارج از diff، ریسک اتمی‌بودن را فقط در `app/lib/monthly-plan-notification.mjs:18` بررسی کردم: guard گیرنده، guard محصول، INSERTها و اعلان یک batch دارند. آزمون race واقعی SQLite در `tests/monthly-product-id.test.mjs:13` موجود است.
- **✅ هویت جدید در تعارض نامشخص، هویت تاریخی محفوظ:** `app/lib/report-plan-scope.mjs:60` تعارض تاریخی والد A/فرزند B را به A همراه issue محدود می‌کند؛ `:65` تا `:71` برای شناسه صریح نامعتبر یا تعارض/زنجیره ناقص، هیچ fallback به نام/BOM ندارد. `:81` و `:94` شناسه خام و نتیجه JOIN محصول موجود را جدا در provenance می‌فرستند؛ `tests/monthly-product-id.test.mjs:14` تا `:28` رفتار تفکیک‌شده را پوشش می‌دهد.
- **✅ migration افزایشی و بدون backfill:** `drizzle/0117_monthly_plan_product.sql:3` و mirror میزبان فقط ستون nullable/FK می‌افزایند؛ ثبت runner در `deployment/node-host/release-migrations.mjs:37` و بررسی شکل موجود در `:91` تا `:97` است. دو اجرا، سلول‌های قبلی، schema اشیای دیگر، NULL تاریخی و integrity در `tests/monthly-product-migration.test.mjs:9` تا `:17` کنترل می‌شوند. شمار ۱۶۲ جدول شامل جدول‌های خالی است؛ نمایندگی داده واقعی اثبات نمی‌شود.
- **✅ مجوز، حریم، اعلان و ویرایش/بستن محفوظ:** خارج از diff فقط به علت برش context، `app/api/production-plans/route.ts:131` تا `:194` بررسی شد. auth/مجوز پیش از schema/write انجام می‌شود؛ UPDATE/close ستون هویت را تغییر نمی‌دهند و audit قبلی باقی است. assertionهای تجاری قدیمی اعلان حذف نشده‌اند: `tests/monthly-plan-notification.test.mjs:15` تا `:18`.
- **✅ ریسک read identity در برابر write validation:** JOIN گزارش در `app/lib/report-plan-scope.mjs:83` فقط وجود master را می‌سنجد؛ فعال‌بودن/نام فعلی شرط خواندن تاریخ نیست. این تفاوت صحیح است: غیرفعال‌کردن یا تغییر نام master نباید هویت ثبت‌شده برنامه را بازطبقه‌بندی کند. guard فعال/نام در `app/api/production-plans/route.ts:44` مختص NEW writes است.
- **✅ ریسک cohort و DTO:** برای دیدن ادامه تابع بریده‌شده، فقط `app/lib/report-plan-scope.mjs:100` تا `:123` بررسی شد. هر explicit نامشخص علاوه بر issue اختصاصی، `unresolved_bom_product_id` می‌گیرد (`:72`)؛ بنابراین membershipIssues قدیمی و `cohort_complete` در `:122` و `:123` همچنان scope فیلترشده را ناقص اعلام می‌کنند. provenance از داده SQLite و JOIN واقعی ساخته می‌شود؛ validator کلاینت `app/lib/report-plan-scope-client.mjs:9` تا `:13` فقط envelope/شناسه برنامه/مقادیر را کنترل می‌کند و تضمین‌کننده اعتبار provenance نیست؛ چنین تضمینی در حکم این مرور ادعا نمی‌شود.
- **✅ ریسک registration/caller فقط به‌صورت متمرکز بررسی شد:** `deployment/node-host/server.mjs:99` runner افزایشی را در bootstrap اجرا می‌کند؛ `scripts/lib/liara-release-intent.mjs:6` و `:7` manifest/requiredMigrations را از همان registry می‌سازند. `db/runtime-schema.ts:3` getter است و schema مستقل دیگری ندارد؛ مسیر runtime افزوده در `app/api/production-plans/route.ts:65` موجود است. SELECT صریح قدیمی `app/api/v1/production-plans/route.ts:10` تا `:13` با ستون افزوده سازگار است و DTO آن برای expose کردن productId تغییر داده نشده است.
- **⚠️ Cannot verify from diff:** اجرا و restore کپی واقعی، شمار جاری برنامه‌های ناشناخته، پذیرش زنده نقش/نسخه و مجوز انتشار بررسی نشده‌اند؛ `output/reports-apk4/monthly-product-id-report.md:63` و `:65` این موارد را OPEN و چهار مورد ناشناخته را زمینه مشاهده ۲۷ اکتبر معرفی می‌کند. حکم فعلی فقط منبع و fixture ساختگی است.
- **⚠️ Cannot verify from diff:** برابری مرورگری کامل Reports/PPC/Progress، export اکسل/PDF و CI ریموت در این تغییر دوباره پذیرفته نشده‌اند؛ گزارش `output/reports-apk4/monthly-product-id-report.md:34` تا `:40` حدود را درست بیان می‌کند. نسخه/whitelist/guard انتشار ۰٫۲۳٫۱ تغییر نکرده‌اند؛ prerequisite ۱۱۶/۱۱۷ ناشر در `bpa_erp-lov` طبق `:65` باز است؛ این مرور مجوز یا PASS انتشار نیست.

## Strengths

- `tests/fixtures/monthly-product-api.mjs:8` تا `:29` SQLite مهاجرت‌شده، route واقعی، session cookie، permission و audit واقعی را با داده صرفاً ساختگی اجرا می‌کند؛ فقط adapter محیط DB جایگزین شده است.
- `tests/monthly-product-id.browser.test.mjs:6` تا `:11` فرم واقعی را به route/SQLite واقعی fixture متصل می‌کند، دو محصول هم‌نام را با انتخاب SYN-B تفکیک می‌کند و همان شناسه/target را در KPI عرض‌های ۱۴۴۰ و ۳۹۰ کنترل می‌کند. پاسخ جانبی Progress به‌صورت fixture خالی است و این آزمون پذیرش کل محیط عملیاتی نیست.
- `output/reports-apk4/monthly-product-bounded-green.log:67` تا `:74` شاهد ۶۵ موفق/صفر شکست/صفر کنارگذاری است؛ `monthly-product-browser-green-attempt.log:3` تا `:11` یک آزمون شامل دو عرض را ثبت کرده است. RED واقعی missing ID، migration registration و POST فاقد ID در `monthly-product-red.log:29`، `monthly-product-migration-red.log:15` و `monthly-product-browser-red.log:15` دیده می‌شود؛ خطای start_date اولیه fixture در `monthly-product-red.log:231` شاهد RED محصول نیست.
- `output/reports-apk4/monthly-product-full-gate.log:170` پایان build را ثبت می‌کند؛ آزمون کل پس از آن INTERRUPTED است و PASS محسوب نمی‌شود. `monthly-product-typecheck.log:1` فرمان tsc را دارد؛ exit0 گزارش مجری از این فایل یک‌خطی مستقلاً قابل استخراج نیست، اما زنجیره full-gate از typecheck به build رسیده است (`monthly-product-full-gate.log:1` تا `:3`).

## Issues

### Critical (Must Fix)

- موردی یافت نشد؛ مسیرهای نوشتن و resolver فوق در محدوده بسته، خطای مسدودکننده نشان ندادند (`app/api/production-plans/route.ts:210`، `:240`؛ `app/lib/report-plan-scope.mjs:65`).

### Important (Should Fix)

- موردی یافت نشد؛ migration فقط افزایشی است و assertionهای قبلی تجاری در diff تضعیف نشده‌اند (`drizzle/0117_monthly_plan_product.sql:3`؛ `tests/monthly-product-migration.test.mjs:15`).

### Minor (Nice to Have)

- **P3 — پوشش مستقیم تغییرناپذیری شناسه صریح کم است:** `tests/monthly-product-id.test.mjs:22` ابتدا شناسه برنامه را NULL می‌کند و فقط حفظ legacy unknown را در update/close می‌سنجد؛ نام آزمون حفظ «selected ID» را هم ادعا می‌کند. خود UPDATEها هویت را تغییر نمی‌دهند (`app/api/production-plans/route.ts:170`، `:186`)، بنابراین blocker نیست. یک حالت دوم با SYN-A غیرNULL و payload مخالف SYN-B اضافه شود؛ هر دو عملیات باید SYN-A را نگه دارند.
- **P3 — نویز build مستند ولی بی‌رفع است:** `output/reports-apk4/monthly-product-full-gate.log:53` تا `:56` هشدار chunk بیش از ۵۰۰KB ثبت شده است. از این بسته نسبت‌دادن ایجاد هشدار به تغییر یک‌خطی UI ممکن نیست؛ آن را به‌عنوان هشدار موجود در شواهد ثبت می‌کنم، نه شکست build یا مانع هویت محصول. بررسی اندازه bundle به گیت گسترده‌تر واگذار شود.

## Assessment

- **Task quality: Approved.** پیاده‌سازی محلی قرارداد هویت صریحِ محصول را بدون بازنگاشت تاریخ اجرا می‌کند؛ کیفیت/Spec این کارت تأیید می‌شود و دو یادداشت جزئی فوق مانع پذیرش منبع نیستند.
- **Check:** بسته diff با stat/commit/context خوانده شد؛ خروجی اولیه ابزار بریده شد و فقط بخش‌های تحویل‌نشده همان بسته دوباره به‌صورت محدوده‌ای خوانده شدند. فایل تغییرکرده جداگانه فقط برای ادامه توابع بریده‌شده route/resolver و validator کوتاهِ مربوط به ریسک مشخص خوانده شد؛ بررسی بیرون diff محدود به نام‌های بالا بود. هیچ suite یا browser دوباره اجرا نشد؛ نیازی به تست تکمیلی برای شک مشخص باقی نماند. هیچ کد، index، HEAD، Beads، داده واقعی، API خارجی، پیامک، هزینه، push، deploy یا نسخه تغییر نکرد؛ تنها خروجی این مرور همین فایل است.

</div>

