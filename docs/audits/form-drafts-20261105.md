# پیش‌نویس خودکار فرم‌ها — ۱۴ آبان ۱۴۰۵

کارت: bpa_erp-6ws. مبنا: 4e87e9be، worktree production-warehouse، شاخه codex/imp02-local. مجوز فقط تغییر و تست و commit محلی است؛ push، انتشار و تغییر دادهٔ زنده مجاز نیست.

## موجودی پیش از تغییر

اسکن native form در ۶۶ فایل، ۹۹ محل فرم را پیدا کرد. فهرست خام در output/form-drafts/form-files.txt است. این شمارش شامل جست‌وجو و ورود نیز هست؛ فرم‌های ثبت بیرون از تگ form و فرزندان پویا هم جدا بررسی شدند. ذخیرهٔ دستی ModuleForm با کلید bpa-module-draft-<userId> و نسخهٔ ۸ موجود بود. محافظ خروج/بازیابی خطای مالی معادل پیش‌نویس خودکار نیست. کارت بستهٔ 8py.11 ادعای پوشش تمام فرم‌ها نداشت؛ دوباره انجام یا باز نشد.

| حوزهٔ فاقد پیش‌نویس خودکار | فایل‌های فرم و زیر فرم |
|---|---|
| مالی و حقوق | FinanceView، FinanceAmounts، FinanceCounterparties، BankReconciliation، PayrollView، ManualAttendance، LeaveEntitlement، MonthlyClosingView |
| کاربران، پایه و تنظیمات | ProfileView، UserAdminView، DetailedAccessEditor، MasterDefinitionsView، BomView، ApiKeyPanel، Appearance، PushPreferences، SecondFactorSettings |
| خرید و انبار | PurchaseView، purchase-receipt، PurchaseCompletionEditor، PurchaseCleanroomCustody، WarehouseView، TransfersView، InventoryCountsView، CleanroomRequestsView، CleanroomRequestEditor، InjectionMaterialRequestsPanel، InjectionMaterialDeliveryDialog |
| بسته‌بندی و استریل | PackagingView، PackagingReceiptPanel، PhysicalPackagingPanel، ReadyProductPackaging، SterileDispatchView، SterileCasePanel، AssemblyOpeningStock، AssemblyPartReturn |
| تولید و آمار | ModuleForm، FormsViewContent، InjectionWeeklyView، ProductionPlan، ProductionOrdersView، InjectionBatchForm، InjectionSupplyDraft، ProductionSupplyPanel، ComponentProcessing، ClipModuleWashing، InjectionStatsEditor، IndependentProductionStatistics، ProductionEdits، ModuleRevisionFields و ورودی‌های تزریق |
| QC | QcInspectionsView، NonconformitiesView، QcWorkspace، QcTraceForm، QcSourceImport، QcIncomingPolicies |
| گزارش، گفت‌وگو و کاتالوگ | DailyWorkReports، DailyReportApproval، DailyReportDiscussion، chat-view، CatalogIdentityPanel، PersonnelSummary، PersonnelWorkRecords، TehranMonthlyCardex، ReportPerformance |

جست‌وجو/فیلترهای گزارش، Lot، Audit و حضورغیاب ثبت تجاری نیستند. فرم ورود/OTP و فایل کامل بکاپ و توکن‌های بازیابی/پاک‌سازی عمداً پیش‌نویس حساس نمی‌گیرند. تنظیم روش دومرحله‌ای فقط انتخاب روش را ذخیره می‌کند. هیچ مجوز، نسخهٔ خوش‌بینانه یا ماندهٔ سرور از پیش‌نویس معتبر تلقی نمی‌شود.

## قرارداد پیاده‌سازی

DraftForm و useDraftState مشترک؛ جداسازی حساب/فرم/شناسه رکورد، پیام بازیابی و دکمهٔ پاک‌کردن. فیلدهای native نام‌دار، stateهای کنترل‌شده و ردیف‌های پویا پوشش جدا دارند. localStorage با نسخهٔ schema و آینهٔ IndexedDB؛ فایل پیوست فقط در IndexedDB همان مرورگر. بازیابی فایل رویداد change یا بارگذاری خودکار ایجاد نمی‌کند؛ پردازش مجدد نیازمند کلیک کاربر است. فیلدهای رمز، PIN، OTP، token و secret از snapshot حذف می‌شوند. hidden/readOnly از منبع جاری می‌آیند.

markFormCommitted فقط پس از موفقیت قطعی همان درخواست اجرا می‌شود. markFormSaved قدیمی صرفاً محافظ خروج است و هیچ پیش‌نویسی را حذف نمی‌کند؛ تأیید دیالوگ، تغییر زمینه، reset یا خطا موفقیت ثبت محسوب نمی‌شوند. وضعیت موقت پس از commit تا reset موجود نگه داشته می‌شود و remount فرم از مقدار اولیه شروع می‌کند. پیش‌نویس قدیمی ModuleForm حفظ و با الگوی خودکار هماهنگ می‌شود.

## شواهد

پیش از تغییر: ۳۷ آزمون موجود فرم/خرید/انبار موفق. شکست‌های RED و اصلاحات هسته/دامنه در output/form-drafts و output/form-draft-* ثبت شده‌اند. نتیجهٔ نهایی، محدودیت‌ها و commit پس از پایان گیت‌ها در کارت درج می‌شود. هنوز هیچ ادعای انتشار یا پذیرش زنده وجود ندارد.

## نتیجهٔ بازبینی و گیت‌ها

بازبین مستقل همهٔ P1/P2های گزارش‌شده را پس از اصلاح دوباره بررسی و رفع‌شده اعلام کرد. موارد اصلاحی شامل ذخیرهٔ فقط delta واقعی مجوز (بدون برگشت مجوز لغوشده)، ورودی‌های IntegerInput/Time24Picker/JalaliDatePicker، لغو نسل بازیابی معوق پس از clear/commit، و حفظ پاسخ مدیر/گفت‌وگو در IndexedDB بودند. هیچ assertion ایمنی یا کنترل دسترسی برای عبور تست ضعیف نشد.

- هسته و اتصال دامنه‌ها: output/form-drafts/focused-final.log، ۵۸/۵۸ موفق.
- مرورگر مشترک: output/form-drafts/shared-controls-final2.log، ۲/۲؛ عدد/ساعت/تاریخ، ردیف پویا، خطا، refresh، جداسازی حساب/فرم، رمز/OTP، پیوست و quota.
- لغو بازیابی گزینه‌های دیررس: output/form-drafts/deferred-clear.log، ۱/۱.
- مالی/پروفایل/دسترسی/بانک: output/form-draft-finance-browser-review.log؛ چهار سناریو در اجرای اصلی و retry انتخابی موفق، خطای نخستِ انتظار رقم لاتین محفوظ است.
- عملیات: خطای۴۲۲ و refresh و success در۱۴۴۰/۳۹۰، دریافتA→B→A با ماندهٔ تازه، و شش وضعیت recovery/readonly موفق؛ screenshots در output/form-draft-operations.
- تولید/QC/گزارش: ۲۵ قرارداد و سه سناریوی مرورگر واقعی، شامل quota و hook-only با native خالی، موفق‌اند.
- بارگذارهای قدیمی با dependency واقعی هماهنگ شدند: ۲۴ تست مالی/API،۳ تست flow،۱۰ تست انتخاب زمینه/BOM و۴ تست idempotency خرید در بازاجرا موفق شدند. تست خریدِ استخراج‌شده قبلاً پیش از relay به‌علت dependency تعریف‌نشده می‌ماند؛ انتظارهایش اکنون bounded و رویداد واقعی موفقیت هم آزموده است.
- build نهایی موفق: output/form-drafts/build-final.log. فقط build محلی؛ هیچ staging/deploy/smoke زنده اجرا نشد.
- TypeScript: baseline۷؛ نهایی همان۷ خطا (چهار منبع قدیمی، دو worker قدیمیِ output، یک fixture قدیمی). خطاهای تازهٔ اولیه اصلاح شدند. output/form-drafts/typecheck-final.log و types-baseline.json. typecheck سبز ادعا نمی‌شود.

اجرای نخست کامل با هم‌زمانی پیش‌فرض به‌علت فشار منابع متوقف و اجرای bounded با concurrency۴ جایگزین شد. در اجرای bounded، فقط child قدیمیِ purchase-idempotency که روی Promise بی‌پایان مانده بود متوقف شد؛ نسخهٔ اصلاح‌شده جدا۴/۴ موفق است. اعداد خام نهایی و محدودیت خط‌مبنا در کارت Beads ثبت می‌شوند؛ مجموعهٔ کامل سبز یا تمامی شکست‌ها اثبات‌شدهٔ قدیمی ادعا نمی‌شود.

اجرای کامل bounded نهایی: **۳۳۲۵ آزمون / ۳۱۸۴ موفق / ۱۳۱ شکست / ۱۰ کنارگذاری**، ۱۳۸۵٫۵ ثانیه. raw: output/form-drafts/full-unit-bounded.log؛ جزئیات تفکیک‌شده: full-failures.json. این raw پیش از اصلاح بعضی loaderهاست و یک child تست خریدِ متوقف‌شده را نیز شامل می‌شود؛ بازاجراهای محدودِ اصلاح‌شده جایگزین ادعای عبور کامل نیستند. ۷ خطای TypeScript نهایی با ۷ خطای baseline تطبیق دارند؛ خروجی صریح همان نوع‌ها و مسیرها حفظ شده است. داده یا API تجاری و migration تغییر نکردند.

آخرین دو شکست تازهٔ rendered-html در بازاجرای۲/۲ موفق رفع شدند: جداسازی واقعی draft ردیف BOM میان نسخه‌ها و درخواست تأیید پیش از تغییر فرم خرید، با حفظ ردیف‌های ایجاد ناتمام آزموده می‌شوند. هیچ تغییر تجاری برای عبور تست‌ها انجام نشد. آخرین مرور محدود هسته/دسترسی/idempotency/chunk graph نیز۱۳/۱۳ موفق است (last-regression.log). کارت حاضر فقط تحویل محلی را پوشش می‌دهد؛ مجوز انتشار ایجاد نمی‌کند.

## بازبینی محلی ۱ آذر ۱۴۰۵

محافظ خروج با ویرایش فیلد ثبت یا اعلان صریح همان فرم فعال می‌شود. فوکوس، فیلتر جست‌وجو و رسیدن مقدار پیش‌فرض از سرور به‌تنهایی هشدار خروج ایجاد نمی‌کنند. تأیید «خروج بدون ذخیره» فقط پیش‌نویس فرم‌های تغییرکردهٔ همین نما را پاک می‌کند. بازیابی نتیجهٔ ویرایش تولید، شناسهٔ سند روی رسید را با فرم باز تطبیق می‌دهد. سابقهٔ اصلاحیهٔ هر سند هنگام بازکردن جزئیات با شناسه و نوع همان سند خوانده می‌شود و محدودیت مشاهدهٔ اصلاحیه‌های شخصی اعمال می‌شود.
در فرم پرسنل، نمایش یا پنهان‌کردن شبا هشدار خروج ایجاد نمی‌کند. تغییر شبا، از جمله پاک‌کردن عمدی مقدار قبلی، فقط همان فیلد را تغییرکرده علامت می‌زند. برگرداندن مقدار اصلی یا لغو ویرایش، تغییر سایر فیلدهای فرم را حفظ می‌کند. مقدار شبا وارد پیش‌نویس محلی نمی‌شود.

## پیش‌نویس گفت‌وگوی مستقیم، ۲ آذر ۱۴۰۵

پس از تأیید ارسال پیام یا پیوست، فرم همان گفت‌وگو از محافظ خروج خارج می‌شود. اگر ارسال ناموفق باشد، متن برای تلاش دوباره می‌ماند. اگر کاربر در زمان ارسال متن تازه‌ای بنویسد یا وارد گفت‌وگوی دیگری شود، پاسخ درخواست قبلی پیش‌نویس جدید یا فرم دیگری را پاک نمی‌کند. آزمون مرورگری محلی خروج به پروفایل را در عرض‌های ۳۹۰ و ۱۴۴۰ پیکسل پوشش می‌دهد.
