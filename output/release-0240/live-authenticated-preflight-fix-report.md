<div dir="rtl" style="font-family:Vazir,sans-serif;text-align:right">

# اتصال اجباری proof به اجرای تازه احرازشده میزبان

یافته P1 بازبینی ایمنی اصلاح شد. proof محلی با flags و evidence ساخته‌شده دیگر مجوز نیست؛ validator عمومی چنین JSON را صریحاً رد می‌کند. بازتولید مستقل روی baseline commit 0bd1ccf نشان داد proof کاملاً ساختگی قبلاً valid=true می‌شد (RED). اکنون آزمون همان تفکیک، مسیر پایگاه ثابت، metadata مفقود/ناسازگار و stage ایمن پوشش دارد.

`--run` هیچ ورودی proof یا identity از CLI نمی‌پذیرد. پیش از خواندن token، نشست یا اولین GET، پنج فایل ثابت واقعی از ROOT خوانده می‌شوند: candidate-pinned، candidate-preservation، candidate-dispatch-terminal، publication-active و expected-preservation. run/commit/context/intent/backup، hash واقعی فایل‌ها، intent متناظر، READY همان terminal، finalize معتبر، baseline schema و publication فعال همان binding کنترل می‌شوند. HEAD فعلی و stage نامزد باید همچنان منطبق باشند؛ metadata پس از بازگشت remote نیز دوباره hash می‌شود. فایل‌های لازم اکنون هنوز پیش از انتشار ساخته نشده‌اند؛ نبود آن‌ها توقف پیش از credential است و با داده فرضی جایگزین نمی‌شود.

گیت پس از این کنترل‌ها، تمام فرمان‌های واقعی staging و collect را با همان liaraMaintenanceCommand و سقف ۷۰۰۰ پیش‌بررسی می‌کند. سپس فقط داخل این تابع remote.mjs احرازشده import می‌شود. collector و قرارداد تنها در یک directory جدید /tmp/bpa-rpt-preflight-SHA با mkdir انحصاری stage می‌شوند؛ هر قطعه ۲۰۴۸ بایت است. فایل اول wx/O_EXCL، ادامه append با offset و prefix SHA، lstat/O_NOFOLLOW/nlink و SHA کامل پیش از import دارند. فایل موجود ناشناخته overwrite نمی‌شود؛ هیچ business directory یا schema در staging نوشته نمی‌شود. دایرکتوری موقت برای شاهد باقی می‌ماند و پاک‌سازی خودکار ندارد.

collector پایگاه واقعی را با مسیر ثابت /app/data/runtime/erp.sqlite باز می‌کند؛ dbPath ورودی ندارد. runtime و config و enabled واقعی همان میزبان و schema/PRAGMA در تراکنش readonly/query_only بررسی می‌شوند. نتیجه از همان فراخوانی remote برمی‌گردد و nonce تازه همان اجرای acceptance را دارد؛ فایل JSON caller هیچ نقشی در مسیر اجازه ندارد. خروجی schema امن صرفاً پس از موفقیت به live-preflight-observation.json ذخیره می‌شود؛ اجرای بعدی دوباره remote تازه می‌خواهد. نگهداری validator محتوا برای آزمون شکل schema به معنی اعتبار مشاهدهٔ میزبان نیست.

آزمون‌های آفلاین، syntax و dry-run بدون `--run` بررسی شدند؛ collector، remote، token، نشست خصوصی و production توسط این worker اجرا/خوانده نشدند. داده یا کد app تغییر نکرد. پذیرش زنده و بازبینی مستقل اصلاح هنوز لازم است؛ تمام ACهای کامل باز می‌مانند.

</div>

<div dir="rtl" style="font-family:Vazir,sans-serif;text-align:right">

اصلاح محدود دور دوم: manifest runtime با پیمایش مستقل همه فایل‌های واقعی candidate.stage/app-code پیش از import token/remote مقایسه دقیق می‌شود. directory/file ناشناخته یا symlink رد می‌شود؛ نام و SHA تمام فایل‌ها باید برابر باشند. آزمون ابتدا RED شد، سپس manifest کامل پذیرفته و حذف asset خارج از releasePaths، asset اضافی manifest و فایل مفقود رد شدند. این کنترل جدا از assertStageFrozen است و runtime subset را نمی‌پذیرد. فقط آزمون‌های آفلاین محدوده اپراتور تکرار شدند؛ کد app و اجرای زنده دست‌نخورده‌اند.

</div>
