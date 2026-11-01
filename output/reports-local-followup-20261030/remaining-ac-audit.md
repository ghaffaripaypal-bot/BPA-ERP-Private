<div dir="rtl" style="font-family:Vazir,sans-serif;text-align:right">

# ممیزی باقیماندهٔ محلی گزارش‌ها — ۳۰ اکتبر ۲۰۲۶

مبنای ممیزی اولیه: شاخهٔ `codex/reports-apk4`، کامیت `788fe230ddebe577d23c97001d95e13afbb7a302` در worktree `reports-apk4-feature-retry`. ممیزی اولیه فقط‌خواندنی بود؛ پس از تحویل، هماهنگ‌کننده تکمیل دو پوشش تستی و سپس اصلاح display-only پس از RED واقعی را واگذار کرد. **حکم جاری در الحاق انتهای همین پرونده است**؛ جدول اولیه نتیجهٔ مرحلهٔ پیش از تکمیل تست‌هاست. بانک واقعی و سرویس آنلاین تغییر نکردند. فایل‌های هم‌زمان سایر عامل‌ها خارج از دامنه‌اند.

**وضعیت جاری پس از formal روی HEAD0d2:** گپ‌های UTC/قالب کامل DailyWorkReports وDailyReportDiscussion طبق bpa_erp-apk.4.1.7 با RED واقعی رفع و۷۱focused+۹browser موفق شدند؛ تست مستقیم حفظ product_id غیرNULL۱۹/۱۹GREEN موجود را اثبات کرد. RPT06/07 نهایی۸۰/۸۰ وRPT05 باعامل مالک۴۰/۴۰ محلی موفق‌اند؛ تمامcoldهای کنترل‌شده معیار خام <۲۰۰۰ms را رعایت کردند. full unit/browser تازهٔ ریشه مستقل موفق شده است؛ پذیرش زنده صفر ووالدهای live بازند. متن مراحل وتمام شکست‌های قبلی درادامه تاریخی‌اند؛ حکم آخر وارجاع raw نهایی درانتهای پرونده است.

**نتیجهٔ ممیزی اولیه:** کارهای محلیِ قبلاً پذیرفته‌شدهٔ RPT03/04/06/07/08 و دو فرزند هویت محصول را دوباره پیاده‌سازی نکنید. نقص تازه و بازتولیدشده‌ای در کد این موارد پیدا نشد. کمبود روشنِ غیرکارایی در آن مرحله، اثبات تجمیعی RPT01-AC02 روی یک instant واحد بود. سه معیار سرعت هنوز از سنجش محلی محدود یا شکست قبلی به پذیرش کامل تبدیل نمی‌شوند. مرز RPT02-AC08 باید حفظ شود؛ وجود دو دامنهٔ مستقل، مجوز برابرسازی تجاری آنها نیست.

این پرونده گزارش شواهد است، نه جایگزین کارت‌های Beads و نه مجوز بستن هیچ والد/گیت زنده.

## منابع و وضعیت معتبر

- دستور اصلی `C:/Users/milad/Documents/BPA ERP/AGENTS.md` و skillهای `bpa-erp-operator`، `erp-task-start` و `beads` خوانده شدند؛ worktree فایل AGENTS مستقل ندارد.
- `docs/README.md` و `docs/project-state.md`، سپس `docs/operations/reports-apk4-20261029.html` خوانده شدند. گفته‌های قدیمیِ «ناشر/CI/restore هنوز انجام نشده» در گزارش محلی، تاریخچه همان مرحله‌اند؛ گزارش جدیدتر تلاش دوم بر وضعیت انتشار مقدم است.
- Beads اصلی با `bd --sandbox` از `C:/Users/milad/Documents/BPA ERP` خوانده شد: والدها `.4.1` تا `.4.8`، فرزندهای `.4.2.3/.4.2.4/.4.1.6/.4.5.1`، تصمیم‌های `.4.6.1/.4.6.2/.4.6.3` و commentهای تحویل مرتبط. هیچ عملیات update/close/sync اجرا نشد.
- گزارش تازهٔ `C:/Users/milad/.codex/worktrees/reports-apk4-rollback-retry/BPA ERP/docs/operations/release-0.24.0-retry-20261030.html` و JSON کنار آن می‌گویند تلاش دوم پیش از browser/API گزارش با `READONLY_PREFLIGHT_UNAVAILABLE` متوقف شد: `browserCreated=false`، `candidateReportApiRequests=0`، `coldSamples=0` و ACها `NOT_RUN`. این شواهد موجود روی دیسک خوانده شدند؛ وضعیت زنده در این ممیزی بازبینی نشد.
- همان JSON، واحد تازهٔ ۲۳۳۷ موفق/صفر شکست/یک skip با portable جدا، پوشش ترکیبی ۱۲۴ فایل/۲۳۰ آزمون مرورگر، CI موفق و restore مستقل را برای تلاش مشخص خود ثبت می‌کند. اینها گیت‌های تاریخی همان candidate هستند؛ اجرای تازهٔ ممیز یا مجوز انتشار بعدی نیستند.

## ماتریس اولیهٔ تمام ۶۰ معیار اصلی — پیش از تکمیل‌های این دور

«موجود» یعنی رفتار محدود در کد/تست و شواهد تحویل وجود دارد؛ معنای آن پذیرش زنده نیست. گروه‌بندی ردیف‌ها همهٔ ACهای هر بخش را بدون حذف پوشش می‌دهد.

| کارت / معیارها | محلی تکمیل‌شده یا محفوظ | واقعاً مفقود / حد اثبات | طبقهٔ اقدام |
|---|---|---|---|
| RPT01 AC01، AC07 | سربرگ تهران مستقل از TZ؛ formatter واقعی در سه TZ و نیمه‌شب آزموده شده؛ کار بسته قبلی محفوظ. | نقص تازه یافت نشد. | تکرار پیاده‌سازی لازم نیست؛ پذیرش نسخهٔ آینده جداست. |
| RPT01 AC02 | clock مشترک سرور، مهر دریافت مدیریت، formatter ممیزی، Flow و Excel دریافت‌شده موجودند. | **آزمون تجمیعی همهٔ مصرف‌کنندگان برای همان instant و اختلاف کمتر از یک دقیقه موجود نیست.** تست‌های فعلی بخش‌ها را جدا می‌سنجند. | کمبود محلیِ اثبات؛ ابتدا فقط تست تجمیعی، تغییر app فقط در صورت RED واقعی. |
| RPT01 AC03 | قالب کامل صفرپیشرو در مهرهای مدیریتی/Flow/ممیزی و exportهای مربوط پوشش دارد. | **OPEN برای خوانش سراسری کارت:** تاریخچهٔ عادی DailyWorkReports هنوز HH:MM دارد. `affectedUI` نگاشت فنی daily-reports را نام نمی‌برد، ولی کارت/effectiveAcceptanceChecks استثنای صریح برای «تمام گزارش‌ها» و ownerOverride ندارند؛ خروج قطعی این تاریخچه از AC03 ادعا نمی‌شود. | گپ قالب / تعیین‌تکلیف دقیق دامنه؛ UTCfix فقطAC02 بود، ثانیه و تاریخ کامل به تاریخچهٔ عادی اضافه نشده‌اند. کد اضافه در این ممیزی مجاز نشده است. |
| RPT01 AC04، AC05، AC06 | offset نمایشی سرور، report-only ISO allowlist، cursor خام و تاریخ تجاری محفوظ؛ DST تاریخی Flow/ممیزی نیز رفع شده. | `CleanroomRequests` عملیاتی هنوز مهر دستگاه دارد؛ خارج از تب گزارش مدیریتی در گزارش قبلی صریح مانده است. تغییر همهٔ تاریخچه‌های کل اپ از این کارت استنتاج نشود. | در دامنهٔ مدیریتی نقص تازه اثبات نشد؛ مرز دامنه محفوظ. |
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

ماتریس جاری با مرحلهٔ اول فرق دارد: RPT01-AC02 **محلی محدود رفع/آزموده‌شده**؛ RPT01-AC03 **قالب مدیریتی پوشش‌دار، HH:MM تاریخچهٔ روزانه گپ/تعیین‌تکلیف دامنهٔ باز**؛ P3 `.4.2.3` **تست مستقیم تکمیل‌شده**؛ RPT02-AC08 **مرز قرارداد مستقل محفوظ**؛ RPT05-AC06 و RPT06-AC09 و RPT07-AC01 **کارایی کامل/زنده هنوز باز**؛ سایر کارهای محلی قبلی دوباره پیاده‌سازی نشدند. نمونهٔ معتبر live در این نوبت **صفر** است.


الحاق وضعیت مرورگر: `clock-parity-regression/summary.json` چهار فایل را کامل اجرا کرد: AC02 جدید۱PASS، daily shell۴PASS و daily unread۴PASS؛ display-clock یک timeout metadata داشت. بازاجرای **بدون تغییر همان تست** در `clock-parity-display-clock-rerun/summary.json` یکPASS/صفرFAIL/صفرskip ثبت کرد. پوشش ترکیبی همین۴فایل **۱۰تست یکتا** است، نه اجرای خام کاملاً سبز؛ شکست اولیه محفوظ است. خروجی‌های آیندهٔ تست AC02 به پوشهٔ یکتای run می‌روند تا summary قبلی بازنویسی نشود.

## الحاق سنجش RPT06/RPT07 — ۴۸ نمونهٔ formal، شکست cold محفوظ

benchmark آماده‌شده اکنون روی **production bundle واقعیِ priority-stage مربوط به `420dc1af`** و فقط کپی محلی اجرا شد؛ وضعیت «هنوز اجرا نشده» بالاتر شرح مرحلهٔ قبلی است. index از proxy۴۳۲۲۳ و native۴۳۲۲۵ با فایل stage دقیقاً برابر بود: SHA256 `2335da42933f691be558b98b1937bd70e5c4146cb950cc8d8f9e8ae04b89bc09`؛ هر۲۷ asset ارجاع‌شده نیز byte-hash برابر داشت. source cohort۴۲۰فایل با aggregate `cc4d8b4ff193090d8056e33f64fd40a8ed571666017c0d085692c8de433f26bc` و صفر drift بررسی شد. این binding مربوط به همین مرحله است، نه splitهای بعدی.

دادهٔ کپی غیرخالی بود: RPT06 **۱۳ ردیف خلاصهٔ افراد** و RPT07 **۵۰ رویداد واقعی همان صفحه**. پنج KPI و مقادیر هر فرد با همان body مقایسه شدند؛ ممیزی تمام شناسه‌های همان صفحه را با ترتیب پیش‌فرض زمانی UI و normalize رقم نمایشی مقایسه کرد. API schema/ردیف قدیمی تغییر نکرد؛ مبنای API keyset و مرتب‌سازی محلی صفحه با هم یکی فرض نشدند.

۴۸ نمونهٔ formal =۲۴localhost +۲۴کنترل‌شده؛ هر نمونه پایان بدنهٔ کامل و DOM تازهٔ همان پاسخ را لازم داشت. **تمام۲۴localhost زیر۲۰۰۰ms بودند، اما تمام۱۲cold کنترل‌شده FAIL شدند.** warm جای cold نگرفت. زمان‌های زیر تمام coldهای formal ردشده‌اند؛ تصمیم PASS/FAIL روی مقدار raw و `<2000` بود، جدول فقط نمایش یک رقم اعشار است:

| گزارش | عرض | cold۱ ms | cold۲ ms | cold۳ ms | نتیجه |
|---|---:|---:|---:|---:|---|
| RPT06 |۱۴۴۰|۳۰۷۲٫۸|۳۰۷۹٫۴|۳۱۶۵٫۵|۳/۳ FAIL|
| RPT06 |۳۹۰|۳۱۱۹٫۲|۲۹۷۶٫۶|۳۰۸۲٫۳|۳/۳ FAIL|
| RPT07 |۱۴۴۰|۳۱۸۷٫۸|۳۲۴۹٫۸|۳۲۳۹٫۹|۳/۳ FAIL|
| RPT07 |۳۹۰|۳۴۳۵٫۸|۳۴۵۸٫۲|۳۲۲۴٫۹|۳/۳ FAIL|

شش warm عملکرد۷۷۰٫۹–۹۷۹٫۴ms و شش warm ممیزی۹۵۱–۱۲۵۰٫۷ms بودند؛ فقط warm محسوب می‌شوند. چهار navigation نخستِ prime در پروتکل warm جدا و خارج شمار formal هستند و خودشان نیز۲۹۹۲٫۶،۳۰۲۲٫۷،۳۳۴۴٫۳،۳۲۳۱٫۵ms و بالای حد بودند. دو diagnostic cold تازه، مستقل از۴۸formal، عملکرد۲۹۷۴٫۹ و ممیزی۳۲۹۲٫۹ms و FAIL داشتند؛ این دو برای attribution بوده‌اند و تعداد formal را زیاد نمی‌کنند.

شبکهٔ کنترل‌شده CDP۸Mbps/۸۰ms **پس از relay بازکردن فشرده‌سازی محیط** است؛ معادل wire فشرده یا شبکهٔ واقعی کارخانه معرفی نمی‌شود. cold یعنی context تازه و cache غیرفعال؛ cold بودن server/OS نامشخص است. حد۲۰۰۰ms تغییر نکرد.

fingerprint تمام **۱۷۰ جدول حفاظت‌شدهٔ کپی** و schema قبل/بعد برابر بود؛ فقط `app_sessions` و `host_jobs` metadata از hash ردیف‌ها کنار گذاشته شدند. اصل DB/آرشیو source SHA ثابت بود. proxy فقط GET loopback را forward کرد و `forwardedWrites=0` داشت؛ activity۷۳بار فقط محلی پاسخ داده شد. دادهٔ این benchmark از snapshot۳۷٬۵۳۷ردیفی است؛ snapshot تازه‌تر retry۳۷٬۸۲۷ردیفی، مبنای این زمان‌ها معرفی نمی‌شود. نمونهٔ live همچنان صفر است.

اجرای اولیهٔ localhost پس از۱۲نمونهٔ معتبر عملکرد، به‌علت selector اشتباه harness ممیزی متوقف شد: compact table۹cell داشت ولی ابزار۸cell فرض کرده بود. علاوه بر آن رقم نمایشی و sort محلیِ زمان با ترتیب خام lexical سرور فرق داشتند. API و DOM هر دو۵۰رویداد و بدون خطای JS بودند؛ این شکست، زمان معتبر ممیزی یا نقص محصول شمرده نشد. raw اولیه در `reports-content-localhost.log` و metrics پوشهٔ `reports-content-priority-localhost-20261030` حفظ شد. selector به ساختار واقعی و مقایسهٔ همان شناسه‌های کامل/زمان واقعی اصلاح و formal نهایی در outputهای تازه اجرا شد؛ هیچ خام قبلی بازنویسی نشد.

critical trace جدید علت مسیر را ثبت کرد: `WorkspaceViews-BnCirXaA.js` با۹۴۱٬۲۲۲بایت decoded بعد از auth حدود۱۴۷۴–۲۷۰۳ms برای عملکرد و۱۵۰۳–۲۷۴۱ms برای ممیزی دریافت شد؛ سپس API گزارش شروع می‌شد. منطق body تغییری نکرد؛ root کاهش زنجیرهٔ module را به عامل کارایی سپرد. گزارش review در `frontend-independent-review.md` است.

پس از split مستقیم هر workspace، دو prototype تازه روی `individual-stage`/native۴۳۲۲۷/proxy۴۳۲۲۹، فقط عرض۱۴۴۰ و cold کنترل‌شده، هنوز FAIL بودند: **عملکرد۲۰۸۷ms** و **ممیزی۲۴۲۳٫۳ms**. این دو formal نیستند. داده و schema ثابت ماند؛ indexSHA `f79caa058814da00c66efa468488fd40149e8fa9c99cc4e0c502fbed1aca76ad` و۳۵asset با stage/native/proxy جدید برابر بودند. source cohort جدید هنوز formal پین نشده بود و cc4d قبلی به آنها تعمیم داده نشد. ادامهٔ بهینه‌سازی جداست؛ **RPT06-AC09 و RPT07-AC01 هنوز باز/FAIL محلی کنترل‌شده‌اند.** هر دو proxy متعلق به ممیز پس از اندازه‌گیری با هویت commandline خودشان متوقف شدند؛ nativeهای عامل دیگر دست‌نخورده ماندند.

خلاصهٔ امن کامل: `performance/reports-content-summary.json`؛ rawهای formal در `reports-content-priority-{localhost,controlled}-final-20261030/metrics.json`، traceها در `reports-content-criticaltrace-{performance,audit}-20261030`، و prototypeها در `reports-content-individual-prototype-{performance,audit}-20261030` هستند. همهٔ شکست‌ها محفوظ‌اند؛ هیچ گیت زنده یا کارت والد بسته نشد.

## الحاق AC03 — قالب کامل تاریخ ارسال، کارت محلی bpa_erp-apk.4.1.7

متن صریح RPT01-AC03 قالب همهٔ timestampهای گزارش را `YYYY/MM/DD HH:MM:SS` می‌خواهد؛ استثنای مستندی برای تاریخچهٔ عادی روزانه وجود نداشت. بنابراین حفظ عمدی `HH:MM` در اصلاح اولیهٔ UTC، هنوز گپ قالب بود و معافیت تلقی نمی‌شود. هماهنگ‌کننده تکمیل فنی همین AC را مجاز کرد؛ کارت محلی `bpa_erp-apk.4.1.7` هر دو اصلاح UTC و قالب را دنبال می‌کند و پذیرش زندهٔ والد را نمی‌بندد.

**RED واقعی:** قبل از تغییر formatter، سه تست UTC/Berlin/Tehran مقدار واقعی `۱۲:۳۰` را در برابر انتظار صریح `۱۴۰۵/۰۸/۰۷ ۱۲:۳۰:۰۷` رد کردند (`ac03-full-time-unit-red.log`،۳FAIL). browser نیز همان اختلاف را در فهرست واقعی رد کرد (`ac03-full-time-browser-red.log`،۱FAIL). ثانیهٔ fixture عمداً۰۷ است تا حذف ثانیه یا صفرساختگی قابل عبور نباشد؛ انتظار مطلوب پیش از اصلاح تعیین شد و assertion دقیقه‌ای ضعیف نشد.

**اصلاح display-only:** `DailyWorkReports.time` پس از parser مشترک UTC، از `formatReportInstant` مشترک استفاده می‌کند. فهرست، detail دریافت‌شده و وضعیت فقط‌خواندنی گزارش شخصی، instant واقعی `submittedAt` را کامل و در `bdi dir="ltr"` نشان می‌دهند. برچسب «ارسال‌شده در …» تاریخ ارسال را از تاریخ کاری مستقل جدا می‌کند. مقدار مبهم/ناشناخته خالی می‌ماند. هیچ API، payload، serializer، دادهٔ ذخیره‌شده، ارسال، امتیاز، تقویم، مهلت یا قاعدهٔ حقوق تغییر نکرد.

**GREEN تازه:** `ac03-full-time-unit-green.log`،۳/۳PASS؛ `ac03-full-time-focused-green.log`،۶۵/۶۵PASS،صفرFAIL/skip. `ac03-full-time-browser-green.log`،۱/۱PASS با شش ترکیب TZ×عرض۱۴۴۰/۳۹۰ و۱۸XLSX؛ در هر ترکیب فهرست و detail دقیقاً `۱۴۰۵/۰۸/۰۷ ۱۲:۳۰:۰۷`، تاریخ کاری دقیقاً `۱۴۰۵/۰۸/۰۱` و دادهٔ مبهم بدون timestamp است. همان AC02 با ثانیه، سربرگ/گزارش‌ها/خروجی‌ها و انحراف دستگاه محفوظ است. ردیف‌های SQLite/سریالایز ordinary API ثابت و mutation مرورگر صفر بود. عکس فهرست و detail موبایل بررسی شد؛ overflow ندارد. بازاجرای نهایی font/BDI و regressionهای روزانه جدا ثبت می‌شود.

بازاجرای نهایی `ac03-full-time-browser-regression/summary.json` نیز **۹/۹تست یکتا** در۳فایل، صفرFAIL/timeout/skip ثبت کرد: parity۱، daily shell۴ و daily unread۴. در parity، فونت محاسبه‌شده Vazir و جداسازی bidi عنصر timestamp هم صریحاً تأیید شد. سند SHA این مرحله `ac03-full-time-result.json` است؛ manifest قبلی `remaining-ac-followup-result.json` سند تاریخی مرحلهٔ UTC اولیه است و fingerprint سورس جدید را ادعا نمی‌کند.

حکم جاری AC03: **گپ فنی شناخته‌شدهٔ تاریخچهٔ روزانه محلی رفع و آزموده شد**؛ متن‌های بالاتر وضعیت تاریخی پیش از این اصلاح‌اند. گیت کامل شاخه به هماهنگ‌کننده و پذیرش زنده به اجرای مجاز آینده تعلق دارد؛ نمونهٔ live همچنان صفر است. artifact قدیمیِ سنجش‌های قبلی این اصلاح را ندارد؛ سنجش نهایی فقط پس از build و cohort تازه معتبر خواهد بود.

## الحاق prototype بارگذاری کد زودهنگام — شکست‌های اضافی محفوظ

روی `code-preload-stage`/native۴۳۲۳۰/proxy۴۳۲۳۲، index با SHA256 `176b6dff6912fb62376e992ebf58e59ff5bd4a9772463d898b5ee8e2ef96f9cb` و۳۵asset دقیقاً به stage و native/proxy بسته شد؛ source-cohort نهایی برای این prototype ادعا نمی‌شود. دو cold کنترل‌شدهٔ۱۴۴۰، RPT06=`۲۰۴۲٫۴ms` و RPT07=`۲۱۱۵٫۴ms`، هر دو **FAIL** معیار سخت `<۲۰۰۰ms` بودند. rawهای `performance/reports-content-code-preload-prototype-{performance,audit}-20261030/metrics.json` مستقل‌اند؛ body/DOM همان پاسخ، تقدم پاسخ auth بر API گزارش و fingerprint business/schema/source بدون تغییر تأیید شد. این نمونه‌ها جایگزین۴۸formal یا دو prototype مرحلهٔ individual نیستند. اصلاح بعدی اولویت preload هنوز در این اعداد سنجیده نشده است؛ سنجش formal نهایی با۵تکرار در هر سلول، دو عرض، cold/warm و localhost/profile کنترل‌شده پس از artifact نهایی انجام می‌شود.

## الحاق تکمیل detail و گفت‌وگو — همان کارت bpa_erp-apk.4.1.7

پاس محدود همهٔ فایل‌های DailyReport* و اجزای مستقیم detail یک renderer دیگر یافت: `DailyReportDiscussion` هنوز `createdAt` پیام را با dateStyle/timeStyle کوتاه و `new Date(raw)` می‌ساخت. این مورد هم طبق دستور صریح هماهنگ‌کننده زیر AC03 اصلاح شد؛ استثنای دامنه فرض نشد. فهرست دقیق rendererها در `ac03-daily-renderer-inventory.md` است. reviewedAt نمایش نداشت و برای آن UI تازه ساخته نشد؛ date-only، تاریخ کاری، ماه نمودار و ساعت ثابتِ سیاست تغییر نکردند.

**RED واقعی تازه:** `ac03-discussion-time-unit-red.log`،۶FAIL در سهTZ؛ علاوه بر حذف ثانیه/صفر پیشرو، SQLite بدونoffset در TZتهران به‌اشتباه۰۹:۰۰ به‌جای۱۲:۳۰ می‌شد و مقدار ناشناخته RangeError می‌داد. `ac03-discussion-time-browser-red.log` نیز۱FAIL واقعیِ قالب کوتاه در پیام واقعی component ثبت کرد. این‌ها شکست محصول‌اند، نه adapter.

**اصلاح فقط نمایش:** parser و formatter مشترک برای متن time و ISO نمایشی datetime شناخته‌شده استفاده شدند؛ مقدار مبهم/ناشناخته متن خالی و بدون datetime می‌ماند. همهٔ بدنهٔ Discussion جز عنصر time در قیاس مستقل AST ثابت است؛ ترتیب پیام، ارسال، دیده‌شدن/خواندن، polling، مجوز و API/storage تغییر ندارند.

**GREEN نهایی محدود:** `ac03-discussion-time-unit-green.log`،۶/۶؛ `ac03-daily-all-time-focused-green.log`،۷۱/۷۱؛ `ac03-daily-all-time-browser-regression/summary.json`،۹تست یکتا/۳فایل،صفرFAIL/skip/timeout. parity در UTC/Berlin/Tehran×۱۴۴۰/۳۹۰، timestamp ارسال و پیام را دقیقاً `۱۴۰۵/۰۸/۰۷ ۱۲:۳۰:۰۷` نشان می‌دهد؛ زمان پیامِ مبهم خالی، تاریخ کاری مستقل، bdi صحیح، وزیر و بدون overflow است؛۱۸XLSX بررسی شد. API واقعی fixture همان createdAt خام SQLite را برگرداند و تمام ردیف‌های پیام/approval/read-receipt و گزارش/audit ثابت ماندند؛ mutation مرورگر صفر است. manifest این مرحله `ac03-daily-all-time-result.json`، به‌همراه REDهای قبلی و فعلی، مرجع جاریِ این اصلاح است. سنجش نهایی کارایی باید بر artifact تازهٔ پس از این source باشد؛ هیچ عدد قبلی به artifact تازه منتقل نمی‌شود.

## الحاق HIGH closure، ترافیک واقعی و انتخاب دادهٔ formal آینده

artifact تشخیصی `final-closure-stage` با indexSHA `05feb012e8956eebfd5103dfba7c5b6e7540f52b939408db6451a3ca38c74df4` و۵۱asset شامل closure عمومی inline، بین native/proxy/stage دقیقاً برابر بود؛ نام پوشه اثبات artifact نهایی نیست و source-cohort تازه برای این prototype ادعا نشده است. این artifact پیش از اصلاح Discussion و loader پایدار بعدی ساخته شده است.

نخستین probe RPT06، raw timing=`۱۹۵۹٫۲ms` ثبت کرد، اما validator تازهٔ metadata به‌اشتباه فقط alias دقیق «Vazir» را می‌شناخت، درحالی‌که stylesheet واقعاً «BPA-Vazir» ثبت می‌کند؛ همچنین۳resource-console403 مصنوعی proxy را با JS error یکی می‌گرفت. failureJSON و زمان، مستقل حفظ شدند؛ این نمونه PASS پذیرش نیست. validator بر اساس source واقعی alias و تشخیص بدنهٔ ثابت403 محلی اصلاح شد؛ هیچ API، metric یا app برای این کار عوض نشد.

دو HIGH-v2 با proxy قدیمی: RPT06=`۲۰۱۱٫۳۹۹۹۹۹۹۹۱۰۵۹۳ms` و RPT07=`۲۵۵۳٫۵ms`، هر دو FAIL سخت. سپس هماهنگ‌کننده الزام کرد ancillaryهای واقعی مجاز همان حساب به native forward شوند؛ سه GET warehouses/production-plans/module-records به allowlist خواندنی افزوده شدند. دو probe تازه با ترافیک واقعی، RPT06=`۲۰۹۴٫۲۰۰۰۰۰۰۰۲۹۸۰۲ms` و RPT07=`۲۴۶۷٫۷۹۹۹۹۹۹۹۷۰۱۹۸ms`، باز هم **FAIL** بودند. هر دو دادهٔ غیرخالی۱۳نفر/۵۰رویداد داشتند؛ فونت واقعی، stylesheet/media، visibility و نبود overflow تأیید و JS/console/hydration/CSP صفر بود؛ fingerprint۱۷۰جدول+schema و source/archive ثابت ماند. rawها در `performance/reports-content-final-closure-{prototype-high-v2,real-ancillary}-{performance,audit}-20261030` و timeline معتبر در `reports-content-high-real-ancillary-timeline-v2.json` محفوظ‌اند.

در RPT06، native واقعی plans=`۷۱۰۳B`، module-records دوصفحه=`۱۵۸۱۶۸+۶۸۳۲۹B` و warehouses=`۱۲۲۰۲۴۴B` برگرداند؛ همه۲۰۰. RPT07 این سه API را اصلاً درخواست نکرد و زنجیرهٔ APIaudit حدود۲۲۹۱٫۵→۲۳۹۵٫۹ms بود. CSS کوچک ReportChart در trace پیشین پیش از شروع audit تمام بود؛ علتِ صرفاًCSS ثابت نشده و عدد با حذف ترافیک یا محدودکردن DOM بهتر معرفی نشد.

از این نقطه، نتایج قدیمی با deny اضافهٔ proxy صرفاً شواهد تاریخی همان پروتکل‌اند و پذیرش نهایی نیستند. harness هر deny مصنوعی اضافه را FAIL می‌کند؛ backend403 واقعی جدا و بی‌تغییر ثبت می‌شود. معیار اصلی همچنان max(body کامل،DOM مطابق همان پاسخ) با raw `<۲۰۰۰ms` است؛ metadata بصری بعد از ثبت آن گرفته می‌شود. پنج نمونهٔ هر سلول و warm-primeهای ازپیش‌تعریف‌شده با full raw جدا حفظ می‌شوند.

مقایسهٔ تازهٔ فقط‌خواندنی در `performance/reports-source-count-audit.json` نشان داد count و schema هر۱۰جدول واقعی daily/performance/audit بین snapshot۳۷۵۳۷ و expected۳۷۸۲۷ برابر است؛ هیچ value شخصی یا مسیر خصوصی ثبت نشده است. تاریخ/اندازه و SHA پیش/پس روشن‌اند؛ شرح فارسی `performance/reports-source-count-audit.md` است. برابری count/schema ادعای برابری valueها یا آخرین تولید نیست. هماهنگ‌کننده formal هر سه گزارش را روی **کپی دورریختنی تازه از expected محلیِ backupECD/۳۷۸۲۷ردیف** انتخاب کرد؛ هیچ نتیجهٔ قبلی به این کپی تازه منتسب نمی‌شود. benchmark نهایی منتظر canonical build، pin و cohort تازه است؛ local cold AC06/07 همچنان باز است.

## الحاق ECD و اصلاح lifecycle خود collector

دو probe نخست loader پایدار روی کپی تازهٔ ECD، RPT06=`۱۹۱۱٫۵ms` و RPT07=`۲۰۴۹ms` داشتند. بررسی raw نشان داد collector در RPT06 پس از ثبت زمان هدف، صفحه را قبل از پایان warehouses/module-records می‌بست؛ `Promise.all(pending)`، headerهای دیررس را نمی‌دید و خطای TargetClosed بعد از check به errors اضافه شده بود. بنابراین RPT06 این دور پذیرش سالم شمرده نمی‌شود. raw دست‌نخورده و RED مستقیم validator در `reports-content-ancillary-drain-existing-red.log` محفوظ‌اند؛ مشکل collector است، نه حذف درخواست از app.

اصلاح فقط post-timestamp است: ابتدا metric اصلی ثبت می‌شود، سپس همهٔ APIها، headerهای دیررس و pagination تا network-idle۵۰۰ms و اتمام bodyها drain می‌شوند؛ سقف سخت مشترک۱۵ثانیه برای انتظار idle و collectorها وجود دارد. timeout هم FAIL و بستن صفحه پیش از انتظار collectorها دارد. time/DOM، ترافیک و source برنامه تغییر نکردند. سه focused رفتار واقعی helper برای late-header، اتصالِ بی‌پایان و bodyِ بی‌پایان موفق‌اند (`reports-content-drain-focused-green.log`).

دو rerun سالمِ همان artifact/ECD با source-before/after واقعی **۴۵۶فایل** و aggregate `9a6020a5d487df784c6f28fd79431dd8361e16cf83b33546257a07a74d88b0a4` بدون drift ثبت شدند. index `365bd410646d13dd1ef343013faef2667151186173980e05ed56819fd4272ca7` و۵۱asset سه‌طرفه برابر بود. RPT06=`۱۹۳۰ms`، فقط یک PASS تشخیصی؛ RPT07=`۲۰۷۸٫۸۰۰۰۰۰۰۱۱۹۲۱ms`، **FAIL سخت**. هر دو errors/openAPI خالی، failed/activeAPI صفر و font/CSS/visibility/runtime سالم داشتند؛۱۳نفر/۵۰رخداد غیرخالی، fingerprint۱۷۰جدول+schema و source/archive ثابت ماند. warehouses۱٫۲۲MB تا۳۴۰۴٫۷ms و دوصفحه module تا۲۲۵۹/۲۴۹۰٫۶ms واقعاً تمام شدند؛ این زمانِ drain جای زمان هدف۱۹۳۰ قرار نگرفت. rawهای `reports-content-ready-loader-ecd-drained-{performance,audit}-20261030` مستقل‌اند. هنوز formal پنج‌تکراری یا آمادگی کامل از این دو نمونه ادعا نمی‌شود؛ عامل کارایی برای split مکانیکی Reminder بر اساس graph مجاز شده و artifact آینده دوباره ساخته/بسته می‌شود.

## الحاق Reminder split — دو شکست تازه بدون tolerance

روی source commit `e105ce10` و کپی تازهٔ ECD، before/after واقعی۴۵۷فایل با aggregate `6d271a4abe5281fb01abdb606f41bd9840411bf31948f8fdeb575475eb8276a4` دقیقاً ثابت بود؛ index `dd54f6b7a0c798c088f4481de780556c8c2e8eaac592f9526063a2f3fae30d87` و۵۲asset سه‌طرفه برابر بودند. دو cold۱۴۴۰ drained تشخیصی: RPT06=`۲۰۸۱٫۹۰۰۰۰۰۰۰۵۹۶۰۵ms` و RPT07=`۲۰۱۸٫۶۰۰۰۰۰۰۰۸۹۴۰۷ms`؛ هر دو **FAIL** معیار raw `<۲۰۰۰ms` هستند. errors/openAPI خالی، runtime/JS/hydration/CSP صفر، فونت/CSS/visibility سالم و fingerprint business/schema/source/archive ثابت بود؛ rawها و خلاصهٔ `performance/reports-content-reminder-split-ecd-summary.json` مستقل حفظ شدند.

در این trace، ReportChartCSS پیش از auth-end تمام بود؛ صرفاًCSS پس ازauth علت ثابت‌شده نیست. بازبین source immutable مستقلاً تأیید کرد body Reminder از`0bc710ce` به فایل جدید یکسان است، body Home نسبت به`420dc1af` و body DailyWorkReports نسبت به`0bc710ce` یکسان‌اند، Discussion بایت‌به‌بایت همان اصلاح AC03 مانده و API/db/drizzle در این بازه diff ندارند (`frontend-loader-reminder-independent-review.json`). کیفیت استخراج با پذیرش کارایی یکی اعلام نمی‌شود؛ formal نهایی و هر دو cold AC همچنان بازند.

## الحاق grouping و حفظ cascade — دو prototype موفق، هنوز نه formal

گروه‌بندی build-only/client-only، درخواست‌های bootstrap را۲۹→۹ کرد؛ بازبین مستقلاً graph واقعی قبل/بعد را از entry و page بررسی کرد: همان۱۶۰source فیزیکی، افزودن/حذف صفر و export ازدست‌رفته در۶۰facade صفر. هیچ workspace/editor/Audit تازه به eager graph اضافه نشده است. خطای واقعی import-order در تلاش اولیه و اختلاف ترتیبCSS جدا کشف و قبل artifact تازه اصلاح شدند؛ پنج stylesheet دقیقاً همانSHA و همان ترتیب baseline را دارند. helper با۵۰شناسهٔ دقیق وCSSstub موجود، recursive capture=false، strictExecutionOrder و source ownership→manifest کار می‌کند؛ حدس ازfilename/hash جای metadata ننشسته است. review نهایی محدود در `performance/frontend-client-group-final-independent-review.json` است؛ source/build-helper تازه هم درcohort و برنامهٔ pin قرار گرفت.

دو cold۱۴۴۰ drained روی ECD تازه: RPT06=`۱۷۷۴٫۲۹۹۹۹۹۹۹۷۰۱۹۸ms` و RPT07=`۱۸۵۷٫۲۹۹۹۹۹۹۹۷۰۱۹۸ms`، هر دو **PASS تشخیصی**. before/after۴۵۸فایل aggregate `38e4ccc139938440bd142d956dab0c3482f452965e578adf7e3df361a8476d29` دقیقاً ثابت بود؛ index `148ff71512a9e16df6720386a186d7531087359747826dde67bbabd9e643b261` و۳۲asset سه‌طرفه برابر بودند. همهٔ bodyهای واقعی وpagination/drain تمام شدند؛ errors/openAPI خالی،۱۳نفر/۵۰رخداد غیرخالی،Vazir/CSS/visibility سالم وJS/console/hydration/CSP صفر؛ fingerprint business/schema/source/archive ثابت ماند. rawها در `reports-content-initial-support-style-ecd-prototype-{performance,audit}-20261030` مستقل‌اند.

این دو نمونه، formal پنج‌تکراری یا پذیرش همهٔ سلول‌ها نیستند. مرحلهٔ بعد sourcecommit، guard/template pin و canonical build ریشه و سپس formal۰۵/۰۶/۰۷ روی همانcohort است. هیچ شکست قبلی پاک، به‌دادهٔ تازه منتسب یا با tolerance موفق اعلام نشده است؛ پذیرش زنده هنوز صفر و باز است.

## حکم نهایی محدود پس از formal canonical — HEAD0d2

RPT06/07 روی تنها artifact canonical حاصل build ریشه سنجیده شدند: HEAD اندازه‌گیری‌شده `0d2ab390f09d182502184ac2663383a734caa36c`، source۴۵۸فایل `38e4ccc139938440bd142d956dab0c3482f452965e578adf7e3df361a8476d29`، harness گزارش‌ها `49ba9f6f74606780c4ca5d071914e1807a7aa8c94ad96a38f369ab27240e7c6f`؛ هر سه قبل/بعد دقیقاً ثابت‌اند. index `d4a1ee34ac8139b0a684fa84f07a4605f939175b1213f75370edb13282ee4ef7` و۳۲asset بین native/proxy/stage برابر وپیش/پس ثابت‌اند. index متفاوت artifact تاریخی، به canonical تازه نسبت داده نشده است.

**۸۰sample/۱۶سلول/۵تکرار،۸۰PASS،صفرFAIL و۸warm-prime مجزای محفوظ.** دوprofile×دوگزارش×دوwidth۱۴۴۰/۳۹۰×cold/warm؛ cold=context تازه/cacheخاموش وwarm=prime مجزا/cacheعادی است. معیار همواره max(body واقعی کامل،DOM همان پاسخ) با raw دقیق <۲۰۰۰ms وبدون tolerance/حذف نمونه است. کنترل‌شدهٔCDP۸Mbps/۸۰ms پس از relay محیط، اثبات شبکهٔ واقعی فشرده یاserver-cold نیست؛ localhost جداست.

| گزارش | controlled،۲۰sample | localhost،۲۰sample | حکم محلی اینartifact |
|---|---|---|---|
| RPT06 |۲۰/۲۰؛بیشینه۱۸۰۵٫۹۰۰۰۰۰۰۰۵۹۶۰۵ms|۲۰/۲۰؛بیشینه۶۲۰٫۵۹۹۹۹۹۹۹۴۰۳۹۵ms|PASS تمامcold/warm وهر دوwidth|
| RPT07 |۲۰/۲۰؛بیشینه۱۸۳۵٫۴۰۰۰۰۰۰۰۵۹۶۰۵ms|۲۰/۲۰؛بیشینه۷۹۹٫۲۹۹۹۹۹۹۹۷۰۱۹۸ms|PASS تمامcold/warm وهر دوwidth|

هر۸۰نمونه۱۳نفر یا۵۰رویداد واقعی داشت؛required body/DOM مطابق،۵stylesheet اصلی واقعاًactive،وزیر loaded،visibility/overflow سالم وcollector/JS/console/hydration/CSP/synthetic-deny صفر بود. تمامGETهای ancillary واقعی همان نقش وpagination تاپایان body تمام شدند؛open/failed API صفر. drain پس ازtimestamp اصلی باdeadline۱۵ثانیه اجرا شد و metric راتعریف مجدد نکرد. fingerprint۱۷۰جدول تجاری+schema قبل/بعد ثابت؛ metadata نشست/host_jobs جداست. DB/آرشیو اصلی مطابقprovenance ثابت، دادهٔ تجاری کپی تغییرنکرد وexternal business-write صفر بود.

خام کامل وتمامprimeها: `performance/reports-content-canonical-controlled-final-0d2/metrics.json` و `performance/reports-content-canonical-localhost-final-0d2/metrics.json`؛ شرح۱۶سلول/هر۵عدد خام در `performance/reports-content-canonical-formal-summary-0d2.md` وsummaryماشینی هم‌نامJSON است. source وartifact before/after باprefix `reports-content-canonical-formal-` مستقل‌اند؛ stdout `reports-content-canonical-formal-0d2.log` است. RPT05 راعامل مالک رویهمینHEAD/artifact/data با۴۰/۴۰PASS و۴prime مجزا ثبت کرد؛ مرجع `performance/canonical-rpt05-formal-summary-0d2.json` است ودر۸۰نمونهٔ این ممیز جمع مضاعف نشده است.

| دامنه | نتیجهٔ محلی جاری | باقیماندهٔ واقعی |
|---|---|---|
| RPT01-AC02/AC03؛کارت4.1.7 |UTCSQLite وtimestamp کامل ارسال/گفت‌وگو باunknownخالی،تاریخ کاری جدا و۶TZ×width؛RED واقعی→۷۱focused+۹browserGREEN|fullsuite هماهنگ‌کننده وپذیرشlive مستقل|
| هویت محصول؛4.2.3/4.2.4 |پوشش مستقیم غیرNULL update/close۱۹/۱۹existingGREEN؛باگ تازه‌ای ثابت نشد|کارlive/مالک طبق کارت؛داده‌ای remap نشد|
| RPT05/06/07 سرعت محدود محلی |formal همهٔسلول‌ها باstrict raw<2000 موفق؛شکست‌های همهٔنسخه‌های قبلی محفوظ|fullsuite/CI تازه،server-cold واقعی وپذیرشproduction مستقل؛live۰|
| preflight آینده |trustedcollector/template/HEAD/BOM/config/CSS/terminalmetadata با۵۵/۵۵focused،۱۸۸source+self وruntime۱۹۷bound|اجرای مجاز آینده جدا؛علتpreflight تاریخی همچنانUNKNOWN|
| RPT03/04/08 ورفتارهای قبلاًموجود |دراین ممیزی محدود گپ تازه‌ای اثبات نشد؛پیاده‌سازی تکرار نشد|گیت‌های عمومی/live/مالک فقططبق کارت واقعی|
| RPT02-AC08 ودامنه‌های مستقل |مرز recorded-rule محفوظ؛این دور هیچ قاعده یا برابرسازی تازه ندارد|هر تصمیم وابسته به مالک همان‌جا باز می‌ماند|

این حکم محدود، همهٔشکست‌هایcontrolled قبلی،آزمایش collector نامعتبر،P1import-order وREDcascade راپنهان نمی‌کند. rawهای formal و شکست‌های ارجاع‌شده مستقل‌اند؛ یک JSON generic اولیه بعداً overwrite شد ولی stdout همان run محفوظ است، پس ادعای حفظ همهٔ rawها بدون استثنا نداریم. fullgate ریشه اکنون مستقل موفق است؛نتیجهٔ دقیق درالحاق پایانی آمده است. هیچpush/deploy/productioncall یا بستن والدlive دراین دور انجام نشد؛نمونهٔزنده صفر است.



## نتیجهٔ کامل هماهنگ‌کننده پس از سنجش نهایی

واحد تازهٔ۳۰۶فایلی روی b054:۲۴۱۳تست،۲۴۱۲PASS،۰FAIL/۰cancel،۱portableSKIP،exit0 وsourceUnchanged=true. شکست نخست۲۴۰۹تستی با۱FAILساختاری وraw/SHA خود مستقل حفظ شد؛ اصلاح b054 فقط assertionِ Node وبدون تغییر app/build/browser/runtime بود. portable دقیق مستقل۱/۱PASS وtrial۶/۶PASS است؛trial درfullunit نیزاجرا شد وبهشمارکل اضافه نمی‌شود.

مرورگر کامل:۱۲۶/۱۲۶فایل،۲۳۲تست،صفرskip/failedfile،همهexit0،بدونwatchdog/interruption وتمامsourceinputs/testsourceها ثابت. SHAخلاصه اصلی829b849c824478fe3caf8972b7ba42405fd6a03e83c10e21850694118c9dd234 است. proof پس ازهردوگیت درfinal-production-source-business-preservation.json،همان۴۵۸source/hash38e4،۱۷۰businessdigest26a60 وschema485aa را تأیید کرد.

سنجش formalِ HEAD0d2 رویcanonical مستقل حفظ شده است:۰۵=۴۰/۴۰ و۰۶/۰۷=۸۰/۸۰؛جمع۱۲۰نمونه و۱۲primeمجزا. ایننتیجه بهCIانتشارآینده یا۶۰پذیرشزنده تبدیل نمی‌شود؛live۰ ووالدها بازند. ممیزی مستقل per-ac-readonly-audit-20261030.json اکنون۶۰متن مستقلAC+۲child را با۸۴فایل واقعی کد/تست/شاهد وSHA آنها تطبیق می‌دهد؛اینممیز درآنمرحله تست تازه اجرا نکرد. summaryامن گیت‌ها full-gates-local-safe-summary.json است.

</div>
