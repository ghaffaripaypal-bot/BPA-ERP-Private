# تقسیم Taskهای Codex

## قانون ساده

- یک Task = یک دامنه پایدار یا یک خروجی مشخص.
- Task برنامه‌ریزی کد دامنه‌ای نمی‌نویسد.
- Taskهای دامنه‌ای Roadmap و Checklist را به‌روزرسانی می‌کنند، اما اولویت کل پروژه را عوض نمی‌کنند.
- UI/UX حق تغییر منطق کسب‌وکار را بدون ثبت Dependency ندارد.
- Platform حق تغییر داده عملیاتی یا Secret را بدون درخواست صریح ندارد.

## Taskهای پیشنهادی

| Task | مالک چه چیزهایی است | خارج از محدوده |
|---|---|---|
| Master Plan & Acceptance | Roadmap، نیازمندی، تصمیم‌ها، Checklist و هماهنگی | پیاده‌سازی فیچر |
| Source & Master Data | Excel/PDF، کالا، محصول، BOM، قالب، ماژول، پرسنل | گردش عملیاتی روزانه |
| Production & PPC | برنامه ماهانه، PPC/MRP، ابلاغ، تزریق، ماژول، بسته‌بندی و Lot | Cloudflare و حقوق |
| Warehouse, Purchase & QC | انبار، کاردکس، خرید، انتقال، Release، QC و NCR | طراحی کلی UI و حقوق |
| People, Roles & Payroll | کاربر، نقش، انبار-scope، پرسنل، شیفت و حقوق | منطق تولید |
| UI/UX & Mobile QA | RTL، Responsive، Picker، دسترس‌پذیری و تست تعاملی | تصمیم فرایندی جدید |
| Platform & Release | Git، تست، Cloudflare، D1/R2، Backup، SMS، API و انتشار | تغییر دامنه بدون Spec |

## شروع هر درخواست

در ابتدای پیام بنویس:

1. کد ردیف Checklist یا نتیجه موردنظر
2. صفحه/نقش/دستگاه درگیر
3. فایل یا داده مرجع
4. آیا فقط Local، Commit، Deploy یا Live verification می‌خواهی

اگر تاریخچه Chat قبلی برای کار لازم نیست، به‌جای Fork یک Task جدید با لینک سند مرجع بساز؛ این کار Context و Token کمتری مصرف می‌کند.
