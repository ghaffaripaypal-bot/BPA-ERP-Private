# توسعه و انتشار

## شروع کار

```powershell
git status --short
git branch --show-current
pnpm install
pnpm test
```

در Worktree جدید معمولاً Dependencyها جدا نصب می‌شوند. Worktree فقط برای تغییر موازی یا پرریسک ساخته شود؛ برنامه‌ریزی و بررسی ساده می‌تواند در Task بدون تغییر کد انجام شود.

## قبل از Commit

```powershell
pnpm test
pnpm lint
git diff --check
git status --short
```

تست محدود مرتبط را قبل از Suite کامل اجرا کن. خروجی‌های Build، Log، Backup، Package و پوشه‌های موقت وارد Git نشوند.

### مرز ورودی CSS

اسکن خودکار Tailwind در `app/globals.css` فقط پوشهٔ فرادادهٔ `.beads` را با `@source not "../.beads"` کنار می‌گذارد؛ فایل‌های برنامه همچنان خودکار اسکن می‌شوند. متن کارت‌ها ورودی رابط نیست و ممکن است به‌اشتباه به‌صورت کلاس دلخواه تفسیر شود و CSS نامعتبر بسازد. برای اصلاح چنین خطایی، فرادادهٔ کارت‌ها را تغییر ندهید.

آزمون محدود `node --test tests/tailwind-source-boundary.test.mjs` یک پوشهٔ مستقل با فرادادهٔ مسئله‌دار، کلاس عادی، responsive و مقدار دلخواه را واقعاً کامپایل و parse می‌کند؛ سپس CSS واقعی برنامه را با بهینه‌سازی انتشار بررسی می‌کند. وجود سبک راست‌چین و فونت وزیر نیز کنترل می‌شود. این آزمون جایگزین `pnpm test` و پذیرش زنده نیست.

برای آزمون‌های میزبان مستقل از `pnpm test:node-host` استفاده کن. اجراکننده پیش از آزمون، SQLite بومی و Sharp را با همان Node بررسی می‌کند. در پوشهٔ تازه، وابستگی‌های قفل‌شدهٔ `deployment/node-host` را نصب می‌کند و اگر فایل بومی آماده باز نشود، نصب استاندارد npm با اسکریپت‌های ساخت را اجرا می‌کند. اگر بررسی نهایی شکست بخورد، آزمون با خطا متوقف می‌شود.

## انتشار Cloudflare

انتشار فقط وقتی درخواست شامل Deploy است:

### قانون نسخه انتشار

- هر Deploy به Production باید Patch Version را دقیقاً یک واحد افزایش دهد.
- توسعه، تست یا Commit محلی بدون Deploy موجب افزایش نسخه نمی‌شود.
- گزارش درخواست تأیید Deploy باید نسخه جاری Production و نسخه پیشنهادی را اعلام کند.
- پس از Deploy، Smoke زنده باید نسخه جدید قابل‌مشاهده را تأیید کند.

```powershell
pnpm test
pnpm exec wrangler deploy --config wrangler.production.jsonc --keep-vars
```

`--keep-vars` برای حفظ تنظیمات محیطی فعلی مهم است. بعد از Deploy، Commit، نسخه Package، شناسه Deployment و نسخه نمایش‌داده‌شده در سایت ثبت و جریان درخواستی Live تست شود.

برای پوسته Client-driven فعلی ERP، Build باید `dist/client/index.html` تولید کند و تنظیم `assets.run_worker_first` در Production برابر `false` بماند تا Navigationهای صفحه بدون SSR و CPU Worker سرو شوند. قبل از Release، تست Platform و Dry-run باید وجود این Asset و Dynamic ماندن Routeهای API را تأیید کنند؛ افزایش `limits.cpu_ms` فقط پس از تأیید Paid بودن Plan مجاز است.

## عملیات حساس

- Restore: ابتدا Backup ایمنی جدید، سپس اعتبارسنجی فایل و Restore کنترل‌شده.
- Reset: فقط داده عملیاتی تعیین‌شده؛ Master Data حفظ شود.
- SMS: گیرنده و متن تست تأیید شود؛ Secret و شماره کامل در Log نیاید.
- R2/D1: تغییر Binding یا Migration مستقل از Deploy UI بررسی شود.
- Secret/Token: فقط در Cloudflare/Environment؛ Credential افشاشده Rotate شود.

## Git

Branchهای Codex با پیشوند `codex/` ساخته شوند. Push یا Merge به `master` بعد از تست و وقتی درخواست شامل همگام‌سازی Remote است انجام شود.
