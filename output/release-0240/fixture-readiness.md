<div dir="rtl" style="font-family:Vazir,sans-serif;text-align:right">

# آمادگی ورودی‌های خصوصی آزمون انتشار ۰٫۲۴٫۰

تاریخ بررسی: ۲۰۲۶-۱۰-۳۰. دامنه: فقط خواندن فایل آزمون، موجودی مسیرها و SHA256؛ هیچ آزمون، اتصال شبکه، کپی بانک، بازکردن SQLite، نوشتن داده یا تغییر کد انجام نشد. تنها خروجی جدید همین گزارش است. داده سطری، اطلاعات شخصی و اعتبارنامه در گزارش نیست.

نتیجه: همه ورودی‌های تاریخی لازم برای ۱۸ کنارگذاری خصوصی واحد، پنج کنارگذاری مرورگر و سه شکست ناشی از فایل مفقود در دو فایل مرورگر، در مسیرهای محلی دیگر پیدا شدند. وجود ورودی به معنی موفقیت آزمون نیست. کنارگذاری نوزدهم واحد مربوط به آماده‌سازی آزمایش مصنوعی Liara است و مستقل می‌ماند.

## مسیرهای پایه

- `R = C:/Users/milad/.codex/worktrees/reports-apk4/BPA ERP/` مقصد.
- `M = C:/Users/milad/Documents/BPA ERP Main/` منبع تاریخی.
- `W = C:/Users/milad/.codex/worktrees/production-warehouse/BPA ERP/` منبع تاریخی.
- همه مسیرهای نسبی جدول‌ها زیر این پایه‌ها هستند. مقصد هر فایل دقیقاً همان مسیر نسبی زیر R است؛ نسخه تازه تولید جایگزین هیچ‌کدام نمی‌شود.

## حداقل ورودی‌ها و هویت تأییدشده

|پایه|مسیر نسبی منبع و مقصد|SHA256|حد هویت|
|---|---|---|---|
|M|`output/items1-4-copy/source.sqlite`|`6bf9e4cd2b1d12309d29e92c8eaa1e94e7b294308a4e6e81ed6f7b3d769cec3c`|هش صریح آزمون BOM-stage تطابق دارد|
|M|`output/liara-migration/release-0.22.68-offinstance-1792964455781/restored/erp.sqlite`|`9403889b9c41bb0af4400544bb63118682d34d938a07f3a32bc15a0497669f98`|هش صریح ready-copy تطابق دارد|
|M|`output/liara-migration/release-0.22.70-offinstance-1792970450644/restored/erp.sqlite`|`27a6fec375b5323f02f0f6d3868fe9ed5b5875a995df369164e43f774ec8122f`|مسیر تاریخی دقیق statistics؛ آزمون هش ثابت ندارد|
|W|`output/liara-migration/release-0.22.71-offinstance-1792990285238/restored/erp.sqlite`|`5b2d936e476ef74d8639707bb92a05ca5854bebead36ef731043a967d1f14d9f`|نسخه M هم بایت‌به‌بایت یکسان است|
|W|`output/liara-migration/release-0.22.72-offinstance-1792995417978/restored/erp.sqlite`|`c814bc2115c1b2827d74e521c4a3a7f1669cda3c715ea9a3e44b99eb87cf089c`|نسخه M هم بایت‌به‌بایت یکسان است|
|M|`output/liara-migration/release-0.22.73-offinstance-1793038303585/restored/erp.sqlite`|`fe4fc61e3a533b2779816f85e826a70590f5ed4811a6200b9f045894be40aa2e`|هش صریح physical-flow تطابق دارد|
|W|`output/raw-stock-20261027/dry-run.sqlite`|`3f91cce7d47593d04163081b414aff9d3f617f3a97de7d6daf74538b210c97c6`|مسیر تاریخی دقیق purchase-custody؛ آزمون هش ثابت ندارد|
|W|`output/azizi-statistics-02271/module-audit/matrix.json`|`48eafbfad09c335cfd4c5c03b21373a023d30bff600250438a3c3eb65f23a015`|نسخه M یکسان|
|W|`output/azizi-statistics-02271/module-audit/ui-data.json`|`187e2b803d147ecf49af70e58e1900a6b64081a2832083d731d4da36cb4e8632`|نسخه M یکسان|
|W|`output/azizi-statistics-02271/daily-audit/ui-context.json`|`3882e97bcc41990f180f7c2277e770f13a7a83b33587778d1daca184e25f57ff`|نسخه M یکسان|
|W|`output/production-package-20261027/before-source-hashes.json`|`5b2cbfb778b22fde4c5ea04d845ca861ea0b9c27a3392347903809d464ac9d21`|head=`b73feeb1efaba34aaf855019264ceafd31a4d07d` و محتوای assembly-flow در Git مقصد موجود است|

فایل baseline در M هش متفاوت `8caf3d96c6ee88c43ad1a0e4147703a2b69b37bf72547c6c1fc1059cce42ad62` و head=`9a3b34f9df479735fce329add8b0e935f3884e80` دارد؛ هر دو به assembly-flow با هش `61a34fa49b5a6cc5b0056fe17a1fe84b903b8ebb692ff4f33ac48eeb2e8419a0` اشاره می‌کنند. `git show` در مقصد برای هر دو head وجود و تطابق محتوا را تأیید کرد. برای حداقل کپی یک نسخه W کافی است؛ فایل‌ها نباید ادغام یا بازتولید شوند.

فایل‌های WAL همراه منابع منتخب M و W بررسی شدند: هر شش WAL موجود صفر بایت‌اند؛ SHMها ۳۲۷۶۸ بایت‌اند؛ منبع .72 این sidecarها را ندارد. برنامه آزمون خود فایل پایه SQLite را کپی می‌کند. sidecarها نباید به مقصد منتقل شوند؛ هش پایه پیش و پس از کپی و کل آزمون دوباره کنترل شود. این بررسی، integrity-check بانک نبود.

## نگاشت آزمون‌ها

|فایل آزمون واحد|تعداد کنارگذاری قبلی|ورودی لازم|
|---|---:|---|
|`tests/operational-module-choices.test.mjs`|۵|.72|
|`tests/physical-flow-copy.test.mjs`|۱|.73 با هش ثابت|
|`tests/production-mode-parity-api.test.mjs`|۳|.71 + ui-data + daily ui-context|
|`tests/production-package-modules.test.mjs`|۵|.72 + before-source-hashes و head محلی Git|
|`tests/production-statistics-api.test.mjs`|۲|.70 + matrix|
|`tests/production-optional-consumption-api.test.mjs`|۱|.71|
|`tests/purchase-cleanroom-custody-api.test.mjs`|۱|raw-stock dry-run|
|`tests/liara-trial.test.mjs`|۱ مستقل|`output/liara-trial/context/manifest.json` و خروجی آماده‌سازی مصنوعی پس از build معتبر؛ خارج از کپی تاریخی|

نام کامل ۱۹ مورد در `output/reports-apk4/final-unit-summary.json` بخش skipDetails ثبت است. پس از حضور .71، آزمون `portable API daily applied edit and duplicate cancel compensate once without raw BOM double use` در optional-consumption به‌صورت طراحی‌شده کنار گذاشته می‌شود؛ بنابراین از تعداد کلی skip برای شمارش پوشش تازه استفاده نشود. برای اجرای پوشش مصنوعی آن فایل جداگانه می‌توان `BPA_STATS_PORTABLE_FIXTURE=1` را فقط در همان فرایند تنظیم کرد؛ اجرای خصوصی باید بدون این متغیر باشد.

|فایل مرورگر|وضعیت قبلی خصوصی|ورودی لازم|
|---|---|---|
|`tests/bom-stage.browser.test.mjs`|۱ شکست ENOENT|BOM-stage source با هش ثابت|
|`tests/ready-product-packing.browser.test.mjs`|۲ شکست ENOENT|.68 با هش ثابت|
|`tests/azizi-statistics.browser.test.mjs`|۱ کنارگذاری|.71 + هر سه JSON Azizi|
|`tests/operational-module-choices.browser.test.mjs`|۱ کنارگذاری|.72 + هر سه JSON Azizi|
|`tests/physical-mode.browser.test.mjs`|۱ کنارگذاری|ui-data + daily ui-context؛ فقط context خوانده می‌شود|
|`tests/production-mode-parity.browser.test.mjs`|۱ کنارگذاری|ui-data + daily ui-context؛ فقط context خوانده می‌شود|
|`tests/production-package-modules.browser.test.mjs`|۱ کنارگذاری|.71 + هر سه JSON Azizi|

وضعیت قبلی از `output/reports-apk4/browser-final/summary.json` و لاگ دو فایل مفقود تأیید شد؛ شکست‌های دیگر مرورگر خارج از این ممیزی هستند.

## مدرک جداسازی نوشتن از اصل

- BOM-stage در خط ۷ ابتدا copyFile به `output/bom-stage-02262/current-schema-copy.sqlite` می‌زند؛ migration فقط روی کپی و projection روی کپی readonly است؛ خط ۱۰ هش اصل را می‌سنجد. مسیر جایگزین معتبر `BPA_BOM_STAGE_SOURCE` است.
- ready-product-packing در خطوط ۱۲–۱۵ و ۳۶–۳۹ هش .68 را کنترل و برای هر عرض فایل browser/editor-copy می‌سازد؛ DatabaseSync فقط همان کپی را باز می‌کند. اصل در پایان هر مورد دوباره هش می‌شود. `BPA_READY_COPY_SOURCE` می‌تواند مسیر مطلق همان .68 باشد.
- physical-flow fixture در خطوط ۱۸–۲۱ هش ثابت .73 را کنترل، پوشه run تازه می‌سازد و سپس DatabaseSync را روی copy.sqlite باز می‌کند؛ در انتها هش اصل کنترل و شبکه در fixture غیرفعال است.
- operational-modules fixture خط ۸ پیش از DatabaseSync کپی می‌کند؛ statistics و optional-consumption خط ۲۱ پیش از DatabaseSync به temp کپی می‌کنند؛ parity fixture خطوط ۱۰–۱۱ به temp کپی می‌کند؛ azizi-statistics fixture خط ۹ پیش از migration یا تغییر موجودی کپی می‌کند؛ purchase-custody خط ۶۱ پیش از migration کپی می‌کند. عملیات واقعی هر آزمون روی این کپی‌هاست. همه این fixtureها اصل را فقط با خواندن فایل/هش لمس می‌کنند.
- JSONهای context خوانده و در حافظه مصرف می‌شوند. اصل داده و master تاریخی برای آماده‌سازی نباید تغییر کند. seed یا پیش‌نیاز مصنوعی موجود در کد آزمون صرفاً در کپی آزمون اجرا می‌شود و پذیرش کارخانه نیست.

## برنامه حداقلی تحویل به اجراکننده

۱. ۱۱ فایل جدول اول را بدون overwrite مقصد موجود و فقط به همان مسیر نسبی زیر R کپی کند؛ برای BOM-stage و .68 می‌تواند به‌جای کپی از دو متغیر مسیر مطلق استفاده کند. هیچ پوشه کامل، credentials، private proof، sidecar، فایل بانک جدید یا داده ساختگی لازم نیست.

۲. پیش از هر کپی، هش منبع را با جدول کنترل و بلافاصله هش مقصد و دوباره منبع را تطبیق دهد؛ در پایان همه آزمون‌ها manifest هش تمام این ورودی‌ها را دوباره مقایسه کند. کپی یا آزمون در این ممیزی اجرا نشده است.

۳. اجرای خصوصی با `BPA_STATS_PORTABLE_FIXTURE` خاموش باشد. نام و تعداد موارد خصوصی اجراشده، خطاها و کنارگذاری‌ها جدا از حالت portable ثبت شود؛ نتیجه از روی وجود فایل حدس زده نشود.

۴. برای Liara-trial آماده‌سازی مصنوعیِ تازه و build معتبر لازم است؛ وضعیت فعلی آن از این ممیزی تأیید نشده و هیچ artefact قدیمی تولیدی جایگزینش نمی‌شود. هیچ ورودی تاریخی خصوصیِ مفقودِ حل‌نشده در دامنه بالا باقی نماند؛ این جمله موفقیت آزمون یا آمادگی انتشار را تأیید نمی‌کند.

</div>
