<div dir="rtl" style="font-family:Vazir,sans-serif">

# ممیزی مستقل معیارهای RPT01 و RPT02 — ۲۹ اکتبر ۲۰۲۶

ممیزی فقط‌خواندنی سورس، تست و Beads در `codex/reports-apk4`؛ هیچ سورس، تست، داده، کارت یا commit به‌وسیله ممیز تغییر نکرد. این فایل تنها خروجی ممیزی است. مبنای منتشرشده ۰٫۲۳٫۱ / `ac056950` و مبنای شاخه `5fd821c2` است؛ هنگام بررسی، helper جدید زمان در HEAD محلی `1c49f6ba9cac5f0ea93658c277c023992227c36c` وجود داشت و تغییرات RPT04 و تست خروجی مدیریت هم‌زمان در working tree بودند. یافته‌های زیر snapshot همین مرحله‌اند؛ اصلاحات بعدی هماهنگ‌کننده باید جدا دوباره سنجیده شوند.

«پوشش دارد» در ماتریس یعنی قرارداد محدود در کد/تست موجود است؛ به معنی پذیرش زنده تازه یا بستن والد نیست. هر دو والد `bpa_erp-apk.4.1` و `.4.2` بازند و گیت مستقل مرور، تست کامل، بکاپ تازه/بازیابی، انتشار و پذیرش دقیق زنده جدا باقی می‌ماند. ساعت رویداد تاریخی نباید با زمان دریافت فعلی برابر شود؛ مقایسه AC02 باید روی یک instant یکسان یا ثبت/دریافت کنترل‌شده باشد، نه روی دو واقعه متفاوت.

## شواهد و مرز بررسی

- AGENTS اصلی، `bpa-erp-operator`، `erp-task-start` و `beads` خوانده شدند. `bd ready` و `bd show` هر دو والد، همه فرزندان و فرزندهای بسته مرتبط خوانده شدند. AGENTS/skillهای محلی در worktree موجود نبودند؛ نسخه اصلی `C:/Users/milad/Documents/BPA ERP` خوانده شد.
- `git log --grep='RPT\|report\|timestamp'` اجرای پیشین را تأیید کرد. کارهای بسته بازنویسی یا تکرار نشدند.
- baseline هماهنگ‌کننده: `output/reports-apk4/baseline-focused.log`، **۵۵ موفق / صفر شکست**.
- اجرای مستقل ممیز: `node --test tests/header-timezone.test.mjs tests/report-time.test.mjs tests/report-instant-contract.test.mjs tests/display-clock.test.mjs tests/display-clock-integration.test.mjs tests/report-plan-scope.test.mjs tests/report-plan-scope-client.test.mjs tests/report-audit-api.test.mjs`، **۴۵ موفق / صفر شکست / صفر کنارگذاری**. این آزمون‌ها قراردادهای موجود را تأیید می‌کنند؛ شامل تست جدید RED خروجی، browser تازه، full gate یا live نیستند.
- helper تازه هماهنگ‌کننده: `rpt01-instant-red.log` → `rpt01-instant-green.log`، **۲۴ موفق**. `rpt01-export-red.log` نشان می‌دهد مهر Excel هنوز مقدار «زمان منحرف دستگاه» به‌جای instant ثبت‌شده گزارش می‌دهد؛ اصلاح آن در این ممیزی ادعا نمی‌شود.
- اسناد پذیرش قبلی `docs/releases/0.22.76/review.md`، `0.22.83/review.md`، `0.22.93/review.md` و `0.22.94/review.md` شواهد تاریخی‌اند؛ ممیز سایت زنده امروز را باز نکرد.

## RPT01 — ماتریس هر ۸ معیار

| معیار | وضعیت دقیق | شاهد کد و تست | باقی‌مانده محدود |
|---|---|---|---|
| AC01 سربرگ همواره تهران | **پوشش دارد؛ قبلاً پذیرفته شده** | `app/page.tsx:27203` و `:27215`، هر دو formatter با `Asia/Tehran`؛ `tests/header-timezone.test.mjs:19` در سه TZ و مرز نیمه‌شب. | بازنویسی ساعت سربرگ لازم نیست. پذیرش تازه انتشار جاری جداست. |
| AC02 یک مبنای زمانی در سربرگ/دریافت/تاریخچه/گزارش‌ها | **بخشی پوشش دارد** | سربرگ از `displayClock.read()` در `page.tsx:27238`؛ دریافت مدیریت از همان clock در `:22981`؛ Flow از instant سرور `flow-report.mjs:188`؛ ممیزی از `reportTimestamp` مشترک `report-labels.mjs:4`. `display-clock-integration.test.mjs:14` skew را می‌سنجد. | مهر Excel مدیریت در `page.tsx:23206` هنوز `loadedAt` دستگاه است. `setCleanroomLoadedAt(formatReportInstant(new Date()))` در `:27389` هنوز ساعت دستگاه است؛ این صفحه درخواست‌های کلین‌روم است و مرز گسترش والد باید صریح بماند. آزمون یکپارچه همه منابع با اختلاف کمتر از یک دقیقه برای یک instant واحد موجود نیست. |
| AC03 قالب مشترک صفرپیشرو YYYY/MM/DD HH:MM:SS | **بخشی پوشش دارد؛ اصلاح محلی تازه موجود** | `report-time.mjs:27` قالب دقیق، `:4` h23؛ Flow UI `FlowReconciliationReport.tsx:39` و مهر مدیریت `page.tsx:23266`. helper تازه ممیزی `report-labels.mjs:4` با `report-instant-contract.test.mjs:7` و `:27` در سه TZ تأیید شد. | Excel مدیریت مهر legacy دارد؛ شیت خرید باز در `page.tsx:23203`، `r.createdAt` خام می‌نویسد. شیت دامنه Flow در `flow-report.mjs:201`، `r.observedAt` خام ISO می‌نویسد. قالب wire ISO با قالب نمایش فارسی اشتباه نشود؛ هر دو قرارداد مستقل‌اند. |
| AC04 همگامی با سرور در انحراف ساعت دستگاه | **برای سربرگ و مهر نمایش مدیریت پوشش دارد؛ گستره کامل جزئی** | `display-clock.mjs:4`، `:17`، `:21`، `:35`؛ passive Date header، monotonic elapsed و stale/device روشن. `display-clock.test.mjs` و `display-clock-integration.test.mjs` همه موفق. browser قدیمی `display-clock.browser.test.mjs:10` skew ±۸/۹ ساعت و ۱۴۴۰/۳۹۰ را پوشش می‌دهد. | Excel legacy و مهر دریافت کلین‌روم همان دو استثنای مشخص‌اند. برای ساعت امنیتی/مهلت/تاریخ تجاری تغییر لازم نیست. درخواست یا polling تازه لازم نیست. |
| AC05 timestamp API به ISO8601 با offset صریح | **هنوز ناقص در چند منبع گزارش** | `reportInstantIso` جدید در `report-time.mjs:37` SQLite UTC/ISO معتبر را canonical می‌کند و date-only را رد می‌کند؛ تست `report-instant-contract.test.mjs:14`. Flow `observedAt` و variance `generatedAt` از `toISOString()` هستند. جدول دقیق DTOها پایین آمده است. | helper به خودی خود responseها را اصلاح نمی‌کند. حداقل چند شاخه گزارش هنوز `created_at` SQLite خام می‌دهند. audit-log با RPT07 هماهنگ شود؛ cursor/raw DB محفوظ بماند. |
| AC06 formatter مشترک h23 و حذف offset دستی نمایش | **برای displayهای بررسی‌شده پوشش دارد؛ عبارت سراسری هنوز کامل نیست** | `report-time.mjs:1-33`، `report-labels.mjs:4` و formatterهای سربرگ. در نمایش‌های محدود فوق جمع دستی ساعت دیده نشد. | `flow-report-data.mjs:30` هنوز `datetime(...,'+210 minutes')` برای فیلتر تاریخ اسناد دارد. این کد محاسبه دامنه عملیاتی است، نه formatter؛ حذف مکانیکی آن بدون تست مرز تاریخ خطاست. اگر AC06 به تمام محاسبه‌های گزارش تعمیم داده می‌شود، این مورد جدا باز است. |
| AC07 تغییر TZ سربرگ را تغییر ندهد | **پوشش دارد؛ قبلاً پذیرفته شده** | همان کد AC01 و `header-timezone.test.mjs:19-27`، UTC/Berlin/Tehran و New York. | کار بسته تکرار نشود. |
| AC08 تست سه TZ و CI | **تست و اتصال CI پوشش دارد؛ اجرای CI تغییر تازه هنوز تأیید نشده** | `header-timezone.test.mjs`، `report-time.test.mjs:35`، `report-instant-contract.test.mjs:23`؛ کشف همه unitها در `scripts/test-unit.mjs:3`، اجرای CI در `.github/workflows/liara.yml:30`. اجرای مستقل فعلی ۴۵ موفق. | CI و full gate بسته جدید با هماهنگ‌کننده؛ وجود workflow معادل اجرای موفق تازه نیست. |

## AC05 — موجودی دقیق شاخه‌های گزارش و allowlist قابل دفاع

مبدأ درخواست‌های مدیریتی `app/lib/management-report-data.mjs:2-11` است؛ loader به همه درخواست‌ها `report=1` اضافه می‌کند (`:26`). همه APIها آن flag را به یک شکل مصرف نمی‌کنند. تبدیل باید روی DTO خروجی و فقط فیلدهای شناخته‌شده انجام شود، پس از ساخت cursor و بدون دست‌زدن به ترتیب/SQL/پارامتر cursor. تبدیل بازگشتی صرفاً بر اساس نامی مانند `At` قابل اتکا نیست.

| منبع و مسیر واقعی branch | instantهای اثبات‌شده در DTO همان branch | مواردی که instant نیستند/خطر ویژه |
|---|---|---|
| `/api/workflow-records?report=1`؛ `route.ts:299`؛ ستون‌ها `:157-172` | `records[].createdAt` از `created_at`. | `workDate`، `startTime`، `endTime` تاریخ/ساعت تجاری‌اند. `editHistory` رشته JSON از `revisionFields` است (`production-revisions.mjs:10-11`) و داخلش `at` + snapshot خام before/after دارد؛ generic deep rewrite نشود. |
| `/api/module-records?report=1`؛ **branch اختصاصی report ندارد**؛ همان GET `route.ts:247-288` | `records[].createdAt`؛ `supervisorReviewAt` از CURRENT_TIMESTAMP (`:317`)؛ `consumption.at` و `consumption.history[].at` از `created_at` در `production-optional-consumption.mjs:16-18`. | برای report-only serialization باید flag فقط هنگام ساخت response تشخیص داده شود؛ رفتار GET عادی و POST/replay تغییر نکند. `editHistory` رشته JSON با snapshotهاست. زمان‌های helper و workDate تجاری‌اند. |
| `/api/injection-material-requests?report=1`؛ `route.ts:35-38`؛ fields `:6-14` | `createdAt`، `approvedAt`، `deliveredAt`. دو آخری از CURRENT_TIMESTAMP در `route.ts:87` و `injection-material-delivery.mjs:35` هستند. | `requestDate` تاریخ تجاری است. `pageAt` ستون خام paging در `readReportPage` است؛ آن و cursor عوض نشوند. |
| `/api/qc-inspections?report=1`؛ `route.ts:154-159` | `inspectedAt`؛ ستون DB با DEFAULT CURRENT_TIMESTAMP در `drizzle/0026_windy_nebula.sql:31` و `db/schema.ts:932`. | `productionDate` تاریخ کاری است. `pageAt` raw key paging است. سایر شاخه‌های QC فراتر از DTO گزارش‌اند. |
| `/api/nonconformities?report=1`؛ `route.ts:69-72` | **فقط `createdAt`** در SELECT محدود این branch. | `updatedAt`/`closedAt` در GET کامل وجود دارند ولی در report branch نیستند؛ بدون ضرورت وارد دامنه نشوند. `pageAt` raw key paging است. |
| `/api/purchase-requests?report=1&pageSize=100`؛ **شرط branch، `has('pageSize')` است**؛ `route.ts:202-210` | **فقط `requests[].createdAt`**. | cursor مستقیماً از raw `last.createdAt` ساخته می‌شود؛ قبل از serialization نگه داشته شود. `purchasedAt`/`receivedAt` در GET کامل هستند ولی در این branch نیستند. تغییر همه pageSize callers بدون شرط report دامنه را به کلاینت‌های عادی گسترش می‌دهد. |
| `/api/warehouses?report=1`؛ `route.ts:298`؛ SELECTها `:12-18` | `items[].createdAt`، `warehouses[].createdAt`. | **`lastMovementAt` instant قطعی نیست**؛ با `workDate`/`requestDate` نوشته می‌شود (`module-records:139`، `injection-material-delivery:37`، `production-revisions:35`). تبدیل آن به UTC خطاست. |
| `/api/warehouses?action=movement-history&report=1`؛ **return پیش از branch report** در `route.ts:268`؛ reader `:35-55` | `movements[].createdAt` از `m.created_at` (`:26`). | `movementDate` تاریخ سند است. offset pagination/total/page/snapshotRevision و ترتیب reader مستقل و محفوظ بمانند؛ شرط report فقط در serialization خروجی لازم است. |
| `/api/audit-log?report=1`؛ `route.ts:16-20` | `events[].createdAt` خام SQLite. | cursor از raw `last.createdAt` است؛ RPT07 مالک این مسیر است. تغییر formatter مصرف‌کننده، wire را اصلاح نمی‌کند. |
| `/api/flow-report`؛ `flow-report.mjs:188` و `/api/consumption-variance`؛ `route.ts:101` در مبنای audit | `observedAt` / `generatedAt` از `new Date().toISOString()`؛ **از قبل explicit ISO**. | تاریخ‌های `evidence[].date` در Flow عمداً date-only هستند (`flow-report.mjs:23`)؛ snapshot داخلی `flow-report-data` خام DB است و مستقیماً report payload نیست. این‌ها deep serialize نشوند. |

تست لازم برای هر تبدیل جدید: پاسخ report دارای ISO صریح، پاسخ عادی بدون تغییر، nextCursor بایت‌به‌بایت همان raw key، پیمایش چند صفحه بدون حذف/تکرار، null/مقدار نامعتبر بدون زمان ساختگی، و ثابت‌ماندن تمام date-only/ساعت‌های تجاری. تست‌های فعلی `report-audit-api.test.mjs:23` و `report-pagination.test.mjs` پیمایش را پوشش می‌دهند ولی assertion جامع قرارداد ISO report-only ندارند.

## RPT02 — ماتریس هر ۱۱ معیار

| معیار | وضعیت دقیق | شاهد کد/تست و حد باقی‌مانده |
|---|---|---|
| AC01 دامنه مؤثر API برای KPI و جدول | **پوشش دارد** | `ProductionKpiScopePanel.tsx:21-22,35-46` عنوان دامنه از `scopeCaption(data)`، ماه/شمار برنامه هر کارت و caption جدول از پاسخ می‌آید. `report-plan-scope-client.mjs:16` دامنه شامل product/overdue/completeness است. تعریف کارت از API است؛ متن ثابت قالب UI جای عدد/دامنه API ننشسته است. |
| AC02 پیش‌فرض ماه جاری/برنامه فعال همان ماه | **پوشش دارد** | `report-plan-scope.mjs:9-22` ماه تهران از now و overdue=false؛ query در `:73` فقط active؛ selection ماه در `:93`. `report-plan-scope.test.mjs:34` مرز ماه تهران و parser را می‌سنجد. هویت محصول چهار برنامه فاقد BOM موضوع باز `.4.2.3` است؛ رفتار فعلی نامشخص درست است. |
| AC03 گزینه صریح گذشته و برچسب | **پوشش دارد** | checkbox `ProductionKpiScopePanel.tsx:29` و badge معوقه `:46`؛ `report-plan-scope.mjs:107` overdue از ماه قدیمی فعال؛ تست fixture `report-plan-scope.test.mjs:39-46` و browser `:11`. معوقه در این قرارداد older-active است، نه استنتاج تأخیر از dueDate. |
| AC04 شمار/هدف/تولید برابر برای scope یکسان در سه نما | **پوشش دارد** | همان panel در `page.tsx:19502`، `:19594`، `:23339` و همان hook endpoint. browser `report-plan-scope.browser.test.mjs:5-18` سه component واقعی و SQLite service را می‌سنجد. گزارش جزئیات اجرایی `ProductionProgressReport` دامنه مستقل order-date دارد و نباید با monthly cohort برابر فرض شود. |
| AC05 سرویس واحد period/include_overdue/product_id | **پوشش دارد** | `report-plan-scope.mjs:7,66`، API `production-kpis/route.ts:12-13`؛ hook `useScopedProductionKpis.ts:24`؛ دیگر سه KPI مستقل محلی محاسبه نمی‌شوند. |
| AC06 scope و plan_count در response | **پوشش دارد** | `report-plan-scope.mjs:113` پاسخ واحد؛ validation `report-plan-scope-client.mjs:9-13`؛ تست API `report-plan-scope.test.mjs:140-150`. |
| AC07 URL/لینک‌ها/Excel/PDF با دامنه یکسان | **برای سه نمای cohort پوشش دارد** | `scopeQuery/scopeLocation` در `report-plan-scope-client.mjs:7,15`، hook `:16-20,33-35`؛ nav `ProductionKpiScopePanel:44`، workbook `scopeSheets` و چاپ همان panel. unit `report-plan-scope-client.test.mjs:4-11`؛ browser `report-plan-scope.browser.test.mjs:13-15,20-23` Excel واقعی، PDF و Back/reload. لینک کلین‌روم صریحاً مستقل است و هم‌دامنه cohort ادعا نمی‌شود؛ محدودیت رفت‌وبرگشت پایین توضیح داده شده است. |
| AC08 توضیح متقابل مبنای کلین‌روم و برنامه/لینک | **بخشی پوشش دارد؛ تفاوت دامنه و هر دو لینک موجودند** | panel `:45` و cleanroom در `page.tsx:23327` یادداشت و لینک دوطرفه دارند. `cleanroom-production-report.mjs:6-10,29-31` مبنای فعلی را ثبت تولید سالم+ترمیمی و تاریخ‌های متفاوت همان ثبت‌ها برای روز بسته‌بندی می‌داند؛ خروج برنامه lifetime plan_id است (`report-plan-scope.mjs:114-116`). متن صریح «بسته‌بندی مبنای تولید کلین‌روم» در کد وجود ندارد؛ این عنوان/تعریف فعلی را با packaging batch یا QC یکسان معرفی نکنید. آزمون dedicated رفت‌وبرگشت/بازه آن لینک‌ها یافت نشد. این موضوع مجوز تغییر مبنای تجاری نیست. |
| AC09 تعریف مکتوب و tooltip | **پوشش دارد** | API `definitions` در `report-plan-scope.mjs:114-122`؛ title کارت‌ها `ProductionKpiScopePanel:22`، title ستون‌ها `:46` و details `:45`؛ worksheet تعریف‌ها در `report-plan-scope-client.mjs:30`. مقدار null و cohort جزئی صریح‌اند. |
| AC10 seeded parity در CI | **پوشش محلی/ساختاری دارد؛ CI تازه بسته جدید ادعا نمی‌شود** | `report-plan-scope.test.mjs:140-150` API واقعی transpile شده را با همان SQLite service و scope برابر مقایسه می‌کند؛ browser واقعی سه consumer همان endpoint مشترک را می‌گیرد. معماری به **یک endpoint مشترک** تبدیل شده، پس endpoint مستقلِ KPI دوم برای برابری وجود ندارد و نباید برای ارضای عبارت سند ساخته شود. `scripts/test-unit:3` همه تست‌ها و `.github/workflows/liara.yml:30` آن‌ها را اجرا می‌کند. پذیرش تاریخی CI83 در سند همان انتشار است. |
| AC11 اعداد تاریخی fixture فقط | **پوشش دارد؛ داده کارخانه نیست** | fixture SQLite `report-plan-scope.test.mjs:18-27` و assertion `:41-42`: ۱۴/۴۸۰۷۲/۱۳۴۰۹ و با OLD/AP0506-03 برابر ۱۵/۵۶۰۷۲/۱۴۴۰۹. browser fixture service واقعی در `tests/fixtures/report-plan-scope-vite.config.mjs:3-11`؛ browser `:10-11`. fixtureها فقط تست‌اند؛ هیچ هدف یا تولید واقعی برای رسیدن به آن اعداد تغییر نکند. |

### معنای دقیق لینک‌های رفت و برگشت

لینک panel→کلین‌روم (`ProductionKpiScopePanel.tsx:45`) فقط `view=reports&report=cleanroom&from=scope.start` دارد: end ندارد و product_id/overdue را به فیلتر نام‌محور یا بازه حدسی تبدیل نمی‌کند. به همین دلیل «مشاهده گزارش مستقل» عنوان درستی دارد؛ نباید آن را مقایسه همان دامنه معرفی کرد. لینک کلین‌روم→برنامه (`page.tsx:23327`) bare است و به پیش‌فرض ماه جاری می‌رود؛ scope قبلی ذخیره نمی‌شود. وجود یادداشت و لینک دوطرفه در AC08 انجام شده است، ولی بازگشت به انتخاب قبلی یا مقایسه ماهِ محدود کامل آزموده/پیاده نشده است. اگر قرار است آن رفتار افزوده شود، انتخاب کوچک فنی، صریح‌کردن مقصد و حفظ return scope معتبر است؛ هیچ مجوزی برای نسبت‌دادن تولید، تبدیل نام به شناسه یا فرض برابری تعدادها از این لینک‌ها حاصل نمی‌شود.

### کارهای بسته که نباید دوباره انجام شوند و پیگیری‌های باز

- RPT01 `.1.1` سربرگ تهران با ۰٫۲۲٫۷۶؛ `.1.2` فقط ممیزی؛ `.1.3` نمایش سه زمان با ۰٫۲۲٫۹۳؛ `.1.4` طراحی فقط‌خواندنی؛ `.1.5` و `.1.5.1` passive display sync و رد پاسخ پس از sleep با ۰٫۲۲٫۹۴ بسته‌اند. `.1.6` دقیقاً قالب مشترک ممیزی/خروجی/wire باقی‌مانده است. اصلاح‌های helper فعلی نباید به‌عنوان کشف دوباره خطای سربرگ گزارش شوند.
- RPT02 `.2.1` سرویس و `.2.2` اتصال سه نما و `.2.2.1` مرتب‌سازی با ۰٫۲۲٫۸۳ بسته‌اند؛ source فعلی و تست مستقل آن‌ها را حفظ کرده‌اند. `.2.3` هویت مستقل محصول برای برنامه **جدید** پیش از BOM، و `.2.4` عنوان اشتباه هویت در شیت تشخیصی conflict خارج از فیلتر بازند. مورد `.2.4` در `scopeSheets` مسیر `lineage.set(...product_id:null,product_resolution:'unresolved'...)` است؛ اعداد cohort صحیح‌اند، ولی عنوان شیت تشخیصی همه ACهای خروجی را تمام‌شده نمی‌کند. نام‌محوری یا backfill حدسی مجاز نیست.
- overlapهای قدیمی `bpa_erp-9d6.9`، `bpa_erp-nsn.33`، `bpa_erp-9d6.1` و `.2` خوانده شدند؛ اولی نمایش ممیزی، دومی fixture clock تست روزانه، و دو تای دیگر loader/filer بودند. بسته‌بودن آن‌ها دلیل اتمام wire ISO یا کل والد نیست.

## کوچک‌ترین اقدامات قابل دفاع بعدی

۱. اصلاح محلی از قبل شروع‌شده مهر Excel مدیریت را به captured `loadedInstant` با همان formatter وصل کند؛ helper مشترک و تست skew/invalid موجود مبنا باشند. قالب تاریخ خرید باز و مهر Flow export نیز جدا با خروجی واقعی XLSX بررسی شوند.

۲. برای AC05، report-only serializer با allowlist جدول بالا؛ raw DB، cursor/pageAt، تاریخ‌های تجاری، snapshotهای editHistory و پاسخ کلاینت عادی محفوظ. audit wire با RPT07 تقسیم شود. این مرحله به migration، تغییر ساعت امنیتی، polling یا ثبت تجاری نیاز ندارد.

۳. RPT02 را دوباره پیاده‌سازی نکنید. همان `.2.3` و `.2.4` موجود باز بمانند؛ محدودیت لینک مستقل و عبارت مبنای AC08 صریح گزارش شود. فقط اگر رفتار مقصد دقیق‌تر خواسته شد، آن را با آزمون لینک و تاریخ واقعی ماه محدود کنید؛ داده/قاعده جدید حدس زده نشود.

۴. پس از تغییرات هماهنگ‌کننده، تست‌های جدید RED→GREEN و گیت‌های مشترک اجرا شوند. این ممیزی مجوز بستن والد یا ادعای انتشار/پذیرش زنده نیست.

</div>

