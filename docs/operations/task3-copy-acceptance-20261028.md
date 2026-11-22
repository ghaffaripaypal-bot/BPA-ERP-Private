# کار ۳ — پذیرش بستهٔ منتشرشده روی کپی — ۶ آبان ۱۴۰۵

هر ۲۸ شرط پایان پیش از آزمون در `task3-acceptance-criteria-20261028.md` ثبت شد. ۵۴ فایل آزمونِ یکتا با ۳۳۶ آزمون، به‌علاوه یک سناریوی تکمیلی گردش و سه سناریوی بررسی/گفتگوی گزارش: **۳۴۰ موفق، صفر شکست و صفر کنارگذاری در شواهد نهایی**. آزمون مشترکِ تازه، فقط برای معیارهای پوشش‌داده‌شدهٔ چند کارت استفاده شد؛ تست بی‌دلیل تکرار نشد.

۱۷ کارت بسته شدند؛ ۱۱ کارت باقی‌ماندهٔ دقیق دارند. این پذیرش، تأیید انتشار جدید نیست. اطلاعات زنده، کاربر، نشست، رمز، موجودی یا مالی تغییر نکردند. عملیات آزمون فقط در حافظه/SQLite کپی یا رهگیری محلی رابط بود؛ ارسال بیرونی پیامک/Push انجام نشد.

## حفظ نسخهٔ منتشرشده

بدنهٔ ModuleForm، FormsView، WarehouseView و PayrollView با کامیت پذیرفته‌شدهٔ `4b8469ff` دقیقاً برابر است. `output/four-tasks-20261028/task3/source-preservation.json` هش و برابری را ثبت کرده است. هیچ فایل اجرایی برنامه برای این پذیرش بازنویسی نشد.

سه ابزار آزمون روزانه/گفتگو قبلاً به پورت دستیِ سرور وابسته بودند؛ شکست اتصال بازتولید و خودمیزبانیِ فقط localhost افزوده شد. ابزار ماژول قدیمی نیز import نسبیِ session-management از data URL را نمی‌شناخت؛ همان import در fixture به نشانی مطلق تبدیل شد. این‌ها خطای ابزار آزمون‌اند، نه مدرکِ خرابی سایت زنده.

## پذیرفته و قابل بستن

- `bpa_erp-apk.1.8.2` — برچسب ریال و رد واحد متعارض در ورود اکسل حقوق. مدرک: tests/payroll-money-unit.browser.test.mjs، tests/payroll-money-unit.test.mjs، tests/finance-money-input.test.mjs
- `bpa_erp-apk.1.8.4` — قالب کامل ورود حقوق و حفظ همه ورودی‌های مالی در رفت‌وبرگشت. مدرک: tests/payroll-input-template.browser.test.mjs، tests/payroll-input-template.test.mjs، tests/payroll-input-api.test.mjs
- `bpa_erp-apk.1.8.4.2` — نگاشت چهار ستون مبلغ صریح فایل خارجی حقوق به ورودی موجود API. مدرک: tests/payroll-explicit-mapping97.browser.test.mjs، tests/payroll-explicit-mapping97.test.mjs، tests/payroll-input-api.test.mjs
- `bpa_erp-apk.13.1` — QC فعلاً فقط اطلاعاتی؛ هیچ تأیید یا توقفی مانع عملیات نشود. مدرک: tests/physical-packaging.browser.test.mjs، tests/qc-informational-policy.test.mjs، tests/qc-informational-migration.test.mjs، tests/physical-packaging-api.test.mjs
- `bpa_erp-apk.13.2` — تثبیت ماژول‌های تروکار و استپلر و فعالیت جانبی. مدرک: tests/production-package-modules.browser.test.mjs، tests/production-package-modules.test.mjs
- `bpa_erp-apk.13.7` — بررسی تفاوت فرم ثبت تولید عزیزی و یزدان، بدون حذف امکانات قبلی. مدرک: tests/production-mode-parity.browser.test.mjs، tests/production-mode-parity-api.test.mjs، tests/production-record-mode.test.mjs
- `bpa_erp-apk.3.5.4` — رسید خرید با مقصد کلین‌روم: تحویل قوام‌زاده و دریافت واحدی. مدرک: tests/purchase-cleanroom-custody.browser.test.mjs، tests/purchase-cleanroom-custody-api.test.mjs
- `bpa_erp-apk.3.5.5` — یادآور روزکاری خرید و تحویل با ثبت پایدار ارسال و بازیابی بدون ارسال تکراری. مدرک: tests/manager-daily-log.browser.test.mjs، tests/purchase-stage-reminders.test.mjs، tests/purchase-review-reminders.test.mjs، tests/purchase-stage-backup.test.mjs
- `bpa_erp-apk.6.9.2` — دفتر گردش انبار: فیلتر مشترک نوع، انبار، کالا و بازه با شمارش و نشانی یکسان. مدرک: tests/warehouse-ledger-filters98.browser.test.mjs، tests/warehouse-ledger-filters98.test.mjs
- `bpa_erp-apk.1.8.2.1` — جلوگیری از صفرشدن ورودی حقوق در ورود گزارش اکسل ناقص. مدرک: tests/payroll-money-unit.browser.test.mjs، tests/payroll-money-unit.test.mjs، tests/payroll-input-api.test.mjs
- `bpa_erp-apk.13.4` — حذف امتیازدهی گزارش کار و حفظ گزارش و گفتگو. مدرک: tests/daily-work-reports.browser.test.mjs، tests/daily-work-reports.test.mjs، tests/daily-report-policy.test.mjs؛ task3-report-extra-green.log; actual scoreless review/reply/legacy0/overlap
- `bpa_erp-apk.13.4.1` — صفحه‌بندی گزارش روزانه: جلوگیری از کارت تکراری در پاسخ‌های هم‌پوشان. مدرک: tests/daily-report-mobile-unread.browser.test.mjs، tests/daily-work-reports.test.mjs؛ task3-report-extra-green.log; actual scoreless review/reply/legacy0/overlap
- `bpa_erp-apk.13.5` — لاگ روزانه مدیر و ثبت شکست پیامک بدون اعلان مزاحم. مدرک: tests/manager-daily-log.browser.test.mjs، tests/manager-daily-log.test.mjs
- `bpa_erp-apk.14.3` — حذف تب تکراری درخواست مواد تزریق از موجودی انبار. مدرک: tests/warehouse-ledger-filters98.browser.test.mjs، tests/warehouse-catalog-scope.test.mjs؛ task3-ledger-extra.log; print138/paging/keyboard1440+390
- `bpa_erp-apk.6.9.3` — دفتر گردش: انتخاب اندازه و شماره صفحه، اول و آخر. مدرک: tests/warehouse-ledger-filters98.browser.test.mjs، tests/warehouse-ledger-filters98.test.mjs؛ task3-ledger-extra.log; print138/paging/keyboard1440+390
- `bpa_erp-apk.6.9.4` — دفتر گردش: اکسل و چاپ همه نتایج فیلترشده، نه فقط صفحه جاری. مدرک: tests/warehouse-ledger-filters98.browser.test.mjs، tests/warehouse-ledger-export.test.mjs؛ task3-ledger-extra.log; print138/paging/keyboard1440+390
- `bpa_erp-apk.6.9.7` — مرتب‌سازی یکسان تاریخ‌های شمسی و میلادی در گردش انبار. مدرک: tests/warehouse-ledger-filters98.browser.test.mjs، tests/warehouse-ledger-export.test.mjs، tests/table-date-sort.test.mjs

## باز با باقی‌ماندهٔ دقیق

- `bpa_erp-apk.1.9.3` — تازه‌سازی و پاسخ دیررس پذیرفته شد؛ زیرکار `1.9.3.1` برای حفظ دوره هنگام رد فایل دارای هر دو ستون ساعت/دقیقه باز است.

- `bpa_erp-apk.3.4` — PUR-04-AC03: پیش‌پرکردن مقدارِ صحیحِ گردبه‌بالا برای واحد شمارشی هنوز با سیاست PUR-02/PUR-06 یکجا پذیرفته نشده است؛ انتخاب، شناسه، پوشش خرید بخشی و تکرار تأیید شدند.
- `bpa_erp-apk.5.12.4` — تصمیم جدید مالک: اجبار تغییر رمز و حداقل۱۲ حذف شود؛ رفتار فعلی روی کپی مشاهده شد، پذیرش این رفتار لغو و حذف در کار۴ انجام می‌شود.
- `bpa_erp-apk.1.3` — FIN-03: جست‌وجو، شناسه، هم‌نامی، خروجی، ادغام API و تاریخچه تأیید شدند؛ ایجاد/ویرایش/ادغام از خود رابط تا API واقعی کپی هنوز یک سناریوی متصل کامل ندارد؛ والد از روی آزمون قطعه‌ای بسته نمی‌شود.
- `bpa_erp-apk.1.5` — FIN-05-AC10: دسته‌بندی دقیق و پیشنهاد، تأیید/ابطال و گروه دستی پذیرفته شدند؛ رفتار خودکارِ مورد انتظار برای تطبیق دقیقِ بدون ابهام باید مستقل با مسیر ورود فایلِ قبلی تطبیق شود؛ UI جدید تأیید صریح دارد.
- `bpa_erp-apk.13.6` — انتشار۹۷/۹۸ و فرم‌های جداگانهٔ دو نقش شواهد دارند؛ پذیرش یکپارچهٔ پوسته/ناوبری در نقش‌ها با همهٔ زیرمعیارهای باقی کامل نشده است. این کارت مجوز انتشار تغییرهای محلی نیست.
- `bpa_erp-apk.14.4` — فیلتر، نشانی، شمارش و خروجی پذیرفته شدند؛ کلیک کالای موجودی تا کاردکس واقعی همان شناسه و حفظ زمینهٔ قبلی هنوز در این سناریوها یکپارچه آزموده نشده است.
- `bpa_erp-apk.14.5` — پروتکل شمارش دانش→کارتن قوام و کنترل تکرار تأیید شد؛ زنجیرهٔ کاملِ هر سه محصول با BOM عملیاتی معتبر هنوز وابسته به تعیین مرجع تعداد است؛ BOM وزنی تهران جای آن گذاشته نمی‌شود.
- `bpa_erp-apk.2.14` — SET-14-AC05: نشست خود، ابطال، نقش، تاریخ تهران و API مدیریت کاربر دیگر تأیید شدند؛ مسیر تعاملی مدیر از فهرست کاربران تا نشست حساب دیگر هنوز به‌طور یکپارچه پذیرفته نشده است.
- `bpa_erp-apk.13.3` — حذف عبارت همگامی در سربرگ/گزارش و ساعت صحیح در۱۲ترکیب تأیید شدند؛ برندِ صفحهٔ ورود و منوی اصلی از روی کد تأیید است، ولی پذیرش تعاملی کامل پوستهٔ اصلی در این تستِ ویجت ساعت نیست.
- `bpa_erp-apk.6.9.5` — بازکردن جزئیات با صفحه‌کلید و Escape پذیرفته شد؛ پیوند قابل‌ردیابی به سند عملیاتی مبدأ در صورت وجود شناسه معتبر هنوز در پنل جزئیات نیست/پذیرش ندارد؛ شماره سند به‌تنهایی پیوند نیست.

## مدارک قابل بازرسی

- `output/four-tasks-20261028/task3/acceptance.json` شامل نتیجه و شرط پایان تک‌تک ۲۸ کارت.
- `task3/test-results.json` شامل خروجی تازه و مسیر لاگ ۵۴ فایل یکتا؛ ۲۸ کارت و شواهدشان در `case-results.json`.
- `task3/ledger-extra/proof.json`: چاپ هر۱۳۸ردیف، صفحه‌بندی و صفحه‌کلید، بدون POST؛ دو عرض۱۴۴۰/۳۹۰.
- `task3-report-extra-green.log`: تأیید بی‌امتیاز همراه پاسخ، حفظ امتیاز صفر قدیمی، حفظ پیش‌نویس و عدم تکرار صفحه‌ها.
- API واقعی و SQLite کپی جدا از mock رابط آزموده شده‌اند. آزمون مرورگرِ محلی به‌تنهایی ادعای پذیرش نقش/مجوز سرور نمی‌سازد.

والدهای هفت سند و فلوچارت با بسته‌شدن زیرکارها خودکار بسته نمی‌شوند. کارت اجبار رمز در این مرحله به‌دلیل تغییر تصمیم مالک باز است، نه به‌دلیل شکست رفتار فعلی.

## اصلاح نتیجه پس از کنترل سلسله‌مراتب

Beads از بستن والدهای دارای زیرکار باز جلوگیری کرد. پس از بستن زیرکارهای واقعاً پذیرفته‌شده، والدهای واحد پول/قالب حقوق/حذف امتیازدهی نیز بدون اجبار بسته شدند. والد `bpa_erp-apk.1.9.3` به‌خاطر زیرکار باز `1.9.3.1` باز ماند؛ آزمون تازه‌سازی آن موفق است ولی شاخهٔ حفظ دوره هنگام رد فایل دارای دو ستون ساعت/دقیقه هنوز کامل نیست. نتیجهٔ قطعی: **۱۷ بسته، ۱۱ باز**؛ نه ۱۸/۱۰.

یادآور خرید، تأیید ثبت‌شده با حساب مجاز را حتی پس از تغییر نقش یا غیرفعال‌شدن تأییدکننده حفظ می‌کند. برای سوابق پیشین، رسید عملیات همان تأیید در کنار تاریخچه بررسی می‌شود. مجوز و وضعیت فعلی گیرندهٔ یادآور همچنان هنگام ارسال بررسی می‌شود.

در بازیابی، دفتر یادآور خرید تلاش‌های مصرف‌شده را حتی پس از تغییر نقش تأییدکننده حفظ می‌کند. برای تأییدِ غیرمالک، شخص، درخواست و زمان باید به تصمیم ثبت‌شده پیوند داشته باشند. نشانهٔ تأیید یا رسید همان عملیات، مدرک تاریخی است. در تاریخچهٔ قدیمی فاقد این دو مدرک، فقط مجوز معتبر از جداول حفاظت‌شدهٔ سامانه قابل استفاده است. بازیابی مجدد همان نسخه، تلاش یا پیامک تازه ایجاد نمی‌کند.
