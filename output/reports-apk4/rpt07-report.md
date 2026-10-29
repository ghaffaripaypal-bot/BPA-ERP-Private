# گزارش RPT-07 — فقط محلی، انتشار نشده

<div dir="rtl" style="font-family:Vazir,sans-serif;text-align:right">

نسخه **۰٫۲۳٫۱**، شاخه `codex/reports-apk4`؛ کارت `bpa_erp-apk.4.7` همچنان **OPEN** است. مرجع: `requirements.json` همان RPT-07 و `bd show`. نمایش مستقل با فونت وزیر و راست‌چین در [rpt07-report.html](rpt07-report.html) موجود است.

## نتیجه هر معیار

| معیار | وضعیت | شواهد و حدود |
|---|---|---|
| RPT-07-AC-01 | محلی تأیید؛ سرعت سردِ توسعه و زنده باز | نمای تعاملی فقط یک درخواست ۵۰ردیفی دارد؛ دکمه بعد cursor بعدی را می‌گیرد. در مرورگر واقعی SQLite ساختگی، زمان درخواست API تا نمایش ۵۰ ردیف: دسکتاپ 133 و موبایل 184 میلی‌ثانیه. زمان کل navigation در Vite محلی به‌ترتیب 3885 و 1868 میلی‌ثانیه است؛ بارگذاری سردِ کد توسعه در دسکتاپ کمتر از۲ثانیه نیست. هیچ ادعای cold-production/network پذیرش نمی‌شود. |
| RPT-07-AC-02 | محلی تأیید | ترتیب server همیشه created_at DESC,id DESC؛ cursor از createdAt خام SQLite ساخته می‌شود و فقط DTO زمانی به ISO UTC تبدیل می‌شود. عبور کامل ۶۰۱ رویداد هم‌زمان در۱۳صفحه۵۰تایی، بدون گم‌شدن/تکرار و مرتب‌سازی دقیق ID تأیید شد. migration0116 با۳index افزایشی در Drizzle/بستهhost/runtime/schema ثبت شد؛ EXPLAIN بدون TEMP B-TREE برای تاریخ، بخش و کاربر؛ اجرای دوباره SQL بدون تغییر ردیف‌ها. |
| RPT-07-AC-03 | محلی تأیید | CollectionTable فقط برای ممیزی با numberRows و rowOffset فعال می‌شود. شماره بعد از sort دوباره از offset+index+1 تولید می‌شود؛ صفحه دوم۵۱تا۱۰۰ در هر دو عرض، پس از scrollIntoView واقعی و innerText تأیید شد. محدودیت sort به همین صفحه در متن UI صریح است؛ سرور/اکسل/چاپ ترتیب اصلی را حفظ می‌کنند. content-visibility:auto قدیمی فقط در ممیزی۵۰ردیفی غیرفعال شد تا ردیف خارج viewport پس از scroll متن واقعی داشته باشد. |
| RPT-07-AC-04 | محلی تأیید | شناسه رویداد، مستقل از شناسه سند، ستون مجزا و در موبایل نیز قابل‌مشاهده است. Excel/چاپ هر۶۰۱شناسه یکتا، از0600تا0000 را نگه می‌دارند. |
| RPT-07-AC-05 | محلی تأیید | برچسب‌های موجود حفظ شدند و نگاشت اختصاصی ممیزی برای create_personnel/update_personnel/reveal_personnel_iban/update_personnel_bank_import/go_live_reset افزوده شد. کد خام بخش/عملیات فقط در details باقی است؛ tooltip کدخام حذف شد. formatter زمانی مشترک با ساعت تهران و provenance نمایشی displayClock استفاده می‌شود. |
| RPT-07-AC-06 | محلی تأیید | کد ناشناخته برچسب «عنوان نامشخص» می‌گیرد و console.warn با نشان audit-label-missing فقط یک‌بار برای هر کد ثبت می‌شود. کد ساختگی unknown_rpt07 در ستون عملیات وارد نمی‌شود؛ هشدار و عدم تکرار آن با آزمون واحد تأیید شد. |
| RPT-07-AC-07 | محلی تأیید | from/to از کنترل شمسی موجود و area/user/q از کنترل‌های ممیزی در URL هستند؛ اعمال، reload و Back با API واقعی روی SQLite تأیید شد. user مساوی نامِ ثبت‌شده ممیز است؛ search بر شرح/شناسه رویداد/شناسه سند/نام کاربر با LIKE پارامتری و escape صریح درصد/زیرخط اجرا می‌شود. گزینه‌ها از داده مجاز ساخته می‌شوند و به صفحه فعلی محدود نیستند. |
| RPT-07-AC-08 | محلی تأیید | اکسل و چاپ دکمه صریح async دارند و همه صفحات همان فیلتر را از API دریافت می‌کنند. فایل باینری XLSX با۶۰۱ردیف/۶۰۱شناسه وRTL بازخوانی شد. چاپ هر۶۰۱ردیف و۸ستون را visible نگه داشت و PDF در۱۴۴۰/۳۹۰ ساخته شد. اکسل/چاپ sort محلی صفحه را اعمال نمی‌کنند و این موضوع در UI/دامنه خروجی نوشته شده است. خروجی بزرگ هنوز در حافظه مرورگر جمع می‌شود؛ job/streaming پیشنهاد آینده است، اجرا نشده. |

## شواهد آزمون

- TDD واقعی: `rpt07-red.log` سه شکست اولیه برای loader۵۰ردیفی، user/search و fallback؛ `rpt07-browser-red.log` شکست UI پیش از وجود paging؛ `rpt07-index-red.log` نبود migration؛ `rpt07-personnel-label-red.log` نبود برچسب create_personnel. بعد از پیاده‌سازی، `rpt07-focused.log`: **۳۰ موفق/صفر شکست/صفر کنارگذاری** در۶فایل، شامل API واقعی SQLite، authorization، تمام۶۰۱رویداد قدیمی، indexها و bootstrap host.
- `rpt07-typecheck.log`: خروج صفر TypeScript. `git diff --check` پاک.
- `rpt07-acceptance/summary.json`: **۱۰ آزمون مرورگر موفق/صفر شکست/صفر کنارگذاری**؛۸آزمون قبلی تمام گزارش‌ها و۲آزمون ممیزی با GET واقعی route و SQLite ساختگی روی localhost اختصاصی. runner مشترک4185/63337 استفاده شد؛ fixture ممیزی سرور اختصاصی همان route را دارد، mock اشتباه endpoint ندارد.
- عکس‌های `rpt07-1440.png` و `rpt07-390.png`؛ PDFهای `rpt07-full-1440.pdf` و `rpt07-full-390.pdf`. فونت Vazir واقعاً loaded و نبود overflow افقی در هر دو عرض تأیید شد.
- شکست اندازه‌گیری اولیه3133ms پنهان نشده: `rpt07-timing-diagnostic.md` توضیح می‌دهد timer به‌اشتباه از HTML شروع می‌شد، نه API. assertion زیر۲ثانیه ضعیف نشد؛ مرز ابزار اصلاح و زمان کامل navigation هم جدا ثبت شد. زمان سرد Vite/شبکه واقعی/تولید با این اعداد یکی نیست.

## مجوز و عدم تغییر داده

همه داده‌ها ساختگی‌اند. adapter فقط SELECT را می‌پذیرد؛ شمار/محتوای ردیف‌ها ثابت و درخواست بدون نشست401 و بدون مجوز403 است. canReadMonthlyPlan با همان سه entity محرمانه production_plan/production_plan_batch/monthly_closing در تمام فیلترها، options و traversal خروجی اعمال شد. هیچ SELECT به before_data/after_data زده نمی‌شود؛ حتی owner نیز snapshot خصوصی را در این پاسخ نمی‌گیرد. زمان cursor خام می‌ماند و JSONهای تاریخی بازنویسی نمی‌شوند.

هیچ داده واقعی، API زنده، SMS، هزینه، push، deploy یا تغییر نسخه انجام نشد. افزودن indexها فقط روی fixture اجرا شد؛ فایل‌های migration قدیمی دست‌نخورده‌اند. نصب محلی وابستگی host ابتدا به نبود VS C++ build tools خورد؛ هماهنگ‌کننده همان dependency tree با lock یکسان و probe SQLite/sharp را فراهم کرد (`host-local-dependencies-lock.json` و `host-local-dependency.json`) و bootstrap سپس موفق شد؛ package-lock/نسخه عوض نشد.

## موارد باز و نگرانی‌ها

- بررسی مستقل، full suite/build هماهنگ‌کننده، بکاپ تازه و restore مستقل، مجوز انتشار و پذیرش دقیق زنده هنوز این کارت را باز نگه می‌دارند.
- سرعت کامل cold Vite دسکتاپ کمتر از۲ثانیه نیست؛ سنجه درخواست ممیزی تا render۵۰ردیف زیر۲ثانیه و زمان warm navigation موبایل نیز زیر۲ثانیه است. سنجه روی شبکه واقعی و build تولید اندازه‌گیری نشده.
- sort صرفاً داخل صفحه است و در UI روشن است؛ صادرات و چاپ همه فیلترها را با ترتیب سرور می‌گیرند. این تفاوت آگاهانه برای حفظ keyset ثابت مستند است.
- job/streaming اکسل بزرگ پیاده نشده؛ حافظه مرورگر محدودیت عملی دارد. فیلتر کاربر بر نام ثبت‌شده رویداد است؛ دو همنام یک دامنه می‌شوند.
- پیگیری مستقل ناشر **bpa_erp-lov**: whitelist مالک‌محور انتشار۰٫۲۳٫۱ فقط markerهای114/115 را استثنا می‌کند. publisher مستقیم روی pre116 بدون startup می‌تواند RELEASE_0231_ROWS_CHANGED بدهد؛ این تحلیل کد است، release gate واقعی اجرا نشده و PASS معرفی نمی‌شود. marker116/117 و نسخه آینده باید جدا بررسی شوند؛ whitelist قدیمی تضعیف نشده و نسخه فعلی عوض نشده است.

</div>
