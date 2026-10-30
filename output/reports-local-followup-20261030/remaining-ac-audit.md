<div dir="rtl" style="font-family:Vazir,sans-serif;text-align:right">

# ممیزی باقیماندهٔ محلی گزارش‌ها — ۳۰ اکتبر ۲۰۲۶

مبنای ممیزی اولیه: شاخهٔ `codex/reports-apk4`، کامیت `788fe230ddebe577d23c97001d95e13afbb7a302` در worktree `reports-apk4-feature-retry`. ممیزی اولیه فقط‌خواندنی بود؛ پس از تحویل، هماهنگ‌کننده تکمیل دو پوشش تستی و سپس اصلاح display-only پس از RED واقعی را واگذار کرد. **حکم جاری در الحاق انتهای همین پرونده است**؛ جدول اولیه نتیجهٔ مرحلهٔ پیش از تکمیل تست‌هاست. بانک واقعی و سرویس آنلاین تغییر نکردند. فایل‌های هم‌زمان سایر عامل‌ها خارج از دامنه‌اند.

**وضعیت جاری:** پوشش تجمیعی RPT01-AC02 اضافه شد و یک خطای واقعی تفسیر UTC در نمایش تاریخچهٔ روزانه را یافت؛ پس از اصلاح محدود با مجوز هماهنگ‌کننده، سهTZ×دو عرض و۱۸Excel موفق‌اند. تست مستقیم حفظ شناسهٔ غیرNULL برنامه نیز اضافه و موفق شد. سه معیار سرعت هنوز بازند؛ benchmark گزارش‌ها فقط آماده شده و پذیرش زندهٔ این دور صفر نمونه دارد. جزئیات و خام‌های شکست/موفقیت در الحاق پایانی آمده‌اند.

**نتیجهٔ ممیزی اولیه:** کارهای محلیِ قبلاً پذیرفته‌شدهٔ RPT03/04/06/07/08 و دو فرزند هویت محصول را دوباره پیاده‌سازی نکنید. نقص تازه و بازتولیدشده‌ای در کد این موارد پیدا نشد. کمبود روشنِ غیرکارایی در آن مرحله، اثبات تجمیعی RPT01-AC02 روی یک instant واحد بود. سه معیار سرعت هنوز از سنجش محلی محدود یا شکست قبلی به پذیرش کامل تبدیل نمی‌شوند. مرز RPT02-AC08 باید حفظ شود؛ وجود دو دامنهٔ مستقل، مجوز برابرسازی تجاری آنها نیست.

این پرونده گزارش شواهد است، نه جایگزین کارت‌های Beads و نه مجوز بستن هیچ والد/گیت زنده.

## منابع و وضعیت معتبر

- دستور اصلی `C:/Users/milad/Documents/BPA ERP/AGENTS.md` و skillهای `bpa-erp-operator`، `erp-task-start` و `beads` خوانده شدند؛ worktree فایل AGENTS مستقل ندارد.
- `docs/README.md` و `docs/project-state.md`، سپس `docs/operations/reports-apk4-20261029.html` خوانده شدند. گفته‌های قدیمیِ «ناشر/CI/restore هنوز انجام نشده» در گزارش محلی، تاریخچه همان مرحله‌اند؛ گزارش جدیدتر تلاش دوم بر وضعیت انتشار مقدم است.
- Beads اصلی با `bd --sandbox` از `C:/Users/milad/Documents/BPA ERP` خوانده شد: والدها `.4.1` تا `.4.8`، فرزندهای `.4.2.3/.4.2.4/.4.1.6/.4.5.1`، تصمیم‌های `.4.6.1/.4.6.2/.4.6.3` و commentهای تحویل مرتبط. هیچ عملیات update/close/sync اجرا نشد.
- گزارش تازهٔ `C:/Users/milad/.codex/worktrees/reports-apk4-rollback-retry/BPA ERP/docs/operations/release-0.24.0-retry-20261030.html` و JSON کنار آن می‌گویند تلاش دوم پیش از browser/API گزارش با `READONLY_PREFLIGHT_UNAVAILABLE` متوقف شد: `browserCreated=false`، `candidateReportApiRequests=0`، `coldSamples=0` و ACها `NOT_RUN`. این شواهد موجود روی دیسک خوانده شدند؛ وضعیت زنده در این ممیزی بازبینی نشد.
- همان JSON، واحد تازهٔ ۲۳۳۷ موفق/صفر شکست/یک skip با portable جدا، پوشش ترکیبی ۱۲۴ فایل/۲۳۰ آزمون مرورگر، CI موفق و restore مستقل را برای تلاش مشخص خود ثبت می‌کند. اینها گیت‌های تاریخی همان candidate هستند؛ اجرای تازهٔ ممیز یا مجوز انتشار بعدی نیستند.

## ماتریس تمام ۶۰ معیار اصلی

«موجود» یعنی رفتار محدود در کد/تست و شواهد تحویل وجود دارد؛ معنای آن پذیرش زنده نیست. گروه‌بندی ردیف‌ها همهٔ ACهای هر بخش را بدون حذف پوشش می‌دهد.

| کارت / معیارها | محلی تکمیل‌شده یا محفوظ | واقعاً مفقود / حد اثبات | طبقهٔ اقدام |
|---|---|---|---|
| RPT01 AC01، AC07 | سربرگ تهران مستقل از TZ؛ formatter واقعی در سه TZ و نیمه‌شب آزموده شده؛ کار بسته قبلی محفوظ. | نقص تازه یافت نشد. | تکرار پیاده‌سازی لازم نیست؛ پذیرش نسخهٔ آینده جداست. |
| RPT01 AC02 | clock مشترک سرور، مهر دریافت مدیریت، formatter ممیزی، Flow و Excel دریافت‌شده موجودند. | **آزمون تجمیعی همهٔ مصرف‌کنندگان برای همان instant و اختلاف کمتر از یک دقیقه موجود نیست.** تست‌های فعلی بخش‌ها را جدا می‌سنجند. | کمبود محلیِ اثبات؛ ابتدا فقط تست تجمیعی، تغییر app فقط در صورت RED واقعی. |
| RPT01 AC03، AC04، AC05، AC06 | قالب صفرپیشرو مشترک، offset نمایشی سرور، report-only ISO allowlist، cursor خام و تاریخ تجاری محفوظ؛ DST تاریخی Flow/ممیزی نیز رفع شده. | `CleanroomRequests` عملیاتی هنوز مهر دستگاه دارد؛ خارج از تب گزارش مدیریتی در گزارش قبلی صریح مانده است. تغییر همهٔ تاریخچه‌های کل اپ از این کارت استنتاج نشود. | در دامنهٔ مدیریتی نقص تازه اثبات نشد؛ مرز دامنه محفوظ. |
| RPT01 AC08 | آزمون‌های UTC/Berlin/Tehran موجود و runner/CI آنها را کشف می‌کنند؛ شواهد CI تلاش جدید موجود است. | اجرای موفق CI مربوط به candidate/تلاش ثبت‌شده است، نه انتشار بعدی. | کد جدید لازم نیست؛ گیت هر candidate مستقل. |
| RPT02 AC01 تا AC07 | سرویس و endpoint مشترک، scope پاسخ، ماه/معوقه، parity سه نما، URL و Excel/PDF؛ دو تکمیل هویت/تشخیص نیز موجودند. | نقص تازه یافت نشد؛ شناسهٔ تاریخیِ نامشخص نباید از نام حدس زده شود. | کار محلی تکمیل؛ پذیرش زنده جدا. |
| RPT02 AC08 | توضیح صریح تفاوت مبنا و لینک دوطرفه موجود است؛ برنامه خروج متصل به plan_id، کلین‌روم گزارش مستقل ثبت تولید/روزهای بسته‌بندی است. | متن سند را به معنی packaging-batch مساوی workflow/plan اجرا نکرده‌اند. لینک برنامه→کلین‌روم فقط `from=scope.start` دارد؛ برگشت bare به ماه پیش‌فرض می‌رود. حفظ return scope الزام صریح این AC نیست. | **مرز قرارداد/داده**؛ نقص تازهٔ کد محسوب نمی‌شود. تغییر مبنا فقط با منبع/تصمیم صریح مالک. |
| RPT02 AC09 تا AC11 | تعریف/tooltip/API، seeded parity و اعداد fixture سند موجود؛ fixture آمار کارخانه معرفی نشده. | نقص تازه یافت نشد. | کار محلی تکمیل؛ گیت نسخهٔ آینده جدا. |
| RPT03 AC01 تا AC04 | نوار حداکثر۱۰۰، درصد واقعی/مازاد/tooltip، مرتب‌سازی عددی و مؤلفه مشترک Reports/PPC/Progress موجود. | نقص تازه یافت نشد؛ رفتار پذیرفته‌شدهٔ مازاد درصدی بازنویسی نشود. | فقط پذیرش زندهٔ candidate بعدی باقی است. |
| RPT04 AC01 تا AC06 | پیش‌فرض خروج معتبر، فیلتر پیش‌فرض، جست‌وجوی سروری و cursor، empty-state، URL و صفحه‌کلید؛ اصلاحات بازبینی انجام شده. | نقص تازه یافت نشد؛ مرورگر تازه در این ممیزی اجرا نشد. | کار محلی تکمیل؛ شواهد مرورگر قبلی و گیت نسخهٔ آینده جدا. |
| RPT05 AC01 تا AC05، AC07، AC08 | تنظیمات collapsed جدا، شمارش/اولویت عملیاتی، snapshot با زمان، CTA/مسئول و جمع‌بندی محفوظ؛ projectionهای باریک و کنترل مالکیت render موجود. | نقص تازه در این ممیزی اثبات نشد. | کار محلی تکمیل؛ با مالک کارایی تداخل نکنید. |
| RPT05 AC06 | skeleton/content محلی و ۲۰ اجرای localhost قبلاً ثبت شده؛ پنج API باریک شده‌اند. | cold کنترل‌شده هنوز ۳۰۴۲–۳۱۴۲ms و شکست قبلی زنده ۵۲۴۷٫۶۱۵ms است؛ تلاش دوم صفر نمونه داشت. علت/رفع کامل live اثبات نشده. | **شکاف کارایی باز**؛ مالک جدا `.4.5.1` در همین دور. حد۲۰۰۰ms تغییر نکند. |
| RPT06 AC01 تا AC08 | midpoint/tooltip، sort، آستانه نمایشی، sparkline/trend، preset تهران، URL و اصلاح روز منتخب موجودند. | محصول/خط آرشیو طبق تصمیم صریح مالک خارج از دامنه است؛ دادهٔ تاریخی فاقد انتساب نباید ساخته شود. | تکمیل طبق قرارداد مؤثر مالک؛ تصمیم‌های بسته دوباره سؤال نشوند. |
| RPT06 AC09 | تست زمان‌دار فعلی **warm filter→content** کمتر از۲ثانیه است؛ عدد قبلی ۱۳۸–۱۹۰ms فقط synthetic/warm است. | cold navigation روی production bundle و پذیرش شبکهٔ واقعی از این تست اثبات نمی‌شود. | کمبود سنجش محلیِ نماینده/پذیرش زنده؛ نقص source جدید اثبات نشده. |
| RPT07 AC01 | صفحه۵۰تایی و API→render محلی ۱۳۳/۱۸۴ms موجود. | cold Vite کامل دسکتاپ ۳۸۸۵ms بود؛ production-bundle cold یا شبکهٔ واقعی از request→render ثابت نمی‌شود. | کمبود سنجش محلیِ نماینده/پذیرش زنده؛ الزام رفع مستقل Vite استنتاج نشود. |
| RPT07 AC02 تا AC08 | cursor/order/index، شماره پیوسته پس از sort صفحه، شناسه، برچسب/fallback/warning، URL و خروجی همه صفحات با لغو race موجود. | job/stream پیشنهاد سند است؛ عدم اجرای job به‌خودی‌خود نقص AC08 نیست. sort صفحه‌ای صریح است؛ full export ترتیب سرور دارد. | کار محلی تکمیل؛ دوباره پیاده‌سازی نشود. |
| RPT08 AC01 تا AC06 | نمودار۹تب، RTL/وزیر/PDF، داده مشترک، ستون بی‌عملیات حذف‌شده، source exact-ID و anchor بومی؛ historical focus خارج۳۰۰ و موجودی منفی نیز رفع شده‌اند. | هیچ نقص تازه‌ای یافت نشد؛ تست‌های واحد فقط، نه پذیرش بصری تازه، در این ممیزی اجرا شدند. | کار محلی تکمیل؛ پذیرش زنده جدا. |

## دو فرزند باقی‌ماندهٔ RPT02

| کارت | نتیجهٔ واقعی | حد یا اقدام کوچک |
|---|---|---|
| `.4.2.3` شناسه محصول برنامه پیش از BOM | **محلی تکمیل و مستقلاً Approved** در `3cf77afb/b6d5fcaf`: فرم productId واقعی، validation محصول موجود/فعال و کنترل تراکنشی، nullable migration0117 بدون backfill، resolver صریح/تاریخی جدا. آزمون موجود در اجرای تازه سبز شد. | OPEN بودن کارت به معنی کمبود source نیست. P3 قبلی هنوز هست: تست `tests/monthly-product-id.test.mjs:22` پیش از update/close شناسه را NULL می‌کند؛ حالت دوم با شناسهٔ غیرNULL و payload مخالف، حفظ همان شناسه را مستقیماً نمی‌سنجد. **فقط تکمیل اختیاری تست**؛ خود UPDATEها product_id را بازنویسی نمی‌کنند (`app/api/production-plans/route.ts:170,186`). |
| `.4.2.4` provenance تشخیص خارج از فیلتر | **محلی تکمیل و مستقلاً Approved** در `70c04138/823c9949`: issue قبل فیلتر محصول همان resolver معتبر را نگه می‌دارد و scopeSheets همان را می‌گیرد؛ raw dangling از شناسه معتبر جداست. | ۱۴ تست SQLite→binary XLSX در اجرای تازه موفق بودند؛ جمع‌ها/ستون‌ها/RTL و اعداد واقعی binary محفوظ. نقص محلی تازه پیدا نشد. بستن کارت تابع گیت انتشار/پذیرش است. |

## کوچک‌ترین کار قابل ارجاع، بدون حدس قاعده

۱. **RPT01-AC02 — فقط شواهد:** یک fixture با instant مشخص و Date header معتبر بسازید؛ دستگاه عمداً چند ساعت منحرف و TZ در UTC/Berlin/Tehran باشد. مسیر واقعی سربرگ، مهر دریافت مدیریت و XLSX، Flow UI/XLSX، ممیزی و زمان event هم‌instant، و آرشیو عملکردِ همان واقعه را مقایسه کنید. اختلاف کمتر۶۰ثانیه فقط برای یک واقعه/instant سنجیده شود؛ رویداد تاریخی را با زمان دریافت امروز برابر نکنید. تاریخ کاری، cursor، deadline و JSON snapshot تاریخی دست‌نخورده بمانند. تست فعلی `tests/report-time.test.mjs:10-13` فقط سه expression را اجرا می‌کند؛ `tests/display-clock-integration.test.mjs:16` transport/مهر را جدا و `tests/report-export-instant.test.mjs:12,31` دو workbook را جدا می‌سنجند.

۲. **RPT06-AC09 و RPT07-AC01 — سنجش، نه اصلاح حدسی:** اگر دامنهٔ کارایی این دور شامل آنهاست، همان production bundle و کپی معتبر/fixture مجاز با دو عرض۱۴۴۰/۳۹۰ را از context سرد تا تمام بدنه‌های لازم و DOM تازه اندازه بگیرید. `tests/report-performance.browser.test.mjs:34` warm-filter است؛ ممیزی زمان API تا۵۰ردیف را جدا ثبت کرده است. سنجش قبلی را به cold تغییرنام ندهید و از شکست Vite نتیجهٔ الزام rewrite برنامه نگیرید. هر کمبود runtime فقط بعد از بازتولید به patch تبدیل شود. موفقیت محلی هم گیت زنده را نمی‌بندد.

۳. **P3 تست `.4.2.3` اختیاری:** یک حالت product_id غیرNULL برای update/close با payload متعارض اضافه شود؛ انتظار حفظ شناسهٔ اصلی و audit است. هیچ تغییر source یا دادهٔ تاریخی از این یادداشت لازم نمی‌آید.

۴. **اقدام محلی اضافه برای RPT02-AC08 توصیه نمی‌شود:** یادداشت و لینک مستقل موجود را حفظ کنید. بازگرداندن scope انتخاب‌شده قابلیت اضافی است و شرط گم‌شدهٔ صریح کارت نیست؛ تبدیل دوره/محصول نام‌محور یا برابرکردن بسته‌بندی با برنامه نیازمند منبع تجاری معتبر است.

## شواهد کد و گزارش‌های تکمیل‌شده

- زمان: `app/lib/report-time.mjs:27`، `app/lib/report-labels.mjs:4`، `app/page.tsx:22990,23219,23279,27159`، `app/components/AuditReport.tsx:53,76,80`؛ serializerهای report-only در workflow/module/purchase/warehouse/audit و allowlistهای `readReportPage` در injection/QC/nonconformities موجودند. `tests/report-historical-day.test.mjs` مرزهای۲۳/۲۵ساعته تاریخی را می‌سنجد.
- scope و مرز مستقل: `app/components/ProductionKpiScopePanel.tsx:48-50`، `app/lib/report-plan-scope-client.mjs:15,31-40`؛ `.4.2.4` از `issue.product_id/product_resolution` معتبر استفاده می‌کند، نه raw parent ID.
- محصول صریح: `output/reports-apk4/monthly-product-id-report.md` و `monthly-product-independent-review.md`؛ minor یادشده در همان review وجود دارد.
- diagnostics: `output/reports-apk4/excluded-lineage-report.md` و `excluded-lineage-independent-review.md`؛ Approved و بدون یافتهٔ مهم/جزئی باز در دامنه همان اصلاح.
- RPT03/04/06/07/08: گزارش‌های `rpt03-report.md`، `rpt04-report.md`، `rpt04-fix1-report.md`، `rpt06-report.md`، `rpt07-report.md` و `rpt08-report.md` به‌همراه بازبینی‌ها و الحاق‌های نهایی در HTML اصلی حفظ شده‌اند؛ گزارش‌های قبل از اصلاح، حکم نهایی بعد از اصلاح را نقض نمی‌کنند.

## اجرای تازهٔ محدود ممیز

همه داده‌ها SQLite حافظه‌ای/fixture ساختگی بودند. browser، build، full unit، CI، شبکه، production یا API زنده اجرا نشد. آزمون‌های binary بدون env ذخیرهٔ artifact، در حافظه تولید/بازخوانی شدند؛ binary تاریخی بازنویسی نشد.

- اجرای اول: **۱۰۲ موفق، صفر شکست، صفر skip/cancel، خروج۰، ۲۴۵۹۰٫۶۶۳۹ms**؛ لاگ `remaining-ac-focused.log`، SHA256 `4ec07a114d7bad50910b96d7b30c7225b8774d2bfa905baae0687b1d60a0759d`.
- اجرای دوم RPT04: **۷ موفق، صفر شکست، صفر skip/cancel، خروج۰، ۶۴۷٫۱۴۹۱ms**؛ لاگ `remaining-ac-rpt04.log`.
- در مجموع **۱۰۹ تست یکتا موجود**؛ این عدد شامل browser یا تمام۶۰AC به‌صورت acceptance انتهابه‌انتها نیست.
- فرمان نخست یک نام فایل اشتباه `tests/consumption-variance-options.test.mjs` داشت که موجود نبود و runner آن را در مجموعهٔ۱۰۲تست اجرا نکرد. پس از مشاهده، RPT04 با نام واقعی `tests/consumption-variance-api.test.mjs` جدا اجرا و۷/۷ موفق شد. هیچ تستی به دلیل آن نامِ ناموجود موفق شمرده نشده است.

```powershell
node --test --test-concurrency=2 tests/header-timezone.test.mjs tests/report-time.test.mjs tests/report-instant-contract.test.mjs tests/report-export-instant.test.mjs tests/report-wire-instants.test.mjs tests/display-clock-integration.test.mjs tests/report-historical-day.test.mjs tests/report-plan-scope.test.mjs tests/report-plan-scope-client.test.mjs tests/report-plan-excluded-lineage.test.mjs tests/monthly-product-id.test.mjs tests/monthly-product-migration.test.mjs tests/rpt03-surplus.test.mjs tests/consumption-variance-options.test.mjs tests/report-performance.test.mjs tests/rpt07-audit.test.mjs tests/report-audit-api.test.mjs tests/rpt08-chart.test.mjs tests/rpt08-lineage.test.mjs tests/rpt08-export.test.mjs
node --test --test-concurrency=2 tests/consumption-variance-api.test.mjs
```

## مواردی که محلی بسته نمی‌شوند

پذیرش زندهٔ هر۸والد و دو فرزند، کارایی سرد واقعی، readiness/readonly preflight روی میزبان واقعی و گیت هر انتشار آینده همچنان بازند. کار preflight و Home performance در این دور مالک مستقل دارند. CI/backup/restore تلاش قبلی تکرار نشده و برای publication تازه قابل جایگزینی نیست. تصمیم‌های بستهٔ RPT06 درباره midpoint، آستانه۶۰/۸۰ و استقلال محصول دوباره باز یا حدس زده نشوند. دادهٔ کارخانه و تعداد برنامه‌های ناشناختهٔ زنده در این ممیزی نامشخص‌اند؛ اعداد مشاهدهٔ۲۷اکتبر جاری اعلام نمی‌شوند.

## الحاق پس از ارجاع هماهنگ‌کننده — حکم جاری

دو کمبود محلیِ این ممیزی انجام شدند؛ ادعای «بدون اصلاح source» بالا فقط توصیف مرحلهٔ اولیه است. Beads و گیت زنده همچنان بازند و در این کار تغییر نکردند.

**RED واقعیِ کشف‌شده توسط آزمون تجمیعی:** تاریخچهٔ عادی `DailyWorkReports`، مقدار UTC ذخیره‌شدهٔ `2026-10-29 09:00:00` را از API عادی خام می‌گرفت. `new Date(iso)` در مرورگر Berlin آن را ساعت محلی می‌دانست و در تهران **۱۱:۳۰** نشان می‌داد؛ همان instant در سربرگ، مهر مدیریت، Flow و ممیزی **۱۲:۳۰** بود. لاگ خام `clock-parity-existing-green.log` با وجود نام اولیهٔ فایل، **FAIL واقعی/RED** است؛ هرگز GREEN شمرده نمی‌شود. علت دقیق در `app/sections/DailyWorkReports.tsx` تابع `time` بود. shared `reportInstantIso` قبلاً برای همان timestampهای daily در DTO مسیر performance به کار می‌رفت؛ مسیر write جاری `stamp=now.toISOString()` دارد و قرارداد parser، SQLite CURRENT_TIMESTAMP را UTC می‌شناسد. بنابراین تبدیل فقط همان instant شناخته‌شده است، نه تغییر تاریخ کاری.

**اصلاح محدود مجاز:** هماهنگ‌کننده صریحاً اصلاح display-only تاریخچهٔ عادی را پس از این RED مجاز کرد. `time` اکنون قبل از `Intl.DateTimeFormat` همان `reportInstantIso` موجود را اجرا می‌کند. دقیقه‌ای‌بودن نمایش `HH:MM` حفظ شد؛ timestamp مبهم/date-only عددِ زمان ساختگی نمی‌گیرد. هیچ API، serializer عادی، schema، تاریخ کار، امتیاز، حقوق، deadline، ردیف ذخیره‌شده یا قاعدهٔ تجاری تغییر نکرد. فقط یک import و یک تابع نمایشی عوض شد.

**GREEN تجمیعی:** `tests/report-clock-parity.browser.test.mjs` در صفحهٔ واقعی fixture، سربرگ واقعی استخراج‌شده، مدیریت، Flow، AuditReport و فهرست روزانهٔ واقعی را با HTTP-Date واحد می‌سنجد. ممیزی از route واقعی/SQLite و Flow از builder واقعی می‌آیند؛ transport ماژول synthetic است و این آزمون پذیرش کامل API/auth تولید نیست. سه TZ `UTC/Europe/Berlin/Asia/Tehran` × دو عرض۱۴۴۰/۳۹۰، با انحراف دستگاه منفی۸ساعت/مثبت۹ساعت اجرا شد. هر۶حالت یک instant و اختلاف۱ثانیه داشتند؛ ۱۸ خروجی واقعی XLSX نیز خوانده شدند. ردیف‌های اولیهٔ audit/daily قبل/بعد برابر و درخواست mutation از مرورگر صفر بود. API performance نیز همان واقعه را با ISO صریح در focused DTO برگرداند. `clock-parity-final-green.log`: **۱/۱ موفق، صفر شکست/skip**؛ `clock-parity/summary.json` تمام۶حالت را ثبت می‌کند. بنابراین کمبود محلیِ محدود AC02، اکنون با RED→GREEN و اصلاح فوق پوشش دارد؛ پذیرش همهٔ تاریخ‌های کل اپ یا زنده ادعا نمی‌شود.

شکست‌های اولیهٔ harness جدا حفظ شدند: `clock-parity-first-run.log` برخورد unique تاریخ fixture؛ `clock-parity-fixture-retry.log` خواندن سربرگ پیش از اولین tick همگام؛ `clock-parity-header-tick-retry.log` تفاوت رقم لاتین در writer استاندارد Excel. این سه، RED محصول نیستند. اجرای `clock-parity-utc-fix-green.log` پس از عبور۶حالت، در assertion نامناسب `reports.length` شکست خورد چون performance-only عمداً فهرست reports خالی دارد؛ تست به focused DTO واقعی اصلاح و اجرای نهایی بالا موفق شد. هیچ assertion زمانی حذف/ضعیف نشد.

**P3 شناسهٔ غیرNULL:** یک تست مستقیم جدید به `tests/monthly-product-id.test.mjs` اضافه شد. برنامهٔ واقعاً ایجادشده با SYN-A، payload مخالف SYN-B در update و close می‌گیرد؛ پاسخ update و ردیف SQLite پس از هر دو، SYN-A را نگه می‌دارند؛ target۲۰، status بسته، دو audit و فقط اعلان اولیه باقی‌اند. کل فایل **۱۹/۱۹ موفق** در `nonnull-product-existing-green.log` است. رفتار از قبل صحیح بود؛ RED محصول یا اصلاح app برای این مورد ادعا نمی‌شود.

**پس‌رفت واحد:** پس از اصلاح display و سازگارشدن adapter استخراج سورس توسط عامل کارایی، `daily-history-focused-final.log` **۶۵موفق/صفرشکست/صفرskip** ثبت کرد؛ شامل۳تست تازهٔ parser واقعی نمایش در سهTZ، رفتار امتیاز/جریمه/حریم/رشته تاریخ، RPT06 و formatterهاست. اجرای پیشین `daily-history-focused-green.log` **۵۹PASS/۱FAIL adapter** داشت: هنگام استخراج هم‌زمان page، `report-time.test.mjs` در source.match شکست خورد؛ خام محفوظ است و با نتیجهٔ نهایی جایگزین نشده است. این شکست مربوط به محل فایل مؤلفه بود، نه تغییر ساعت یا قاعدهٔ تجاری.

**روش کارایی آماده، هنوز اجرا نشده:** `scripts/benchmarks/reports-content-local/README.md`، `proxy.mjs` و `browser-benchmark.mjs` برای RPT06/RPT07 آماده‌اند؛ فقط `node --check` اجرا شد. برنامهٔ سنجش production bundle، دو عرض، cold context/cache-disabled و warm با prime جدا، body کامل واقعی + DOM مطابق همان پاسخ، داده‌های خروجی امن، گارد GET loopback و fingerprint کپی business/schema پیش/پس را دارد. اجرا منتظر freeze/build نهایی و پنجرهٔ بدون benchmark هم‌زمان عامل Home است؛ این آماده‌سازی هیچ عدد کارایی تازه یا پذیرش محلی/زنده تولید نکرده است.

ماتریس جاری با مرحلهٔ اول فرق دارد: RPT01-AC02 **محلی محدود رفع/آزموده‌شده**؛ P3 `.4.2.3` **تست مستقیم تکمیل‌شده**؛ RPT02-AC08 **مرز قرارداد مستقل محفوظ**؛ RPT05-AC06 و RPT06-AC09 و RPT07-AC01 **کارایی کامل/زنده هنوز باز**؛ سایر کارهای محلی قبلی دوباره پیاده‌سازی نشدند. نمونهٔ معتبر live در این نوبت **صفر** است.

</div>

الحاق وضعیت مرورگر: `clock-parity-regression/summary.json` چهار فایل را کامل اجرا کرد: AC02 جدید۱PASS، daily shell۴PASS و daily unread۴PASS؛ display-clock یک timeout metadata داشت. بازاجرای **بدون تغییر همان تست** در `clock-parity-display-clock-rerun/summary.json` یکPASS/صفرFAIL/صفرskip ثبت کرد. پوشش ترکیبی همین۴فایل **۱۰تست یکتا** است، نه اجرای خام کاملاً سبز؛ شکست اولیه محفوظ است. خروجی‌های آیندهٔ تست AC02 به پوشهٔ یکتای run می‌روند تا summary قبلی بازنویسی نشود.
