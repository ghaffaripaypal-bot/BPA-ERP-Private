<div dir="rtl" style="font-family:Vazir,sans-serif;text-align:right">

# اصلاح checkpoint تأیید فقط‌خواندنی rollback فعال

بلوک pure کنترل metadata از script فعلی بدون import remote استخراج و اجرا شد؛ پیش از اصلاح، شش آزمون منفی RED شدند: terminalReleaseId اشتباه marker، resumed=false، anchor/start/baseline متفاوت terminal و pre.actual.verified=false همگی به‌اشتباه پذیرفته می‌شدند. پس از استخراج validator مستقل و اتصال آن، ۲۱ تست متمرکز (۱۴ completion و ۷ provider) موفق‌اند.

rollback-completion-policy.mjs تنها metadata و assertPreserved را می‌سنجد و هیچ شبکه/ENV ندارد. marker باید resumed=true و همان terminal ID باشد؛ terminal و journal در anchor/startedAt/baselineIds و هویت کامل برابرند. pre.actual.verified الزامی است و سلول‌ها/schema/objectهای فیزیکی و منطقی baseline قبل enable دقیقاً تطبیق دارند. پیام journal باید compact دقیق همان هویت باشد. context/receipt/commit شناخته‌شدهٔ rollback۰٫۲۳٫۱ pin شده‌اند.

verify-rollback-active.mjs قبل از نوشتن lock، HEAD ثابت نامزد 2652c092 را کنترل می‌کند. remote/token فقط پس از کنترل checkpoint و frozenOld بارگذاری می‌شوند. observe واقعی باید record برگشتی را در پنج فیلد _id/type/state/createdAt/message دقیقاً با رکورد ذخیره‌شده برابر بیابد؛ history تازه و env1/HTTP401 همچنان مستقل بررسی می‌شوند. native readonly schema/integrity/FK و همه۹۶ hash و receipt و frozenOld محفوظ‌اند. هیچ دستور ENV، deploy، restore یا finalize اضافه نشده است؛ فقط rollback-verified با wx ایجاد می‌شود.

syntax دو فایل و diff-check پاک‌اند. تست‌ها فقط pure fixture/source را خواندند و remote import نشد؛ هیچ --verify، شبکه، ENV، DB واقعی یا commit توسط worker اجرا نشد. تمام فایل‌های کد اکنون freeze هستند؛ فقط گزارش و source-hash metadata نهایی ثبت شد. اجرای واقعی پس از بازبینی مستقل در اختیار root است.

</div>
