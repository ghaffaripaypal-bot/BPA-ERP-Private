# تحویل پروژه BPA ERP

این فایل برای شروع روی سیستم یا Task جدید است. تاریخچه Chat برای ادامه پروژه لازم نیست؛ وضعیت پایدار در Git و `docs/` نگهداری می‌شود.

## شروع استاندارد

1. مخزن خصوصی BPA ERP را Clone/Pull کنید.
2. `AGENTS.md` و `docs/README.md` را بخوانید.
3. وضعیت واقعی را بررسی کنید:

```powershell
git status --short
git branch --show-current
git log -1 --oneline
pnpm install
pnpm test
```

4. فقط Task دامنه مرتبط را ادامه دهید؛ تقسیم کار در `docs/chat-routing.md` است.

## Prompt پیشنهادی

> پروژه BPA ERP را از `AGENTS.md` و `docs/README.md` ادامه بده. فقط ردیف مشخص‌شده از `docs/plans/v1-readiness-checklist.md` را انجام بده، داده‌های واقعی BPA را مرجع بگیر و نتیجه Local، تست، Deploy و Live را جدا گزارش کن.

## وضعیت مرجع

نسخه و Commit ممکن است تغییر کند؛ همیشه `docs/project-state.md` و `package.json` را بررسی کنید. سایت عملیاتی فعلی `https://erp.evotecmed.com` است، اما آنلاین‌بودن یا نسخه آن باید در همان نوبت Verify شود.

## حفاظت اطلاعات

- Secretهای Cloudflare، IPPanel، رله SMS و فایل‌های `.env` داخل Git نیستند.
- R2 با Binding `BPA_FILES` و D1 با Binding `DB` استفاده می‌شود؛ تنظیمات واقعی Environment را از Cloudflare بگیرید.
- Token یا Secret موجود در Chat قدیمی معتبر فرض نشود و در صورت نیاز Rotate شود.
- Backup/Restore، پاک‌سازی داده، SMS و Deploy عملیات جدا و نیازمند درخواست روشن‌اند.

## مسیرهای مرجع

- کد UI: `app/page.tsx` و `app/sections/`
- API: `app/api/`
- داده و Auth: `db/`
- Migration: `drizzle/`
- تست: `tests/`
- عملیات: `docs/operations/`
