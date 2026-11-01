<div dir="rtl" style="font-family:Vazir,sans-serif;text-align:right">

# ممیزی محدود rendererهای گزارش روزانه — bpa_erp-apk.4.1.7

این بررسی فایل‌های production واقعیِ DailyReport*، DailyWorkReports و اجزای مستقیم detail را پوشش می‌دهد. فقط timestampهایی که واقعاً نمایش داده می‌شوند اصلاح شدند؛ فیلد دادهٔ تازه یا زمان حدسی اضافه نشد.

| renderer | instant واقعاً نمایان | نتیجه |
|---|---|---|
| DailyWorkReports، فهرست سوابق/دریافتی | submittedAt | parser مشترک UTC و formatter کامل؛ bdi؛ ناشناخته خالی |
| DailyWorkReports، detail دریافتی و وضعیت فقط‌خواندنی گزارش شخصی | submittedAt | «ارسال‌شده در …»، قالب کامل و تاریخ کاری مستقل |
| DailyReportDiscussion، پیام‌های detail | createdAt | parser/formatter مشترک، ثانیه و صفر پیشرو؛ datetime نمایشی فقط ISO شناخته‌شده، ناشناخته بدون datetime و متن خالی |
| DailyReportScore → DailyReportApproval | reviewedAt فقط در type/DTO است، نمایش ندارد | timestamp تازه‌ای ساخته نشد؛ امتیاز قدیمی و وضعیت بررسی دست‌نخورده |
| FileList داخلی detail | timestamp ندارد؛ نام/اندازهٔ فایل | بدون تغییر |
| ReportPerformance مستقیم | reportDate و ماه شمسی، تاریخ کاری هستند | date-only محفوظ؛ تبدیل به instant نشده‌اند |
| DatePicker و DailyReportReminder | تاریخ کاری و وضعیت/ساعت ثابتِ سیاست | بدون تغییر؛ این‌ها timestamp رکورد نیستند |

createdAt/updatedAt/seenAt/reviewedAt مشابه در دادهٔ گزارش، هرجا فقط DTO، مرتب‌سازی، نشان وضعیت یا state هستند، به نمایش تازه تبدیل نشدند. تابع mark-seen و تمام effectها/observerها، payloadهای reply/read/approval، مجوزها و polling ثابت‌اند. در Discussion، مقایسهٔ AST مستقلِ body پیش/پس با کنارگذاشتن فقط عنصر time، برابری کامل باقی body را تأیید کرد؛ شاهد ماشینی در manifest این مرحله ثبت است.

RED واقعی Discussion: شش unit در سه TZ قالب کوتاه/تفسیر دستگاهی SQLite و crash مقدار ناشناخته را رد کردند؛ browser قالب `۱۴۰۵/۸/۷, ۱۲:۳۰` را در برابر `۱۴۰۵/۰۸/۰۷ ۱۲:۳۰:۰۷` رد کرد. سپس واحد۶، focused۷۱ و browser۹تست یکتا/۳فایل، همگی PASS/صفرskip شدند. parity شش ترکیب TZ×عرض،۱۸XLSX، تاریخ کاری مستقل و مقدار مبهم خالی را پوشش می‌دهد. پیام‌ها از route واقعی/SQLite ساختگی می‌آیند؛ createdAt خام API ثابت است. ردیف‌های گزارش/پیام/approval/read-receipt قبل و بعد برابرند؛ mutation مرورگر صفر است.

این حکم محدود به سطح بررسی‌شده است؛ full gate با هماهنگ‌کننده، پذیرش زنده باز و تعداد نمونهٔ live صفر است.

</div>
