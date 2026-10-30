<div dir="rtl" style="font-family:Vazir,sans-serif;text-align:right">

# نقشهٔ اجرایی پذیرش زندهٔ فقط‌خواندنی ۰٫۲۴٫۰

۳۰ اکتبر ۲۰۲۶؛ این فایل برنامهٔ پذیرش است، نه نتیجهٔ اجرای زنده. تهیه‌کننده فقط سورس/قرارداد و شواهد قبلی محلی را خواند؛ هیچ آزمون، API بیرونی، بانک واقعی، نشست خصوصی یا داده سطری خوانده نشد. تنها خروجی این کار همین فایل است. همه معیارهای زیر تا ثبت شاهد تازه «نیازمند اجرا» هستند.

مرجع قرارداد والدها: `output/release-0240/live-ac-contracts.json`. مرجع رفتار اجرایی: فایل‌های فعلی معرفی‌شده در پایان. قرارداد فرزندها از brief و report همان فرزند در `output/reports-apk4/` خوانده شد. عددهای تاریخی آبان در قرارداد فقط fixture هستند؛ هیچ شمار کارخانه از آن‌ها انتظار نمی‌رود.

## پیش‌شرط و دفتر شواهد اجرای ریشه

`B` باید URL واقعاً منتشرشده و تأییدشدهٔ همین انتشار باشد؛ همه مسیرهای زیر نسبت به B هستند. پیش از شروع، نسخه/commit/شناسه انتشار از شواهد ناشر و دارایی deploy تطبیق داده شود؛ از متن این نقشه برای ادعای نسخه جاری استفاده نشود. فقط نشست مدیر که هماهنگ‌کننده در اختیار دارد پوشش دارد؛ عزیزی، یزدان، QC، برنامه‌ریزی و نقش‌های دیگر «آزموده‌نشده» می‌مانند. تعویض role در پاسخ مرورگر اثبات مجوز سرور نیست.

در script پذیرش، برای هر AC این فیلدها جدا ثبت شوند: `AC`, `width`, `timezone`, `scope`, `route`, `GET/status`, `dataAvailable`, `status=PASS|FAIL|UNAVAILABLE|UNVERIFIED_WRITE`, `uiMs`, `apiMs`, `cacheMode`, `serverCold=unknown`, `assertion`, `artifact`. صورت‌مسئله با نبود داده یا کندی عوض نشود. خطای موجود به تست کم‌دامنه‌تر تبدیل و PASS نامیده نشود.

عرض‌های ۱۴۴۰ و ۳۹۰؛ RTL و فونت وزیر روی container/جدول/نمودار و نبود overflow بررسی شوند. شاهد عمومی فقط تعداد، وضعیت، دامنه، زمان، هش و شناسه معیار باشد؛ نام افراد، متن گزارش روزانه، شرح حساس audit، حقوق، شبا، خانواده، Cookie و storageState در گزارش عمومی یا خروجی ابزار ثبت نشوند. دانلودهای واقعی Excel/PDF فقط در فضای خصوصی خروجی ریشه بمانند؛ تصویر گزارش عمومی داده حساس را بپوشاند. log شبکه headerهای احراز را حذف کند.

فقط GET و تعامل نمایشی/فیلتر/مرتب‌سازی/دانلود/چاپ مجاز این پذیرش‌اند. بازکردن اعلان یا گزارش روزانهٔ فرد از فهرست ممکن است «خوانده‌شده» ثبت کند؛ آن مسیر لازم نیست و اجرا نشود. آرشیو عملکرد مستقیماً با نمای performance خوانده شود. هیچ دکمه ثبت/ارسال/تأیید/بستن/ابطال/ذخیره برنامه/امتیاز/پیامک فشرده نشود. در script شبکه درخواست‌های تغییردهنده ثبت و متوقف شوند؛ احراز/refresh نشست را با ثبت تجاری یکی ندانید، اما نیاز به ورود تازه را کاربر/ریشه مدیریت کند، بدون استخراج token.

## زمان‌سنجی قابل تکرار

- هر نمونه UI: `t0=performance.now()` بلافاصله پیش از کلیک ناوبری/اعمال فیلتر/تازه‌سازی در صفحهٔ احرازشده؛ برای navigation کامل، زمان monotonic سمت runner بلافاصله پیش از goto ثبت شود. `t1` فقط وقتی همه پاسخ‌های لازم body کامل دارند و UI نهایی همان دامنه بدون skeleton/خطا و بدون مقادیر کهنه قابل استفاده است. `uiMs=t1-t0`. `DOMContentLoaded`، ظاهرشدن عنوان یا اولین پاسخ API پایان نیست.
- هر GET لازم: زمان request start، response headers، پایان body و status جدا؛ `apiMs` تا پایان body. تب‌های چندمنبعی تا پایان آخرین صفحه cursor/offset و آخرین منبع تمام نمی‌شوند. ارقام API به‌تنهایی جای زمان UI نمی‌نشینند.
- «سرد مرورگر» فقط نخستین بار این مسیر در context/صفحه احرازشدهٔ تازه، بدون preload عمدی و cache مرورگر غیرفعال است؛ سردبودن process/سرور/دیسک ناشناخته گزارش شود. «گرم» همان صفحه و نشست با cache عادی و پس از نخستین بار است. نخستین ورود/فیلتر و تکرار گرم جدا ذخیره شوند؛ نمونه کند حذف یا با میانگین پنهان نشود. کندی شبکه/سرور همان نتیجه واقعی است.
- RPT05: skeleton از همان t0 تا `.alert-skeleton[aria-label="در حال دریافت هشدارها"]` باید **کمتر از ۲۰۰ms**؛ UI کامل همه منابع **کمتر از ۲۰۰۰ms**. RPT06: main archive **کمتر از ۲۰۰۰ms**. RPT07: اولین صفحه actual audit **کمتر از ۲۰۰۰ms**. مقدار مساوی حد، PASS نیست. هر بار بیشتر، FAIL همان نمونه است؛ warm موفق، cold ناموفق را پاک نمی‌کند. local throttled یا پاسخ شبیه‌سازی‌شده شاهد سرعت زنده نیست.
- رفتار loading/error با تأخیر/شکست فقط پاسخ مرورگر، جدا با برچسب «شبیه‌سازی رابط» بررسی شود؛ داخل زمان‌سنجی واقعی قرار نگیرد. شبکه واقعی/پایگاه تغییر نکند. بعد route interception حذف و GET واقعی با موفقیت بازیابی شود.

## RPT01 — ساعت، قالب و wire

مسیر مشترک: `/?view=reports&report=cleanroom` و هشت تب دیگر جدول RPT08؛ ممیزی `report=audit`، جریان `report=flow`. GETهای گزارش در جدول RPT08؛ دریافت معتبر ساعت از Date header پاسخ‌های واقعی همان origin؛ endpoint ساعت خیالی ساخته نشود. selector سربرگ `.top-date time`، تاریخ `.top-date b`، کیفیت `.top-date [data-clock-status]`؛ مهر مدیریت `.report-updated bdi` و `[data-clock-status][data-clock-source]`؛ ممیزی `.audit-report .report-updated`؛ جریان `.flow-report` و متن آخرین دریافت آن.

|AC|عمل/selector و GET|assertion فقط‌خواندنی و حد پوشش|
|---|---|---|
|01|contextهای `Asia/Tehran`, `UTC`, `Europe/Berlin`؛ مسیر یکسان، `.top-date time`|هر سه با زمان مرجع UTC همان پاسخ واقعی در تهران مطابق‌اند؛ TZ context تغییر کند، زمان مطلق تهران جابه‌جا نشود. زمان اجرای contextها اگر متفاوت است عین ثانیه‌های متن را بی‌حساب برابر نگیرید.|
|02|در یک refresh کنترل‌شده T پایان دریافت، سربرگ و مهر موفق UI همان پاسخ، Excel «دامنه گزارش/زمان دریافت» و PDF همان render را جمع کند|مهرِ دریافت و export همان captured instant یا اختلاف تیک چندثانیه داشته باشند؛ PDF کمتر از ۶۰s با همان مبنا. timestamp رویداد قدیمی، زمان اکنون نیست. برای تاریخچه، همان event ID/raw instant را میان UI/Excel/PDF مقایسه کنید، نه با clock اکنون. پوشش جامع همه تاریخچه‌ها فقط با نمونه واقعی موجود برای هر مسیر پذیرفته است؛ نمونه مفقود UNAVAILABLE. بدون ایجاد رویداد تازه ادعای timestamp ایجادِ اکنون نداریم.|
|03|تمام timestampهای واقعاً موجود UI/Excel/print در مسیرهای بالا؛ فارسی به لاتین normalize شود|الگوی `YYYY/MM/DD HH:MM:SS` با صفر پیشرو، ثانیه و ساعت ۰۰..۲۳؛ business date، ماه برنامه و cursor از این assertion مستثنا هستند. مقدار null باید نامشخص بماند.|
|04|پس از آماده‌شدن نشست، فقط clock دستگاه context را نسبت به مرجع UTC پاسخ، ۸ساعت عقب و ۹ساعت جلو کند؛ Date header واقعی حفظ شود؛ `.top-date` و مهر دریافت|همگامی `http-date`/fresh و ساعت نزدیک مرجع سرور با uncertainty ثبت‌شده؛ انحراف دستگاه منتقل نشود. تغییر header به T ثابت فقط شبیه‌سازی رابط است و به‌جای wire واقعی گزارش نشود.|
|05|response body خام GETهای `report=1` را پیش از formatting بخواند|فیلد instant شناخته‌شده مانند workflow/module/purchase/warehouse/audit `createdAt`، module `supervisorReviewAt` و consumption `at/history[].at` و flow `observedAt` اگر غیرnull است ISO صریح `T...Z` یا offset دارد. business/workDate و raw cursor/JSON تاریخی بازنویسی نمی‌شوند. فیلد فاقد نمونه UNAVAILABLE؛ تمام فیلدهای غیرتاریخی recursive دست‌کاری یا ممیزی نشوند.|
|06|زمان نیمه‌شب کنترل‌شده T در نمایش browser-only + inspect bundle/source مستقرِ formatter/IANA و h23|نمایش ۰۰ به‌جای۲۴ و تهران صحیح؛ نبود offset دستی/h23 یک ادعای سورس است و صرف ساعت روز روشن در browser اثباتش نیست. شواهد سورس/CI جدا از live رفتار نگه داشته شود. filter تاریخی روز تهران را با GET موجود و IANA همان روز بررسی کنید؛ تاریخ تجاری تغییر نکند.|
|07|همان01 با تغییر TZ emulated به UTC/Berlin و reload/link|سربرگ و گزارش پس از reload مستقل از TZ دستگاه؛ اگر تغییر TZ سیستم واقعی انجام نشده فقط emulation را گزارش کنید.|
|08|CI نتیجه دقیق formatter در سه TZ از run همین commit|این AC مرورگری نیست؛ در این نقشه اجرای CI انجام نشده. لینک و شمار CI باید جدا از coordinator ثبت شود؛ screenshot زنده جایگزین CI نیست.|

روش کنترل همان‌لحظه: در زمان‌های واقعی متفاوت، مقدار تهران هر عنصر را به raw instant خودش بسنجید. برای اثبات همه نماها در یک T ثابت، می‌توان فقط Date header پاسخ مرورگر و clock نمایشی را در T کنترل کرد و خروجی‌ها را از همان render گرفت؛ داده تاریخی پاسخ عوض نشود. این بخش «UI controlled same-instant» است و assertion wire زنده/زمان وقوع رویداد مستقل باقی می‌ماند. اگر چنین کنترل عملی فراهم نیست AC02 جامع باز بماند.

## RPT02 — دامنه مشترک و منشأ هویت

سه route: `/?view=reports&report=production`, `/?view=ppc`, `/?view=progress`. PPC باید در overview/capacity باشد تا panel دیده شود. GET مشترک و فقط مشترک KPI: `/api/production-kpis?period=P&include_overdue=false|true&product_id=ID`؛ P و ID از پاسخ فعلی سرور/گزینه واقعی گرفته شوند. `S={period,include_overdue,product_id}`. selector ریشه `.production-kpi-scope`، `.scope-effective[data-scope]`، `[name=kpiMonth]`, `[name=kpiYear]`, `[name=kpiProduct]`, `[name=kpiOverdue]`، `.scope-table tbody tr[data-plan-id]`.

|AC|عمل/selector|assertion|
|---|---|---|
|01|ورود هر سه route؛ `.scope-kpis article`, `.scope-effective` و `data-scope`|caption هر KPI/جدول از S واقعی پاسخ؛ plan_count/ماه/معوقه/محصول از JSON نه متن ثابت. null و cohort ناقص صریح بمانند.|
|02|route بدون query scope؛ دریافت GET|P با ماه شمسیِ تهران از `as_of_date`/scope فعلی و active همان ماه سازگار باشد؛ بدون شمار از پیش فرض‌شده.|
|03|toggle `[name=kpiOverdue]` روشن؛ API/URL همان S تازه|برنامه گذشته فقط در صورت موجودبودن در پاسخ با `.scope-overdue-badge` و period خودش مشخص شود؛ اگر هیچ معوقه موجود نیست قابلیت toggle PASS و نمونه عضویت UNAVAILABLE.|
|04|برای S یکسان، لینک‌های `.scope-links a` به هر سه route؛ DOM/JSON را normalize کند|`plan_count,target,produced,produced_in_period`, مجموعه شناسه برنامه‌ها و مقدار هر برنامه دقیقاً برابر؛ اگر داده هم‌زمان عوض شد اختلاف را ثبت و snapshot زمان‌ها را مشخص کند، PASS فرض نکند.|
|05|P، include_overdue و یک ID واقعی را تغییر دهد|هر سه نما همان endpoint با همان S می‌خوانند؛ نام محصول جای ID استفاده نشود. GET legacy `/api/production-plans` جای سرویس KPI نیست.|
|06|JSON و `.scope-effective[data-scope]`|scope و plan_count وجود؛ plan_count با طول plans و IDهای یکتا برابر؛ complete/cohort_complete/totals_basis حفظ.|
|07|reload، Back و کپی URL؛ «اکسل همه برنامه‌های دامنه»؛ «چاپ / ذخیره PDF دامنه»|هر سه کلید S در route/link و sheet «دامنه و تعریف» (period/include_overdue/product_id/plan_count) و caption چاپی یکسان؛ شیت اصلی تمام برنامه‌های S با مقادیر numeric/null معادل UI است. PDF محصول/ماه/معوقه را نشان دهد.|
|08|بازکردن `details.scope-definitions`؛ رفتن به لینک مستقل کلین‌روم و توضیح متقابل آن|کلین‌روم مبنای ثبت مستقل و تعداد روزهای بسته‌بندی دارد، KPI خروج اعلامی گروه برنامه؛ توضیح/لینک حفظ باشد. برابری اجباری شمار دو cohort درخواست نشود.|
|09|`.scope-kpis article[title]`, `details.scope-definitions`, thهای title|تعریف واقعی شاخص‌ها و tooltip در دسترس mouse/keyboard و نمایش؛ آمار امروز، ماه، تجمعی قاطی نشوند.|
|10|CI seeded parity برای commit انتشار|خارج از پذیرش browser؛ نتیجه CI مستقل لازم، تکرار محلی یا موفقیت GET زنده جایگزین نیست.|
|11|fixture تاریخی ۱۴/۴۸۰۷۲/۱۳۴۰۹ و معوقه۱۵/۵۶۰۷۲/۱۴۴۰۹|فقط در test evidence تاریخی/CI؛ هیچ query زنده موظف به این اعداد نیست. در پذیرش کارخانه «کاربرد ندارد به‌عنوان انتظار ثابت».|

برای محصولات موجود، Sهای بدون محصول، با محصول و با/بدون معوقه در سه نما مقایسه شوند. ادعای همه حالات محصول فقط به گزینه‌ها و داده موجود محدود است. همین دامنه در خروجی Excel/PDF با داده زنده سنجیده شود، نه فایل قبلی local fixture.

### فرزند `.4.2.3` — هویت صریح محصول برنامه جدید

route مشاهده `/?view=plan`؛ GET `/api/production-plans` و `/api/catalog` و KPI بالا. «＋ برنامه جدید» و `.plan-product-row select` می‌توانند بدون submit باز/انتخاب شوند؛ value گزینه باید ID واقعی master باشد و انتخاب BOM پیش‌شرط انتخاب محصول نباشد. فرم را بدون ذخیره ببندید. مقدار productId ارسالی و ذخیره پایدار را با صرف انتخاب UI پذیرفته نشمارید.

|زیرمعیار|پذیرش فقط‌خواندنی|محدودیت|
|---|---|---|
|خواندن هویت برنامه موجود|در صورت وجود برنامهٔ قبلاً ایجادشده با product_id صریح: GET plan و KPI و `details.scope-product-lineage` با `explicit_plan_product` و explicit/raw/master IDs و شناسه واقعی محصول تطبیق کند؛ محصول هم‌نام جایگزین نشود.|اگر هیچ برنامه صریح موجود نیست UNAVAILABLE؛ برای ساخت نمونه جدید ثبت نکنید.|
|برنامه تاریخی/unknown|NULL تاریخی و نام محصول قبلی را دست‌نخورده بخواند؛ resolver فقط BOM والد معتبر یا زنجیره کامل و یکتای فرزند را مصرف کند؛ unknown موجود unknown بماند.|تعداد قدیمی چهار unknown در تاریخچه انتظار شمار فعلی نیست؛ صرفاً شمار واقعی همان GET را ثبت کنید.|
|تعارض legacy/new|اگر موجود است: legacy والد A/فرزندB هویت A با issue صریح؛ explicit جدیدA با BOM/orderB هویت null/unresolved و incomplete؛ raw explicit ID جدا بماند.|نمونه موجود لازم؛ نبود نمونه UNAVAILABLE، ساخت تعارض ممنوع.|
|ثبت بدون BOM، type/unknown/inactive-ID rejection، transactional recheck race، عدم اعلان/ردیف در شکست، edit/close حفظ هویت|**UNVERIFIED_WRITE**.|این‌ها POST و مشاهده اثر واقعی لازم دارند؛ این پذیرش هیچ ثبت/رد/بستن انجام نمی‌دهد. شواهد local/restore migration جدا گزارش شود، جای live write قرار نگیرد.|

### فرزند `.4.2.4` — lineage تشخیص خارج از فیلتر

GET KPI با S و `product_id=B` واقعی و همان S بدون محصول؛ خروجی «اکسل همه برنامه‌های دامنه». برای issue هر `plan_id`، `product_id/product_resolution/product_lineage` باید از resolver معتبر با/بدون فیلتر یکسان باشد، حتی وقتی برنامه از plans عددی حذف شده است. ستون‌های موجود شیت «ردیابی هویت محصول» مبنای هویت/محصول منتخب/BOM والد و فرزند/سازگاری همان نتیجه را حمل کنند؛ ستون raw تازه یا master تازه انتظار نرود. شیت «مسائل منبع» plan_id/reason را حفظ کند. شناسه آویزان خام، محصول منتخب نشود. داده عددی cohort فقط از plans همان S بیاید و issue خارج از فیلتر به هدف/تولید جمع نشود.

caseهای legacy والدA/فرزندB، والد نامعتبر/فرزند کاملA، زنجیره ناقص/متعارض، explicit معتبر/آویزان/متعارض فقط در صورت وجود واقعی قابل پذیرش زنده‌اند؛ فهرست availability تک‌تک ثبت شود. اگر case موجود نیست UNAVAILABLE؛ ایجاد/اصلاح برنامه یا BOM برای تأمین case انجام نشود. مقایسه عددی قبل/بعد deployment از snapshot/backup ریشه و همان cohort است؛ این نقشه بدون آن ادعای حفظ همه ردیف‌ها نمی‌کند.

## RPT03 — تحقق و مازاد

همان routes/GET/selectorهای RPT02. نمونه واقعی با produced>target و target>0 را از پاسخ انتخاب کنید؛ target/produced ثبت عمومی نشوند، نتیجه و ID داخلی کفایت دارد.

|AC|عمل/selector|assertion|
|---|---|---|
|01|هر `.scope-progress [role=progressbar]` و `.scope-progress-fill`|aria-valuemax=100، aria-valuenow بین۰..۱۰۰ و width حداکثر۱۰۰٪؛ داده بیش ازهدف حذف نشود.|
|02|نمونه مازاد موجود، `.scope-progress-value`, `.scope-surplus-badge`, `[role=tooltip]` و aria-valuetext|درصد نشان‌داده‌شده round یک‌دهم، مازاد درصدی=percent−100 و tooltip مقدار دقیق هدف/تولید/تحقق دارد؛ مثال۱۱۶٫۶ الزام عدد زنده نیست. نبود مازاد UNAVAILABLE برای این حالت.|
|03|sort ستون «تحقق» در `.scope-table` هر دو جهت|sort عددی نسبت target/produced، null آخر/نامشخص؛ حداقل دو نسبت متفاوت برای اثبات sort لازم. sort معادل شرط «فیلتر یا مرتب‌سازی مازاد» است؛ filter جدید لازم ندانید.|
|04|همان S در `view=progress` و گزارش/PPC|همان DOM/tooltip و سقف progress و نسبت خام از همان API؛ با دو نمای مختلف ادعای component source جدا از live نگه دارید.|

## RPT04 — انتخاب دستور انحراف مصرف

route `/?view=consumption-variance`؛ GET `/api/consumption-variance` (default) و `?orderId=ID`؛ جستجو `?ordersOnly=1&outputOnly=1|0&q=TERM[&cursor=...]`. selector `.consumption-variance-page`, `getByRole('combobox',{name:'دستور تولید'})`, `getByLabel('فقط دستورهای دارای خروجی')`، listbox «دستورهای تولید»، option واقعی. هر query را URLSearchParams بسازد؛ کد دستور جای ID استفاده نشود.

|AC|عمل/selector|assertion|
|---|---|---|
|01|ورود بدون wo؛ GET default؛ `.variance-order`|selectedId با آخرین دستور دارای acceptedQty>0 یا packedQty>0 موجود مطابق API؛ جدول معنادار یا empty-state صادق. اگر هیچ دستور دارای خروجی نیست UNAVAILABLE برای انتخابِ دارای خروجی، نه خطای ساختگی داده.|
|02|checkbox اولیه|checked=true؛ گزینه‌های dropdown با خروجی>0؛ GET جستجو outputOnly=1.|
|03|بازکردن combobox و جستجوی بخش کد/محصول/تاریخ واقعی؛ option و «دستورهای بیشتر»|server query=q و cursor واقعی؛ هر option کد/محصول/تاریخ/قابل‌قبول/بسته‌بندی دارد؛ انتخاب keyboard Arrow/Enter و mouse همان ID را باز کند؛ اگر nextCursor نیست pagination UNAVAILABLE.|
|04|checkbox خاموش؛ option واقعی خروجی صفر|badge `.variance-no-output-badge` «بدون خروجی» و رنگ خاکستری؛ اگر دستور صفر موجود نیست UNAVAILABLE.|
|05|انتخاب همان zero-output؛ `.variance-no-output` و لینک فرم|علت نبود مبنای مصرف و لینک `?view=forms&form=production`؛ هشت ردیف «—» به‌جای empty-state نیاید؛ خروجی Excel/PDF disabled. وارد فرم برای ایجاد تولید نشوید.|
|06|انتخاب دو ID واقعی، URL `wo=ID`، Back/reload/copy URL|GET orderId دقیق مطابق wo و همان دستور در UI؛ هیچ fallback به دستور دیگر؛ تغییر فقط URL/state.|

## RPT05 — هشدارها و تصویر کامل

route `/?view=system-alerts`؛ GET منابع واقعی `/api/warehouses`, `/api/catalog`, `/api/production-orders`, `/api/purchase-requests`, `/api/quality-releases?pageSize=100[&cursor=...]`. endpoint فرضی `/api/alerts` وجود ندارد. selector `.action-alerts`, `[data-alert-id]`, `.action-summary`, `details.alert-setup-checklist`, `.alert-snapshot-time`؛ به CTAها فقط تا مقصد مشاهده‌ای بروید، عملیات در مقصد انجام ندهید.

|AC|عمل/selector|assertion|
|---|---|---|
|01|ورود و `.alert-setup-checklist`|details پیش‌فرض closed در انتهای صفحه؛ کارت‌های setup `data-alert-id=minimum|bom` فقط داخل آن؛ داده پایه تغییر نکند.|
|02|`.action-summary` و `.action-alerts` data-countها|سه summary فقط operational؛ setupCount جدا در checklist.|
|03|minimum/BOM کارت در setup|count آن در operational وارد نشود؛ اگر count=0 با محاسبه صفر تأیید و نمونه غیرصفر unavailable جدا ثبت شود.|
|04|ترتیب `.action-alert-grid` خارج setup|critical «فوری»، warning «امروز»، info «برنامه‌ریزی» به همین ترتیب و severity نشان داده شود؛ سطوح فاقد داده unavailable، ترتیب فرضی ساخته نشود.|
|05|`.alert-snapshot-time`, دکمه «تازه‌سازی هشدارها»، یک دوره refresh/focus|مهر بازحساب کامل قابل رؤیت؛ snapshot فقط پس از تکمیل همه منابع جابه‌جا شود؛ GETهای واقعی بدون تغییر business data.|
|06|زمان‌سنجی cold/warm مطابق بخش بالا|skeleton<200ms و تمام محتوا<2000ms؛ FAIL واقعی با latency ثبت شود و محلی/گرم جای آن ننشیند.|
|07|data-operational-count/setup-count/all-count و card badgeهای همان snapshot|operational+setup=all و مجموع کارت‌های هر گروه برابر؛ این تعداد یافته‌هاست و قلم مشترک می‌تواند چندبار شمرده شود، unique-item فرض نشود.|
|08|هر کارت موجود dt «مسئول پیگیری»/«اقدام بعدی» و button|متن و CTA حفظ و مقصد صحیح مشاهده‌ای؛ درخواست تغییردهنده لازم نیست. کارت غایب از داده unavailable.|

Loading/error ویژه رابط: ابتدا snapshot موفق و hash فقط payload دادهٔ GETها/شمارها را در حافظه بگیرید؛ با browser response interception فقط یک منبع را delay یا HTTP500/403 بدهید، «تازه‌سازی هشدارها» را بزنید. هنگام pending/error، counts و CTAهای cached از DOM مخفی، `.alert-snapshot-state` و زمان قبلی محفوظ و retry نمایان باشد. interception حذف و refresh واقعی؛ اگر داده سرور در فاصله تغییر نکرده hash/شمار همان قبلی؛ اگر تغییر هم‌زمان رخ داده اختلاف را صادقانه جدا ثبت کنید. هیچ ردیفی برای اثبات ثبات اصلاح نشود. تأخیر شبیه‌سازی‌شده شاهد سرعت واقعی نیست.

## RPT06 — آرشیو مستقل ارزیابی گزارش‌ها

**سه تصمیم مالک الزام‌آورند:** بازه قدیمی با midpoint هر گزارش و میانگین هم‌وزن تبدیل، اصل بازه در tooltip؛ پیش‌فرض قرمز<۶۰، کهربایی۶۰≤x<۸۰، سبز≥۸۰ با آستانه قابل تنظیم نمایشی؛ آرشیو مستقل محصول است و فیلتر محصول در عملکرد تولید قرار دارد. نبود product در آرشیو bug نیست و برنامه پذیرش آن را بازتعریف نمی‌کند.

route `/?view=performance`؛ button «آرشیو ارزیابی گزارش‌های روزانه» اگر لازم است؛ GET مدیر `/api/daily-reports?date=D&mode=inbox&offset=0&reportId=&performance=1&period=this_month&authorId=&from=&to=&search=` (مقادیر با URLSearchParams، سپس فیلترهای واقعی). selector `section.dr-performance[aria-label="گزارش عملکرد امتیازها"]`، `.dr-effective-range`, `.dr-people-table`, `.dr-score-mean[data-score-color]`, `.dr-overall-trend`, `.dr-sparkline`, form «فیلتر گزارش‌ها».

|AC|عمل/selector|assertion|
|---|---|---|
|01|GET performance data و td[data-label="میانگین امتیاز"][title] / `.dr-score-mean`|عدد واحد از midpoint بازه‌های موجود و امتیازهای دقیقِ ارزیابی‌شده با وزن برابر؛ unrated حذف از میانگین، صفر ثبت‌شده حساب؛ tooltip بازه و مقدار بدون گردکردن را حفظ؛ فقط نمونه داده موجود قابل اثبات.|
|02|button ستون «میانگین امتیاز» یا `#performance-sort` value=2 و جهت sort|صعودی/نزولی بر numeric unrounded averages و null نامشخص؛ برای اثبات نیازمند حداقل دو میانگین متفاوت، نبود نمونه UNAVAILABLE.|
|03|getByLabel «مرز قرمز و کهربایی»/«مرز کهربایی و سبز»؛ «اعمال آستانه‌ها»|پیش‌فرض۶۰/۸۰؛ `data-score-color` مطابق مرزها؛ تغییر معتبر فقط presentation/URL و هیچ POST؛ invalid threshold پیام و بدون تغییر داده؛ مرز دقیق۶۰/۸۰ اگر در داده نیست UI simulation جدا، نه داده ساخته‌شدهٔ کارخانه.|
|04|هر tr واقعی `.dr-people-table .dr-sparkline svg`|sparkline ماهانه هر فرد، gap/unrated صفر فرض نشود؛ نبود رکورد شخص UNAVAILABLE، بدون امتیاز empty-state صادق.|
|05|`.dr-overall-trend svg` و figcaption|نمودار trend کلی داده همان performance response و ماه‌های شمسی؛ نمودار empty صادق با نبود امتیاز.|
|06|select aria-label «محدودهٔ تاریخ» values this_month/last_month/last3months/range؛ «اعمال فیلتر»؛ range date labels|GET/effectiveFilters و `.dr-effective-range` با preset و dateهای اعمال‌شده؛ آرشیو فیلتر محصول ندارد و لینک `?view=reports&report=performance` به گزارش تولید دارای `[name=reportProduct]` است. محصول/خط آرشیو جدید مطالبه نشود.|
|07|این ماه و GET `effectiveFilters.from/to`|فقط روزهای ماه شمسی فعلی به وقت تهران؛ روز/ماه از سرور فعلی، آبان۱۴۰۵ فقط مثال سند؛ مرز ماه و سال درست؛ raw data/history بازنویسی نشود.|
|08|Back/reload/copy URL برای preset/range/day/threshold|`performancePeriod,performanceAuthor,performanceFrom,performanceTo,performanceSearch,performanceLow,performanceHigh` و برای day، `performanceDate` حفظ؛ از selector «تاریخ گزارش» یک روز واقعی انتخاب و reload همان روز؛ product فقط در route مستقل reports/performance با URL product حفظ شود.|
|09|t0 ورود/اعمال فیلتر تا `.dr-performance` نهایی از پاسخ همان scope|محتوای اصلی<2000ms cold/warm جدا؛ appearance عنوان پایان نیست؛ شکست واقعی با زمان ثبت.|

چاپ «چاپ آرشیو عملکرد» PDF مستقل وزیر/RTL، نمودار و دامنه مؤثر را حفظ کند. این فرم تنظیم threshold فقط نمایشی است؛ هیچ ثبت امتیاز یا ارزیابی جدید مجاز این پذیرش نیست.

## RPT07 — ممیزی actual و خروجی کامل

route `/?view=reports&report=audit[&from=J&to=J&area=A&user=U&q=TERM]`؛ GET صفحه `/api/audit-log?report=1&pageSize=50&from=...&to=...&area=...&user=...&q=...[&cursor=...]`. export/print همان endpoint با pageSize100 و traversal همه cursorها. selector `.audit-report`, `[name=auditArea]`, `[name=auditUser]`, `[name=auditSearch]`؛ table aria-label «ممیزی این صفحه» و nav aria-label «صفحه‌های ممیزی سرور».

|AC|عمل/selector|assertion|
|---|---|---|
|01|اولین ورود و response actual; «صفحه بعد» اگر nextCursor|حداکثر۵۰ در صفحه؛ اگر حداقل۵۱ واقعی موجود است صفحه اول۵۰ و صفحه بعد با cursor واقعی، نه client slicing؛ UI اول<2000ms. کمتر۵۱: bound PASS، paging واقعی UNAVAILABLE.|
|02|دو صفحه متوالی GET، ID و createdAt در حافظه|ترتیب lexicographic createdAt DESC سپس id DESC مطابق پاسخ، ID تکراری بین صفحات نباشد؛ cursor opaque دست‌نخورده. اگر timestamp مساوی وجود ندارد tie-case UNAVAILABLE؛ index ادعای سورس/ناشر است و browser آن را اثبات نمی‌کند.|
|03|شماره ستون اول قبل/بعد local sort و صفحه بعد|نمایش offset+index+1؛ صفحه۲ از۵۱؛ sort فقط همین صفحه و سپس شماره نمایشی پیوسته؛ dataset کمتر۵۱ محدودیت ثبت شود.|
|04|ستون «شناسه رویداد» و bdi|ID دقیق actual API در ستون مستقل؛ بعد sort/page/export حذف/تبدیل به شماره ردیف نشود؛ نمونه IDها فقط مدرک خصوصی.|
|05|ستون عملیات و details «کد خام رویداد»|label فارسی خوانا؛ raw area/action در details حفظ؛ ستون عملیات کد خام انگلیسی نداشته باشد.|
|06|تمام actionهای واقعی لودشده، unknown اگر موجود است|unknown fallback فارسی؛ label-warning از شواهد قابل‌مشاهده مجاز/console بدون اطلاعات حساس؛ اگر کد ناشناخته واقعی نداریم unknown/warning UNAVAILABLE. پاسخ browser-only unknown شبیه‌سازی رابط است و رویداد زنده نیست.|
|07|filterهای بالا و date «از تاریخ/تا تاریخ» در report filter؛ «اعمال جست‌وجوی ممیزی»/«اعمال بازه»|URL reload/Back/shared همان from/to/area/user/q؛ GET same scope؛ date range تهران؛ فیلتر UI بدون POST.|
|08|«اکسل همه نتایج ممیزی» و «چاپ کامل نتایج ممیزی»|همه cursorهای همان S تا nextCursor=null، ID set و شمار همه filtered results در Excel sheet «ممیزی» و `.audit-full-print tbody tr`/PDF؛ صفحه فعلی یا local sort scope خروجی را کوتاه نکند. sheet «دامنه گزارش» S و ترتیب اصلی سرور را بگوید؛ شناسۀ event دقیق محفوظ. اگر≤۵۰ نتیجه، ادعای فراتر ازصفحه UNAVAILABLE.|

پیش از چاپ کامل، capture پرینت را پس از بارگیری کامل و beforeprint بگیرید؛ PDF عمومی حاوی raw summary/name نشود. می‌توان window.print را فقط برای جلوگیری از dialog native در browser hook مشاهده کرد و DOM printRows را بررسی نمود؛ این به‌تنهایی PDF رندرشده نیست. cancellation خروجی: حین GET نگه‌داشته‌شده browser-only tab/scope عوض شود؛ پس از رهاکردن پاسخ، دانلود/چاپ قدیمی و ادامه fetch نباید رخ دهد؛ داده واقعی دست‌نخورده می‌ماند.

## RPT08 — نه تب، نمودار و native lineage

همه routeها `/?view=reports&report=TAB`؛ tab واقعی `#report-tab-TAB`، panel عمومی `#report-panel-TAB` (production ریشه `.production-kpi-scope` و audit ریشه `.audit-report` نیز معتبرند). در موبایل `#report-mobile-choice` را select کنید. انتظار حداقل یک `.report-chart[dir=rtl]` در هر تب قابل دسترس مدیر؛ نبود داده، متن نمودار بدون داده معتبر است اما assertion عدد/lineage همان case unavailable می‌ماند.

|TAB|GETهای واقعی (report=1؛ paged: pageSize100/cursor تا آخر؛ movement-history page offset)|عنوان native figure و مبنای chart/table|
|---|---|---|
|cleanroom|`/api/workflow-records`|«تولید محصولات در بازه»؛ جدول «جمع تولید هر محصول»؛ فیلتر جهانی و جست‌وجوی محلی همان جدول قبل صفحه‌بندی|
|production|`/api/production-kpis` با S|«هدف و خروج تجمعی برنامه‌های دامنه»؛ تمام plans همان scope؛ جست‌وجوی محلی اگر جدول دارد مبنای global نمودار را عوض نمی‌کند و caption صریح است|
|flow|`/api/flow-report?from=...&to=...&product=...`|«مقادیر مستند مراحل در بازه»؛ همان پاسخ اتمیک/فیلتر اعمال‌شده؛ واحدها مستقل|
|injection|`/api/workflow-records`, `/api/injection-material-requests`|«تولید سالم و ضایعات تزریق»؛ همان ردیف‌های stats؛ فیلتر part مواد از product آمار مستقل|
|quality|`/api/qc-inspections`, `/api/nonconformities`|«قبول و رد نمونه‌های کنترل کیفیت»؛ همان quality rows؛ NCR جدا با منبع همان report|
|inventory|`/api/warehouses`, `/api/warehouses?action=movement-history`, `/api/purchase-requests`|«موجودی و نقطه سفارش؛ وضعیت لحظه‌ای»؛ همان lowStock rows؛ تاریخ فقط گردش، موجودی/خرید open لحظه‌ای؛ مقدار منفی موجودی واقعی با محور صفر حفظ|
|performance|`/api/module-records`|«خروجی و بازه استاندارد عملکرد»؛ production performance با product/person/date؛ با آرشیو RPT06 مخلوط نشود|
|labor|`/api/module-records`|«نفر-ساعت محصول و فعالیت»؛ همان labor rows بدون نام افراد|
|audit|`/api/audit-log?report=1&pageSize=50...`|«تعداد رویدادهای ممیزی به تفکیک روز»؛ فقط همین صفحه سرور؛ هنگام full print همه filtered rows؛ caption کل تاریخچه ادعا نکند|

|AC|عمل/selector|assertion|
|---|---|---|
|01|هر۹تب بالا؛ figure `getByRole('figure',{name:TITLE})` یا `figure.report-chart[aria-label=TITLE]`|نمودار مرتبط همان عنوان و سری/واحد معنی‌دار؛ empty را با صفر fabricated پر نکند؛ نبود یکی از تب‌ها برای مدیر به‌عنوان اختلاف ثبت، نه حذف از دامنه.|
|02|figure/track role=img و legend، ComputedStyle، print PDF هر تب در ۱۴۴۰/۳۹۰|RTL، وزیر و رقم فارسی؛ label/legend/مقادیر در چاپ قطع نشوند؛ تعداد series و null/negative واقعی محفوظ. مشاهده DOM چاپ جای render PDF نیست.|
|03|ثبت همه GETهای تب و same response rows؛ جستجوی «جست‌وجو در …» نزدیک همان table|هیچ endpoint جدا برای نمودار؛ جدول عمومی نمودار از همه matched rows جست‌وجوی محلی پیش از paging می‌سازد، نه فقط صفحه؛ production همه plans S و audit همان server page طبق caption. پس از local search، فقط caseهایی که مبنایشان local است تغییر کنند؛ global را bug ننامید. raw null نامشخص و معلوم منفی انبار با sign و zero-axis و Excel numeric حفظ شود.|
|04|thead جدول کلین‌روم و سایر جدول‌های دارای action واقعی|ستون ویرایش بی‌عملیات غایب؛ عملیات واقعی با مجوز مدیر اگر هست حفظ؛ وجود آیکن یا نام ستون به‌تنهایی مجوز سایر نقش‌ها را اثبات نمی‌کند. کلیک save/edit business انجام نشود.|
|05|تمام anchorهای برنامه/دستور/Lot در table و flow، href و response native IDs|plan `?view=plan&plan=ID`، order `?view=forms&form=production&order=ID`، lot `?view=lot-traceability&lot=ID`؛ ID از JSON همان row، code/name جانشین ID نباشد. منبع فاقد ID/کد مبهم نباید لینک ساخته‌شده داشته باشد. برای هر نوع موجود مقصد exact ID همان منبع، بدون fallback به سند دیگر.|
|06|middle click anchor واقعی هر نوع موجود و popup/tab event؛ href با URLSearchParams|تب تازه همان ID را باز و صفحه مبدا دست‌نخورده؛ ctrl-click/open-in-new-tab native هم ممکن. صرف button onClick یا href متن کد کافی نیست؛ نمونه plan/order/lot جدا availability.|

مقصد order تاریخی: GET `/api/production-orders?focus=ID` و selector `.order-source-readonly[aria-label="منشأ دستور تولید"]` باید برای closed/cancelled/draft همان ID وضعیت read-only بدهد؛ دستور مفقود/غیرمجاز empty-state و بدون بازشدن فرم دستور دیگر. برای released، ID انتخابی همان منبع است ولی submit نشود. نمونه تاریخی خارج از۳۰۰ دستور اخیر فقط اگر واقعاً وجود دارد پذیرفته شود؛ وجود fixture۳۰۲محلی اثبات زنده نیست. مقصد plan با GET `/api/production-plans` و query=plan باید برنامه واقعاً انتخاب شود؛ notice «برنامه انتخاب‌شده از پیوند منبع» و bdi همان ID یا «شناسه برنامه در داده‌های مجاز یافت نشد». مقصد Lot با GET `/api/lot-traceability?lot=TOKEN` و input aria-label «شماره Lot» بررسی شود: TOKEN همان lotNumber/materialLot/cleanroomProductionLot ردیف API است، نه UUID یا کد ساخته‌شده؛ query.lot و trace.lot و input باید همان مقدار را حفظ کنند. به‌منظور تست missing از ID واقعی دیگر/تغییر وضعیت استفاده نشود؛ URL شناسه ناموجودِ غیرحساس می‌تواند read-only fail-closed را بسنجد، denied نقش دیگر در نشست مدیر اثبات‌پذیر نیست.

## جمع‌بندی availability و حدود بستن معیار

همه قابلیت‌های ناوبری/فیلتر/URL/سرعت/فرمتِ داده موجود قابل اجرای فقط‌خواندنی‌اند. این caseها availability جدا لازم دارند: معوقه، مازاد>۱۰۰، دو نسبت متفاوت sort، دستور بدون خروجی، nextCursor جستجوی دستور، آرشیو دارای scoreBand/مرز رنگ/چند میانگین، audit>۵۰ و زمان مساوی و unknown action، برنامه صریح بعداز117، هر lineage conflict، plan/order/lot native link و order تاریخی بیرون حد۳۰۰. برای هیچ‌کدام شمار یا کد کارخانه حدس زده نشود.

ثبت تازه برنامه/تولید/امتیاز، مسابقه master activation، اعلان خصوصی و اثبات rollback business، ویرایش/بستن/ابطال و تست نقش‌های فاقد نشست فعلی **UNVERIFIED_WRITE/ROLE** می‌مانند. migration/حفظ داده/CI/restore باید شاهد مستقل release root داشته باشند. نتیجهٔ مدیر و داده موجود هرگز به «همه نقش‌ها/همه تاریخچه‌ها» تعمیم داده نشود. از این نقشه به‌تنهایی هیچ AC بسته یا انتشار پذیرفته اعلام نمی‌شود.

منابع خوانده‌شدهٔ کد فعلی: `app/page.tsx` بخش‌های SystemAlertsView/ConsumptionVarianceView/ManagementReportsView/PerformanceReviewView و top-date؛ `app/components/{AuditReport,ProductionKpiScopePanel,useScopedProductionKpis,ProductionAchievement,VarianceOrderPicker,ReportChart,ReportSourceLink,FlowReconciliationReport,CollectionTable}.tsx`؛ `app/sections/{DailyWorkReports,ReportPerformance}.tsx`؛ `app/lib/{management-report-data,report-plan-scope-client,report-time,report-performance}.mjs` و routeهای GET گزارش. شواهد قبلی فقط برای شناخت قرارداد: `docs/operations/reports-apk4-20261029.html`، `output/reports-apk4/{final-rpt01-boundaries,monthly-product-id-report,excluded-lineage-report,monthly-product-id-brief,excluded-lineage-brief}.md`؛ هیچ‌کدام نتیجهٔ live همین انتشار نیستند.

</div>
