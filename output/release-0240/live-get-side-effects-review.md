<div dir="rtl" style="font-family:Vazir,sans-serif;text-align:right">

# بازبینی فقط‌خواندنی اثر جانبی GET پیش از پذیرش زنده

**نتیجه: گارد فعلی برای اثبات نبود نوشتن کافی نیست. اجرای زنده باید تا محدودسازی مسیرها و اثبات وضعیت schema متوقف بماند.** این بررسی فقط source snapshot `1d02dce` است؛ هیچ شبکه، نشست، پایگاه خصوصی یا production خوانده یا تغییر داده نشد.

## یافتهٔ مسدودکننده برای اپراتور

گارد `live-acceptance.mjs:62–75` همهٔ GET/HEADهای هم‌مبدأ را به‌جز چند استثنا عبور می‌دهد. در مقابل، `app/api/chat/route.ts:90–95` در GET با `UPDATE factory_users SET last_seen_at = CURRENT_TIMESTAMP` داده را تغییر می‌دهد. این مسیر در آزمون صریح گزارش فراخوانی نمی‌شود، اما در گارد ممنوع نیست و با ورود به نمای chat درخواست می‌شود (`app/sections/chat-view.tsx:218–219`). این یک خطر قابل تحقق در کد است، نه ادعای وقوع در production. مسیر chat و هر مسیر بررسی‌نشده باید پیش از ارسال مسدود شود؛ allowlist دقیق method/path/query، همراه با مسدودکردن پیش‌فرض همهٔ APIهای دیگر و WebSocket، لازم است. مسیرهای بازشده از پیوندهای منبع نیز تحت همان سیاست بمانند و پوشش از دست‌رفته UNAVAILABLE اعلام شود. فعالیت نشست POST همچنان فقط locally fulfilled بماند.

## GETهای لازم با آماده‌سازی مشروط schema

این GETها در source به DDL می‌رسند، اگرچه در مسیر بررسی‌شده نوشتن ردیف تجاری مستقیم مشاهده نشد:

- `/api/module-records`: `ensureSchema` در خطوط ۲۱۷–۲۵۲ جدول‌ها و index را می‌سازد و در نبود ستون‌ها ALTER می‌کند؛ `ensureProductionRevisions` نیز جدول revision می‌سازد. گزینهٔ `optionsFor` سپس `assemblyRouteOptions` را می‌خواند؛ تابع route و `readNailExtension` در این شاخه فقط SELECT دارند، نصب افزونه در مسیر دیگری است.
- `/api/workflow-records`: GET خط ۲۶۷، جدول `production_record_revisions` را با `CREATE TABLE IF NOT EXISTS` بررسی/ایجاد می‌کند؛ ensureSchema بزرگ‌تر فایل متعلق به مسیر نوشتن است و نباید به GET نسبت داده شود.
- `/api/purchase-requests`: خطوط ۴۸–۱۲۰ و ۱۸۳ جدول‌ها/ایندکس‌ها را شرطی می‌سازند و چهار ستون قدیمی را در صورت فقدان اضافه می‌کنند. مسیر `smsDiagnostics` و `refreshSource` در allowlist گزارش لازم نیست و باید بسته بمانند.
- `/api/nonconformities`: خطوط ۲۲–۴۲ و ۶۴–۷۴ دو جدول و چهار ایندکس را شرطی می‌سازند.
- `/api/audit-log`: `ensureAuditSchema` در `db/audit.ts:4–20` جدول و پنج ایندکس را شرطی می‌سازد؛ سه ایندکس جدید باید بعد از مهاجرت مجاز ۱۱۶ موجود باشند.
- `/api/daily-reports`، صرفاً `unread=1` یا `performance=1` بدون `reportId` و `discussion`: `ensureDailyReportSchema` در `db/daily-work-reports.ts:4–51` جداول و ایندکس‌ها را شرطی می‌سازد. `mark-seen` و `runDailyReportDeadlines` در شاخهٔ POST هستند؛ در GETهای بررسی‌شده فراخوانی نمی‌شوند.

پیش از اجازهٔ هر یک، یک اتصال مستقل SQLite با `readonly` و `query_only` باید **پس از finalize و پیش از نخستین GET مربوط** وجود تک‌تک objectهای نام‌برده در همان توابع و همهٔ ستون‌های مشروط، از جمله ستون‌های `module_records` و چهار ستون `purchase_requests` را با `sqlite_schema` و `PRAGMA table_info` تأیید کند. صرف تعداد جدول‌ها، markerهای ۱۱۵ یا تجربهٔ بازکردن نسخهٔ قبلی، این شرط را ثابت نمی‌کند. تطبیق هویت schema با snapshot حفظ داده و تکرار کنترل هنگام تغییر وضعیت لازم است؛ در صورت فقدان، ابهام یا عدم امکان احراز، آن GET را مسدود و معیارهای وابسته را UNAVAILABLE ثبت کنید. این کار اجازهٔ ایجاد یا ترمیم schema نمی‌دهد. حتی در صورت وجود objectها، دستورهای IF NOT EXISTS اجرا می‌شوند؛ نتیجهٔ بدون تغییر schema نیازمند انطباق خواندنی است.

## دامنهٔ مسیرهای دیگر

GETهای فعلی `/api/auth/me` و `getSessionUser` از انتخاب نشست/مجوز استفاده می‌کنند و session touch در این مسیر مشاهده نشد. GETهای `production-plans`, `production-orders`, `catalog`, `warehouses`, `quality-releases` و `qc-inspections?report=1` از مسیر خواندن استفاده می‌کنند؛ برای انبار، `ensureSchema` دارای seed و UPDATE در همان فایل وجود دارد ولی GET فعلی آن را فراخوانی نمی‌کند. `flow-report`, `production-kpis`, `consumption-variance`, `injection-material-requests` و `lot-traceability` در شاخهٔ خوانده‌شده SELECT محورند. این ارزیابی فقط شاخه‌های لازم و توابع قابل‌ردیابی است، نه گواه همهٔ queryها، همهٔ helperها، همهٔ routeها یا همهٔ تغییرات هم‌زمان سیستم.

رابط اصلی به‌طور زمان‌بندی‌شده و در نماهای مختلف GETهای دیگری از جمله notifications و منابع هشدار/صفحهٔ مقصد ارسال می‌کند (`app/page.tsx:27751–27797`). مسیرهایی مانند chat، sterile-dispatches و هر GET بدون بررسی یا خارج از فهرست ضروری باید مسدود بمانند؛ شمارش/ثبت درخواست مسدودشده نباید به معنی موفقیت معیار وابسته تعبیر شود. با مسدودشدن منابع لازم، برنامه ممکن است نتواند همهٔ نماها را تکمیل کند و باید نتیجهٔ واقعی به‌صورت unavailable گزارش شود.

تضمین نهایی نبود تغییر مستلزم محدودسازی پیشینی، preflight schema بر اتصال فقط‌خواندنی، و مقایسهٔ جداگانهٔ baseline قبل و بعد با درنظرگرفتن فعالیت‌های واقعی هم‌زمان است؛ روش GET یا HTTP status به‌تنهایی کافی نیست. این گزارش خودش preflight زنده یا تست مرورگر را انجام نداده است.

</div>
