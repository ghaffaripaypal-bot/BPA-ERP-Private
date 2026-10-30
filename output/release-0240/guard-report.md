<div dir="rtl" style="font-family:Vazir,sans-serif;text-align:right">

# گزارش گیت حفظ دادهٔ انتشار ۰٫۲۴٫۰

وضعیت: **DONE_WITH_CONCERNS** — پیاده‌سازی محلی و آزمون‌های متمرکز تمام شده؛ بازبینی مستقل، گیت‌های مرکزی و پذیرش تولید با هماهنگ‌کننده است. کارت `bpa_erp-lov` بسته نشده است.

## محدوده و commit

- مبنا: `dd3b8636`؛ commit کد و آزمون: `20158e5f5289ff8b1620d7e6add4c19c550de1ef`.
- مسیر کد: `scripts/lib/liara-release-intent.mjs`.
- مسیر آزمون جدید: `tests/liara-release-0240-preservation.test.mjs`؛ آزمون‌های موجود ۰٫۲۳٫۱ تغییر نکرده‌اند.
- شواهد و این گزارش در commit جداگانهٔ `c4bd680` ثبت شدند. پایان‌خط فایل‌های متنی خروجی PowerShell سپس از CRLF به LF یکدست شد؛ متن و نتایج عوض نشده و نسخهٔ بایت‌های اولیه در همان commit محفوظ است.
- هیچ API خارجی، دادهٔ واقعی، تغییر نسخه، recovery، push یا deploy در این کار اجرا نشده است. فایل برنامهٔ هماهنگ‌کننده دست‌نخورده و خارج از commit این worker است.

## رفتار نهایی

مجوز نسخه فقط به مقدار دقیق `0.24.0` افزوده شد؛ خانواده‌های آینده و مقادیر مشابه همچنان رد می‌شوند. رفتار قبلی `0.23.1` حفظ شده است.

برای ۰٫۲۴٫۰، همهٔ جدول‌های موجود با شمارش ردیف و هش سلول‌های دارای نوع ثبت می‌شوند؛ BigInt و BLOB کامل و REAL حتی در حالت بی‌نهایت تمایز دارند. هیچ جدول تجاری و هیچ جدول marker به‌طور کامل حذف نمی‌شود. فقط markerهای جدید ۱۱۶/۱۱۷ که پیش از عملیات وجود نداشتند معاف‌اند؛ marker موجود، حتی همین دو، باید عیناً ثابت بماند. مقدار خام در حافظه می‌ماند و در پاسخ یا رسید منتشر نمی‌شود.

تغییر schema فقط شامل سه ایندکس دقیق ۱۱۶ و افزودن دقیق ستون nullable TEXT با FK به `products(id)` و `ON DELETE RESTRICT` است. شکل ستون و ایندکس‌ها پیش و پس از migration بررسی می‌شود. در افزودن ستون، مقایسهٔ سلول‌های قدیمی فقط بر ستون‌های اصلی انجام می‌شود و تمام سلول‌های جدید باید NULL باشند. در replay یا startup قبلی، `product_id` موجود نیز مثل سایر سلول‌ها باید ثابت بماند؛ مقدار معتبر از قبل موجود بدون تغییر پذیرفته می‌شود. هر schema قدیمی دیگر و مجموعهٔ اشیای schema ثابت می‌ماند؛ جدول، ایندکس و trigger اضافهٔ دیگر مجاز نیست.

مسیر remote واقعاً serialize و اجرا شده است؛ dependency جدید بیرونی ندارد. تابع‌های بلااستفادهٔ persist از finalizer و finalizer از verifier حذف شدند تا بودجهٔ احراز هویت عوض نشود. معیار ۷۰۰۰ بایت و gateهای backup/maintenance/hash/integrity/marker/receipt دست‌نخورده‌اند.

## RED، اصلاح harness و GREEN

۱. `guard-harness-before-red.txt`: تلاش اولیه با مسیر پیش‌فرض SQLهای bundle که در checkout ساخته نشده بود، `ENOENT` داد؛ این فایل **شاهد RED محصول نیست**. fixture به SQLهای واقعی `drizzle/` متصل شد، بدون تغییر محصول.

۲. `guard-red.txt`: آزمون‌های مستقیم روی SQLite واقعی و SQLهای واقعی ۱۱۶/۱۱۷ اجرا شدند. ۴۲ آزمون شکست خوردند؛ پذیرش نسخهٔ دقیق و نتیجهٔ `preservingRows` غایب بود و سناریوهای دستکاری داده/schema با `Missing expected rejection` شکست خوردند. یک مورد حذف marker الزامی با خطای موجود `MIGRATION_MISSING` رد می‌شد و انتظار نوع خطای آن اشتباه بود؛ مورد نهایی به حذف یک marker تاریخی غیرالزامی تغییر کرد تا کنترل حفظ ردیف را بیازماید. این یک مورد، اثبات نقص حذف marker الزامی محسوب نشده است.

۳. تلاش‌های GREEN در `guard-green-attempt1.txt`، `guard-green-attempt2.txt` و `guard-green-attempt3.txt` محفوظ‌اند: ۵۹/۶۲ و ۶۰/۶۲ به‌علت بودجهٔ فرمان/مورد انتظار خطای بالا؛ سپس ۶۲/۶۲ پس از حذف dependency بلااستفاده و انتقال توضیح‌های کد به بیرون تابع serializeشده، بدون تغییر سقف بودجه یا گیت‌ها.

۴. خودبازبینی یک نقص واقعی در حذف کامل فاصله‌های متن SQL پیدا کرد: شناسهٔ ستون `created_atDESC` می‌توانست شبیه `created_at DESC` شود. آزمون جدید ابتدا با `Missing expected rejection` شکست خورد: `guard-selfreview-red.txt`، ۴۴ موفق/۱ شکست. نرمال‌سازی اکنون فاصلهٔ توکن‌ها را حفظ می‌کند؛ آزمون در اجرای نهایی سبز است.

۵. `guard-focused-green.txt`: **۹۲ آزمون موفق، صفر شکست، صفر skip، زمان ۱۷٫۸۹ ثانیه** در ۸ فایل صریح و concurrency=2. آزمون‌های جدید ۴۵ موردند؛ این شمارش شامل اجرای دوبارهٔ تلاش‌های قبلی نمی‌شود.

## دستورهای اعتبارسنجی

</div>

```powershell
node --test --test-concurrency=2 tests/liara-release-0240-preservation.test.mjs

node --test --test-concurrency=2 tests/liara-release-0240-preservation.test.mjs tests/liara-release-intent.test.mjs tests/liara-maintenance-command.test.mjs

node --test --test-concurrency=2 tests/liara-release-0240-preservation.test.mjs tests/liara-release-intent.test.mjs tests/liara-maintenance-command.test.mjs tests/monthly-product-migration.test.mjs tests/node-host-finance-0231-migrations.test.mjs tests/node-host-release-migrations.test.mjs tests/liara-intent-persist.test.mjs tests/liara-release-resume.test.mjs

git diff --check
node --check scripts/lib/liara-release-intent.mjs
node --check tests/liara-release-0240-preservation.test.mjs
```

<div dir="rtl" style="font-family:Vazir,sans-serif;text-align:right">

## پوشش و خودبازبینی

- اجرای مثبت publisher، replay بدون write جدید، startup additive پیش از publisher، fixture نماینده با بیش از ۱۵۰ جدول واقعی schema و حفظ ردیف تاریخی برنامه.
- دستکاری سلول BigInt/BLOB/REAL/نوع ذخیره، افزایش/حذف ردیف، مقدار قدیمی برنامه، backfill ستون تازه، نام جدول دارای فاصله، marker قبلی و marker نامرتبط.
- DDL اضافه، rename، ستون جدید، جدول/trigger/index غیرمجاز، ایندکس اشتباه از نظر ستون/مرتب‌سازی/partial و حذف ایندکس.
- شکل ناسازگار ستون هم پیش از عملیات و هم هنگام migration: FK اشتباه، نوع، default، عمل UPDATE، constraint اضافه و ستون generated. شکل ناسازگار موجود پیش از فراخوانی migration رد می‌شود.
- اجرای finalizer serializeشده با SQLite واقعی و SQL واقعی، حفظ lineage بکاپ تازه/آماده‌شده در رسید و رد دستکاری ردیف با عدم صدور رسید.
- سازگاری ۰٫۲۳٫۱ با تمام آزمون‌های اصلی بدون اصلاح؛ gateهای محیط، backup، manifest، integrity، marker و receipt در مسیر واقعی باقی‌اند.
- بازبینی diff و syntax موفق؛ هیچ موفقیت full-suite، build یا تولید از نتایج محدود این worker نتیجه‌گیری نشده است.

## محدودیت‌های قابل اقدام برای هماهنگ‌کننده

- بازبینی مستقل هنوز انجام نشده و پیش‌شرط بستن کارت است. بازهٔ review کد: `dd3b8636..20158e5`.
- اجرای کامل مرکزی، build/typecheck/browser و recovery/version فقط با هماهنگ‌کننده است؛ این worker طبق دستور فقط فایل‌های متمرکز صریح را اجرا کرد.
- `guard-command-budget.txt` درخواست‌های مصنوعی با شناسه/هش غیرتکراری و token رزروشدهٔ ۱۰۲۴ بایتی را ثبت می‌کند: persist=6623، verify=4173، finalize=6812 و resume=6960 از سقف 7000. حاشیهٔ resume در این نمونه فقط ۴۰ بایت است؛ **پیش از استفادهٔ تولید، فرمان با شناسه، کلید و SHA واقعی بکاپ تازه باید دوباره از `liaraMaintenanceCommand` عبور کند**. کلید طولانی‌تر ممکن است به‌درستی fail-closed شود.
- این gate شاهد ثابت‌ماندن وضعیت پیش و پس است؛ تغییرات نامجاز را خودکار rollback نمی‌کند. بدون رسید موفق، فعال‌سازی نباید انجام شود؛ سیاست maintenance/rollback با هماهنگ‌کننده است.
- شکل از قبل موجود `product_id` عمداً فقط به فرم دقیق appendشدهٔ migration ۱۱۷ پذیرفته می‌شود؛ پیش از تولید باید وضعیت واقعی با همین قرارداد تطبیق داده شود. هیچ شکل ناسازگاری خودکار ترمیم نمی‌شود.

</div>
