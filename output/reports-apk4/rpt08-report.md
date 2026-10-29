<div dir="rtl" style="font-family:Vazir,sans-serif;text-align:right">

# RPT08 — شواهد محلی، ۳۰ اکتبر ۲۰۲۶

شاخه `codex/reports-apk4`؛ مبنا `12244d70`؛ کامیت کد `f1c817e`. تغییرات قبلی حفظ و ممیزی شدند؛ بازنویسی کار پذیرفته‌شده انجام نشد. تمام داده‌ها مصنوعی و APIها محلی‌اند. هیچ داده واقعی، پیامک، هزینه، انتشار، push یا تغییر نسخه انجام نشد. کارت `bpa_erp-apk.4.8` باید برای پذیرش زنده باز بماند.

|معیار|نتیجه و منشأ قابل بررسی|
|---|---|
|AC01|نمودار مرتبط در هر ۹ تب: تولید کلین‌روم، هدف/خروجی تولید، مراحل گردش، سالم/ضایعات تزریق، قبول/رد QC، موجودی/حداقل، خروجی/بازه عملکرد، نفرساعت و رویدادهای ممیزی. نمودار تولید مستقل از progressbar پذیرفته‌شده RPT03 است. `ReportChart.tsx`، `ProductionKpiScopePanel.tsx`، `FlowReconciliationReport.tsx`، `AuditReport.tsx` و `ManagementReportsView` در `app/page.tsx`.|
|AC02|نمودار RTL، قلم BPA-Vazir و اعداد فارسی؛ ۱۸ نمای ۱۴۴۰/۳۹۰ و ۹ PDF تولید شدند. contact sheet همه نماها و صفحه نخست PDF تولید بصری بررسی شدند؛ آزمایش مرورگر نبود overflow و خطای JS را بررسی می‌کند.|
|AC03|نمودار از همان پاسخ و ردیف خام گزارش است؛ درخواست مستقل ندارد. CollectionTable نمودار را از `windowed.matched` قبل صفحه‌بندی می‌سازد، شامل جست‌وجوی محلی. تولید دامنه جهانی KPI را صریح می‌گوید؛ جست‌وجوی محلی جدول به نمودار آن اعمال نمی‌شود. گردش از همان مراحل فیلترشده است. ممیزی صریحاً فقط همان صفحه سرور است، نه جمع تاریخچه؛ بار اول نیازمند پیمایش همه صفحات نیست. واحدها مقیاس مستقل دارند، مقدار نامعلوم صفر نمی‌شود.|
|AC04|ستون ویرایش کلین‌روم که عملیات واقعی نداشت حذف شد؛ متن ویرایش/تاریخچه حفظ شد. مسیرهای دارای عملیات واقعی بازنویسی نشدند.|
|AC05|پیوند بومی برنامه/دستور/Lot با شناسه API؛ `ReportSourceLink.tsx`. شناسه برنامه در گردش از والد موجود و در progress فقط برای خواننده مجاز برنامه دریافت می‌شود؛ خواننده غیرمجاز نه کد می‌بیند نه شناسه و هیچ fetch والد جدید ندارد. شناسه دستور legacy فقط از تطبیق یکتای دقیق کد ذخیره‌شده استخراج می‌شود؛ کد مبهم/نام محصول هیچ پیوند ساختگی ندارد. مقصد برنامه پارامتر plan را واقعاً انتخاب می‌کند. مقصد دستور تاریخی بسته/لغوشده/پیش‌نویس فقط نمایش منبع دقیق می‌دهد؛ ناموجود/غیرمجاز بسته می‌ماند و فرم دستور دیگری را باز نمی‌کند.|
|AC06|anchor واقعی با URLSearchParams؛ مرورگر کلیک میانی برنامه را در تب جدید بررسی می‌کند. دستور و Lot نیز href واقعی و شناسه دقیق دارند.|

اصلاحات نامعلوم فقط نمایش/خروجی را درست می‌کنند: accepted+repaired و مبنای روز کلین‌روم حفظ شد؛ نفرات یکتا و داده‌های معتبر کار حفظ شدند؛ مقادیر معتبر Excel عددی باقی می‌مانند. امنیت، وضعیت‌ها و داده تاریخی تغییر نکردند.

## TDD حفظ‌شده

خطاهای واقعی قبلی در `rpt08-red.log`، `rpt08-model-red.log`، `rpt08-links-red.log`، `rpt08-plan-red.log`، `rpt08-cleanroom-unknown-red.log`، `rpt08-labor-red.log`، `rpt08-unknown-scale-red.log`، `rpt08-quantity-table-red.log` و `rpt08-order-focus-red.log` محفوظ‌اند. آخری خطای واقعی بازشدن فرم دستور دیگر برای دستور بسته را ثبت می‌کند. Green فعلی روی کد نهایی دوباره اجرا شد. آزمون اضافه‌شده دسترسی ممنوع پوشش تکمیلی است، ادعای defect جدید ندارد.

## فرمان‌ها و نتایج

- probe تازه: `node output/reports-apk4/rpt08-loopback-probe.mjs` → `local probe`. شکست محیطی قدیمی `rpt08-loopback-probe.log` PASS محسوب نمی‌شود.
- واحد/API: `node --test --test-concurrency=2 tests/rpt08-chart.test.mjs tests/rpt08-export.test.mjs tests/rpt08-lineage.test.mjs tests/cleanroom-production-report.test.mjs tests/flow-report.test.mjs tests/flow-report-api.test.mjs tests/module-labor.test.mjs tests/report-plan-scope.test.mjs tests/report-plan-scope-client.test.mjs tests/rpt07-audit.test.mjs` → **۶۴ موفق، صفر شکست/کنارگذاری**؛ `rpt08-resumed-unit.log`.
- `pnpm typecheck` → موفق؛ `rpt08-resumed-typecheck.log`.
- مرورگر: `node scripts/test-browser.mjs --files rpt08-report-charts.browser.test.mjs management-reports.browser.test.mjs cleanroom-production-report.browser.test.mjs flow-report.browser.test.mjs rpt07-audit.browser.test.mjs production-interaction.browser.test.mjs --output output/reports-apk4/rpt08-resumed-browser` → **۲۴ موفق در ۶ فایل، صفر شکست/کنارگذاری**؛ تفکیک ۷+۸+۱+۱+۶+۱. `summary.json` و log هر فایل محفوظ است.
- یک اجرای اضافی `rpt08-resumed-focused.log` به علت wildcard شامل فایل مرورگر هم شد: **۳۵ موفق، صفر شکست/کنارگذاری**. این عدد با ۶۴ بالا جمع نمی‌شود.
- `git diff --check` → موفق.

آثار تصویری: `rpt08-resumed-browser/rpt08-report-charts/`، `contact.png` و `production-pdf-page1.png`.

آزمون تکمیلی دسترسی ممنوع ابتدا علیه سرور Vite با `watch:null` قدیمی اجرا شد و fixture جدید را نداشت؛ این شکست محیطی در `rpt08-source-access-stale-fixture.log` محفوظ است و به عنوان RED محصول محسوب نمی‌شود. سرور تازه با فرمان `node scripts/test-browser.mjs --files rpt08-source-access.browser.test.mjs rpt08-report-charts.browser.test.mjs --output output/reports-apk4/rpt08-final-source-browser` fixture فعلی را دریافت کرد؛ **۸ موفق، صفر شکست/کنارگذاری**. آزمون دسترسی هر چهار وضعیت بسته/لغوشده/پیش‌نویس/ابلاغ‌شده را با canView=0 می‌سنجد. در مجموع **۲۵ سناریوی یکتای مرورگر** تأیید شد؛ ۷ آزمون نمودار تکرار شده و دوباره شمرده نمی‌شوند.

عدد قدیمی ۷۰ focused مربوط به مرحله پیش از تغییرات نهایی lineage و فهرست دیگری از فایل‌هاست؛ جایگزین شواهد فعلی نیست. اجرای فعلی ۶۴ واحد/API بالا و ۲۵ سناریوی یکتای مرورگر مبنای این تحویل است. فایل‌های جدید پس از اجرا فقط از CRLF به LF تبدیل شدند؛ رفتار کد عوض نشد. `git diff --cached --check` پس از این اصلاح موفق بود. سه فایل زمان‌سنجی قدیمی RPT07 که regression با مسیر پیش‌فرض بازنویسی کرده بود از HEAD بازگردانده شدند؛ شواهد پذیرفته‌شده قبلی تغییر نکردند و ادعای نگهداری JSON زمان‌سنجی تازه نداریم.

## حدود پذیرش

تست‌های محلی جایگزین بازبینی مستقل هماهنگ‌کننده، بکاپ تازه/بازیابی معتبر، انتشار و پذیرش زنده نیستند. مرورگر و PDF از fixture مصنوعی ساخته شده‌اند و هیچ عددی وضعیت واقعی کارخانه نیست. کل suite نهایی شاخه و build را هماهنگ‌کننده اجرا می‌کند. کارت زنده باز است.

</div>

<div dir="rtl" style="font-family:Vazir,sans-serif;text-align:right">

## اصلاح دور اول بازبینی مستقل — P2

یافتهٔ `rpt08-independent-review.md`: «پیوند منبع دستور خارج از ۳۰۰ دستور اخیر کار نمی‌کند». در مبنای `76398559` ریشه فقط `work-orders&task` را به `focus` API وصل می‌کرد. مسیر جدید `forms&order` آرایهٔ ۳۰۰ دستور اخیر را می‌گرفت و منبع تاریخی مجاز را نمی‌یافت.

اصلاح کد `ae0f79c9`: تنها `refreshProductionOrders` در `app/page.tsx` شناسهٔ دقیق `forms&order` را برای فرم production یا فرم پیش‌فرض به همان `focus` موجود می‌فرستد. مسیر work-orders قبلی حفظ شد؛ فرم injection و گزارش‌های دیگر focus نمی‌گیرند. API، سقف ۳۰۰، مجوزها، وضعیت‌ها و wrapper فقط‌خواندنی تغییر نکردند.

- RED واقعی قبل اصلاح: `node --test tests/rpt08-source-focus.test.mjs`؛ خطای `root omitted exact source focus` با `null` به جای `HISTORICAL` در `rpt08-focus-round1-red.log`.
- GREEN نهایی: `node --test tests/rpt08-source-focus.test.mjs tests/rpt08-lineage.test.mjs` → **۵ موفق، صفر شکست/کنارگذاری**؛ `rpt08-focus-round1-green.log`. تست تازه ۳۰۲ دستور مصنوعی در SQLite می‌سازد، GET واقعی بدون focus نبود منبع قدیمی را اثبات می‌کند، تابع واقعی root را اجرا و پاسخ GET واقعی با focus را وارد FormsView واقعی می‌کند؛ HTML فقط‌خواندنی شامل کد دقیق همان دستور است. منبع ناموجود/مجوز UI ممنوع، API نقش ممنوع، مسیر task قبلی و دامنه فرم‌ها نیز بررسی شدند. زیرساخت DB/auth مصنوعی است؛ مجوز واقعی سرور تغییر نکرده است.
- `node scripts/test-browser.mjs --files rpt08-source-access.browser.test.mjs production-interaction.browser.test.mjs --output output/reports-apk4/rpt08-focus-round1-browser` → **۲ موفق، صفر شکست/کنارگذاری**؛ `summary.json` و لاگ هر فایل. منبع ممنوع در چهار وضعیت fail closed و فرم معمولی دستور ابلاغ‌شده حفظ شد.
- `pnpm typecheck` → موفق، exit=0؛ `rpt08-focus-round1-typecheck.log`؛ `git diff --cached --check` موفق.

نمودارهای بدون تغییر و suite کامل دوباره اجرا نشدند. تست مرز ۳۰۰ از GET واقعی و رندر سروری UI واقعی استفاده می‌کند؛ مرورگر مجزا مسیر ممنوع و فرم معمولی را می‌سنجد. پذیرش مرورگر زنده، بکاپ/انتشار و بازبینی مجدد مستقل همچنان گیت باز هستند. هیچ داده واقعی/API بیرونی، SMS، هزینه، push، انتشار یا تغییر نسخه انجام نشد.

</div>
