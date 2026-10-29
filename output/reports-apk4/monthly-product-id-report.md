# گزارش هویت مستقل محصول در برنامه ماهانه — فقط محلی

<div dir="rtl" style="font-family:Vazir,sans-serif;text-align:right">

کارت **bpa_erp-apk.4.2.3**، شاخه `codex/reports-apk4`، مبنا `84876ea8` و کد `3cf77af`. نسخه **۰٫۲۳٫۱** تغییر نکرد. کارت **OPEN** است؛ بررسی مستقل هماهنگ‌کننده، بازیابی کپی واقعی و پذیرش زنده هنوز بازند. [نسخه راست‌چین با فونت وزیر](monthly-product-id-report.html).

## نتیجه و منشأ

مرجع الزام: `monthly-product-id-brief.md`، `bd show bpa_erp-apk.4.2.3` و فقط `RPT-02.effectiveAcceptanceChecks` در `docs/specifications/seven-pdfs-20261026/requirements.json`. تصمیم هماهنگ‌کننده درباره اولویت BOM تاریخی رعایت شد.

فرم واقعی محصول را با شناسه انتخاب می‌کرد ولی هنگام ارسال فقط نام را می‌فرستاد. اکنون `lines[].productId` ارسال می‌شود. هر دو مسیر `create-batch` و ثبت تکی، شناسه صریح محصول موجود و فعال را الزامی می‌کنند؛ نبود شناسه، نوع نامعتبر، شناسه ناموجود و محصول غیرفعال با **۴۰۰** و پیام روشن رد می‌شوند. کلاینت قدیمی پیام تازه‌کردن فرم و انتخاب محصول می‌گیرد. نام جدید از همان شناسه خوانده می‌شود؛ دو محصول ساختگی با نام یکسان در آزمون قابل‌تفکیک هستند. انتخاب BOM برای ایجاد برنامه لازم نیست.

کنترل فعال‌بودن و نام محصول، داخل همان تراکنش ثبت برنامه و اعلان خصوصی دوباره بررسی می‌شود؛ غیرفعال‌شدن هم‌زمان **۴۰۹** و صفر برنامه/اعلان دارد. BOM اختیاری ثبت تکی باید دقیقاً به شناسه منتخب تعلق داشته باشد. احراز نشست، مجوز مؤثر، حریم برنامه، اعلان ثابت عبدلی، ممیزی و عملیات ویرایش/بستن حفظ شدند؛ ورودی `productId` در ویرایش/بستن مسیر بازنگاشت تاریخ ایجاد نمی‌کند.

در گزارش مشترک، هویت جدید از `production_plans.product_id` می‌آید. شناسه آویزان، تعارض BOM یا دستور و زنجیره ناقص، هویت را نامشخص و گزارش را ناقص می‌کنند؛ جایگزینی با نام یا BOM اتفاق نمی‌افتد. شناسه خام و اعتبارسنجی‌شده جدا در `product_lineage.explicit_product_id` و `explicit_master_product_id` ثبت‌اند. هویت برنامه تاریخی NULL هنوز از BOM معتبر والد و در نبود آن فقط از زنجیره کامل و یکتای دستورهای واقعی گرفته می‌شود. **والد تاریخی A با دستور B همچنان A و دارای مسئله صریح است**؛ برنامه جدید صریح A در همان تعارض نامشخص است. برچسب تعارض برنامه جدید ادعای حفظ اولویت تاریخی نمی‌کند.

## مهاجرت و حفظ داده

شماره آزاد بعد از ۰۱۱۶ بررسی و **۰۱۱۷** افزوده شد: `0117_monthly_plan_product.sql`. تنها یک ستون nullable از نوع TEXT با FK به `products(id)` و حذف RESTRICT افزوده می‌شود. هیچ UPDATE، backfill، استنتاج نام، اصلاح نام تاریخی، ایجاد SKU/BOM/انبار/دستور یا تغییر ردیف قدیمی در SQL نیست.

SQL در Drizzle و بسته میزبان بایت‌به‌بایت یکسان است؛ `releaseMigrations` ثبت آن را دارد و `requiredMigrations` و مسیرهای manifest به‌صورت مشتق‌شده شامل آن می‌شوند. ناشر بسته SQLهای ثبت‌شده را کپی می‌کند. `db/schema.ts` و ساخت/افزودن ستون در مسیر runtime همان nullable/FK را دارند. خواندن فهرست و سرویس KPI ستون جدید را می‌شناسند؛ GET گزارش همچنان فقط خواندنی است. journal قدیمی Drizzle که تا ۰۰۳۵ است مطابق الگوی ۰۱۱۶ تغییر نکرد.

آزمون SQLite ساختگیِ pre117 دو اجرای runner دارد: بار اول فقط marker117، بار دوم هیچ migration. برای **۱۶۲ جدول** شمار ردیف و SHA256 همه سلول‌های قبلی پیش/پس یکسان است؛ در production_plans فقط ستون تازه از تصویر قبلی کنار گذاشته و NULL بودنش جدا اثبات شده است. تعریف تمام objectهای قبلی جز خود جدولِ مجاز به ALTER دقیقاً حفظ شد؛ `integrity_check=ok` و `foreign_key_check=0`. اثر جانبی مجاز، schema افزایشی و marker است؛ ادعای برابری بایت کل فایل SQLite نداریم. جدول‌های خالی نیز در این ۱۶۲ جدول شمرده شده‌اند؛ این نتیجه نمایندگی حجم داده واقعی را اثبات نمی‌کند. جزئیات هش‌ها در `monthly-product-bounded-green.log` موجود است.

تغییر fixtureهای قبلی فقط قرارداد تازه را منعکس می‌کند: ستون nullable در fixtureهای KPI و درج با نام ستون‌ها؛ محصول و شناسه صریح در fixture اعلان؛ افزودن117 به فهرست migrationهای موردانتظار میزبان؛ و قرار دادن schema nullable117 در baseline آزمون114/115. هیچ assertion تجاریِ اعلان، حفظ سوابق، مجوز، تاریخ یا مقادیر KPI حذف یا ضعیف نشد. آزمون اصلی117 نیز اجرای واقعی ALTER را مستقل پوشش می‌دهد.

## معیارهای RPT-02 و حدود پوشش

| معیار | نتیجه این تغییر و شاهد |
|---|---|
| AC-01 | دامنه و KPI از پاسخ واقعی API محلی در Progress دیده شد؛ متن ثابت جدید ایجاد نشده است. |
| AC-02 | ماه پیش‌فرض و برنامه فعال در آزمون scope قبلی محفوظ؛ فرم واقعی در آبان۱۴۰۵ آزمایش شد. |
| AC-03 | regression معوقه،۱۵ برنامه و تفکیک AP0506-03 محفوظ است. |
| AC-04 | POST واقعی فرم→SQLite→همان KPI/Progress برای شناسه SYN-B در دو عرض تأیید شد؛ سه نمای کامل Reports/PPC/Progress در این کار دوباره پذیرش مرورگری نشده‌اند. |
| AC-05 | سرویس واحد `readPlanKpis` و period/include_overdue/product_id حفظ شد؛ مبنای محصول اکنون شناسه صریح یا زنجیره تاریخی معتبر است. |
| AC-06 | پاسخ واقعی scope و plan_count و target دارد؛ مرورگر دسکتاپ۱/۱۷ و موبایل۲/۳۴ را از همان منبع گرفت. |
| AC-07 | URL کنترل محصول SYN-B و period=1405/08 با پاسخ منطبق بود؛ منطق اکسل/PDF تغییر نکرد؛ export کامل در این کار دوباره آزمون مرورگری نشده است. |
| AC-08 | مبنای تولید همان خروج اعلام‌شده متصل به plan_id است؛ مبنای کلین‌روم/بسته‌بندی تغییر نکرد. |
| AC-09 | تعریف مکتوب محصول برای برنامه جدید/تاریخی و پیام تعارض صریح به‌روز شد؛ تعریف بقیه شاخص‌ها محفوظ است. |
| AC-10 | آزمون‌های seeded سرویس و API واقعی با SQLite، همراه مجوز مؤثر و احراز واقعی نشست، محلی موفق‌اند؛ CI ریموت اجرا نشده است. |
| AC-11 | fixture تاریخی فقط ساختگی: ۱۴/۴۸۰۷۲/۱۳۴۰۹ و با گذشته۱۵/۵۶۰۷۲/۱۴۴۰۹ در regression موفق‌اند؛ این اعداد آمار زنده نیستند. |

## فرمان‌ها و لاگ‌ها

همه فرمان‌ها از ریشه همین worktree، با داده ساختگی اجرا شدند.

| فرمان دقیق | نتیجه و لاگ |
|---|---|
| `node --test tests/monthly-product-id.test.mjs` | RED واقعی قبل از کد:۱۳ شکست و۴ موفق؛ نبود شناسه ذخیره‌شده و اعتبارسنجی/هویت جدید. `monthly-product-red.log`. پیش از ثبت این RED، schema احراز ساختگی با ستون‌های runtime mobile/avatar_key اصلاح شد؛ خطای اولیه harness شاهد RED محصول شمرده نمی‌شود. |
| `node --test tests/monthly-product-migration.test.mjs` | RED واقعی ثبت‌نبودن117؛ `monthly-product-migration-red.log`. |
| `node --test tests/monthly-product-id.browser.test.mjs` | RED واقعی: POST فرم productId=undefined؛ `monthly-product-browser-red.log`. timeout قبلی ناشی از نقش نامناسب fixture بود و شاهد RED محصول شمرده نمی‌شود. |
| `node --test --test-name-pattern='new explicit plan with matching' tests/monthly-product-id.test.mjs` | RED بازبینی: پیام تعارض جدید نباید ادعای حفظ اولویت تاریخی کند؛ `monthly-product-conflict-message-red.log`. |
| `node --test --test-concurrency=2 tests/monthly-product-id.test.mjs tests/monthly-product-migration.test.mjs tests/monthly-plan-notification.test.mjs tests/monthly-plan-privacy.test.mjs tests/monthly-plan-ui.test.mjs tests/report-plan-scope.test.mjs tests/node-host-finance-0231-migrations.test.mjs tests/node-host-release-migrations.test.mjs` | **۶۵ موفق،۰ شکست،۰ کنارگذاری**،۱۸٫۳۱۹ ثانیه؛ `monthly-product-bounded-green.log`. شامل۱۸ آزمون جدید API/هویت،۱ مهاجرت و۴۶ regression مرتبط. |
| `node --test tests/monthly-product-id.browser.test.mjs` | **۱ آزمون موفق** شامل دو عرض۱۴۴۰/۳۹۰،۹٫۹۵۰ ثانیه؛ POST واقعی به route+auth واقعی روی SQLite، شناسه SYN-B، target۱۷ سپس۳۴، بدون BOM/دستور و بدون خطای صفحه یا overflow. `monthly-product-browser-green-attempt.log` و دو تصویر `monthly-product-1440.png` و `monthly-product-390.png`. تصویر موبایل نیز بازبینی بصری شد. |
| `pnpm run typecheck` | موفق، خروج۰؛ `monthly-product-typecheck.log`. |
| `pnpm test` | typecheck و build گذشتند و پیام Build complete ثبت شد؛ مرحله node کل پروژه **INTERRUPTED، نه PASS**. با دستور هماهنگ‌کننده فقط tree همان فرمان PID18064 پس از تطبیق متن فرمان متوقف شد. فهرست descendantها در `monthly-product-cancelled-pids.json`؛ بازخوانی CIM بعد از توقف: صفر descendant باقی‌مانده. فقط یک نتیجه مرورگری در لاگ جزئی ثبت شده؛ اجرای کامل/تعداد نهایی ادعا نمی‌شود. `monthly-product-full-gate.log`. اجرای مجدد گسترده انجام نشد؛ گیت کامل محدودشده و مرورگرهای تجمیعی با هماهنگ‌کننده است. |
| `git diff --check` و `git diff --cached --check` | پاک پیش از commit کد؛ بازبینی دستی diff و مرز تغییرات انجام شد. |

دو تلاش GREEN اولیه فقط نقص fixture را نشان دادند: ستون start_date در production_orders وجود ندارد و runner پیش‌فرض SQLهای قدیمی بسته را در checkout ندارد؛ fixture به work_date و sqlDirectory=drizzle اصلاح شد، بدون تغییر assertion محصول. نتیجه معتبر نهایی همان۶۵/۶۵ محدودشده است.

## موارد باز

تمام آزمون‌ها synthetic/local هستند. هیچ پایگاه واقعی، API واقعی، پیامک، هزینه، push، deploy یا تغییر نسخه انجام نشده است. داده قدیمی ناشناخته همچنان ناشناخته می‌ماند. «چهار برنامه ناشناخته» فقط زمینه کارت با مشاهده۲۷اکتبر است؛ **تعداد زنده دوباره بررسی نشده** و این گزارش آن را عدد جاری معرفی نمی‌کند.

بکاپ تازه، restore مستقل روی کپی واقعی، مجوز انتشار و پذیرش نقش/نسخه زنده **OPEN** هستند. پیگیری مستقل ناشر **bpa_erp-lov** نیز باز است: guard انتشار پذیرفته‌شده۰٫۲۳٫۱ فقط marker114/115 و schema قبلی را مجاز می‌داند؛ marker116 و schema/marker117 برای نسخه آینده به بررسی و مجوز جدا نیاز دارند. این تحلیل کد است؛ release gate واقعی اجرا و PASS اعلام نشده. whitelist، guard و نسخه فعلی عمداً تغییر نکردند.

commit کد: **3cf77af**؛ commit شواهد، commit حاوی همین گزارش است. پذیرش مستقل هماهنگ‌کننده پس از این تحویل انجام می‌شود؛ کارت بسته نمی‌شود.

</div>
