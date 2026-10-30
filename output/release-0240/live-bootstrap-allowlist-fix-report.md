<div dir="rtl" style="font-family:Vazir,sans-serif;text-align:right">

# افزودن محدود چهار GET بررسی‌شدهٔ راه‌اندازی به اپراتور

این تغییر پس از گزارش فقط‌خواندنی live-bootstrap-rpt04-diagnosis.md و بررسی مستقل live-bootstrap-get-review.md انجام شد؛ **علت توقف bootstrap را اثبات یا اصلاح‌شده اعلام نمی‌کند**.

آزمون شاخه‌های مجاز ابتدا RED بود و پس از اصلاح ۳۸ آزمون آفلاین اپراتور/گیت موفق شدند. appearance، push و material-needs فقط GET/HEAD بدون هیچ query مجازند. files فقط key یکتا با profiles/ و size=avatar یا بدون size، و backgrounds/ بدون size مجاز است؛ attachments، query اضافی/تکراری، size نامعتبر و تمام methodهای نوشتن مسدود می‌مانند. هیچ پاسخ ترجیح، شمار، فایل یا داده ساختگی ساخته نمی‌شود.

قرارداد از ۲۳ به ۲۷ مسیر افزایش یافت؛ این چهار شاخه DDL ندارند و قاعده object/column تازه‌ای نمی‌خواهند. hash closure محلی چهار route و helperهای نسبی و host FileBucket/avatar به قرارداد افزوده شد؛ ۶۴ فایل source در این closure خوانده و hash شد. تازگی remote احرازشده، runtime کامل نامزد، enabled1 و SHA دقیق schema همچنان الزامی‌اند. این تغییر هیچ داده یا schema را تغییر نمی‌دهد.

syntax، dry-run بدون اجرا و diff-check پاک‌اند. app، HEAD نامزد و مسیر live-private تلاش قبلی تغییر نکردند؛ شبکه، token، نشست خصوصی، API یا DB واقعی استفاده نشد. attempt2/resume هنوز فقط طرح صریح گزارش تشخیص است و در این تغییر پیاده‌سازی نشد. commit انجام نشده و بازبینی مستقل root پیش از ادامه لازم است.

</div>
