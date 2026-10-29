# انتشار و پذیرش فنی ۰٫۲۲٫۱۰۰ — ۲۹ اکتبر ۲۰۲۶

نسخهٔ ۰٫۲۲٫۱۰۰، کامیت aba98e0677972db60bec7f5180c4c814bfd2d97e از شاخهٔ codex/production-warehouse-20261027. سه بخش سرعت5ff585c8، انبار/تولیدd5332a2e و خرید8e0aa79 به‌همراه اصلاح انتخاب ماژول14b5eed5 در ancestry هستند. مالک همین نوبت push، deploy و برگشت۹۹درصورت شکست را صریح تأیید کرد. Gitپیش ازpush پاک و remote واقعیgithub بود؛ push شاخه تاd68da98f موفق شد. artifactدقیقABA با digest e05f5e3a4acfde1be3e86e307e6d83b69d01baf3337e2fae6e6f7dcaf65a5b8e منتشر شد؛ commitمستندات بعدی، کامیت کد زنده نیست.

## بکاپ و انتشار

بکاپ تازهٔ زنده با۱۶۸جدول،۳۶٬۳۷۷ردیف و۲۴object، دریافت chunkی با هش کامل و بازیابی مستقل محلی موفق شد؛ integrity=ok/FK0. SHA256: 83fc89856cf26416d7df6a5ca5c603002fa113c9aaa4face89fa345ad29faa5d. مسیر محلی: C:\Users\milad\.codex\worktrees\production-warehouse\BPA ERP\output\release-022100\publication-1793276678917\independent-1793276774341\production-full.bpaenc. کلید دیسک جدا: full/production/predeploy-2026-10-29T12-25-01.296Z.bpaenc. ناشر پس از maintenance یک بکاپ مستقل دیگر در full/production/predeploy-2026-10-29T12-37-23.526Z.bpaenc گرفت و بازیابی آن را نیز تأیید کرد.

سهمیه پیش ازانتشار۰از۲۰ و پس از آن۳رکورد از۲۰، شامل یکDEPLOY و دوENV_UPDATE، مشاهده شد؛ رزرو/تضمین admission نیست. DEPLOY 6ae33e3882b4aff89e1a1155 / v290 READY و ENV_UPDATE فعال‌سازی v291/6ae33e80bfcdebeb126dc233 READY است. فرایند ناشر 273ثانیه طول کشید؛ زمان دقیق قطعی HTTP پیوسته اندازه‌گیری نشد.

## شواهد آزمون

گیت محلی نسخه۱۰۰:۲۰۷۹کل،۲۰۷۳موفق،صفرشکست،۶کنارگذاری تاریخی، TypeScript/build موفق. مرورگر محلی۱۰۷فایل/۱۸۰سناریوی تأییدشده؛ traversalاول یک خطای harnessحضورغیاب داشت که درABA اصلاح و دوبار باcacheتازه موفق شد؛ شکست اولیه حفظ شده است. GitHub ERP checks برایheadd68da98f، run40873926896، success: https://github.com/ghaffaripaypal-bot/BPA-ERP-Private/actions/runs/40873926896.

روی Linux/Node24.21.0،۹۴فایل runtime با artifactمنجمد۱۰۰ و۱۲دارایی عمومی با فایل محلی برابرند؛ receipt۳۶هش/intent ebd798e21ebac30c32d7a3724af23ee5e0f4e761f54e82aab49bba9e758c4c14/commitABA/backupRestored معتبر است. integrity=ok/FK0 در دو بررسی پس‌ازانتشار.

مرورگر زنده با نشست موجود مدیر:۲۸GETاصلی همگی۲۰۰؛۹صفحهٔ dashboard/warehouse/payroll/purchase/module/daily-reports/finance/admin/backup در۱۴۴۰و۳۹۰، صفر خطایJS/API و بدون overflow. فرم ورود عمومی نسخه۱۰۰، خروج بیشازموجودی باپیام وsubmitغیرفعال، انتخاب کالای واقعیEP020 درخرید بانامreadonly، و انتخاب ولوچهارتکه پسازrerender پایدار، همگی موفق؛ هیچ ثبت/POSTتجاری ارسال نشد. زمان مشاهده‌شدهٔ بازشدن warehouse=2628ms و payroll=1757ms است؛ این اندازه‌گیری بهبودکنترل‌شده یا cold-login نیست. gzip وJSONقابل‌خواندن برایهر دو API واقعاً تأیید شد.

## حدود و مشکلات ثبت‌شده

نشست فعال عزیزی موجود نبود؛ ورود مستقل با این حساب و ورود تازه با رمز ادعا نمی‌شود. فرم ماژول با نشست مدیر آزمایش شد. آزمون‌های محلیِ داراینوشتن به سایت زنده هدایت نشدند؛ شواهد محلی وپذیرش فقط‌خواندنی زنده جدا هستند.

پروب کمکیِ شمارش release ابتدا ENV_UPDATE را باDEPLOY یکسان شمرد؛ با نوع صریحAPI اصلاح و markerبهتلاش/commit/digest/ID/time/state مقید شد. نبودنorigin از پیکربندی remoteبود؛ مقصدgithub بدونforceاستفادهشد. این موارد خطایابزار بودند؛ پذیرش واقعی برنامه شکستی نداشت. helperبرگشت قبل ازاستفاده بازبینی شد وguardهایعدمdispatchنامعلوم،maintenanceJSON/directenabled0 وکل۹۴هش را حفظ می‌کند؛ اجرا نشد.

برگشت به artifactمنجمد۹۹/f80/91b12c226f026071728caf3890827482f53b8da7ee8fa72f8b61aad0863b357c آماده و محفوظ است، ولی چون انتشاروپذیرش موفق‌اند، هیچ rollback یا restoreدیتابیس سالم اجرا نشد. کارت انتشار با همین محدودهٔ پذیرش فنی بسته می‌شود؛ این گزارش تکمیل تمامکارهایBOM/QC/دادهٔ واقعی کارخانه را اعلام نمی‌کند.

شواهد کامل: C:\Users\milad\.codex\worktrees\production-warehouse\BPA ERP\output\release-022100\publication-1793276678917\result.json؛ گزارش وزیر/RTL در output/release-022100/publication-report.html.
