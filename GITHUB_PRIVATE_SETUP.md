# BPA ERP — راه‌اندازی مخزن خصوصی GitHub

این مخزن باید **Private** بماند. کد برنامه و فرم‌ها در GitHub نگهداری می‌شوند؛ داده‌های عملیاتی، کلیدها و فایل‌های پشتیبان در GitHub قرار نمی‌گیرند.

## قبل از اولین ارسال

- فایل `deployment/iran-sms-relay/relay-config.php` نباید اضافه شود؛ شامل کلید IPPanel و امضای رله است.
- هیچ فایل `.env`، `.dev.vars`، کلید Cloudflare، رمز یا خروجی Backup را اضافه نکنید.
- پوشه‌های `node_modules`، `dist`، `.wrangler`، بسته‌های `.tgz` و پوشه‌های موقت به صورت خودکار نادیده گرفته می‌شوند.

## راه‌اندازی با GitHub Desktop در ویندوز

1. در GitHub یک مخزن جدید با نام `bpa-erp` بسازید و گزینه **Private** را انتخاب کنید.
2. GitHub Desktop را باز کنید: **File → Add local repository**.
3. این پوشه را انتخاب کنید: `C:\Users\milad\Documents\BPA ERP`.
4. در بخش **Publish repository**، نام `bpa-erp` را وارد و گزینه **Keep this code private** را فعال کنید.
5. پیش از اولین Commit، در فهرست تغییرات مطمئن شوید فقط کد، تنظیمات نمونه و راهنما دیده می‌شوند؛ رمز، کلید یا فایل‌های بکاپ نباید باشند.
6. Commit اول را با عنوان `Initial private BPA ERP repository` ثبت و Publish کنید.

## استفاده روی سیستم دیگر

در GitHub Desktop: **File → Clone repository → GitHub.com → bpa-erp → Clone**.

سپس در ترمینال همان پوشه اجرا کنید:

```powershell
pnpm install
pnpm exec vinext build
```

کلیدهای Cloudflare، تنظیمات D1/R2 و رله پیامک باید جداگانه در Cloudflare و هاست تعریف شوند؛ با Clone شدن کد منتقل نمی‌شوند.
