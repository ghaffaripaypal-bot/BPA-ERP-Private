<div dir="rtl" style="font-family:Vazir,sans-serif">

# بازبینی مستقل محدود RPT01

دامنه: `52036c99..1eaaab31` از `output/reports-apk4/rpt01-residual-review.diff`، به‌علاوه helper formatter در `721f63b6` و تست آن در `1c49f6ba`. اصلاح line endings در `5d3619c` نیز بررسی شد. بازبینی فقط‌خواندنی بود؛ سورس، تست، Beads، داده و commit تغییر نکردند. فقط این گزارش نوشته شد.

**Verdict: یک P2 در تست مرورگر باقی است؛ نقص اجرایی P1/P2 در مسیر serialization بررسی‌شده پیدا نشد.** پس از اصلاح assertion قدیمی مرورگر و اجرای هدفمند همان تست، این مانع بازبینی قابل رفع است. انتشار یا پذیرش کامل والد با این verdict ادعا نمی‌شود.

## یافته‌ها

### P2 — انتظار قدیمی Excel در تست مرورگر با قرارداد اصلاح‌شده ناسازگار است

مرجع دقیق: `tests/display-clock.browser.test.mjs:24`؛ تغییر رفتار مربوط `app/page.tsx:23206`.

تست موجود، سلول «زمان دریافت» Excel را برابر ساعت منحرف دستگاه و قالب locale قدیمی می‌خواهد:

`new window.clockFixture.nativeDate(Date.now()).toLocaleString('fa-IR',{timeZone:'Asia/Tehran'})`

خروجی اصلاح‌شده عمداً همان captured `loadedInstant` و `formatReportInstant` نمایش گزارش را صادر می‌کند. fixture در `tests/fixtures/display-clock-harness.tsx:10-13` ساعت دستگاه را منفی هشت یا مثبت نه ساعت منحرف می‌کند؛ بنابراین assertion خط ۲۴ در اولین ترکیب UTC/390 قطعاً ناسازگار است. نام تست خط ۹ هم هنوز «XLSX preserves legacy device string» است.

بازتولید مستقل بدون اجرای browser/full suite: عبارت واقعی `exportRows` از سورس TypeScript استخراج، transpile و اجرا شد، workbook واقعی با XLSX نوشته و دوباره خوانده شد؛ مقدار expected قدیمی دقیقاً مانند همان fixture محاسبه شد:

| skew دستگاه | سلول واقعی workbook | انتظار قدیمی مرورگر | نتیجه assertion قدیمی |
|---|---|---|---|
| ‎−۸ ساعت | `۱۴۰۵/۰۸/۰۵ ۰۰:۰۰:۰۰` | `۱۴۰۵/۸/۴, ۱۶:۰۰:۰۰` | FAIL |
| ‎+۹ ساعت | `۱۴۰۵/۰۸/۰۵ ۰۰:۰۰:۰۰` | `۱۴۰۵/۸/۵, ۹:۰۰:۰۰` | FAIL |

تست browser باید مهر captured گزارش (`saved` در خط ۲۲) را مرجع بگیرد و تفاوت آن با ساعت منحرف دستگاه را حفظ کند. این درخواست بازگرداندن رفتار قدیمی محصول نیست. مرورگر کامل در این ممیزی اجرا نشد؛ ناسازگاری با probe واقعی export و سورس assertion اثبات شد.

### P3 — line endings تست تازه، اصلاح‌شده

در `1eaaab31`، `git diff 52036c99..1eaaab31 --check` همه ۳۶ خط `tests/report-export-instant.test.mjs` را به‌علت CRLF به‌صورت trailing whitespace گزارش می‌کرد. پس از `5d3619c`، فرمان `git diff 5fd821c2..HEAD --check` مستقل اجرا شد: **خروج ۰، بدون خروجی**. این مورد بسته و مانع فعلی نیست.

P1: هیچ مورد. P2: یک مورد فوق. P3 اجرایی باز: هیچ مورد؛ تنها مورد بهداشت diff اصلاح شده است.

## بررسی ایمنی تغییرهای اجرایی

| محور | نتیجه و شاهد |
|---|---|
| nullable timestamps | `reportInstantIso` در `app/lib/report-time.mjs:37-42` فقط instant معتبر یا SQLite UTC شناخته‌شده را ISO می‌کند؛ empty/null/undefined/invalid/date-only/naive ISO مقدار null می‌گیرند و `reportTimestamp` آن را «زمان نامشخص» نمایش می‌دهد. تبدیل فقط allowlist انجام می‌شود و فیلد غایب ساخته نمی‌شود (`:46-51`). |
| cursorها | `report-page.mjs:9-10` از ردیف خام `last.pageAt` cursor می‌سازد؛ `reportWireRows` کپی غیرتغییردهنده است. module در `route.ts:279-281`، workflow در `:299-300` و purchase در `:210-211` cursor را از raw createdAt می‌سازند. ترتیب و SQL مقایسه تغییر نکرده‌اند. warehouse همچنان offset/page/snapshotRevision قبلی را نگه می‌دارد. |
| GET عادی module | شرط `reportOnly` فقط در response نهایی `app/api/module-records/route.ts:290-291` اثر دارد؛ visibleRecords/attachConsumption همان داده قبلی‌اند. probe مستقل روی **عبارت response واقعی همین خط** با reportOnly=false ثابت کرد خروجی با visibleRecords اولیه deepEqual است. |
| nested consumption | در همان probe، reportOnly=true، `consumption.at` و تک‌تک `history[].at` canonical شدند؛ history خالی/nullable و receipt=null بدون خطا ماندند. allocations، revision و سایر داده‌های receipt حفظ شدند. `readConsumption` هم history را آرایه برمی‌گرداند (`production-optional-consumption.mjs:16-18`). |
| تاریخ و تاریخچه خام | probe واقعی module تأیید کرد workDate همان `1405/08/05` و editHistory رشته خام byte-for-byte ماند؛ before/after/history JSON بازنویسی نشد. `lastMovementAt` انبار عمداً در allowlist نیست، چون تاریخ تجاری است. |
| گزارش‌های paged | material فقط createdAt/approvedAt/deliveredAt؛ QC فقط inspectedAt؛ NCR فقط createdAt. `pageAt` و cursor خام می‌مانند. سه caller واقعی `readReportPage` همان branch report=1 هستند؛ default آرگومان خالی نیز semantics paging قبلی را حفظ می‌کند. |
| purchase و warehouse | purchase علاوه بر branch قدیمی pageSize، شرط صریح report=1 برای serialization دارد؛ pageSize عادی تغییر نمی‌کند (`purchase-requests:211`). history انبار فقط با report=1 فیلد createdAt را عوض می‌کند (`warehouses:270`)؛ list report فقط createdAt اقلام/انبارها را (`:300`). مسیر cardex و داده عادی دست‌نخورده‌اند. |
| مجوز و آثار داده | auth/role/warehouse scope، queryها و branchهای POST/replay در diff تغییر نکرده‌اند؛ serializer فقط response کپی را می‌سازد و عملیات DB ندارد. صرف وجود report flag مجوز جدیدی نمی‌دهد. |
| قالب نمایش/Excel | formatter مشترک ممیزی strict و h23 است؛ workbook مدیریت زمان دریافت را از loadedInstant می‌گیرد و تاریخ ایجاد خرید را با reportTimestamp صادر می‌کند (`page:23203,23206`). Flow export `observedAt` را formatter مشترک می‌کند (`flow-report.mjs:202`) و scope/business dates را نگه می‌دارد. |

## شواهد تست و محدودیت پذیرش

- REDها خوانده شدند: `rpt01-instant-red.log` اختلاف قالب comma/تهران، `rpt01-wire-red.log` نبود serializer و raw timestamp، `rpt01-export-final-red.log` اختلاف snapshot Flow و قرارداد خروجی را بازتولید می‌کنند.
- `rpt01-routes-regression.log`: **۴۷ موفق / صفر شکست / صفر کنارگذاری**؛ unit/SQLite و workbookهای واقعی شامل‌اند. این تست‌ها مجدداً به‌صورت کامل اجرا نشدند.
- `rpt01-wire-typecheck2.log`: `tsc --noEmit` موفق طبق شواهد هماهنگ‌کننده؛ ممیز نوع‌ها را دوباره اجرا نکرد.
- probe مستقل اول: عبارت response واقعی module با normal/report، createdAt=null، supervisorReviewAt خالی/خراب، consumption=null و history.at خالی/معتبر اجرا شد؛ cursor خام، workDate، editHistory، allocations و source immutability همگی **PASS**.
- probe مستقل دوم: export واقعی مدیریت و خواندن باینری XLSX، ناسازگاری assertion قدیمی browser را برای هر دو skew ثابت کرد؛ رفتار جدید captured stamp **PASS** بود.
- هیچ browser، full gate، DB زنده، backup/restore، publication یا live acceptance در این ممیزی اجرا نشد. آزمون‌های ۴۷تایی به‌تنهایی جای تست browser متاثر را نمی‌گیرند.

`audit-log` هنوز createdAt خام SQLite برمی‌گرداند؛ رسیدگی آن تا RPT07 عمداً مانده است. `pageAt`/opaque cursor و editHistory/snapshot JSON خام نیز آگاهانه خارج از serialization این مرحله‌اند. بنابراین حتی پس از رفع P2، این بسته به معنی اتمام همه timestampهای والد RPT01 نیست. والد و گیت انتشار/پذیرش زنده باز بمانند.

</div>

<div dir="rtl" style="font-family:Vazir,sans-serif">

## بازبینی نهایی محدود P2 — commit dfb4f4a

**Verdict نهایی: RPT01 در محدوده اصلاحات محلی بررسی‌شده پذیرفته است؛ هیچ P1/P2 باقی نماند.** این نتیجه جایگزین verdict موقت بالا درباره تست مرورگر می‌شود. audit-log تا RPT07 و معیارهای جامع والد و انتشار/پذیرش زنده همچنان بازند.

فقط diff `output/reports-apk4/rpt01-browser-fix-review.diff`، سورس فعلی تست و دو log مرتبط بازخوانی شدند؛ تست کامل یا مرورگر دوباره اجرا نشد. commit `dfb4f4a5fcc8640c34b2b2df2bbe21a91b31533d` صرفاً نام تست و assertionهای همان محل را اصلاح کرده است.

- `tests/display-clock.browser.test.mjs:25` اکنون `cell === saved` را الزام می‌کند؛ saved از مهر UI دریافت موفق قبل از staleشدن گرفته شده و خط قبلی حفظ آن مهر را پس از offline نیز بررسی می‌کند. `cell !== device` هم صریح مانده است. تضعیف assertion یا برگرداندن محصول به ساعت دستگاه انجام نشده است.
- RED واقعی `rpt01-clock-browser-legacy-red.log`: همان اختلاف مستقل پیشین مشاهده شده است؛ actual برابر `۱۴۰۵/۰۸/۰۵ ۰۰:۰۰:۰۰` و expected قدیمی برابر `۱۴۰۵/۸/۴, ۱۶:۰۰:۰۰`، شکست دقیق assertion فایل خط ۲۴ سابق.
- GREEN `rpt01-clock-browser-green.log`: **۱ تست موفق، صفر شکست/کنارگذاری**؛ زمان تست ۵۵٫۷ ثانیه. حلقه بدون skip در سورس، **۱۲ ترکیب UI** شامل UTC/Berlin/Tehran × ۱۴۴۰/۳۹۰ × ‎−۸/+۹ ساعت را اجرا می‌کند. دریافت و خواندن Excel در شرط UTC/390 برای **هر دو skew** انجام می‌شود؛ نمی‌توان ادعای ۱۲ دانلود Excel کرد.
- فرمان `git diff 5fd821c2..HEAD --check` در بازبینی نهایی نیز خروج ۰ و بدون خروجی بود؛ P3 قبلی همچنان رفع‌شده است.

تعداد یافته‌های اجرایی باز در محدوده این بازبینی: **P1=۰، P2=۰، P3=۰**. سورس/تست/Beads/داده تغییر داده نشد؛ تنها این الحاق گزارش ثبت شد.

</div>
