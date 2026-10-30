<div dir="rtl" style="font-family:Vazir,sans-serif;text-align:right">

# اصلاح محدود شرط بی‌اثری DDL در GETهای بررسی‌شده

آزمون legacy با ایندکس ASC به‌جای DESC و ستون موجود با type/nullability/default متفاوت ابتدا RED شد؛ علت، مقایسه تعریف initializer با schema موجود بود. `CREATE IF NOT EXISTS` با نام و نوع موجود آن تعریف را بازنویسی نمی‌کند.

بازبینی source: module-records فقط نبود نام ۱۱ ستون را برای ALTER بررسی می‌کند؛ purchase-requests فقط نبود نام چهار ستون را می‌سنجد. بررسی سخت type/default در purchase تنها داخل catch مسابقهٔ ALTERِ ستون مفقود اجرا می‌شود؛ با وجود نام تمام ستون‌ها این شاخه اجرا نمی‌شود. GETهای دیگر قرارداد در شاخه بررسی‌شده تنها CREATE IF NOT EXISTS دارند و predicate تغییر schema بر اساس اختلاف تعریف ندارند.

schemaReady و collector اکنون نام+نوع دقیق object و نام ستون‌های مشروط را کنترل می‌کنند؛ object/نوع/ستون مفقود همچنان رد می‌شود. قرارداد، ستون‌های این guardها را صریح با نام نگه می‌دارد و SQL objectها مرجع source است. این کنترل فقط بی‌اثری initializer است، نه پذیرش رفتار محصول. SHA کل schema واقعی هنوز باید دقیقاً با baseline تأییدشده candidate-preservation برابر باشد. ناشر و guardهای سخت ۱۱۶/۱۱۷، allowlist، runtime و fresh authenticated proof تغییر نکردند.

۳۷ آزمون آفلاین محدوده اپراتور/گیت موفق‌اند؛ syntax دو ماژول، dry-run بدون اجرا و diff-check پاک‌اند. هیچ DB واقعی، شبکه، `--run` یا app تغییر نکرد. تغییرهای این اصلاح فقط live-read-safety.mjs، collector، قرارداد/source hash، تست و این گزارش‌اند. **commit انجام نشده** و HEAD همان 2652c092483a79eef034772ee8c93b4855d00c80 باقی مانده است. بازبینی مستقل root هنوز لازم است.

</div>
