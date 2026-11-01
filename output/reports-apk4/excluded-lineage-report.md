<div dir="rtl" style="font-family: Vazir; text-align: right">

# اصلاح هویت معتبر در تشخیص خارج از فیلتر

کارت `bpa_erp-apk.4.2.4`؛ تاریخ ۲۰۲۶/۱۰/۳۰؛ فقط محلی و با دادهٔ ساختگی. کارت باز می‌ماند؛ تأیید انتشار یا پذیرش زنده نیست.

مبنای شروع `b6d5fcaf`، پس از تغییر پذیرفته‌شدهٔ شناسهٔ صریح برنامه در `3cf77afb`. شاخه `codex/reports-apk4`. کامیت پیاده‌سازی و تست `70c0413`؛ گزارش و شواهد در کامیت بعدی با عنوان `docs(reports): record excluded diagnostic resolver evidence` ثبت می‌شوند.

## نتیجه و دامنهٔ دقیق

در `readPlanKpis`، هر مسئلهٔ هویت محصول پیش از شرط خروج از فیلتر، همان `product_id` و `product_resolution` محاسبه‌شدهٔ resolver را همراه با `product_lineage` موجود دریافت می‌کند. `scopeSheets` این نتیجهٔ معتبر را مصرف می‌کند. resolver، SQL، محاسبهٔ جمع، فهرست گزینه‌ها، شرط فیلتر، ماه، ترتیب برنامه‌ها و ستون‌های Excel تغییر نکرده‌اند.

برای برنامهٔ تاریخی با والد معتبر A و دستور B، هویت منتخب A و مبنا `plan_bom` می‌ماند و تعارض همچنان گزارش می‌شود. برای برنامهٔ جدید با شناسهٔ صریح A و دستور متعارض B، resolver پیشین همچنان هویت را `null / unresolved` برمی‌گرداند. کلاینت هیچ نام یا شناسهٔ خام را به هویت منتخب تبدیل نمی‌کند. پاسخ قدیمی بدون فیلدهای تازه همچنان با پیش‌فرض نامشخص صادر می‌شود.

نوع DTO مسائل گزارش سه فیلد اختیاری فوق را ثبت می‌کند؛ نوع lineage نیز شناسهٔ صریح خام و شناسهٔ صریح اعتبارسنجی‌شدهٔ موجود را ثبت می‌کند. تغییر رابط کاربر، schema یا migration در این اصلاح وجود ندارد.

## تمایز ستون موجود و شناسهٔ خام

ستون‌های موجود شیت «ردیابی هویت محصول» دقیقاً حفظ شدند: شناسه برنامه، مبنای هویت، شناسه محصول منتخب، BOM خود برنامه، محصول BOM برنامه، شناسه دستور واقعی، BOM دستور، محصول BOM دستور، سازگاری ارتباط.

«محصول BOM برنامه» از `parent_product_id` معتبر و «محصول BOM دستور» از `child_orders[].product_id` معتبر می‌آید. شناسهٔ خام dangling فقط در DTOهای موجود `parent_bom_product_id` و `child_orders[].bom_product_id` حفظ می‌شود؛ ستون تازه‌ای برای آن ایجاد نشده است. این تفسیر در هماهنگی با مسئول کار تأیید شد. برای `DANGLING -> missing-master`، مقدار خام دقیقاً `missing-master` است، مقدار معتبر null و ستون محصول مربوط در Excel خالی است؛ هرگز `missing-master` به‌عنوان محصول منتخب ثبت نمی‌شود.

## سناریوها و نتیجهٔ resolver/Excel

تمام سناریوها SQLite مستقل در حافظه، محصول‌های A/B با نام کاملاً یکسان، برنامهٔ BASE متعلق به B و برنامهٔ CASE خارج از فیلتر B دارند. برای هر سناریو یک تست DTO و یک تست واقعی Excel وجود دارد.

| سناریو | والد / دستور | منتخب و مبنا پس از اصلاح | وضعیت پیش از اصلاح در Excel | منشأ خام و معتبر | cohort_complete فیلتر B |
| --- | --- | --- | --- | --- | --- |
| parent-conflict | RA(A) / RB(B)، تاریخی | A / plan_bom | نامشخص / unresolved | والد A/A؛ دستور B/B | false |
| missing-parent-child | MISSING / RA(A) | A / child_order_bom | نامشخص / unresolved | والد null/null؛ دستور A/A | true |
| dangling-parent-child | DANGLING / RA(A) | A / child_order_bom | نامشخص / unresolved | والد missing-master/null؛ دستور A/A | true |
| missing-parent-unknown | MISSING / بدون دستور | null / unresolved | همان نامشخص | والد null/null | false |
| dangling-parent-unknown | DANGLING / بدون دستور | null / unresolved | همان نامشخص | والد missing-master/null | false |
| dangling-child | RA(A) / DANGLING | A / plan_bom | نامشخص / unresolved | والد A/A؛ دستور missing-master/null | false |
| explicit-conflict | شناسهٔ صریح A، RA(A) / RB(B) | null / unresolved | همان نامشخص | explicit خام/معتبر A/A؛ والد A/A؛ دستور B/B | false |

در ستون «خام و معتبر»، مقدار نخست شناسهٔ خام BOM و مقدار دوم شناسهٔ موجود در master است. در تمام موارد، `complete=false` و رفتار `cohort_complete` پیشین حفظ شده است؛ معتبر بودن هویت مشتق‌شده از فرزند با کامل بودن همهٔ منشأها یکسان فرض نمی‌شود.

## حفاظت از جمع و فیلتر

پیش و پس از اصلاح، هفت سناریوی اصلاح‌شده با انتظارات عددی ثابت بررسی شدند:

- فیلتر `period=1405/08&product_id=B`: فقط BASE؛ `plan_count=1`, `target=20`, `produced=7`, `produced_in_period=7`.
- بدون فیلتر محصول: BASE و CASE؛ `plan_count=2`, `target=30`, `produced=10`, `produced_in_period=10`.
- خروجی پیش‌فرض واقعی Excel: BASE با اعداد ۲۰/۷/۷ و CASE با ۱۰/۳/۳؛ اعداد واقعاً numeric هستند، نه متن.
- ردیف تشخیصی CASE در خروجی فیلترشده و بدون فیلتر، هویت و منشأ یکسان دارد؛ فقط عضویت آن در شیت عددی تغییر می‌کند.
- پیش از/پس از خواندن گزارش، ردیف‌های برنامهٔ SQLite برابرند. تست‌های موجود گزارش نیز حفاظت فایل SQLite، ورود/مجوز و شکست بدون تعمیر schema را دوباره گذراندند.
- تست‌های موجود، مرز ماه، معوقه، بیش از ۲۰۰ ردیف، مقدار نامعتبر و شناسهٔ صریح/تاریخی را پوشش می‌دهند. جمع‌های پذیرفته‌شدهٔ قبلی ۱۴/۴۸۰۷۲/۱۳۴۰۹ و با معوقه ۱۵/۵۶۰۷۲/۱۴۴۰۹ همچنان موفق‌اند.

## TDD و فرمان‌های دقیق

پیش از هر تغییر production، تست جدید اجرا شد. گزارش نهایی RED در `excluded-lineage-red.log`: **۱۴ تست، ۳ موفق، ۱۱ شکست موردانتظار، صفر skip/cancel**؛ شکست API از `undefined` به‌جای A یا null و شکست binary Excel از «هویت محصول نامشخص» به‌جای مبنای معتبر بود. سه حالت واقعاً نامشخصِ Excel از ابتدا موفق بودند.

اجرای اولیه در `excluded-lineage-red-initial.log` یک سناریوی اضافی ماه نامعتبر هم داشت: ۱۶ تست، ۳ موفق/۱۳ شکست. دو شکست اضافه ناشی از انتظار نادرست تست دربارهٔ پنهان‌سازی مسئلهٔ ماه برای محصول معلوم خارج از فیلتر بود. آن سناریوی خارج از دامنه حذف شد؛ بدون تغییر production، RED اصلاح‌شدهٔ بالا دوباره ۱۱ شکست واقعی را ثبت کرد. رفتار ماه دست‌نخورده است.

```powershell
node --test --test-concurrency=2 tests/report-plan-excluded-lineage.test.mjs 2>&1 | Tee-Object output/reports-apk4/excluded-lineage-red.log
exit $LASTEXITCODE
```

پس از دو خط تغییر اجرایی و نوع‌های DTO، همان تست: **۱۴/۱۴ موفق**، صفر شکست/skip/cancel (`excluded-lineage-green.log`).

```powershell
$env:BPA_EXCLUDED_LINEAGE_ARTIFACT_DIR='output/reports-apk4/excluded-lineage-binaries'
node --test --test-concurrency=2 tests/report-plan-excluded-lineage.test.mjs 2>&1 | Tee-Object output/reports-apk4/excluded-lineage-green.log
exit $LASTEXITCODE
```

بررسی محدود گزارش: **۲۹/۲۹ موفق**، صفر شکست/skip/cancel (`excluded-lineage-focused.log`).

```powershell
node --test --test-concurrency=2 tests/report-plan-excluded-lineage.test.mjs tests/report-plan-scope.test.mjs tests/report-plan-scope-client.test.mjs 2>&1 | Tee-Object output/reports-apk4/excluded-lineage-focused.log
exit $LASTEXITCODE
```

بررسی مستقل قرارداد شناسهٔ صریح پذیرفته‌شده: **۱۸/۱۸ موفق**، صفر شکست/skip/cancel (`excluded-lineage-explicit-regression.log`). مجموع تست‌های یکتای چهار فایل مرتبط ۴۷ است؛ اجراهای تکراری به این جمع اضافه نمی‌شوند.

```powershell
node --test --test-concurrency=2 tests/monthly-product-id.test.mjs 2>&1 | Tee-Object output/reports-apk4/excluded-lineage-explicit-regression.log
exit $LASTEXITCODE
pnpm exec tsc --noEmit 2>&1 | Tee-Object output/reports-apk4/excluded-lineage-typecheck.log
exit $LASTEXITCODE
```

TypeScript با خروجی خالی و exit 0 تمام شد؛ فایل typecheck فقط فرمان، کد خروج و توضیح خالی بودن خروجی را ثبت می‌کند. برای ذخیره در Git، پایان خط لاگ‌ها از CRLF به LF تبدیل و فاصلهٔ انتهای خط حذف شد؛ محتوا و نتیجهٔ آزمون تغییر نکرد. `git diff --check` نیز exit 0 داشت.

پس از افزودن حفاظت بازخوانی binary خروجی بدون فیلتر به همان تست، اجرای محدود نهایی **۱۴/۱۴ موفق** شد؛ این تکرار مشخصاً به علت تغییر تست بود (`excluded-lineage-final.log`).

```powershell
$env:BPA_EXCLUDED_LINEAGE_ARTIFACT_DIR='output/reports-apk4/excluded-lineage-binaries'
node --test --test-concurrency=2 tests/report-plan-excluded-lineage.test.mjs 2>&1 | Tee-Object output/reports-apk4/excluded-lineage-final.log
exit $LASTEXITCODE
```

## فایل‌های binary واقعی

مسیر محلی همهٔ فایل‌ها `output/reports-apk4/excluded-lineage-binaries/` است. تست همان `erpWorkbookBytes` مسیر دانلود واقعی را اجرا و فایل XLSX را با XLSX.read بازخوانی می‌کند؛ وجود Vazir در styles.xml و rightToLeft در شیت چهارم نیز بررسی می‌شود. فقط دادهٔ ساختگی در این فایل‌هاست.

| فایل | بایت | SHA256 |
| --- | ---: | --- |
| parent-conflict.xlsx | 16775 | 495a4bab23a4082078a41e09e917ef0111347c6cd5b06f125868e18e8e1aae17 |
| default-parent-conflict.xlsx | 16885 | d0ba306044aebdaa4e9551d58627b6143f504d30821091062cbebc9bb411d2f7 |
| missing-parent-child.xlsx | 16693 | b2be9c0f20f211d465a7d98661d379c9d0207fd25ceca24a67518ab85baea57e |
| default-missing-parent-child.xlsx | 16852 | 963ff53af4c7fcee64392aad88dbecef86d9313c27f919588e5b566068a03181 |
| dangling-parent-child.xlsx | 16694 | 2d4a07c9c33023b9657fbb1f1ab5e81f1d736d595c4fad3bf43d7d5c7260c7b7 |
| default-dangling-parent-child.xlsx | 16853 | 100f2d7d9fb7fe19b930d6520f151d2205096f46c128c1cef3c490bfc59cdbde |
| missing-parent-unknown.xlsx | 16850 | b8f266224334ba8dade9711a62902b0b5661df965e8be754328c795e3020256b |
| default-missing-parent-unknown.xlsx | 16960 | 0caba2339716bb2ef0f00d54a5869a4696f797d5980b50db90d91b6b2e8df274 |
| dangling-parent-unknown.xlsx | 16851 | 24fc215491f5016a48741a946f6e09ecfe978ff9755e182d3abfeccb3169510d |
| default-dangling-parent-unknown.xlsx | 16961 | 97d81f5db34e6c0971915dbe7ac313fb341c732cb93af95ac47b9fc538d4ce64 |
| dangling-child.xlsx | 16774 | c0d46e2060981c7e8078b3773af1b4a8748c4d636aa6443ee0bcfeb19b8dcad5 |
| default-dangling-child.xlsx | 16884 | 934e3a988d81ebfa89cbb3edee9cdd214d0c9ea5e30c943f4369a98a07e01d29 |
| explicit-conflict.xlsx | 16875 | 2013f45d1d528f45eff4a3ba5670ae6f0b065598def83a33d3cd1c27ad085ee2 |
| default-explicit-conflict.xlsx | 16985 | 9b95bb2ccf957715b13318dc7283205f8f164d187180bc6735110362b6f1760e |

## خودبازبینی و حدود پذیرش

خودبازبینی diff: فقط انتقال مستقیم نتیجهٔ resolver و مصرف آن، بدون مشتق‌سازی مجدد؛ فیلدهای خام و ستون‌ها محفوظ؛ null صریح حفظ؛ یک ردیف lineage برای هر برنامه همانند قبل؛ اعداد/فیلتر/ترتیب دست‌نخورده؛ fixtureها نام یکسان دارند تا حدس نام شکست بخورد. بررسی مستقل پس از این تحویل با هماهنگ‌کننده است.

هیچ دادهٔ واقعی، سرویس خارجی، پیامک، هزینه، migration اجرایی، build، browser، push، deployment یا تغییر نسخه انجام نشد. چون UI تغییر نکرده، مرورگر جدید لازم نبود. هیچ `pnpm test`، تست نامحدود یا اجرای کامل تکرار نشد. اجرای کامل پیشینِ قطع‌شده PASS محسوب نمی‌شود؛ اجرای مرکزی واحد با concurrency 2 و مرورگر مرکزی بعدی بر عهدهٔ هماهنگ‌کننده است.

نسخهٔ بسته 0.23.1 و گارد ناشر ۰٫۲۳٫۱ برای ۱۱۴/۱۱۵ دست‌نخورده است. migrationهای کاندید ۱۱۶/۱۱۷ پیش‌نیاز انتشار آینده‌اند؛ `bpa_erp-lov` باز است و هیچ release gate PASS ادعا نمی‌شود. کارت `.4.2.4` نیز به علت حدود پذیرش زنده باز می‌ماند.

</div>
