# آزمایش عمومی اتصال

مسیر `https://erp.evotecmed.com/connection-probe` روی Worker مستقل
`bpa-erp-network-probe`، دریافت یکی‌یکی و هم‌زمان هشت فایل عمومی نسخهٔ
`0.22.13` را مقایسه می‌کند. نتیجه فقط در مرورگر می‌ماند؛ هیچ API، فایل خصوصی،
فرم عملیاتی یا اتصال پایگاه داده در این Worker وجود ندارد. فایل‌های دریافت‌شده
اجرا نمی‌شوند و درخواست‌های آن‌ها بدون کوکی هستند.

این ابزار، خودِ رفع اختلال یا پذیرش فرم‌های ERP نیست. پس از تغییر نسخهٔ برنامه،
فهرست فایل‌ها باید با خروجی معتبر همان نسخه تطبیق داده شود؛ نام فایل حدس زده نشود.

اعتبارسنجی و انتشار مستقل، از ریشهٔ پروژه:

```powershell
node --test tools/network-probe/worker.test.mjs
node_modules/.bin/wrangler.cmd deploy --dry-run --config tools/network-probe/wrangler.jsonc
node_modules/.bin/wrangler.cmd deploy --config tools/network-probe/wrangler.jsonc
```

فقط همین پیکربندی استفاده شود؛ برای انتشار ابزار تشخیص، Worker اصلی، D1، R2،
مهاجرت‌ها یا نسخهٔ محصول تغییر نمی‌کنند. برای توقف آزمایش، می‌توان فقط route
همین ابزار را برداشت و Worker را برای بازگشت نگه داشت. مسیرهای عملیاتی نباید
به این Worker واگذار شوند. شواهد و نتیجه‌ها در
`docs/operations/evotecmed-erp-domain.md` ثبت شده‌اند.
