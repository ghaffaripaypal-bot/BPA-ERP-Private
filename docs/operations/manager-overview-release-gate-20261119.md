# بازکاری محدود قرارداد آزمون انتشار خانه و گزارش‌ها — ۲۸ آبان ۱۴۰۵

این سند فقط منبع و آزمون محلی گیت را ثبت می‌کند؛ انتشار یا پذیرش زنده نیست. نسخهٔ برنامه، ناشر عملیاتی قدیمی، SQL، سیاست مجوز، داده و بانک تغییر نکرده‌اند. کارت همان `bpa_erp-apk.7.3.2` باز می‌ماند.

## ایرادهای بازتولیدشده و اصلاح محدود

`package.json` گیت `verify:release` را به‌ترتیب `typecheck`، کل `test:unit` و `build` تعریف می‌کند. `scripts/test-unit.mjs` آزمون‌های `.browser.test.mjs` را کنار می‌گذارد و این گیت مرورگر دیگری راه نمی‌اندازد. شرایط گیت حذف یا ضعیف نشده‌اند.

| محل | شاهد منبع و اصلاح |
|---|---|
| `tests/handle-box-master.test.mjs` | تست مستقیماً فایل bundled ۰۱۱۳ ناموجود را می‌خواند. `scripts/prepare-liara-release.mjs` SQL ثبت‌شده را از Drizzle مرحله‌بندی می‌کند؛ تست اکنون همان `drizzle/0113_handle_box_master.sql` را اجرا می‌کند. کنترل هویت، واحد، عدم تغییر موجودی و تعارض باقی است. |
| `tests/bom-pdf-replacement.test.mjs` | fixture فایل مرحله‌ای ۰۱۲۱ را در Drizzle می‌جست. registry واقعی `deployment/node-host/release-migrations.mjs`، `source:'0046_api_v1_scopes.sql'` دارد. fallback تست اکنون `m.source || m.file` را مانند بسته‌بندی واقعی رعایت می‌کند؛ بایت SQL و شروط maintenance/backup تغییر نکرده‌اند. |
| `tests/liara-release-gates.test.mjs` | کپی isolated ناشر، وابستگی `liara-api-v1-release.mjs` را کپی نمی‌کرد؛ شکست import پیش از رسیدن به assertionهای امنیتی بود. تنها همان فایل موجود به کپی اضافه شد؛ تست همچنان باید پیش از شبکه seed و مقصد نامعتبر را رد کند. |
| `tests/liara-release-0250-preservation.test.mjs` | fixture تاریخی۰٫۲۵٫۰ به `releasePaths` و registry متغیر امروز وابسته بود. در حالی که `intentContract` واقعی در `scripts/lib/liara-release-intent.mjs` مرز تاریخی تا۰۱۲۰ را ثابت نگه می‌دارد. metadata تست مستقل و مطابق همین مرز شد و runner JS با همین registry محدود می‌شود؛ assertion صریح registry مانع replace بی‌اثر است. **هیچ SQL تاریخی ساخته یا بازسازی نشده**؛ تمام SQL همان فایل‌های واقعی Drizzle است. الگوی همین کار از قبل در آزمون۰٫۲۴٫۰ موجود بود. |
| `tests/alert-home-loading.test.mjs` | آزمون استخراج و اجرای effect واقعی پس از ادغام به `isMasterDefinitionsView` ارجاع می‌داد، اما fixture آن flag را نداشت. مقدار false صریح اضافه و حضور `refreshAlerts` در بخش استخراج‌شده کنترل شد تا هر دو effect جاری پوشش یابند. انتظار دقیق فقط دو واکشی alerts/notifications محفوظ است؛ محصول و اثرهای آن تغییر نکردند. |

تست۰٫۲۵٫۰ اکنون علاوه بر مثبت واقعی، رد path۰۱۲۱ و انتقال metadata۰٫۲۵٫۰ به۰٫۲۵٫۱ را کنترل می‌کند.۰٫۲۵٫۱ در منبع جاری یک نسخهٔ بررسی‌شده با قرارداد مستقل است؛ انتظار قدیمی `INTENT_IDENTITY` برای آن با رد دقیق `INTENT_PATHS` در استفادهٔ قرارداد نادرست جایگزین شد. rollback ردیف خصوصی، هویت، BOM قدیمی، نشانگر، schema، replay، دست‌کاری SQL و بایت ماژول همچنان واقعاً اجرا می‌شوند.

## شواهد آزمون محدود

- مبنای سه فایل قبل از اصلاح:۴۵ آزمون،۱۸ موفق و۲۷ ناموفق، خروج۱؛ `review/home-reports/gate-final-contract-baseline.log`.
- اجرای میانی چهار فایل:۴۷ آزمون،۴۶ موفق و یک انتظار نسخهٔ قدیمی ناموفق، خروج۱؛ `gate-final-contract-after.log`؛ نتیجهٔ گذرا حفظ است.
- اجرای نهایی هر چهار فایل روی **Node24.21.0**:۴۷ آزمون موفق، صفر شکست/کنارگذاری، خروج۰، حدود۵۷٫۴ثانیه؛ `gate-final-contract-pass.log`.
- lint هر چهار فایل بعد از assertion تازه خروج۰؛ `gate-final-lint.log`. کنترل diff نیز پاک بود.
- alert روی Node24.21.0 قبل اصلاح به `ReferenceError: isMasterDefinitionsView is not defined` شکست و پس اصلاح یک آزمون موفق، صفر شکست/کنارگذاری و خروج۰ دارد؛ `gate-final-alert-diagnosis.log` و `gate-final-alert-after.log`. lint آن نیز خروج۰ است؛ `gate-final-alert-lint.log`.

اعداد اجراها جمع نمی‌شوند. این۴۷ آزمون جای موفقیت کل `verify:release` نیستند. اجرای گستردهٔ قبلی همچنان ناموفق/ناتمام و۱۸۲ شکست مشاهده‌شدهٔ مبنا نتیجهٔ تاریخی جداست.

## گیت رسمی این ادامه

فراخوانی نخست پیش از فریز همهٔ فایل‌های آزمون، به درخواست هماهنگ‌کننده عمداً قطع شد؛ فرایند دقیق با PID و والد و فرمان تطبیق داده شد. خروج واقعی۱ است و PASS نیست. `gate-final-prefinal-verify-release.log/.json` و `gate-final-prefinal-interruption.json` آن را ثبت می‌کنند.

اجرای گیت پس از اعلام فریز با Node24.21.0 و wrapper استاندارد pnpm11.24.0 آغاز شد. `verify-deps-before-run=false` فقط نصب خودکار روی junction وابستگی مشترک را خاموش می‌کند؛ محتوای script یا assertion تغییر نکرده است. concurrency واحد۲ و سقف۳۰دقیقهٔ واحد رسمی رعایت می‌شود. snapshot هش همهٔ فایل‌های tests/scripts قبل و بعد ثبت می‌شود؛ هر تغییر همزمان در نتیجه صریح است. شاهدها `gate-final-verify-release.log/.json` و `gate-final-source-before/after.json` هستند. تا ثبت خروج نهایی، گیت کامل‌شده یا موفق نیست.

گیت از typecheck عبور کرد و سپس شکست alert فوق و دو اختلاف انتظار سیاست در `tests/api-v1-phase1.test.mjs` را مشاهده کرد. اجرای محدود نام‌دار owner نیز۷ آزمون،۵ موفق و۲ ناموفق و خروج۱ دارد؛ `gate-final-owner-diagnosis.log`. یک مورد انتظار canView=1 برای ورود module حساب نمونه دارد، ولی پاسخ جاری۰ است. مورد دوم انتظار۴۰۳ برای نقش ممیزِ دارندهٔ غیرمالک دارد، ولی پاسخ جاری۲۰۰ است؛ منبع `db/auth.ts` رفتار role grant را برای دارندهٔ دوم شرح می‌دهد. این اختلاف انتظار و سیاست بدون شاهد تصمیم معتبر با تغییر۰به۱ یا۴۰۳به۲۰۰ حل نشده است؛ نه سیاست و نه تست owner تغییر نکردند.

شاهد `gate-final-owner-source-parity.json` بایت و SHA پنج فایل auth/access-policy/API-v1/policy/test را با commit فعال `1f58620379177f716e4a5ef43929e7740ebcd19f` تطبیق داده و هر پنج برابرند. این شاهد انتساب تغییر است؛ به‌تنهایی درست‌بودن سیاست جاری را اثبات نمی‌کند. گیت جاری به‌خاطر این شکست‌ها موفق معرفی نخواهد شد. اصلاح alert و قرارداد/آزمون تازهٔ ناشر بعد از snapshot آغاز گیت، در sourceChanges انتهای اجرا صریح می‌شوند؛ نتیجهٔ کل به snapshot زمان شروع منسوب است و آزمون محدود تازهٔ هر مالک برای فایل نهایی جدا ثبت می‌شود.

هیچ commit، push، dispatch، deploy، maintenance، migration، restore یا تغییر داده و هزینه توسط عامل این بازکاری انجام نشده است. بازبینی source و۴۷ آزمون محدود جای گیت رسمی، شواهد Browser، بکاپ مستقل یا baseline ناشر تازه را نمی‌گیرد.
