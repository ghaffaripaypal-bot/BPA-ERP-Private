<div dir="rtl" style="font-family:Vazir,sans-serif;text-align:right">

# تطبیق فقط‌خواندنی منبع RPT06/RPT07

هر۱۰منبع واقعی daily/performance/audit در دو کپی count و schema دقیق برابر دارند. کل snapshotهای backup متفاوت‌اند:۳۷۵۳۷ دربرابر۳۷۸۲۷ردیف؛ هیچ ردیفی برای برابرکردن ساخته، نگاشت یا تغییر داده نشد.

| جدول منبع | کپی سنجش قدیمی | expected تازه | schema |
|---|---:|---:|---|
| `daily_work_reports` | 126 | 126 | برابر |
| `daily_report_reviews` | 84 | 84 | برابر |
| `daily_report_review_bands` | 72 | 72 | برابر |
| `daily_report_approvals` | 94 | 94 | برابر |
| `daily_report_workdays` | 169 | 169 | برابر |
| `daily_report_breaches` | 22 | 22 | برابر |
| `daily_report_messages` | 27 | 27 | برابر |
| `daily_report_message_reads` | 23 | 23 | برابر |
| `factory_users` | 15 | 15 | برابر |
| `audit_events` | 2383 | 2383 | برابر |

کپی سنجش از backup object زمان UTC **2026-10-30T06:00:39.425Z** و تأیید 2026-10-30T06:02:35.401Z است؛ archive 25045176 بایت، restored DB 12865536 بایت. expected تازه از object 2026-10-30T11:06:58.806Z و تأیید 2026-10-30T11:08:53.614Z است؛ archive 25279143 بایت، DB 13496320 بایت. این زمان‌ها metadata backup هستند؛ زمان آخرین تک‌تک ردیف‌ها اندازه‌گیری نشد.

SHA restored source قدیمی `4805da9e1b4843538779523e3b5aed9e6368a8345cd56a4295456fb5363dbd04`؛ SHA expected تازه `ffcca133ed410764c288e6bec532fb3d5219e4b99c68394b2c85b92aa6f9758a`. archiveها مستقل‌اند: قدیمی `0a4e53ab7f8c9dd04b74f95f2b3c922329fae54470ab794313d76a9eee7899fe` و تازه `ecd0a28eb11fc7e9c2f655390b07a0a33d0703c5592040f63926751f2771a48a`. SHA هر۵ورودی شامل runtime DB محلی، دو DB مرجع و دو archive پیش/پس دقیقاً ثابت ماند؛ عدد archive با SHA دیتابیس یکی معرفی نشده است.

اتصال‌ها readonly+query_only و تراکنش BEGIN/ROLLBACK بودند؛ فقط COUNT، table_info و sqlite_master خوانده شد. هیچ value ردیف تجاری، مسیر خصوصی، نشست تازه یا تماس تولید وجود ندارد. JSON همراه جزئیات ستون/DDL/index به‌صورت hash و هویت SHA ورودی را دارد. برابری count/schema برابری valueها یا current-production identity را ثابت نمی‌کند. formal آینده طبق انتخاب هماهنگ‌کننده روی کپی تازهٔ expected انجام می‌شود؛ سنجش قدیمی به آن نسبت داده نمی‌شود.

</div>
