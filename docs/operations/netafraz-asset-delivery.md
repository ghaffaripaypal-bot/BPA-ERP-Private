# تحویل فایل‌های عمومی ERP از نت‌افراز

فعال‌شدن روی سایت اصلی: ۱۵ اکتبر ۲۰۲۶، با درخواست مالک برای نهایی‌کردن روش روی دامنهٔ اصلی. این تغییر فقط بستهٔ تحویل فایل نسخهٔ معتبر 0.22.13 است؛ نسخهٔ عملیات/کد فرم‌ها همان 0.22.13 باقی مانده است.

## مسیر فعال

- ورود کاربر: https://erp.evotecmed.com/ . دامنهٔ قبلی kavkanabadi.site نیز همان بسته را می‌گیرد.
- فایل‌های عمومی: `https://avancosmetics.com/bpa-erp-assets/0.22.13-0fd4a0ade7c9/`، مسیر دائمی و مستقل از پوشهٔ موقت آزمون.
- HTML، API، نشست، پیوست خصوصی، D1 و R2 روی زیرساخت فعلی Cloudflare می‌مانند. هیچ API یا نشست خصوصی از نت‌افراز/PHP عبور نمی‌کند.
- هیچ محافظ فقط‌خواندنی، تغییر مسیر API یا نوار آزمایش در بستهٔ اصلی نیست. ثبت و ویرایش مطابق دسترسی‌های عادی ERP است. برای آزمون، هیچ فرم واقعی ذخیره نشد.
- فقط ۱۸ فایل عمومی JS/CSS/font/logo و .htaccess همان زیرپوشه روی نت‌افراز قرار دارند؛ Directory listing بسته، CORS عمومی بدون Allow-Credentials، MIME درست و cache یک‌سالهٔ immutable است. فایل‌های خصوصی هرگز اینجا بارگذاری نشوند. تنظیمات ریشهٔ اوان، WordPress، PHP، DNS و پایگاه داده عوض نشده‌اند.

## بازتولید و انتشار بعدی

ابتدا نسخهٔ عادی را طبق روال بسازید و اعتبارسنجی کنید. سپس از همان artifact، بدون تغییر dist:

```powershell
node scripts/prepare-netafraz-delivery.mjs
node --test tests/netafraz-delivery.test.mjs
```

خروجی زیر `output/netafraz-delivery/<version>-<html-sha-prefix>/` است. پوشهٔ `bpa-erp-assets/<release>/` را فقط با فایل‌های عمومی، همراه .htaccess، روی public_html نت‌افراز بارگذاری کنید. هیچ HTML کاربر، تنظیمات، .env، بکاپ، دیتابیس یا manifest خصوصی بارگذاری نشود. تمام فایل‌ها باید پیش از انتشار HTML اصلی با اندازه/SHA-256 و CORS/MIME درست تأیید شوند. مسیرهای نسخه‌های قبلی را برای تب‌های باز و بازگشت نگه دارید؛ محتوای فایل منتشرشده در مسیر immutable بازنویسی نشود. اگر خود منطق بسته‌بندی بدون تغییر release اصلی عوض شد، با `node scripts/prepare-netafraz-delivery.mjs --revision=nf2` namespace تازه بسازید؛ ابزار بازنویسی بایت متفاوت در manifest موجود را رد می‌کند.

سپس با پیکربندی اصلی و فقط override دایرکتوری assets منتشر کنید؛ مسیر دقیق خروجی را از دستور بالا بردارید:

```powershell
node_modules/.bin/wrangler.cmd deploy --dry-run --config wrangler.production.jsonc --assets output/netafraz-delivery/0.22.13-0fd4a0ade7c9/cloudflare-client
node_modules/.bin/wrangler.cmd deploy --config wrangler.production.jsonc --assets output/netafraz-delivery/0.22.13-0fd4a0ade7c9/cloudflare-client
```

این دستور migration اجرا نمی‌کند. نام Worker، keep_vars، DB/R2 و زمان‌بندی‌های اصلی باید در dry-run/انتشار ثابت بمانند. انتشار عادی بدون این مرحله، HTML بومی Cloudflare را برمی‌گرداند؛ بنابراین انتشار بعدی این مرحله را فراموش نکند. به دایرکتوری‌های موقت آزمون برای تولید وابسته نشوید.

## شواهد و بازگشت

Worker اصلی: `f2e5602b-722f-4829-8ce7-c7ae02300d32`؛ پیشین برای بازگشت: `1f744b94-1be8-443c-8883-97a1b4501ae9`. کد app/db/worker نسبت به انتشار معتبر 84a6e49 تغییری نداشت. dry-run همان DB، BPA_FILES و ASSETS را نشان داد؛ سه cron اصلی حفظ شدند. فقط index.html تغییر محتوایی کرد. فایل اصلی dist دست‌نخورده است.

هر ۱۸ فایل عمومی پیش از انتشار با هش مطابق بررسی شدند. هر دو ریشهٔ ERP پس از انتشار 200 و هش دقیقاً مطابق HTML بسته‌شده دادند؛ پاسخ auth بدون نشست همچنان 401 بود. `/cloudflare-shell` نسخهٔ بومی 9113بایتی را با هش اصل نگه می‌دارد. این یک مسیر اضطراری است؛ روش برگشت کامل، rollback به Worker پیشین یا انتشار با assets اصلی dist است. هیچ داده‌ای برای rollback جابه‌جا نشود.

در Brave حساب زمانی، داشبورد، ۲۵ ردیف خرید و فرم جدید باز شدند؛ CSS/JS از مسیر دائمی نت‌افراز، بدون نوار/محافظ آزمایش و بدون خطای ثبت‌شدهٔ کنسول بودند. در viewport درخواستی 390، محتوا 375 و بدون سرریز کلی بود و تصویر ذخیره شد؛ viewport بازگردانده شد. صفحهٔ ورود اصلی نیز در مرورگر Codex باز گذاشته شد؛ ثبت واقعی انجام نشده و پذیرش گوشی بدون VPN مالک هنوز باز است. ریشهٔ اوان 200/458616 بایت و پرشین ارسا 200/103045 بایت بودند؛ این بررسی ریشه جایگزین آزمون تمام مسیرهای آن دو سایت نیست.

مسیر قدیمی `/connection-probe/erp` با حفظ query به ریشهٔ عادی هدایت می‌شود؛ gateway احرازشدهٔ موقت `erp-api/` با 410 بازنشسته شد و دیگر در Worker منتشرشده فراخوانی API ندارد. Worker تشخیصِ عمومی مستقل `1ab45c65-fa95-48f2-ba16-cf2dca37bb71` است. پوشهٔ آزمون قدیمی بعداً جداگانه به Trash منتقل شود؛ **پوشهٔ دائمی bpa-erp-assets حذف نشود**.

شواهد خصوصی: `output/netafraz-delivery/0.22.13-0fd4a0ade7c9/` شامل manifest، public-assets-check.json، live-public.json و تصاویر production-purchase.jpg و production-mobile.jpg. این روش دریافت JS/CSS را از Cloudflare جدا می‌کند؛ وابستگی HTML/API/TLS اولیه به Cloudflare باقی است و رفع همهٔ قطع‌و‌وصل‌ها اثبات نشده است.
