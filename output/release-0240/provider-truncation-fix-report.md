<div dir="rtl" style="font-family:Vazir,sans-serif;text-align:right">

# اصلاح محدود اتصال پیام کوتاه‌شده provider

دو آزمون اولیه RED شدند: پذیرش پیام دقیقاً ۵۰ کاراکتری با شاهد کامل و ساخت پیام آینده زیر سقف provider. journal اصلی candidate-dispatch.json تغییر نکرد؛ هیچ deploy، CLI، شبکه، token یا DB توسط worker اجرا یا خوانده نشد.

پیام آینده ۴۹ کاراکتر و شامل نسخه و tag هشت‌کاراکتری commit/context/intent/run است؛ هویت کامل همچنان در journal می‌ماند. پیام کامل قبلی فقط با برابری کامل پذیرفته می‌شود. استثنای پیام کوتاه‌شده فقط exact۵۰-prefix، یک DEPLOY یکتای READY پس از baseline، anchor/time صحیح و همان recordID را می‌پذیرد؛ FAILED، pending، پیام کوتاه‌تر، record خارجی و duplicate رد می‌شوند.

برای استثنا، terminal داخل خود اپراتور همه hashهای runtime نامزد و prepared intent/config/env0 را از remote احرازشده تازه بررسی می‌کند و history را پس از آن دوباره می‌خواند. checkpoint همان recordID، هویت کامل، digest و شمار کل runtime، زمان تازه و snapshot واقعی provider را دارد. proof JSON قدیمی به‌تنهایی جای این اجرای تازه نیست. بودجه موجود فرمان و guard مهاجرت تغییر نکردند.

گیت وابسته پذیرش، checkpoint تاریخی را با همان snapshot/recordID و identity/runtime نامزد اعتبارسنجی می‌کند؛ proof جعل‌شده یا stale رد می‌شود. سپس collector تازه enabled1 و تمام runtime/schema همچنان اجباری است. تطبیق baseline schema با candidate-preservation از قبل محفوظ است.

در rollback پیش از هر تغییر ENV یا restart، journal ثابت با نامزد و terminal ID ثبت‌شده تطبیق و history واقعی بررسی می‌شود: ID یکتای شناخته‌شده، anchor/time، READY و همه fresh READY، پیام کامل یا exact۵۰-prefix. ابهام قبل ENV متوقف می‌کند. پس از maintenance و drain، terminal و proof کامل runtime/intent دوباره بررسی می‌شوند؛ guardهای finalize با env0 تغییر نکردند.

worker آخرین اجرای متمرکز را با ۳۰ آزمون موفق (۲۳ provider و ۷ گیت metadata) دید؛ syntax اپراتور و گیت موفق بود. بازبین مستقل نیز نتیجهٔ جداگانهٔ خود را به root گزارش کرده است. root سپس اجرای finalize را آغاز و freeze فوری خواست؛ از آن لحظه هیچ فایل کد تغییر نکرد و فقط این گزارش نوشته شد. root باید پیش از live gate، source hash قرارداد برای live-authenticated-preflight و dependency جدید provider-binding را تازه کند؛ این refresh هنگام freeze هنوز انجام نشده بود و صریحاً به root اطلاع داده شد.

فایل‌های همین delta: provider-binding.mjs، release-operator.mjs، provider-truncation.offline.test.mjs، live-authenticated-preflight.mjs، live-authenticated-preflight.offline.test.mjs و این گزارش. **commit انجام نشده**؛ HEAD نامزد 2652c092 حفظ شد. app و artifact و journal immutable دست‌نخورده‌اند. این گزارش اثبات نهایی انتشار یا پذیرش زنده نیست.

</div>
