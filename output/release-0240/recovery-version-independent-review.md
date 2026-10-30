<div dir="rtl" style="font-family:Vazir; text-align:right">

# بازبینی مستقل قرارداد بازیابی و نسخهٔ ۰٫۲۴٫۰

نتیجهٔ انطباق با مشخصات: **PASS**. نتیجهٔ کیفیت: **PASS**. یافتهٔ قابل اقدام P1، P2 یا P3: **صفر**. این نتیجه فقط Task2 را پوشش می‌دهد؛ مجوز عبور از گیت‌های نهایی یا پذیرش انتشار زنده نیست.

دامنهٔ بررسی، diff کامل `2cd26db76ebb4c3b215af30e96f6f80b20c3eb00..82263cdf93f43ca60ddc391d6f7850c37d86da31`، متن کامل brief و گزارش عامل بود. HEAD هنگام بررسی `0073c106b4cc191262d4a4d34d1a9a35055b635f` بود؛ commit اخیر فقط شش فایل شواهد Task2 را اضافه کرده است. فایل برنامهٔ خارج از دامنه دست‌نخورده ماند. guard متعلق به Task1 دوباره بازبینی نشد.

## انطباق با مشخصات

- در `scripts/lib/liara-release-recovery.mjs:56–67`، افزوده‌های ۱۱۴/۱۱۵ به‌صورت literal مستقل از manifest نامزد تعریف شده‌اند. baseline جاری دقیقاً `0.23.1 / ac0569505b15bcde87ffca0a610cbb5a8c0681c2`، شامل ۳۸ مسیر و ۳۰ شناسهٔ migration و سقف ۱۱۵ است.
- قراردادها از متن واقعی `recoveryProofScript` جاری و ماژول پایه استخراج و با assertion مستقل مقایسه شدند: قراردادهای `0.22.95`، `0.22.97`، `0.22.98`، `0.22.99` و `0.22.100` بدون تغییر باقی‌اند. آزمون صریح تاریخی ۱۰۰ در `tests/liara-release-recovery.test.mjs:155` حفظ شده است.
- مقایسهٔ مستقل با metadata آماده‌شدهٔ هماهنگ‌کننده در `live-before.json`، `old-runtime-full-proof.json` و `rollback-frozen.json` موفق بود: مسیرها و ترتیب شناسه‌های migration دقیقاً برابر، commit و receipt SHA256 برابر، ۳۸ هش receipt و تمام ۹۶ هش runtime در نقشهٔ فایل منجمد برابرند. این بررسی فایل‌های DB یا نشست خصوصی را باز نکرد.
- سقف ۱۱۵ برای proof قدیمی حفظ شده است؛ migration یا ادعای مسیرهای واقعی `0116-audit-report-keyset` و `0117-monthly-plan-product` رد می‌شوند. راه بازیابی پس از dispatch/finalization به این قرارداد اضافه نشده است. rollback پس از نامزد همچنان به proof حفظ دادهٔ جدا و محدود در مسئولیت root نیاز دارد.
- تنها نسخه‌های جاری در `package.json:3` و `app/page.tsx:193` به `0.24.0` تغییر کرده‌اند. manifest عمومی نسخه ندارد؛ service worker تنها push را مدیریت می‌کند و cache نسخه‌دار ندارد؛ package مستقل host نسخهٔ برنامه ندارد؛ lockfile نیز نسخهٔ ریشهٔ برنامه ندارد. جایگزینی گستردهٔ تاریخچه یا قراردادهای قبلی انجام نشده است.

## کیفیت و شواهد تازهٔ بازبین

- دستور `node --test --test-concurrency=2 --test-name-pattern=accepted0231 tests/liara-release-recovery.test.mjs` اجرا شد: **۵ موفق، صفر شکست، صفر کنارگذاری**؛ ۱۲۳۲٫۵۷۰۷ میلی‌ثانیه. آزمون‌ها از SQLite واقعی موقت استفاده می‌کنند و commit جعلی، hash نامعتبر یا متفاوت، backup تأییدنشده، حذف ۱۱۵، محیط نامعتبر، تغییر runtime/schema، proof نامعتبر و ۱۱۶/۱۱۷ را پوشش می‌دهند. probe سریال‌شده در VM با مسیرهای redirectشده به fixture اجرا شد و دو مقدار enabled مجاز را پذیرفت؛ دو marker نامزد را رد کرد (`tests/liara-release-recovery.test.mjs:166–234`).
- دستور `node --test --test-concurrency=2 --test-name-pattern='shows one human-readable application version' tests/rendered-html.test.mjs` اجرا شد: **۱ موفق، صفر شکست**؛ ۹۹٫۷۴۶۶ میلی‌ثانیه. نسخهٔ package با نسخهٔ نمای ورود و ERP سازگار است.
- بودجهٔ فرمان احراز‌شده مستقلاً محاسبه شد: ۰٫۲۳٫۱ برابر **۴۷۰۹ بایت** با رزرو token به طول ۱۰۲۴، حداکثر همهٔ قراردادها **۴۷۱۱ بایت**، پایین‌تر از سقف بدون تغییر **۷۰۰۰ بایت**. خود `liara-maintenance-command.mjs` با پایه یکسان است.
- توابع `captureRecoveryProof` و `recoverOldRuntime` در import مستقل نسخهٔ پایه و جاری با `toString()` یکسان بودند؛ diff کامل تأیید می‌کند `proofIdentity` و سریال‌سازی نیز تغییر نکرده‌اند. بنابراین کنترل‌های receipt/hash/backup/integrity/FK/migration و منع بازیابی پس از dispatch/finalization تضعیف نشده‌اند.
- `git diff --check 2cd26db7..82263cdf` خروجی خطا نداشت. خروجی RED ثبت‌شده مستقیماً بررسی شد: پنج شکست واقعی `RECOVERY_VERSION` یا `RECOVERY_PROBE_ARGUMENTS` پیش از افزودن قرارداد، نه خطای setup. بازبین کد را برای تکرار RED جابه‌جا نکرد.
- شواهد ثبت‌شدهٔ عامل نیز خوانده شد: مجموعهٔ محدود recovery/intent/gates/publisher با **۳۹ موفق، صفر شکست** و آزمون نسخه با **۱ موفق**؛ این اعداد با بازاجرای مستقل بازبین جمع نمی‌شوند. اجرای کامل واحدها تکرار نشد.

## حدود نتیجه

این بازبینی محلی و محدود است. metadata زندهٔ قبلاً تأییدشدهٔ root مبنای تطبیق بود و اندازه‌گیری تازهٔ زنده انجام نشد. TypeScript، build، full unit، browser، CI، backup/restore عملیاتی، توقف/فعال‌سازی، ادغام، push، انتشار و پذیرش زنده در مسئولیت root باقی‌اند. بازبین هیچ API خارجی، DB زنده، دادهٔ تجاری، نشست خصوصی یا production را لمس نکرد، کد اجرایی را تغییر نداد و هیچ Bead را نبست.

</div>
