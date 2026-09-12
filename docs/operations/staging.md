# محیط آزمایشی مستقل BPA

نشانی: [BPA Staging](https://bpa-erp-staging.ghaffaripaypal.workers.dev/). این محیط برای آزمون پذیرش نسخه‌های بعدی است. اکنون نسخه آزمایشی `0.20.2-rc.3` و سایت اصلی `kavkanabadi.site` نسخه `0.20.1` دارند؛ وضعیت جاری در project-state ثبت می‌شود.

| منبع | محیط آزمایشی |
|---|---|
| Worker | `bpa-erp-staging` |
| D1 | `bpa-erp-staging-db` |
| شناسه D1 | `cae82fb4-80fd-4b7b-9f5c-3c7eb3338ac1` |
| R2 | `bpa-erp-staging-files` |
| پیکربندی | `wrangler.staging.jsonc` |
| ورودی Worker | `worker/staging.ts` |

داده عملیاتی از دیتابیس تولید کپی نشده است. schema مخزن، تعاریف پایه موجود در کد و اسناد آزمایشی با پیشوند `STAGE` استفاده شده‌اند. نسخه قدیمی برخی تعاریف، از جمله نام‌های پرسنل مرجع، را هنگام GET از کد وارد می‌کند؛ این رفتار در D11 باز است. داده‌های شمارشی این محیط آمار واقعی کارخانه نیستند.

حساب‌ها: `stage.admin`، `stage.production`، `stage.qc`، `stage.warehouse` و `stage.viewer`. رمزهای تصادفی فقط در فایل نادیده‌گرفته‌شده `output/staging/credentials.json` این سیستم نگهداری می‌شوند. تنظیمات و اسرار SMS و برنامه زمان‌بندی سایت اصلی به این Worker منتقل نشده‌اند. همه صفحات نشان محیط آزمایشی دارند و پاسخ‌ها هدر noindex دارند.

## راه‌اندازی و انتشار بعدی

مسیر کاری `C:\Users\milad\Documents\BPA ERP Main` است. منابع بالا **از قبل ساخته شده‌اند**؛ دوباره نسازید و دیتابیس را پاک نکنید.

۱. `pnpm run verify:release` باید موفق باشد. با `node scripts/prepare-staging.mjs --check` می‌توان ساخت دیتابیس خالی را بدون بازنویسی رمزها و داده‌ها بررسی کرد.

۲. تغییر schema هر نسخه باید صریحاً فقط با `--config wrangler.staging.jsonc` و نام `bpa-erp-staging-db` اجرا شود. اسکریپت اصلی `deploy-cloudflare-interactive.ps1` برای محیط آزمایشی نیست.

۳. پس از ثبت commit تأییدشده، `node scripts/deploy-staging.mjs <full-commit>` محیط آزمایشی را منتشر می‌کند. این فرمان دیتابیس را reset یا migrate نمی‌کند. فایل‌های manifest و log در `output/staging` قرار می‌گیرند. پیش از استفاده از یک build قدیمی، انطباق آن با commit و نسخه بررسی شود.

۴. برای تولید دوباره typeهای Worker: `pnpm run types:staging`. فایل‌های generated از فضای type مرورگر جدا می‌شوند.

۵. شواهد نسخه، SHA، hash خروجی، Cloudflare Version ID و نتیجه تست در گزارش همان rc و `execution.json` ثبت شوند. موفقیت Staging معادل انتشار یا پذیرش سایت اصلی نیست.

`prepare-staging.mjs` بدون `--check` فقط یک بسته اولیه می‌سازد و با وجود فایل رمز قبلی متوقف می‌شود. `initial.sql` نسخه اولیه را روی دیتابیسِ دارای داده دوباره اجرا نکنید. تکمیل موقت ستون‌های قدیمی در `scripts/staging-schema.mjs` ثبت شده؛ انتقال این تفاوت‌ها به migration استانداردِ مناسب دیتابیس‌های موجود، معیار باز D11 است.


در rc.3 دو حساب مصنوعی محدود با نام‌های کاربری saghian و ghavamzadeh فقط برای آزمون خرید/رسید ساخته شدند؛ این نام‌ها به‌دلیل قاعده فعلی برنامه لازم‌اند (D04 باز). رمز آن‌ها در فایل نادیده‌گرفته‌شده output/staging/rc3-credentials.json است. هیچ حساب قبلی تغییر نکرد. انبار STAGE-RC3-WH و قلم/فایل مرتبط صرفاً داده پذیرش هستند.
