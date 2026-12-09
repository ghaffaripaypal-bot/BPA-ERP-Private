# انتشار ۰٫۹۰٫۳۳ — ۱۸ آذر ۱۴۰۵

لیارا `v510` را از کامیت `c66288cf033fe275ce83d1c38d2ea2244a3f607b` فعال کرد. شناسهٔ انتشار `6b193cac60da90a5df2e807b`، پیام `BPA09033 c66288cf033fe275ce83d1c38d2ea2244a3f607b`، شناسهٔ intent آماده‌سازی `d82fb77e22741b445847c1085c3f4f75513767e2bbada33539ea29f279419a3b` و فایل مبدأ `ae2e1e8f-c1db-487f-996d-a31803d2932a.tar.gz`. زمان تأیید زنده `11:36:34Z`. `/healthz` کد ۲۰۰ و `/api/client-version` عدد **0.90.33** را برگرداند. پانویس واقعی صفحهٔ زنده از دارایی `page-B5qoKn1m.js` عبارت «BPA ERP · v 0.90.33» است و `pnpm smoke:live --expected-version=0.90.33` دارایی‌های واقعی را با همان عدد خواند (`ok: true`, `discoveredVersions: ["0.90.33"]`، ۱۹ دارایی، ۱۲ فایل JS و ۷ CSS، `checkedUiContracts: true`). ورود ناشناس و سه مسیر خرید، انبار و حقوق همچنان ۴۰۱ می‌گیرند.

## موضوع این نسخه

دو بهبود مرتبط در جریان خرید و ورود انبار:

- **درخواست‌کنندهٔ هر ردیف درخواست خرید:** هر ردیف درخواست خرید `requesterUserId` و `requesterName` را در JSON ردیف نگه می‌دارد (`app/lib/purchase-line-requesters.mjs`، `app/api/purchase-requests/route.ts`، `app/components/workspaces/PurchaseView.tsx`، `app/components/purchase-receipt.tsx`، `app/components/workspaces/GoodsRequestsView.tsx`). ردیف آمده از درخواست کالا درخواست‌کنندهٔ همان درخواست را می‌آورد و از فهرست کاربران فعال پروژه (`?requesters=1`) قابل انتخاب است. نام درخواست‌کننده در جزئیات خرید، صفحهٔ ثبت رسید خرید و گردش ورود انبار ثبت و نمایش داده می‌شود. ردیف‌های تاریخی بدون مقدار خالی («—») می‌مانند.
- **شمارهٔ فاکتور/قبض در گردش ورود و کاردکس کالا:** مسیر رسید خرید و فرم ورود عمومی انبار شمارهٔ فاکتور/قبض را روی ردیف‌های گردش ورود (`invoice_no`) ثبت می‌کنند و ستون «شماره فاکتور/قبض» به کاردکس تعدادی و خروجی Excel آن افزوده شد (`app/api/purchase-requests/route.ts`، `app/api/warehouses/route.ts`، `app/components/workspaces/WarehouseView.tsx`). ردیف‌های قدیمی بدون شماره سالم و با «—» نمایش داده می‌شوند و مهاجرت تازه‌ای لازم نبود (ستون از ۰۱۷۰/۰۱۷۱ موجود بود).
- [سند فرایند](../../operations/development-and-deployment.md) · [جریان‌های کاری محصول](../../product/workflows.md)

## گیت و بسته

دامنهٔ گیت از `fd74c8c4` (انتشار زندهٔ قبلی): ۶۷ فایل واحد و ۲۹ فایل مرورگری. رسید **۷۷۲ آزمون، ۷۷۱ موفق، ۰ شکست، ۱ اجرانشده** در `output/release-gate/c66288cf033fe275ce83d1c38d2ea2244a3f607b.json` با `distSha ffe691a420d9ed07a2c24cddd868f4e6936ded3ba3ad5ffef3aaf0a4b3e7cbd5` (Node `v24.11.1`). `tsc --noEmit`، `build` و `eslint` روی فایل‌های تغییرکرده سبز بود. مهر `71ad1a9ff745279118af05457ed238a417ab8537930ac86a457f44704cd15102`: ۱۱۱ فایل زمان اجرا، ۱۸۱ دارایی عمومی، ۲ متادیتای خصوصی، ۲۹۶ عضو آرشیو، ۲ فایل زمان اجرا تغییرکرده (`private-config.json`، `routes.mjs`)، بدون مهاجرت تازه و بدون تفاوت فقط-پایان-خط. چون `startupMigrationIds` خالی بود، مرحلهٔ `scratch-restore` و `rehearse` اجرا نشد.

پشتیبان رمزگذاری‌شده: **۶۷٬۷۸۱٬۰۱۵ بایت**، ۲۴۵ جدول، ۱۶۴٬۶۲۴ ردیف، ۴۲۸ شیء، زمان ثبت `11:27:43Z` و پایان انتقال `11:33:37Z`؛ `integrity ok` و صفر خطای کلید خارجی. بازبینی پس از انتشار (`post-release-check-1796816193567.json`) هر دو `schemaVerified` و `assetsVerified` را با صفر اختلاف دارایی، صفر خطای کلید خارجی و ۹۲ نشانگر مهاجرت بدون تغییر تأیید کرد و جدول‌های کاری (`inventory_items`، `inventory_movements`، `inventory_counts`، `production_plans`، `production_orders`، `module_records`، `cleanroom_material_requests`، `purchase_requests`، `purchase_receipts`) دست‌نخورده ماندند. قفل‌های محلی و میزبان آزاد شدند.

## نکتهٔ زمان انتشار

سه توقف کوتاه بدون کنار گذاشتن intent یا تکرار آپلود/دیسپچ ثبت و حل شد:

1. چون گیت اولیه در کلون موقت اجرا شده بود و `dist` مخزن اصلی هنوز از ساخت قبلی بود، پیش از deploy با مسیر رسمی `verify:release --since fd74c8c4 --resume-from c66288cf033fe275ce83d1c38d2ea2244a3f607b` ساخت و `tsc --noEmit` در مخزن اصلی تکرار و رسید با اثرانگشت دقیق `dist` به‌روز شد (۲۹ فایل مرورگری و ۷۲۹ آزمون واحد بدون نیاز به بازاجرا تأیید شدند).
2. دیسپچ در `11:34:04Z` با `EXACT_RELEASE_NOT_READY` برگشت چون `v510` همان لحظه `SUBMITTED` بود.
3. پس از رسیدن وضعیت `v510` به `READY`، اولین `verify` در پنجرهٔ چندثانیه‌ای جابه‌جایی کانتینر با `RUNTIME_BASELINE_UNVERIFIED` برگشت (در آن لحظه `/api/client-version` هنوز `0.90.32` بود). حدود ۱۰ ثانیه بعد با تغییر `/api/client-version` به `0.90.33`، همان `verify` بدون تکرار آپلود یا دیسپچ کامل و در تلاش اول `live-shell-coherence` سبز شد (`11:36:34Z`).

## پوش

`master` و تگ `v0.90.33` روی کامیت انتشار `c66288cf` با توکن ذخیره‌شده به `origin` رفتند.
