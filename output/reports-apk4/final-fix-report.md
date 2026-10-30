<div dir="rtl" style="font-family:Vazir,sans-serif;text-align:right">

# گزارش اصلاح نهایی دو یافتهٔ بسته‌شدهٔ بازبینی

مبنای کار `823c99493692dd4e214d761718b8e0d6fc3d16bc`، شاخه `codex/reports-apk4` و نسخهٔ بدون تغییر **۰٫۲۳٫۱** است. کامیت اجرایی محلی: **`849388f959d70b08f8b9d0ae3c3857cbb69c90c1`**. همین گزارش و لاگ‌ها در کامیت شواهدِ پس از آن ثبت می‌شوند. هیچ push، انتشار، درخواست به داده/API واقعی، پیامک، هزینه یا تغییر دادهٔ تجاری انجام نشد. همهٔ ورودی‌ها SQLite در حافظه و fixture محلیِ ساختگی‌اند.

## P2-01 — مرز روز تاریخی تهران

`report-day-bounds.mjs` مرز شروع و پایان روز را از تقویم IANA `Asia/Tehran` پیدا می‌کند. جست‌وجوی اولین instant متعلق به تاریخ محلی، نیمه‌شب ناموجود بهار و تکرار ساعت پاییز را پوشش می‌دهد. روز بعد ابتدا در تقویم محلی محاسبه و سپس جداگانه به UTC تبدیل می‌شود؛ پایان روز با افزودن ۲۴ ساعت به instant ساخته نمی‌شود. این helper در timestampهای Flow و محدودهٔ ممیزی مصرف می‌شود. مسیر date-only، workDate، تاریخ کسب‌وکار و CTEهای هویت/دامنهٔ قبلی حفظ شده‌اند.

اثبات با **route واقعی ممیزی، SQLite واقعی، صفحه‌بندی خام cursor، formatter واقعی رابط و `readFlowSnapshot`/`buildFlowReport` واقعی** انجام شد. برای روز ۱۴۰۱/۰۳/۱۲ محدوده از `2022-06-01 19:30:00` تا پیش از `2022-06-02 19:30:00` است: نمونهٔ ۱۹:۴۵ روز اول داخل و ۱۹:۴۵ روز بعد بیرون است. رسید ساختگی `SYN-ORPHAN` با مقدار ۵ در snapshot و شاهد Flow فقط در روز درست حاضر است؛ روز قبل و بعد آن را نمی‌گیرند. محتوای خام جدول‌های آزمایش قبل/بعد یکسان است؛ cursor همچنان timestamp خام SQLite دارد.

| روز شمسی | شروع UTC | پایان UTC، خارج از بازه | طول |
|---|---|---|---|
| ۱۴۰۱/۰۳/۱۲ | 2022-06-01 19:30 | 2022-06-02 19:30 | ۲۴ ساعت |
| ۱۴۰۰/۱۰/۱۲ | 2022-01-01 20:30 | 2022-01-02 20:30 | ۲۴ ساعت |
| ۱۴۰۵/۰۸/۰۸ | 2026-10-29 20:30 | 2026-10-30 20:30 | ۲۴ ساعت |
| ۱۴۰۱/۰۱/۰۲ | 2022-03-21 20:30 | 2022-03-22 19:30 | ۲۳ ساعت، نیمه‌شب ناموجود |
| ۱۴۰۱/۰۶/۳۰ | 2022-09-20 19:30 | 2022-09-21 20:30 | ۲۵ ساعت، تکرار ساعت ۲۳ |

**RED پیش از تغییر تولید:** فرمان زیر پس از رفع فیلدهای اجباری fixture، ۱۰ تست را با ۵ موفق و ۵ شکستِ واقعی اجرا کرد؛ تابستان audit/Flow، بهار audit و پاییز audit/Flow شکست خوردند. زمستان و روز فعلی از ابتدا سالم بودند. نخستین تلاش fixture به‌علت نبود شناسهٔ عامل، خطای NOT NULL داشت و به‌عنوان RED محصول محسوب نمی‌شود؛ لاگ آن جدا حفظ شد.

`node --test --test-concurrency=2 tests/report-historical-day.test.mjs`

لاگ RED معتبر: `final-fix-p201-red.log`. خطای آماده‌سازی: `final-fix-p201-harness-error.log`.

**GREEN نهایی:** همان فرمان در سه فرایند جدا با `TZ=UTC`، `TZ=Europe/Berlin` و `TZ=Asia/Tehran`، هر بار **۱۰ موفق، صفر شکست/کنارگذاری** و exit=0 داشت. لاگ‌ها: `final-fix-p201-green-UTC.log`، `final-fix-p201-green-Europe-Berlin.log` و `final-fix-p201-green-Asia-Tehran.log`. مدت هر اجرا به‌ترتیب ۱۹٫۶۸، ۱۸٫۸۷ و ۱۹٫۲۶ ثانیه است؛ این اندازه‌گیری محلیِ تست است، نه عملکرد زنده.

## P2-02 — موجودی منفیِ معلوم

فقط دامنهٔ مقدار موجودی، عدد finite علامت‌دار می‌پذیرد. `chartNumber` برای تولید، نمونه، زمان و حداقل سفارش همچنان منفی را نامشخص می‌داند. ردیف نمودار موجودی اجازهٔ علامت را فقط برای سری اول تعیین می‌کند (`signed:[true,false]`). جدول و خروجی بالای گزارش نیز فقط `currentQty` را علامت‌دار می‌خوانند. داده و قواعد کسری/موجودی سرور تغییر نکرده‌اند.

نمودارِ دارای مقدار منفی، مقیاس منفی تا مثبت و خط صفر دارد؛ میلهٔ منفی به سمت چپ صفر و مثبت به سمت راست آن است. مقدار ‎−۱، صفر، ۲ و نامشخص در جدول، نمودار و باینری واقعی Excel از یکدیگر متمایزند. تست هندسهٔ DOM برای دامنهٔ ‎−۱ تا ۳ ثابت می‌کند طول میلهٔ ‎−۱ دقیقاً یک‌چهارم محور است و به خط صفر ختم می‌شود؛ میلهٔ مثبت از صفر آغاز می‌شود. مرتب‌سازی عددی، جست‌وجو و دامنهٔ نمودار حفظ شدند.

**RED واقعی پیش از اصلاح:** تست مدل نمودار مقدار `null` به‌جای ‎−۱ گرفت؛ مرورگر واقعی ManagementReports مقدار «نامشخص» به‌جای ‎−۱ دید. فرمان‌ها:

`node --test --test-concurrency=2 tests/report-signed-inventory.test.mjs`

`$env:BPA_REPORT_PREVIEW='http://127.0.0.1:4191'; node --test --test-concurrency=2 tests/report-signed-inventory.browser.test.mjs`

لاگ‌ها: `final-fix-p202-red.log` و `final-fix-p202-browser-red.log`؛ مرورگر ۰ موفق/۱ شکست. **تصحیح شواهد:** تست export در اجرای اول به‌علت نداشتن `openPurchases` در harness خطا داد؛ این شکست، RED باینری نیست. اجرای میانی نیز همین خطا را ثبت کرد (`final-fix-target-green.log`: ۱۱ موفق/۱ خطای harness). پس از تکمیل `openPurchases` و `movements`، تابع اصلی export از **نسخهٔ مبنای تغییرناپذیر 823c9949** استخراج، اجرا و با `erpWorkbookBytes` باینری شد؛ بازخوانی واقعی XLSX نشان داد D2 متن «نامشخص» است، درحالی‌که باید عدد ‎−۱ باشد. این RED تکمیلیِ باینری **پس از شروع اصلاح و بر کد مبنا** اجرا شد؛ به‌عنوان آزمون پیش از نخستین تغییر تولید ادعا نمی‌شود. RED مدل و رابط پیش از تغییر تولید معتبر بود.

بازتولید RED تکمیلی باینری:

`git show 823c9949:app/page.tsx > output/reports-apk4/final-fix-baseline-page.tsx`

`$env:BPA_REPORT_PAGE_SOURCE='output/reports-apk4/final-fix-baseline-page.tsx'; node --test --test-concurrency=2 --test-name-pattern='actual ManagementReports' tests/report-signed-inventory.test.mjs`

لاگ `final-fix-p202-binary-baseline-red.log`: ۰ موفق/۱ شکست assertion «نامشخص !== -1». فایل کامل مبنا تولیدشدنی است و در کامیت شواهد تکرار نشده است.

**GREEN:** با حذف متغیر `BPA_REPORT_PAGE_SOURCE` و خواندن کد جاری، فرمان تست واحد بالا **۲ موفق، صفر شکست/کنارگذاری** داد (`final-fix-p202-green.log`). تابع واقعی export با helper واقعی اجرا و باینری حاصل از `erpWorkbookBytes` با XLSX خوانده شد: D2 برابر ‎−۱ و نوع `n`، D3 صفر، D4 برابر ۲ و D5 «نامشخص» و نوع `s` است؛ RTL workbook نیز تأیید شد.

همان فرمان مرورگر، **۱ موفق، صفر شکست/کنارگذاری** در ۵٫۱۰ ثانیه داد (`final-fix-p202-browser-green.log`) و هر دو عرض **۱۴۴۰ و ۳۹۰** را پوشش می‌دهد. در نخستین اجرای بعد از اصلاح، سلول نامشخص در نمای جمع‌شدهٔ موبایل مخفی بود؛ harness اصلاح شد تا دکمهٔ موجود «نمایش جزئیات» را باز کند. تغییر تولید برای این موضوع انجام نشد. تصاویر `final-fix-inventory/inventory-1440.png` و `inventory-390.png` دیده و بازبینی شدند؛ PDF محلی `inventory.pdf` نیز تولید شد. فونت BPA-Vazir، RTL، نبود overflow و نبود خطای صفحه تأیید شد. بازآزمایی همهٔ ۹ تب انجام نشد.

## سازگاری و محدودهٔ بررسی

فرمان محدود زیر **۶۵ موفق، صفر شکست، صفر کنارگذاری**، exit=0 و مدت ۱۴٫۹۵ ثانیه داشت؛ لاگ کامل `final-fix-focused-green.log` است:

`node --test --test-concurrency=2 tests/management-report-filters.test.mjs tests/flow-report-api.test.mjs tests/flow-report.test.mjs tests/report-audit-api.test.mjs tests/report-pagination.test.mjs tests/report-time.test.mjs tests/report-wire-instants.test.mjs tests/report-instant-contract.test.mjs tests/report-export-instant.test.mjs tests/rpt07-audit.test.mjs tests/rpt08-chart.test.mjs tests/rpt08-export.test.mjs tests/erp-workbook.test.mjs tests/report-signed-inventory.test.mjs`

این مجموعه حفظ مجوز/حریم ممیزی، keyset و timestamp خام، date-only و اشیای منبع، Flow با بیش از ۲۰۰ دستور و سوابق تجمعی، صفر/نامشخص نمودار، export معتبر cleanroom/labor و قرارداد workbook را پوشش می‌دهد. ۱۰ تست تاریخی در سه TZ جدا علاوه بر این مجموعه‌اند؛ اعداد را به‌عنوان تعداد تست یکتای تجمیعی جمع نمی‌کنیم. `git diff --check` نیز موفق بود. خودبازبینی همهٔ hunkهای همین اصلاح انجام شد.

فایل‌های اجرایی: `app/lib/report-day-bounds.mjs`، `app/lib/flow-report-data.mjs`، `app/lib/management-report-filters.mjs`، `app/lib/report-chart.mjs`، `app/components/ReportChart.tsx`، `app/components/report-chart.css`، `app/page.tsx`. تست‌های افزوده: `tests/report-historical-day.test.mjs`، `tests/report-signed-inventory.test.mjs`، `tests/report-signed-inventory.browser.test.mjs`؛ fixture موجود `tests/fixtures/management-reports-harness.tsx` فقط گزینهٔ ساختگی signed گرفته است.

**حدود:** full-unit/full-browser/typecheck/build نهایی اجرا نشده‌اند و طبق brief بر عهدهٔ هماهنگ‌کننده‌اند. هیچ `pnpm test` یا اجرای نامحدود انجام نشد. خروجی ۱۸۱۴ رکورد موفقِ اجرای مرکزی لغوشدهٔ پیش از این اصلاح همچنان **INTERRUPTED، نه PASS** است. بازبینی مستقلِ همین اصلاح، گیت‌های نهایی، انتشار و پذیرش زنده هنوز ادعا نمی‌شوند. معیار هم‌زمانی کل تاریخچه کمتر از یک دقیقه، مهاجرت‌های ۱۱۶/۱۱۷ و پیش‌نیاز ناشر، و هشدار شناخته‌شدهٔ اندازهٔ chunk تغییری نکرده‌اند. یادداشت باریک با `bd --sandbox comments add` روی کارت‌های `bpa_erp-apk.4.1` و `bpa_erp-apk.4.8` افزوده شد؛ هر دو OPEN ماندند. لاگ `final-fix-beads.log` شامل موفقیت هر دو و هشدار نبود remote برای auto-export است؛ هیچ تنظیم remote یا push انجام نشد. سرور Vite متعلق به همین آزمون با Ctrl+C بسته شد.

## post-full-gate structural test correction

پس از تحویل بالا، هماهنگ‌کننده گیت کامل واحد را روی **`6ab8c2adf00e1436fd07c693c80f744e714e57e2`** اجرا کرد: **۲۲۵۱ تست، ۲۲۳۱ موفق، ۱ شکست، ۱۹ کنارگذاری**. این اجرا همچنان **FAIL** است؛ `final-unit.log` و `final-unit-summary.json` تغییر نکرده‌اند. فرمان دقیق و کامل اجرای RED در فیلد `command` فایل `final-unit-summary.json` ثبت است (`node --test --test-concurrency=2 --test-reporter=tap` همراه فهرست صریح فایل‌ها).

RED واقعی، `not ok 1920` در `final-unit.log:11941`، آزمون `organizes the ERP and protects QC, inventory masters, audit history, and go-live reset` در `tests/rendered-html.test.mjs:369` بود. انتظار قدیمی، عنوان «تاریخچه ممیزی سراسری» را داخل `app/page.tsx` جست‌وجو می‌کرد؛ عنوان پس از استخراج پذیرفته‌شدهٔ RPT07 در `app/components/AuditReport.tsx:66` قرار دارد. import واقعی در `app/page.tsx:4` و mount واقعی تب ممیزی در خط ۲۳۷۲۴ برقرارند.

اصلاح **فقط تست** است: فایل واقعی AuditReport خوانده و همان عنوان به‌صورت `<h2>تاریخچه ممیزی سراسری</h2>` الزام شد؛ علاوه بر آن import از مسیر واقعی و mount تب audit با `fromDate`، `toDate` و `displayClock` بررسی می‌شوند. هیچ‌یک از assertionهای QC، موجودی، تاریخچه، schema، migration و reset حذف یا تضعیف نشد. کد اجرایی و استخراج مؤلفه تغییر نکردند.

GREEN کل فایل پوشش‌دهنده با فرمان دقیق زیر: **۴۴ موفق، صفر شکست/کنارگذاری، exit=0**، مدت ۰٫۶۲ ثانیه؛ لاگ `final-fix-structural-test-green.log`:

`node --test --test-concurrency=2 tests/rendered-html.test.mjs`

اثبات `final-fix-structural-source-proof.json` هویت Git blob تمام **۷۹۴ فایل غیرتستی** را با مبنای `6ab8c2ad` مقایسه کرده است؛ فقط `tests/`، `docs/`، `output/` و `.beads/` خارج از این هش‌اند. هش SHA256 نگاشت فایل‌ها در مبنا و tree ثبت‌شده یکسان است: `ce8704e9b7ced20ce91bc785035e62b38915e617ed13b62225d14f793dfbcd1a`؛ `productionUnchanged=true` و `changed=[]`.

این پیوست همراه تغییر تست و دو فایل شواهد در کامیت محدود با عنوان `test(reports): follow extracted audit component in structural check` ثبت می‌شود؛ شناسهٔ نهایی کامیت در تحویل هماهنگ‌کننده اعلام می‌شود. این دور full suite، build، browser یا `pnpm test` اجرا نکرد؛ گیت کامل RED دوباره PASS نام‌گذاری نشده است. بازبینی مستقل تست و build/browser تازه با هماهنگ‌کننده است. هیچ داده واقعی، push یا انتشار انجام نشد.

</div>


## الحاق هماهنگ‌کننده — پاک‌سازی scratch از ورودی TypeScript

نخستین typecheck نهایی فقط روی `output/reports-apk4/final-fix-baseline-page.tsx` خطا داشت؛ این کپی تولیدشده برای بازتولید RED، به‌دلیل پسوند tsx وارد glob کامپایل پروژه شده بود و importهای نسبی‌اش در مسیر output وجود نداشتند. محتوای آن با `823c9949:app/page.tsx` دقیقاً تطبیق داده شد؛ فقط همان فایل به `final-fix-baseline-page.tsx.txt` تغییرنام یافت و SHA256 قبل/بعد یکسان ماند. کد اجرایی، تست‌ها و tsconfig تغییر نکردند. فایل همچنان محلی و تولیدشدنی است؛ برای بازتولید آینده می‌توان همین پسوند txt را در `BPA_REPORT_PAGE_SOURCE` داد. فرمان‌های قبلی بالا شرح اجرای واقعی گذشته‌اند، نه مسیر جاری فایل.

شاهد هویت و hash در `final-typecheck-scratch-disposition.json` و خطا/خروج۲ نخست در `final-typecheck-scratch-failure.log` و result همراهش حفظ است؛ آن شکست PASS نام‌گذاری نشد. بازاجرای `pnpm run typecheck` روی a9009773 خروج۰ داد (`final-typecheck-result.json`). build نهایی نیز خروج۰ داد و گیت سه فایل وابسته به dist تازه موفق شد؛ این نتایج پذیرش زنده یا full-unit تک‌اجرای سبز ادعا نمی‌کنند.
