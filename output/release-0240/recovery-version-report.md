<div dir="rtl" style="font-family:Vazir; text-align:right">

گزارش محلی قرارداد بازیابی ۰٫۲۳٫۱ و نسخهٔ برنامهٔ ۰٫۲۴٫۰ — ۳۰ اکتبر ۲۰۲۶

مبنای کار `2cd26db76ebb4c3b215af30e96f6f80b20c3eb00` بود؛ آخرین اصلاح guard متعلق به Task1، یعنی `d7aef0d2`، دست‌نخورده ماند. commit کد و آزمون این کار `82263cdf93f43ca60ddc391d6f7850c37d86da31` است. این گزارش آمادهٔ بازبینی مستقل هماهنگ‌کننده است؛ تأیید انتشار یا پذیرش زنده محسوب نمی‌شود.

قرارداد جدید `0.23.1` در `scripts/lib/liara-release-recovery.mjs` مستقل از manifest نامزد تعریف شد: همان ۳۶ مسیر و migrationهای قرارداد تاریخی `0.22.100`، به‌علاوهٔ `0114-leave-entitlement / 0114_leave_entitlement.sql` و `0115-manual-attendance / 0115_manual_attendance.sql`. هویت ثابت `ac0569505b15bcde87ffca0a610cbb5a8c0681c2`، شمار مسیرها ۳۸ و سقف migration دقیقاً ۱۱۵ است. `reviewedCurrentRecoveryBaseline` همین هویت را برمی‌گرداند. قراردادهای تاریخی ۹۵، ۹۷، ۹۸، ۹۹ و ۱۰۰ حفظ شدند.

تنها سطوح نسخهٔ فعلی برنامه، یعنی `package.json` و `APP_VERSION` در `app/page.tsx`، به `0.24.0` تغییر کردند. بررسی manifest و service worker، سطح نسخه/کش دیگری برای تغییر نشان نداد؛ service worker هیچ پاسخ احراز‌شده‌ای را cache نمی‌کند. pnpm lock نسخهٔ ریشهٔ برنامه ندارد و package مستقل node-host نیز فاقد نسخهٔ برنامه است.

شواهد TDD و بررسی محدود:

- RED واقعی پیش از تغییر کد: پنج آزمون مصنوعی جدید با `RECOVERY_VERSION` یا `RECOVERY_PROBE_ARGUMENTS` شکست خوردند. فایل خام: `recovery-version-red.txt`؛ ۰ موفق/۵ شکست.
- GREEN نهایی: دستور `node --test --test-concurrency=2 tests/liara-release-recovery.test.mjs tests/liara-release-intent.test.mjs tests/liara-release-gates.test.mjs tests/liara-publisher-intent-contract.test.mjs`، خروجی صفر؛ ۳۹ موفق/۰ شکست/۰ کنارگذاری، زمان ۱۰۶۴۵٫۵۰۶۶ میلی‌ثانیه. فایل خام: `recovery-version-green-final.txt`. اجرای اولیهٔ همین مجموعه نیز ۳۹ موفق بود (`recovery-version-green.txt`)؛ دو اجرا با هم جمع نمی‌شوند.
- تطابق نسخه: دستور `node --test --test-concurrency=2 --test-name-pattern='shows one human-readable application version' tests/rendered-html.test.mjs`؛ خروجی صفر، ۱ موفق/۰ شکست (`recovery-version-consistency.txt`).
- `git diff --check` و بررسی diff مرحله‌بندی‌شده پاک بودند. خودبازبینی نام دقیق migrationهای ۱۱۶/۱۱۷ در fixtureهای منفی را با فایل واقعی تطبیق داد؛ پس از اصلاح برچسب‌های آزمون، مجموعهٔ ۳۹تایی دوباره اجرا شد.

پوشش جدید روی SQLite واقعی موقت و فایل‌های مصنوعی است: دریافت مثبت ۳۸ مسیر؛ بازیابی فقط runtime ثابت پیش از dispatch/finalization؛ رد commit جعلی، هش نامعتبر/متفاوت، حذف مسیر یا migration ۱۱۵، backup بدون restored، محیط نامعتبر، تغییر runtime/schema، proof نامعتبر، و marker/مسیر/migrationهای ۱۱۶ و ۱۱۷. آزمون‌های قدیمی دریافت صریح `0.22.100` باقی ماندند؛ فقط انتظارهای منسوخ «مبنای فعلی» به هویت جدید تغییر کردند و نسخهٔ ناشناختهٔ منفی به `0.24.0` منتقل شد.

خود `recoveryProofScript` تولیدشده در VM با redirect مسیرها به فایل‌های مصنوعی و SQLite واقعی readonly اجرا شد: حالت enabled صفر و یک مثبت، markerهای واقعی `0116-audit-report-keyset` و `0117-monthly-plan-product` منفی. هیچ تغییری در توابع hash/receipt/backup/integrity/maintenance، منطق منع dispatch/finalization یا سقف quota داده نشد. انتقال احراز‌شدهٔ ۰٫۲۳٫۱ با رزرو token به طول ۱۰۲۴، برابر ۴۷۰۹ بایت است؛ سقف موجود ۷۰۰۰ بایت بدون تغییر ماند. همهٔ قراردادهای قدیمی نیز در همان بودجه جا شدند؛ جزئیات در `recovery-version-metadata-check.json`.

فقط metadata آماده‌شدهٔ هماهنگ‌کننده در `live-before.json`، `old-runtime-full-proof.json` و `rollback-frozen.json` خوانده شد. مقایسهٔ محلی مستقل تأیید کرد هویت ثابت و مجموعهٔ مسیرها/migrationها دقیقاً با metadata منجمد هماهنگ‌کننده یکسان‌اند: ۳۸ مسیر receipt و ۹۶ فایل runtime. آمار ۱۷۲ جدول، integrity=ok و FK0، شواهد قبلی هماهنگ‌کننده‌اند و این عامل آن‌ها را زنده دوباره اندازه‌گیری نکرد.

محدودهٔ باقیمانده: root مسئول بازبینی مستقل، full unit/browser، typecheck/build نهایی، master/push/publisher، backup/restore و rollback عملیاتی است. بازیابی قدیمی عمداً schema دارای ۱۱۶/۱۱۷ را نمی‌پذیرد؛ مجوز rollback پس از نامزد به proof حفظ دادهٔ جدا و محدود نیاز دارد. این عامل هیچ API خارجی، DB زنده، داده یا نشست خصوصی، production، push یا deploy را لمس نکرد، آزمون کامل اجرا نکرد و هیچ Bead را نبست. فایل برنامهٔ هماهنگ‌کننده و helperهای عملیاتی خارج از محدوده باقی ماندند.

در ثبت شواهد، بررسی diff پایان خط CRLF را به‌صورت whitespace گزارش کرد؛ فقط پایان خط فایل‌های متنی به LF یکسان و فاصلهٔ انتهای خط حذف شد و محتوای نتیجه‌ها ثابت ماند. بررسی مجدد diff شواهد پاک است.

</div>
