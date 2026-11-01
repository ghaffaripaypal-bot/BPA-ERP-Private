# RPT06 — آرشیو تاریخی امتیاز گزارش روزانه

پیاده‌سازی محلی در شاخه `codex/reports-apk4`، پایه `97a61226`، commit کد `db846420b917c2860adb69102c15690fed6be45a`. نسخه برنامه همچنان `0.23.1` است. این کار فقط مسیر مستقل `?view=performance` و همان بخش آرشیو ارزیابی روزانه را تغییر می‌دهد؛ راندمان ماژول تولید موضوع این کارت نیست.

## تصمیم‌های قطعی مالک

- `.4.6.1`: هر بازه به میانگین دو کران تبدیل شود، اصل بازه در توضیح حفظ شود. هیچ امتیاز جدید یا بازنویسی تاریخی مجاز نیست.
- `.4.6.2`: پیش‌فرض قرمز کمتر از۶۰، کهربایی۶۰ تا کمتر از۸۰، سبز۸۰به‌بالا؛ قابل تنظیم و صرفاً نمایشی.
- `.4.6.3`: آرشیو امتیاز مستقل از محصول بماند؛ فیلتر محصول فقط در عملکرد تولید باشد. فیلتر محصول/خط آرشیو از دامنه خارج شده است، نه اینکه پیاده‌سازی شده باشد. متن رابط این استقلال را بیان و به `?view=reports&report=performance` پیوند می‌دهد. schema، metadata یا انتساب تاریخی اضافه نشده است.

## ماتریس معیارها

| معیار | نتیجه محلی و مدرک | حد پذیرش |
|---|---|---|
| AC01 میانگین تک‌عدد و tooltip بازه | میانگین خام هر گزارش بازه‌ای=(کران پایین+کران بالا)/۲؛ میانگین کل/فرد/ماه با تعداد ارزیابی‌ها، نه میانگین میانگین ماه‌ها. tooltip بازه تجمیعی و عدد دقیق، نمودار جزئیات اصل بازه هر گزارش را حفظ می‌کند. تست‌های core و SQLite | پذیرش زنده با والد |
| AC02 sort عددی صعودی/نزولی | میانگین خام معیار sort؛ نامشخص در هر دو جهت انتها؛ desktop header و mobile selector هر دو functional browser | پاس محلی |
| AC03 رنگ قابل تنظیم | مرزهای متناهی۰تا۱۰۰ و low<high؛ صفر معتبر، null بدون رنگ ارزیابی؛ آستانه و legend چاپی/URL؛ تست آستانه‌ها و میانگین نزدیک۸۰ | پاس محلی؛ فقط نمایش |
| AC04 sparkline ماهانه هر فرد | از `person.months` پاسخ همان API؛ ماه مفقود/بدون امتیاز به صفر یا خط اتصال ساختگی تبدیل نمی‌شود. بدون امتیاز دارای توضیح است | پاس در۱۴۴۰/۳۹۰ |
| AC05 روند کلی بالای جدول | از `performance.monthly` همان پاسخ؛ هر ماه به وزن گزارش‌ها؛ نامشخص قابل رسم نیست و هشدار تاریخ نامعتبر باقی است | پاس chart/print |
| AC06 preset/range/product | این ماه/ماه قبل/۳ماه اخیر، range دوطرفه و یک‌طرفه، author و search؛ محصول طبق تصمیم مالک خارج از آرشیو | پاس مستقل؛ محصول از دامنه خارج |
| AC07 ماه شمسی/تهران | بازه روی سرور با `performanceDateRange(period,new Date())` تولید می‌شود؛ `effectiveFilters` همان دامنه اعمال‌شده را به UI می‌دهد. مرز۲۰:۳۰UTC و مرز سال تست شده؛ skew دستگاه به۲۰۲۷/سهTZ ماه سرور را تغییر نمی‌دهد | پاس محلی |
| AC08 URL/reload/Back | preset/from/to/author/search/threshold/date از namespace `performance*`؛ reload/Back بازه مؤثر را حفظ می‌کند. دیگر queryها نگه داشته می‌شوند. محصول طبق تصمیم مالک خارج است | پاس functional browser |
| AC09 محتوای اصلی<۲s | تغییر فیلتر گرم روی SQLite مصنوعی محلی: UTC۱۹۰ms،LA۱۴۰ms،تهران۱۳۸ms؛ این فقط اندازه‌گیری fixture محلی کوچک است | اندازه‌گیری داده و شبکه واقعی/پذیرش زنده باز |

## دقت، تاریخچه و دسترسی

عدد `average` بدون گردکردن محاسبه و برای sort و رنگ مصرف می‌شود؛ نمایش تا دو رقم اعشار است و tooltip مقدار بدون گردکردن را نشان می‌دهد. بنابراین مقدار خام اندکی کمتر از۸۰ همچنان کهربایی است، حتی اگر نمایش دو‌اعشار به۸۰ برسد؛ این روش در متن رابط صریح است. کران‌های تجمیعی قدیمی همچنان موجودند. بدون امتیاز `null` می‌ماند و صفرِ ثبت‌شده در میانگین حساب می‌شود. آزمون۳گزارش با۲گزارش ماه دوم نتیجه۵۰ را اثبات می‌کند، نه۳۷٫۵ حاصل میانگین ماه‌ها.

RPT01: پاسخ `performance=1` علاوه بر aggregate می‌تواند `mine/focused/users/roster/duty` داشته باشد. فقط DTO فیلدهای زمانی شناخته‌شده با `reportWireRows` مشترک بهISOصریح تبدیل می‌شود: `createdAt/updatedAt/submittedAt/seenAt/reviewedAt` و `deadlineAt`. مقدار مبهم `null` می‌شود. `date/reportDate/today`، کلید تاریخ کاری، داده خام/تاریخچه/پیوست و شاخه عادی daily-reports تغییر نکرده‌اند؛ تست SQLite پاسخ عادی و ردیف ذخیره‌شده را با قبل مقایسه می‌کند.

محدوده نقش/شخص در API حفظ شده، دسترسی author دیگران برای کاربر عملیاتی۴۰۳ است. تأیید، چت، پیوست، رسیدخواندن، draft، امتیازدهی جدید غیرفعال، حقوق و جریمه حفظ‌اند. هشت سناریوی مرورگر قدیمی shell/unread نیز پاس‌اند. داده واقعی یا endpoint زنده مصرف نشد؛ هیچ ثبت تجاری، هزینه، push، deploy یا تغییر نسخه انجام نشد.

## RED → GREEN و فرمان‌ها

| مرحله | فرمان | خروجی/مدت | شواهد |
|---|---|---|---|
| baseline پیش از تغییر | `node --test tests/daily-work-reports.test.mjs tests/daily-report-policy.test.mjs tests/daily-report-penalties.test.mjs` | ۴۷موفق/۰شکست/۰skip؛۲۳۰۰٫۲۹ms | `rpt06/baseline.log` |
| RED میانگین/preset/threshold | `node --test tests/report-performance.test.mjs tests/daily-work-reports.test.mjs` | انتظار عدد در برابرnull، helperهای preset/threshold غایب و API فاقد preset | `rpt06/red.log` |
| GREEN core اولیه | همان فرمان | ۴۴موفق/۰شکست؛۳۷۷۳٫۱۵ms | `rpt06/green-core.log` |
| RED رابط | `node --test --test-force-exit tests/report-performance.browser.test.mjs` | جدول جدید وجود نداشت؛ timeout واقعی selector در هر دو عرض | `rpt06/red-browser2.log` |
| GREEN رابط اولیه | همان فرمان | ۲موفق؛۱۲۶۳۸٫۶۳ms | `rpt06/green-browser1.log` |
| RED مرز باز یک‌طرفه/رندر کامل mobile | همان فرمان | متن بدون کران شروع غایب و content-visibility=auto؛ بعد به نمایش صریح کران باز و visible برای جدول محدود افراد اصلاح شد | `rpt06/red-extra-browser.log` |
| RED زمان DTO | `node --test tests/daily-work-reports.test.mjs` | SQLite timestamp بدونISOصریح در performance DTO | `rpt06/red-instant.log` |
| GREEN نهایی متمرکز | `node --test tests/report-performance.test.mjs tests/daily-work-reports.test.mjs tests/daily-report-policy.test.mjs tests/daily-report-penalties.test.mjs` | ۵۳موفق/۰شکست/۰skip؛۲۴۸۲٫۹۶ms | `rpt06/focused-final.log` |
| TypeScript | `pnpm run typecheck` | exit۰؛ زمان مستقل اندازه‌گیری نشده | `rpt06/typecheck-final.log` |
| مرورگر نهایی مشترک | `node scripts/test-browser.mjs --files report-performance.browser.test.mjs daily-report-shell.browser.test.mjs daily-report-mobile-unread.browser.test.mjs --output output/reports-apk4/rpt06/browser-final` | ۱۳موفق/۰شکست/۰skip؛ فایل جدید۵تست۳۵۷۱۱ms،shell۴تست۲۰۰۱۲ms،unread۴تست۱۸۵۵۱ms؛ کل پنجره۷۵٫۵۶ثانیه | `rpt06/browser-final/summary.json` |
| diff | `git diff --check` | exit۰ | پیش ازcommit |

اجرای مشترک تأیید شد: suite جدید سرور اختصاصی SQLite/API روی پورت آزاد `127.0.0.1` می‌سازد و env عمومی `BPA_REPORT_PREVIEW` را مصرف نمی‌کند؛ با۴۱۸۵/۶۳۳۳۷ runner تداخلی ندارد. فقط GET بهAPI fixture راه دارد؛ POST در middleware رد می‌شود. هیچ fixture دامنه دیگر به جای API این suite استفاده نشده است.

شکست اولیه پیکربندی fixture به علت نام ستون آزمایشی `last_request_hash` قبل از RED رابط به `request_hash` صحیح اصلاح شد؛ لاگ `red-browser.log` و سپس `red-browser2.log` جدا هستند. یک اجرای میانی runner با محتوا-visibility=auto درmobile شکست خورد و به‌عنوان موفق معرفی نشده؛ اجرای نهایی پس از اصلاح۱۳/۱۳ است.

## فایل‌ها و حدود تحویل

۱۳فایل همینcommit شامل شش فایل اجرایی (`app/api/daily-reports/route.ts`،CSS،دو lib ودوsection)، تست قدیمی به‌روزشده، دو تست جدید و چهار fixture مصنوعی است. screenshotهای۱۴۴۰/۳۹۰ و PDFچاپ و `local-timing.json` در `output/reports-apk4/rpt06/browser/` هستند. Vazir واقعی بارگذاری‌شده و نبود overflow افقی در هر دو عرض تست و screenshotها بصری بازبینی شدند.

والد `bpa_erp-apk.4.6` باز/درحال‌انجام می‌ماند: independent review،گیت full suite/build با root،بکاپ تازه/بازیابی مستقل،انتشار مجاز و پذیرش دقیق زنده هنوز انجام نشده‌اند. هیچ ادعای تکمیل عمومی یا سرعت زنده وجود ندارد. سه فرزند تصمیم مالک با commit/test در Beads به‌روزرسانی می‌شوند؛ بستن والد یا فرزندان در این تحویل انجام نمی‌شود.


## اصلاح بازبینی مستقل — دور۱ از۵، P2 تاریخ تک‌روز

commit اصلاح `411c6d9b1421e03d13cc0e6061d160d42aa47c99` در شاخه `codex/reports-apk4`، بر پایه `db846420`. گزارش مستقل `output/reports-apk4/rpt06-independent-review.md` یک نقص واقعی AC08 را نشان داد: متن و API روز دوم را می‌دادند اما `performanceDate` روز اول می‌ماند؛ reload روز قبلی را بازمی‌گرداند. ادعای اولیهٔ پوشش تاریخ تک‌روز در AC08 کامل نبود؛ پنج سناریوی قبلی حالت `day` را طی نمی‌کردند.

اصلاح اجرایی فقط در `DailyWorkReports.tsx` است: هر دو callback انتخاب‌گر تولید و «نمایش» متنی به `changeReportDate` مشترک می‌روند؛ همان `changeContext/requestFormContextChange` قبلی اجرا می‌شود و بعد از مجازبودن تغییر زمینه، تاریخ معتبر اعمال و برای حالت تک‌روز آرشیو با مقدار صریح تازه به `writeUrl` می‌رود. پارامتر `selectedDate` از نوشتن state قبلی در همان callback جلوگیری می‌کند. URL عادی daily-reports توسط guard موجود `performanceOnly` نوشته نمی‌شود. API، schema، تاریخ کاری/مهلت، حقوق، امتیاز، تاریخچه و سایر دامنه‌ها تغییر نکردند.

### شواهد RED و GREEN

- baseline این دور: `node --test tests/report-performance.test.mjs tests/daily-work-reports.test.mjs tests/daily-report-policy.test.mjs tests/daily-report-penalties.test.mjs`؛۵۳PASS/۰FAIL/۰SKIP،۲۳۰۸٫۲۹ms در `rpt06/fix1-baseline.log`.
- RED ورودی متنی در۱۴۴۰/۳۹۰: رابط روز `۱۴۰۵/۰۸/۰۲` را از API/SQLite واقعی مصنوعی نشان داد، assertion URL انتظار `2026-10-24` داشت و `2026-10-23` گرفت؛ `rpt06/fix1-red.log`.
- fixture انتخاب‌گر به خود `JalaliDatePicker` صادرشده از `app/page.tsx` متصل شد. selector آزمایشی ابتدا عدد فارسی را به Number می‌داد و NaN می‌گرفت؛ این فقط harness بود و جدا اصلاح شد. RED معتبر بعدی هر دو عرض انتخاب‌گر تولید همان mismatch تاریخ را نشان داد؛ `node --test --test-force-exit --test-name-pattern 'single-day production' tests/report-performance-day.browser.test.mjs`،۲FAIL واقعی در `rpt06/fix1-red-picker.log`.
- GREEN جدید با runner مشترک: `node scripts/test-browser.mjs --files report-performance-day.browser.test.mjs --output output/reports-apk4/rpt06/fix1-browser-first`؛۶PASS/۰FAIL/۰SKIP،۶۳۶۵۲ms؛ sourceUnchanged=true،sourceInputsUnchanged=true،failedFiles=[] در summary. چهار سناریو هر دو مسیر متن/تقویم واقعی را در۱۴۴۰/۳۹۰ و هرکدام برای مدیر و کاربرِ خود طی می‌کنند: روز اول→دوم، پاسخ واقعی API، URL، reload، بازکردن لینک در صفحه دیگر، Back، مرز مهر/آبان و اسفند/فروردین، نبود overflow. دو سناریوی عادی گزارش روزانه تغییر تاریخ تمیز، عدم دست‌کاری URL و حفظ پیش‌نویس هنگام رد تغییر زمینه را در هر دو مسیر اثبات می‌کنند. fixture فقط GET محلی به route واقعی/SQLite مصنوعی دارد؛ نشست/مجوز همچنان adapter آزمایشی است.
- پس‌رفت آرشیو: `node scripts/test-browser.mjs --files report-performance.browser.test.mjs --output output/reports-apk4/rpt06/fix1-browser-regression`؛۵PASS/۰FAIL/۰SKIP،32138ms (مدت فایل runner؛ جزئیات تست۳۲۰۵۸٫۹۷ms). رنگ/میانگین/نمودار/چاپ/preset/URL/role/empty/skew پیشین محفوظ‌اند.
- تست متمرکز نهایی همان فرمان baseline:۵۳PASS/۰FAIL/۰SKIP،۴۹۱۳٫۶۳ms؛ `rpt06/fix1-focused.log`.
- `pnpm run typecheck`: exit۰، `rpt06/fix1-typecheck.log`. `git diff --check`: exit۰. کل suite/build در این دور طبق دامنه با root باقی است.

سه فایل این commit: یک section اجرایی، fixture مرتبط برای کنترل واقعی و ordinary mode، و فایل مرورگر جدید. شواهد ریز و hashهای دور اصلاح در `rpt06/fix1-manifest.json` است؛ manifest اولیه متعلق به snapshot اولیه است و این manifest به commit اصلاح اشاره دارد. والد Beads باز می‌ماند؛ بازبینی مجدد مستقل، گیت‌های root و مراحل بکاپ/بازیابی، انتشار مجاز و پذیرش زنده هنوز انجام نشده‌اند. هیچ داده واقعی، live endpoint، هزینه، push، deploy، نسخه یا زیرعامل در این دور استفاده/تغییر نشد.
