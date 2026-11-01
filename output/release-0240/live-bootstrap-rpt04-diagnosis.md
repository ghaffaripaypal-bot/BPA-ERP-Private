<div dir="rtl" style="font-family:Vazir,sans-serif;text-align:right">

# تشخیص فقط‌خواندنی توقف RPT04 در bootstrap — پیش از هر اصلاح

**علت قطعی از شواهد فعلی احراز نمی‌شود.** وجود body واقعی consumption-variance با HTTP200 همراه screenshot آماده‌سازی، به‌تنهایی شکست گزارش یا علت ancillary block را ثابت نمی‌کند. این بررسی فقط source محلی است؛ تصویر خصوصی، نشست، شبکه یا DB واقعی خوانده نشد و کد تغییر نکرد.

در app/page.tsx:26868، sessionResolved ابتدا false است. تنها bootstrap مؤثر در 27199–27232 به loadInitialSession متکی است و در finally مقدار را true می‌کند؛ وابستگی آن فقط sessionAttempt است. شاخه آماده‌سازی 27872–27877 دقیقاً وقتی sessionResolved=false نمایش داده می‌شود. loadInitialSession در app/lib/session-startup.mjs:4–18 فقط /api/auth/me را با deadline۲۰ثانیه‌ای می‌خواند؛ ancillary appearance/push/files/material-needs در await این مسیر نیستند. sessionError نیز صفحه خطای صریح مستقل دارد. بنابراین قطع این چهار GET، از source به‌تنهایی توضیح مستقیم باقی‌ماندن sessionResolved=false نیست.

AppearanceProvider در app/components/Appearance.tsx:7–32 فرزندان را مستقل از loading/error بازمی‌گرداند؛ شکست GET صرفاً error محلی است. PushProvider در app/components/PushPreferences.tsx:26–46 نیز catch/finally محلی دارد و sessionResolved را تغییر نمی‌دهد. files تصویر profile/background است و بازگشت bootstrap به موفقیت تصویر وابسته نیست. material-needs در app/page.tsx:19418 برای projection PPC است، نه شرط bootstrap یا ConsumptionVarianceView.

ConsumptionVarianceView در app/page.tsx:21380–21500 تنها fetch گزارش را در useEffect انجام می‌دهد؛ section.consumption-variance-page بدون شرط data/loading رندر می‌شود. پاسخ default دارای selectedId در 21415 با replaceAppLocation پارامتر wo را به URL اضافه می‌کند. app/lib/app-history.mjs:58–59 در نهایت history.replaceState را فراخوانی می‌کند. در source محلی vinext/dist/shims/navigation.js:1405–1410، history.replaceState به commitClientNavigationState می‌رود؛ همان فایل:979–1004 در تغییر URL، hydration context را پاک و listenerها را مطلع می‌کند. این زنجیره یک نقطهٔ قابل بررسی برای تغییر نسل/رندر است، **اما remount یا علت توقف زنده را اثبات نمی‌کند**؛ نباید با workaround برنامه یا ساخت داده پوشانده شود.

اپراتور در variance فقط navigate(...,'.consumption-variance-page') می‌خواهد؛ measure در live-acceptance.mjs منتظر visible همان selector می‌ماند و آخرین body را به page نسبت می‌دهد، نه loader/document identity. body قدیمی/نسل دیگر و bootstrap document تازه را با داده فعلی نمی‌توان قطعی جدا کرد. ثبت امن pageerror، خطاهای JS/bootstrap، main-frame navigation و loader/timeOrigin و auth/me همان نسل در تلاش بعدی، این ابهام را حل می‌کند؛ raw message/داده شخصی نباید log شود. هیچ retry خودکاری که شکست را پنهان کند پیشنهاد نمی‌شود.

بررسی مستقل چهار GET در live-bootstrap-get-review.md اجازه source شاخه‌های محدود را تأیید کرده است؛ افزودن allowlist دقیق آن‌ها به‌عنوان رفع محدودیت ابزار قابل انجام است، نه ادعای اصلاح علت bootstrap. برای هر منبع همان داده واقعی خوانده شود؛ placeholder صفر/ترجیح/فایل ساختگی لازم نیست.

طرح حداقلی ادامه: attempt2 باید directory تازه و انحصاری داشته باشد و live-private قبلی حتی result.json را لمس نکند؛ تمام artifact pathها مطلق بمانند. selectedProgram صریح: ۱۴۴۰ فقط RPT04–08؛ ۳۹۰ scope/RPT02–03 و RPT04–08؛ سپس wire. clocks و scope۱۴۴۰ قبلی تکرار نمی‌شوند. برنامهٔ ناقص هرگز completedReadOnlyProgram کامل اعلام نمی‌کند و ledger تمام ACها باز می‌ماند؛ root شواهد دو تلاش را جداگانه ادغام می‌کند. این طرح هنوز پیاده‌سازی نشده است.

</div>
