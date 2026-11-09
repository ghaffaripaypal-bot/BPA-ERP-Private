# رفع محدود lint آزمون انبار — ۱۸ آبان ۱۴۰۵

کارت `bpa_erp-hy9.1` فقط دو نام استفاده‌نشده در `tests/warehouse-netfree-api.test.mjs` را پوشش می‌دهد. مقدارهای برگشتی دو بارگذاری ذخیره نمی‌شوند، ولی هر سه بارگذاری Route با `await` و به همان ترتیب قبلی اجرا می‌شوند؛ اثر احتمالی مقداردهی اولیه حفظ است. کد محصول و دادهٔ عملیاتی تغییر نکرده‌اند.

پیش از اصلاح، ESLint همان فایل دو خطای `@typescript-eslint/no-unused-vars` برای `transfers` و `quality` و خروج ۱ داشت. پس از اصلاح، همان فرمان بدون خطا و هشدار با خروج ۰ اجرا شد. پیش و پس از اصلاح، تست واقعی همان فایل در Node 24.22.1 شامل ۸ موفق، صفر شکست، صفر کنارگذاری و خروج ۰ بود. لاگ و خروج مستقل هر اجرا در `output/lint-warehouse-netfree-20261109/` نگهداری می‌شود.

```powershell
& 'C:/Users/milad/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/bin/node.exe' node_modules/eslint/bin/eslint.js tests/warehouse-netfree-api.test.mjs
& 'C:/Users/milad/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/bin/node.exe' --test tests/warehouse-netfree-api.test.mjs
```

Source و Automated محدود به همان فایل است؛ اجرای سراسری lint یا تست، مرورگر، انتشار و پذیرش زنده در این مرحله انجام نشده‌اند. کارت تا ثبت commit، مدارک آن و پذیرش سرپرست باز می‌ماند.
