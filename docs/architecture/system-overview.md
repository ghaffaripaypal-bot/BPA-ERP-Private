# نمای معماری

## Stack

- React 19 + TypeScript
- Vinext/Vite برای اجرای Full-stack
- Cloudflare Worker برای Runtime
- Cloudflare D1 برای داده عملیاتی
- Cloudflare R2 با Binding `BPA_FILES` برای فایل، Avatar و Backup
- Drizzle schema/migrations
- APIهای Route-based داخل `app/api`

## مسیرهای مهم

| مسیر | مسئولیت |
|---|---|
| `app/page.tsx` | Shell و بیشتر Viewهای ERP |
| `app/sections/chat-view.tsx` | گفت‌وگوی سازمانی |
| `app/api/` | APIهای داخلی و محدود v1 |
| `app/data/factory-source-data.ts` | Seedهای استخراج‌شده از منابع کارخانه |
| `db/schema.ts` | مدل داده Drizzle |
| `db/auth.ts` | کاربران، Session و مجوزها |
| `db/backups.ts` | ساخت و نگهداری Snapshot |
| `db/sms.ts` | ارسال پیامک/رله |
| `drizzle/` | Migrationهای ترتیبی |
| `tests/` | تست رندر، انتخابگر و Payroll import |
| `wrangler.production.jsonc` | Bindingهای محیط عملیاتی بدون Secret |

## مرز داده

- D1: رکوردهای عملیاتی، تاریخچه، مجوز، اعلان و Metadata
- R2: محتوای فایل‌ها و Backupها
- Secretهای Cloudflare/رله: فقط Environment؛ نه Git و نه Chat
- Master Data: محصول، BOM، کاتالوگ، قالب، انبار، نقش و تعریف فرم
- Transaction Data: برنامه، تولید، حرکت، بازرسی، خرید، پیام و حقوق

## API

API عمومی فعلی محدود به Health، برنامه تولید و Workflow records در `app/api/v1` است و با Token احراز می‌شود. وجود Route به معنی آماده‌بودن قرارداد پایدار بیرونی نیست؛ توسعه آن باید Versioning، Scope، Rate limit، Audit و تست E2E جدا داشته باشد.

## بدهی فنی مهم

تمرکز چندین دامنه در `app/page.tsx` سرعت شروع را بالا برده اما Coupling و ریسک Regression را زیاد کرده است. استخراج هر دامنه باید تدریجی، همراه با تست رفتار و بدون بازنویسی بزرگ هم‌زمان باشد.
