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


<div dir="rtl" style="font-family:Vazir,sans-serif;text-align:right">

## اصلاح پس از بازبینی مستقل — دور ۱

بازبینی مستقل اولیه در `guard-independent-review.md` دو نقص P2 را تأیید کرد؛ بنابراین تأیید فنی اولیهٔ worker به معنای عبور از review نبود. هر دو مورد پیش از اصلاح در آزمون‌های جدید SQLite بازتولید شدند. commit اصلاح کد و آزمون: `1c4c222`؛ بازهٔ review این دور `2daf585b..1c4c222` است. پس از این اصلاح، بازبینی مستقل دوباره لازم است و کارت همچنان بسته نشده است.

**RED واقعی:** `guard-review-round1-red.txt` شامل ۴۷ آزمون با ۴۵ موفق و ۲ شکست `Missing expected rejection` است. تغییر ردیف جدول معتبر `__proto__` و تغییر TEXT از بایت `80` به `81` هر دو از گارد قبلی عبور می‌کردند. fixture علاوه بر schema و migration واقعی، نوع SQLite برابر `text` و hex دقیق قبل/بعد را مستقل تأیید می‌کند. آزمون‌های نهایی برای هر دو مورد نبود رسید موفق را نیز بررسی می‌کنند.

**اصلاح جدول‌ها:** فقط در ۰٫۲۴٫۰، ظرف جدول‌ها اکنون `Object.create(null)` است؛ `__proto__` مانند هر نام جدول دیگر یک property قابل شمارش می‌شود. مجموعهٔ کامل schema و تمام fingerprintهای جدول‌ها همچنان مقایسه می‌شوند. مسیر ۰٫۲۳٫۱ ظرف و روش خواندن قبلی را حفظ کرده است.

**اصلاح TEXT:** فقط در ۰٫۲۴٫۰، برای هر سلول `typeof(column)` از SQLite همراه مقدار خوانده می‌شود. برای نوع `text`، خود SQLite با `hex(column)` نمایش بایت کامل را می‌فرستد؛ تبدیل UTF-8 نامعتبر توسط binding دیگر اطلاعات را حذف نمی‌کند. INTEGER با BigInt، REAL با تمایز نوع و علامت بی‌نهایت، BLOB با همهٔ بایت‌ها و NULL با نوع مستقل حفظ شده‌اند. ستون‌های اصلی برنامه پیش و پس از ALTER ۱۱۷ همان projection قبلی را دارند؛ سلول تازه همچنان باید NULL باشد. شناسهٔ خوانده‌شدهٔ marker فقط برای تصمیم معافیت شناخته‌شده استفاده می‌شود و در fingerprint سلول‌ها، نسخهٔ دارای نوع و بایت کامل ثبت می‌گردد.

**بودجه و metadata:** تلاش اول پس از این اصلاح، `guard-review-round1-attempt1.txt`، ۶۵ موفق/۲ شکست داشت؛ تنها دو شکست مربوط به خروج فرمان resume از بودجهٔ ۷۰۰۰ بایتی بودند. برای رفع آن، metadata تکراری شناسه‌ها در serializer از همان فهرست literal کامل و frozen مسیرهای بررسی‌شده مشتق شد: فقط prefix دقیق `release-migrations/` و filename با تبدیل `_` به `-` و حذف `.sql`. پیش از ساخت فرمان، میزبان برابری دقیق **۳۲ شناسهٔ فعلی ۰۰۸۶ تا ۰۱۱۷ با همان ترتیب** را با `requiredMigrations` کنترل می‌کند؛ مغایرت با `SERIALIZED_MIGRATIONS` fail-closed می‌شود. هیچ مشتق‌سازی از intent یا ورودی نامطمئن نیست. فهرست literal مسیرها، سقف ۷۰۰۰، compressor، احراز هویت و protocol تغییر نکرده‌اند.

آزمون اجرایی مسیر serializeشده نشان می‌دهد intent با همهٔ شناسه‌های دقیق و ترتیب اصلی پذیرفته و byte-for-byte ذخیره می‌شود؛ فهرست ناقص، شناسهٔ ناآشنا و ترتیب معکوس با digest معتبر جدید رد می‌شوند و فایل intent صادر نمی‌شود. finalizer serializeشده نیز با migrationهای واقعی، حالت مثبت و سه دستکاری BigInt، `__proto__` و TEXT نامعتبر را اجرا می‌کند؛ موارد منفی فاقد رسید هستند.

**GREEN نهایی این دور:** `guard-review-round1-final-green.txt`، همان فرمان ۸ فایل صریح با `--test-concurrency=2`: **۹۷ موفق، صفر شکست، صفر skip، ۱۹٫۰۴ ثانیه**. فایل جدید اکنون ۵۰ مورد دارد؛ آزمون‌های قبلی ۰٫۲۳٫۱ و ۷ فایل رگرسیون بدون تغییر اجرا شدند. اجرای میانی ۹۴/۹۴ در `guard-review-round1-green.txt` پیش از افزودن آزمون metadata و گسترش سناریوهای remote ثبت شده و در جمع نهایی دوباره‌شماری نشده است. syntax هر دو فایل و diff whitespace کد نیز موفق‌اند.

**بودجهٔ فعلی:** `guard-review-round1-command-budget.txt` جایگزین اعداد اولیهٔ این گزارش برای snapshot جدید است: persist=6536، verify=3864، finalize=6671، resume=6825 از سقف ثابت 7000؛ نمونه شامل کلید با timestamp و هش/شناسهٔ غیرتکراری و ۱۰۲۴ بایت token رزروشده است. حاشیهٔ resume اکنون ۱۷۵ بایت است. همچنان فرمان دارای کلید و SHA واقعی بکاپ باید پیش از تولید از helper اصلی عبور کند.

این دور هیچ داده، API واقعی، recovery، نسخه، push، deploy یا آزمون نامحدود نداشت. بازبینی مستقل مجدد و گیت‌های مرکزی با هماهنگ‌کننده باقی‌اند.

</div>
