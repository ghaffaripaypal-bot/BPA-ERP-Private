<div dir="rtl" style="font-family:Vazir,sans-serif;text-align:right">

# ادامهٔ محدود پذیرش در پوشهٔ مستقل — attempt2

سه آزمون اولیه RED شدند؛ سپس ۴۲ آزمون آفلاین محدوده اپراتور/گیت/انتخاب برنامه موفق شدند. syntax، dry-run با فلگ‌های ادامه و diff-check پاک‌اند. هیچ `--run`، شبکه، API، نشست خصوصی یا DB واقعی توسط worker استفاده نشد.

`--attempt=2` پوشهٔ مطلق live-private-attempt2 را انتخاب می‌کند؛ مسیر پیش‌فرض همچنان live-private است. عدد باید صحیح مثبت و safe integer باشد؛ traversal، اعشار، عدد ناامن و فلگ تکراری رد می‌شوند. پوشهٔ اجرای واقعی فقط به‌صورت انحصاری ساخته می‌شود؛ وجود قبلی باعث توقف پیش از credential است و هیچ result یا artifact قدیمی overwrite نمی‌شود. مسیرهای screenshot/PDF/Excel/result همگی از همان PRIVATE مطلق ساخته می‌شوند. پوشهٔ قدیمی اینجا حتی خوانده نشد.

`--resume-after-scope-1440` فقط همراه attempt تازه حداقل۲ مجاز است. selectedProgram صریح PARTIAL_RESUME_AFTER_SCOPE_1440 دارد: clocks و scope۱۴۴۰ حذف؛ ۱۴۴۰ variance/alerts/archive/audit/charts، سپس ۳۹۰ scope و همان مراحل، سپس wire اجرا می‌شوند. موفقیت این انتخاب تنها completedSelectedProgram است؛ completedReadOnlyProgram=false و نتیجه SELECTED_PARTIAL_PROGRAM_FINISHED_REVIEW_OPEN می‌ماند. ledger تمام ACها باز است؛ شواهد ۲۱۰ PASS قبلی در این اجرا بازسازی یا ادغام نمی‌شوند.

برای تشخیص توقف، pageerror فقط با hash پیام ثبت می‌شود؛ main-frame navigation، document request/loader hash و شمار نسل‌ها به diagnostics خصوصی و metadata پاسخ‌ها افزوده شد. در توقف، timeOrigin/readyState، وجود bootstrap/sessionError/variance و وضعیت actual GET احرازشده /api/auth/me همراه manager boolean ثبت می‌شود. GET تشخیصی زیر همان گارد است و deadline۱۵ثانیه‌ای دارد؛ نام، شناسه نشست و متن پاسخ چاپ نمی‌شوند. پیام عمومی فقط مسیر مطلق result و selectedProgram را می‌دهد.

source hash اپراتور و helper انتخاب برنامه در قرارداد تازه شد. app، HEAD نامزد و دادهٔ کارخانه تغییر نکرد؛ commit انجام نشد. این تغییر دلیل توقف قبلی را قطعی نمی‌کند و هیچ موفقیت زنده‌ای از تست آفلاین نتیجه نمی‌شود. بازبینی مستقل و اجرای کنترل‌شدهٔ root لازم است.

</div>

<div dir="rtl" style="font-family:Vazir,sans-serif;text-align:right">

اصلاح محدود proof تلاش‌ها: آزمون اختصاصی ابتدا RED شد؛ اکنون preflightObservationName فقط از attempt صحیح و امن ساخته می‌شود. نام پیش‌فرض live-preflight-observation.json است؛ attempt۲ به live-preflight-observation-attempt2.json می‌رود. گیت مسیر دلخواه caller نمی‌گیرد و فایل موجود را پیش از credential فقط lstat و رد می‌کند. ذخیره با flag=wx است؛ overwrite حتی در race مجاز نیست. آزمون fixture نشان داد proof قدیمی byte-identical می‌ماند، تلاش دوم فایل جدا دارد و تکرار یا traversal رد می‌شود. ۴۳ آزمون آفلاین موفق‌اند. hash اپراتور، auth helper و انتخاب برنامه در قرارداد تازه شد؛ هیچ proof واقعی یا پوشه قدیمی خوانده یا تغییر داده نشد. commit و اجرای زنده انجام نشد.

</div>
