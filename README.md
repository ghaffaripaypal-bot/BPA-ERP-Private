# BPA ERP

سامانه وب ERP کارخانه BPA برای اتصال برنامه‌ریزی تولید، PPC، تزریق، مونتاژ، QC، انبار، خرید، بسته‌بندی، ردیابی، گزارش و حقوق‌ودستمزد.

نسخهٔ فعال سایت، کامیت منتشرشده و رسید آخرین انتشار در ابتدای [وضعیت پروژه](docs/project-state.md) ثبت می‌شوند.

## شروع سریع

نیازمندی: Node.js `>=22.13.0` و pnpm.

```powershell
pnpm install
pnpm run dev
```

برای بررسی کامل فعلی:

```powershell
pnpm test
pnpm lint
```

## مستندات

- نقطه شروع: [docs/README.md](docs/README.md)
- نقشه راه: [docs/plans/master-roadmap.md](docs/plans/master-roadmap.md)
- چک‌لیست نسخه ۱: [docs/plans/v1-readiness-checklist.md](docs/plans/v1-readiness-checklist.md)
- تحویل روی سیستم/Task جدید: [HANDOFF.md](HANDOFF.md)

قواعد Codex و توسعه در [AGENTS.md](AGENTS.md) قرار دارند. کد کالا، BOM، قالب، Lot و داده پرسنل فقط از منابع واقعی و تأییدشده BPA وارد می‌شوند.

## معماری خلاصه

- React/TypeScript روی Vinext
- میزبان عملیاتی لیارا با Node و SQLite
- پشتیبانی از Cloudflare Worker، D1 و R2
- Drizzle migrations در `drizzle/`
- APIها در `app/api/`
- تست‌ها در `tests/`

Secretها، PINها، Tokenها، شماره‌های خصوصی، فایل‌های Production و تنظیمات رله SMS نباید وارد Git یا مستندات شوند.
