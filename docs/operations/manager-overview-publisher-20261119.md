# ناشر محدود خانه و گزارش‌ها — ۲۸ آبان ۱۴۰۵

این ناشر فقط انتشار کد از مبنای فعال ۰٫۴۱٫۳۰ به ۰٫۴۱٫۳۱ را می‌پذیرد. تغییر داده، SQL، schema، مجوز، تنظیمات، دیسک، هزینه و بازیابی بانک تولید مجاز نیست. کارت همان `bpa_erp-apk.7.3.2` است. هیچ push بخشی از مسیر زیر نیست.

## تصمیم جاری مالک

میلاد در همین ادامهٔ ۱۹ نوامبر گفت:

> backup o veleshkon , 21 shekasto baresi kon , ok shod enteshar bede tamum she

بنابراین فقط شرط بکاپ و بازیابی مستقل **برای همین انتشار کد ۰٫۴۱٫۳۱** کنار گذاشته شد. شیء ثابت `ownerBackupWaiver` در قرارداد، app، origin، نسخه، شناسهٔ مبنا، متن اجازه و حفظ کارهای روزانهٔ بکاپ را دقیق ثبت می‌کند. recipe باید همان شیء کامل را داشته باشد؛ true، متن دلخواه، نسخهٔ دیگر، مبنای دیگر و اجازهٔ بازیابی تولید رد می‌شوند. هم‌زمان‌دادن waiver و پوشهٔ بکاپ نیز رد می‌شود. این استثنا در intent و رسید نهایی bind و ثبت می‌شود. در این مسیر هیچ فایل بکاپی خوانده یا بازیابی نمی‌شود. مسیر پیش‌فرض بدون waiver همچنان مدرک مستقل بکاپ را لازم می‌داند و آزمون‌های قبلی آن حذف نشده‌اند.

## مبنا و محدودهٔ تغییر

مبنای مستقل `publisher-final-live-baseline.json` با SHA ثابت و manifest مستقل ثابت pin شده است؛ stage آن ۲۳۸ فایل دارد. خواندن تازهٔ مستقل در `review/home-reports/ada-publisher-live-baseline.json` دوباره همان release، نسخه، Node واقعی ۲۴٫۲۱٫۰ و تمام ۲۳۸ فایل را بدون اختلاف تأیید کرد. قفل‌های انتشار و maintenance غایب بودند؛ ظرفیت ۴۹ از سقف۵۰ و builder فعلی بدون تغییر هزینه مشاهده شد. این مشاهده رزرو ظرفیت نیست و ناشر بلافاصله پیش از dispatch دوباره کنترل می‌کند.

allowlist منبع شامل فایل‌های مشخص خانه/گزارش‌ها، roster واقعی build، افزایش نسخه و دو اصلاح محدود مرز draft در `InjectionMaterialRequestsPanel` و `ProductionSupplyPanel` است. اجازهٔ دو فرم توسط Ada فقط برای بستن شکست‌های واقعی فرم با قرارداد existing داده شد؛ سیاست یا قواعد تجاری تغییر نمی‌کند. تمام hashهای runtime source شامل این دو مؤلفه‌اند.

در artifact فقط `routes.mjs`، نسخهٔ `private-config.json` و assetهای خروجی build می‌توانند فرق کنند. تنها مسیر تازه `/api/manager-overview` با GET است؛ قرارداد روش تمام APIهای قبلی ثابت می‌ماند. `application-jobs.mjs` و همهٔ runtime/SQL دیگر دقیقاً از مبنای پذیرفته‌شده کنترل می‌شوند. نسخهٔ package و نسخهٔ قابل‌مشاهدهٔ صفحه و config بسته همگی باید ۰٫۴۱٫۳۱ باشند.

## بازبینی یافته‌های ناشر

| یافته | کنترل موجود و شاهد مستقل |
|---|---|
| PR01 | SHA معتبر config/env در هر دو طرف لازم است؛ نبودن هم‌زمان اثر انگشت‌ها نیز در آزمون منفی رد می‌شود. |
| PR02 | فقط دو metadata مخفی قبلی مجازند؛ فایل/پوشهٔ مخفی اضافه، fixture، source map، فایل خصوصی و symlink رد می‌شوند. GET metadata باید دقیقاً ۴۰۴ با بدنهٔ خالی باشد؛ hash ذخیره‌شده نیز کنترل می‌شود. |
| PR03 | مسیر پیش‌فرض همچنان restored=true و readback محلی می‌خواهد. استثنای جدید فقط اجازهٔ دقیق مالک برای همین انتشار است و مدرک موفق بکاپ ساخته نمی‌شود. |
| PR04 | مقایسهٔ stage با مبنای pinشده بر اساس مسیر و بایت است و ترتیب کلیدهای JSON اثری ندارد؛ کمبود، اضافه و hash متفاوت رد می‌شوند. |
| PR05 | canonical از runtime مبنای مستقل، generator واقعی routes/jobs و dist واقعی ساخته می‌شود؛ کپی artifact به خودش مبنای مقایسه نیست. آزمون دست‌کاری asset/routes و آزمون واقعی آرشیو مستقل برقرار است. |
| PR06 | hash ناشر و helperهای واقعی، uploader و lockfile وابستگی CLI در intent فریز می‌شود؛ source، artifact، publisher، archive و rollback archive جدا بازسنجی می‌شوند. |
| PR07 | inventory واقعی Git، sourceهای runtime ردیابی‌نشده یا کد ignored را رد می‌کند؛ آزمون از مخزن موقت واقعی با ignored.ts و untracked.ts استفاده می‌کند. |
| PR08 | dispatch یک‌باره، ثبت durable پیش از POST، بازخوانی قفل‌های bound پس از upload، کنترل schema، verify دقیق release، receipt خصوصی با UID سرویس و readback و سپس آزادسازی قفل وجود دارند. شکست هر مرحله قفل را حفظ می‌کند و retry خودکار وجود ندارد. آرشیو code-only مبنای فعلی جدا ساخته و بازخوانی می‌شود؛ rollback تولید یا DB اجرا نشده است. |
| PR09 | package و APP_VERSION هر دو باید نسخهٔ۳۱ باشند؛ وجود package جدید با برچسب صفحهٔ قدیمی رد می‌شود. |
| gateSourceBinding | هر چهار receipt به commit، تمام runtime sourceها، artifact، runtime Node، exit، زمان و log hash bind می‌شود. شکست، ناقص‌بودن، commit/asset دیگر و چهار فایل نامربوط رد می‌شوند؛ receipt گیت باید تمام آزمون‌ها را بدون شکست/کنارگذاری گزارش کند. |

آزمون‌های تازهٔ adapter واقعی exact-release علاوه بر state machine، شناسهٔ جاری، latest، message، tag، شناسهٔ پاسخ مستقیم و config/env را کنترل می‌کنند. آزمون آرشیو، محتوای خود tar.gz را پس از تغییر stage می‌خواند و بایت تغییریافته، فایل اضافه و ورودی تکراری را رد می‌کند.

شواهد بررسی منبع و تست، پذیرش نهایی package یا انتشار نیستند. receipt تفصیلی بازبینی و وضعیت باقی‌مانده در `review/home-reports/ada-publisher-review.json` ثبت می‌شود.

## قرارداد شواهد نهایی

recipe به چهار فایل JSON محلی زیر `review/home-reports/` با مسیر و SHA اشاره می‌کند: `build`، `typecheck`، `release` و `browser`. هرکدام شامل این فیلدهاست:

```text
kind, sourceCommit, runtimeSourceHashes, artifactSha256, complete=true,
incomplete=false, exitCode=0, node=v24.21.0, at, log, logSha256
```

build علاوه بر این `distManifestSha256` دارد. release شامل `tests > 0`, `pass === tests`, `fail=0`, `skipped=0` است؛ عدد یا زمانِ اجرای قبلی به اجرای تازه نسبت داده نمی‌شود. browser باید سطح `OpenMausBot Browser`، سه عرض۱۴۴۰/۳۹۰/۳۶۰ و بررسی‌های home/production/obstacles/month/product/search/sort/card-filter-count/source-details/back-forward/focus/keyboard/drawer-escape/loading/empty/error/partial/limited-role/local-vazir/palette را واقعاً ثبت کند. تصویرهای hashشده شامل نماهای home، production، obstacles و mobile هستند.

اگر ابزار resize سطح اصلی در دسترس نبود و عرض‌ها با iframe هم‌مبدأ واقعی بررسی شدند، receipt باید صریحاً `viewportMethod=same-origin-iframe`، `topViewport={width:1280,height:720}`، `measuredLayoutWidths=[1440,390,360]` و جملهٔ زیر را داشته باشد؛ عرض iframe به عرض مرورگر اصلی نسبت داده نمی‌شود:

```text
Widths are actual iframe layout viewports; the top-level Browser viewport was 1280x720.
```

## ترتیب اجرا پس از تثبیت منبع

۱. تمام اصلاح‌های مصوب تثبیت، نسخهٔ package و صفحه فقط یک patch افزایش و فایل‌های مشخص source/tests/docs/publisher commit شوند؛ review، خروجی build و فایل خصوصی stage نشوند. پس از این مرحله hashها و commit نهایی ثبت شوند.

۲. گیت واقعی `verify:release` روی Node۲۴٫۲۱٫۰ با exit واقعی اجرا شود؛ build/typecheck/release و مرورگر به همان source نسبت داده شوند. گیت قطع‌شده، شکست‌دار یا بدون رسید PASS نیست.

۳. با generator موجود، stage محلی نسخهٔ۳۱ آماده شود و manifest آن با خروجی build و canonical bind شود. چهار receipt نهایی با log/hash واقعی و recipe شامل `reviewedSourceHashes`، `artifactSha256`، `baselineManifestSha256` و `backupWaiver` دقیق نوشته شوند. این مرحله هیچ فرمان تولیدی ندارد.

۴. دستورهای `validate-recipe <recipe>` و سپس `prepare <recipe>` در `scripts/publish-manager-overview.mjs` اجرا شوند. prepare فقط context/قفل/runtime زنده را می‌خواند و بسته و rollback archive را محلی می‌سازد؛ id کامل و directory خروجی برای بازبینی Ada لازم است.

۵. بعد از بازبینی id/source/artifact/publisher با Ada، `dispatch <directory> <id>` فقط یک بار اجرا شود. هیچ retry کور پس از قطع ارتباط مجاز نیست؛ receiptهای directory و شناسهٔ دقیق ارائه‌دهنده باید خوانده شوند.

۶. `verify <directory> <id>` وضعیت همان شناسه را یک بار می‌خواند. اگر هنوز READY نیست، قفل‌ها حفظ و نتیجه pending گزارش می‌شود؛ loop یا sleep ندارد. وقتی READY شد، runtime/schema/اثر انگشت داده/asset/auth/رسید و مالکیت قفل‌ها کنترل و فقط در موفقیت کامل قفل آزاد و readback می‌شود.

۷. پذیرش واقعی رابط منتشرشده جدا از گیت محلی ثبت می‌شود. نسخه، commit، شناسهٔ ارائه‌دهنده، وضعیت انتشار و محدودیت‌های پذیرش در گزارش نهایی از هم جدا هستند. اختلال یا تغییر همزمان کسب‌وکار نتیجهٔ موفق خودکار نمی‌گیرد؛ DB بازنویسی نمی‌شود.
