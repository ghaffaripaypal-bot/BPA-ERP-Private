<div dir="rtl" style="font-family:Vazir,sans-serif;text-align:right">

# بازبینی مستقل preflight آماده‌شده — محلی

مبنای شروع بازبینی `932f55d1`؛ diff پیگیری worker نسبت به `4f0be8b3` و فایل‌های تازهٔ collector/template در working tree خوانده شدند. این بازبینی فقط کد/شواهد موجود را خواند؛ هیچ credential، API، remote transport، اجرای collector روی میزبان واقعی، تست یا benchmark اجرا نشد. پنجرهٔ سنجش مستقل عامل کارایی رعایت شد.

## یافتهٔ P2 — تعویض hashهای ممیزی با HEAD تازه، بدون بازبینی predicate

در نسخهٔ بررسی‌شدهٔ `scripts/lib/reports-readonly-preflight.mjs:101-117`، trusted template فقط شکل `paths/allowedPaths` و نام‌های mandatory در `sourceFiles` را الزام می‌کرد. hashهای داخل `template.sourceFiles` با hashهای cohort برابر نمی‌شدند؛ فقط actual checkout و Git HEAD با مقدار دلخواهِ تازهٔ cohort مقایسه می‌شدند.

در نتیجه، بعد از تغییر و commit یک initializer الزامی، cohort می‌توانست hash/HEAD/candidate/intent تازه و کاملاً معتبر بگیرد، ولی predicate ممیزی schema از template قدیمی بماند. اثبات «سورس متعلق به HEAD است» به‌تنهایی اثبات «predicate ممیزی برای همین initializer بازبینی شده» نیست. این خلأ پیش از loadRemote باید رد شود، زیرا preflight مبنای اجازهٔ GET فقط‌خواندنی است.

worker یافته را تأیید کرد. اصلاح مورد انتظار: برای هر mandatory source، hash cohort دقیقاً hash reviewed template باشد، و علاوه بر آن FS و Git HEAD همان source را تأیید کنند. خود hash فایل template فقط در cohort قرار می‌گیرد تا چرخهٔ self-hash ایجاد نشود. تغییر source الزامی باید template تازه و بازبینی‌شده داشته باشد.

RED لازم دقیق است: یک mandatory source را پیش از commit در Git مصنوعی تغییر دهید؛ تمام hashهای FS/cohort و HEAD/candidate/intent را با آن تغییر معتبر بسازید، ولی template مورداعتماد را قدیمی نگه دارید. پیش از gate باید به transport می‌رسید؛ پس از gate باید در `source-contract` و پیش از loadRemote رد شود. صرف ساختن یک hash نادرست، این خلأ را بازتولید نمی‌کند.

**وضعیت در این snapshot: نیازمند اصلاح و بازاجرای محدود؛ حکم نهایی پس از دریافت diff/شاهد تازه ثبت می‌شود.**

## مرزهای درست مشاهده‌شده

- collector اجرایی از مسیر ثابت سورس گرفته می‌شود و mirror cohort باید دقیقاً همان bytes را داشته باشد؛ collector دلخواه از evidenceDirectory به‌عنوان کد مورداعتماد اجرا نمی‌شود.
- `regularBytes` فایل عادی، بدون symlink/hardlink و realpath دقیق می‌خواهد. sourceها با native `git cat-file --batch` به HEAD پین می‌شوند؛ فقط CRLF در مقایسهٔ source-to-HEAD عادی می‌شود و bytes cohort همچنان SHA دقیق دارند.
- candidate/frozen-stage/runtime-tree/source/command-budget پیش از `loadRemote` بررسی می‌شوند. nonce تازه، recheck فایل‌های candidate، proof expiry، schema SHA و runtime digest به همان run بسته‌اند.
- collector فقط builtinها و better-sqlite3 موجودِ میزبان را دارد؛ مسیر DB ثابت است، اتصال `readonly:true,fileMustExist:true` و `PRAGMA query_only=ON` دارد. کوئری‌هایش فقط schema و `table_info` هستند؛ migration/نصب/خواندن ردیف تجاری در collector وجود ندارد.
- entry بدون آرگومان فقط OFFLINE چاپ می‌کند. import کتابخانه credential/network را شروع نمی‌کند؛ `--run` صریح و همچنان مشروط به مجوز تازه است. این یک کنترل فنی مجوز انسانی نیست و مجوز پیشین را تجدید نمی‌کند.
- خطاها به stage/reason از enum محدود تبدیل می‌شوند؛ raw message/cause/token/provider text چاپ نمی‌شود. خطای remote با exact authored invariant message به reason محدود تبدیل می‌شود؛ متن مشابه یا ناشناخته عمومی می‌ماند.
- مشاهدهٔ موفق synthetic، علت تاریخی `READONLY_PREFLIGHT_UNAVAILABLE` را تعیین نمی‌کند. علت اصلی اجرای تاریخی همچنان نامشخص است؛ هیچ اصلاح این مرحله live acceptance محسوب نمی‌شود.

## بازبینی مجدد نهایی — `1d19f93a`

**Approved در دامنهٔ این اصلاح؛ صفر یافتهٔ P1/P2 باز.** هیچ تست سنگین یا ارتباط خارجی توسط بازبین اجرا نشد. کد نهایی، تست‌های واقعیِ اصلاح‌شده و لاگ‌های تازه خوانده شدند؛ اعلام PASSهای زیر گزارش اجرای worker و مشاهدهٔ مستقیم لاگ است، نه بازاجرای بازبین.

۱. P2 تطبیق template **رفع شد**: `reports-readonly-preflight.mjs:103-106` اکنون تک‌تک hashهای mandatory را با reviewed template دقیق برابر می‌کند؛ hash خود فایل template جدا در cohort الزامی است، داخل template.sourceFiles قرار نمی‌گیرد و چرخهٔ self-hash ندارد. بعد از آن، source path/UTF8/HEAD و bytes واقعی FS بررسی می‌شوند. normalization فقط CRLF→LF و فقط برای مقایسهٔ source-to-HEAD است؛ cohort/FS SHA همچنان دقیق است و UTF8 نامعتبر با TextDecoder fatal رد می‌شود.

۲. خطای واقعی دومی که worker یافت نیز **رفع شد**: collector قبلی `checkedAt` و `expiresAt` را از دو خواندن clock می‌ساخت؛ گذشت یک millisecond باعث می‌شد expiry از سقف exact validator تجاوز کند. اکنون `expiresAt` از `Date.parse(checkedAt)+600000` مشتق می‌شود. test clock فقط وابستگی Date میزبانِ collector واقعی را عوض می‌کند؛ query_only/env/runtime/schema منطق واقعی اجرا می‌شوند.

شاهد RED دقیق هر دو در `preflight-template-clock-red.log` است: stale reviewed predicate به‌جای reject پذیرفته شد؛ clock tick نیز با `observation-validation/invalid-proof` proof خود را رد کرد. `preflight-template-clock-green.log` همان دو مورد را۲/۲PASS و `preflight-trusted-focused-final.log`۳۳/۳۳PASS/صفرskip ثبت می‌کند. پس از نهایی‌شدن comment/template، `preflight-final-template-caller-green.log` پنج آزمون انتخابی را۵/۵PASS دارد؛ این۵ مورد به۳۳ مورد جمع مضاعف نمی‌شوند. substitution collector با baseline واقعی `4f0be8b3` نیز در `preflight-untrusted-collector-baseline-red.log` به‌صورت missing expected rejection بازتولید شده است.

بازبین همهٔ **۱۱۰ mandatory path** فعلی را با FS SHA محاسبه و مقایسه کرد: **صفر mismatch**؛ `WorkspacePrivate.tsx` و `scripts/sync-prerendered-shell.mjs` نیز در closure هستند. SHA template: `e694a8eb2b08c94d2700b4a866e8f58db42ad8c9b916281c87cdb7538c9be604`؛ SHA collector: `05bc0b70379714c4792faebdee9d8d5312601a825a26cbc46b73e4e0a8ca97a8`. mirror همچنان باید byte-exact با همین trusted collector باشد، و همه sourceها باید به HEAD candidate پین شوند. فایل‌های frontend که عامل دیگر تغییر می‌دهد، قبل از cohort واقعی باید commit و به همان source closure نهایی متصل شوند؛ آماده‌بودن working tree جای HEAD-binding را نمی‌گیرد.

default entry همچنان OFFLINE است، credential/network فقط پس از تمام گیت‌های محلی و `--run` جدا فعال می‌شوند، و خطاهای آینده stage/reason محدود دارند. catch بالای entry فقط خطای غیرمنتظره را safe می‌کند و raw exception را چاپ نمی‌کند؛ مسیر معمول/transport/collector از outer generic catch تاریخی استفاده نمی‌کند. این approval مجوز `--run`، انتشار یا live acceptance نیست. **علت historical شکست قبلی هنوز UNKNOWN است**؛ دو خطای محلیِ بازتولیدشده به گذشته نسبت داده نمی‌شوند.

## الحاق بازبینی متنی BOM و config-stage

پس از بزرگ‌شدن graph، diagnostic واقعی۲۱۶runtime path/contract۱۴۷source، از سقف unchanged۷۰۰۰بایت با reserve۱۰۲۴ توکن عبور می‌کرد. worker، RED واقعی و سپس۸focused موفق (۶boundary+۲BOM) ثبت کرد. بازبین مستقلاً source/diff و آزمون‌ها را خواند؛ تست یا credential/network اجرا نکرد.

یافتهٔ P1/P2 تازه در این تغییر دیده نشد. config کامل با JSON.stringify در فایل سوم stage می‌شود و در bundlehash حضور دارد؛ chunk۲۰۴۸، prefixSHA، O_EXCL/O_NOFOLLOW، nlink، اندازه و partial-write guard همان قبلی‌اند. final هر۳SHA را قبل از parse/import/collector می‌سنجد؛ config نمی‌تواند contractBytes یا nonce معتبر را override کند. schema/runtime/source/HEAD و بودجهٔ همه commandها همچنان پیش از loadRemote/token اعتبارسنجی می‌شوند. سقف/reserve یا مسیرها کم نشدند؛ diagnostic۳۱command/max۴۹۶۸بایت خوانده شد. خطا فقط finite enum است و raw cause/path/credential ذخیره نمی‌شود.

در قیاس source/HEAD، TextDecoder fatal+ignoreBOM:true مانع حذف خودکار BOM می‌شود؛ فقط CRLF→LF مجاز و digest واقعیFS همچنان دقیق است. fixture واقعی Git با BOM تازه+cohortSHA معتبر، negative معنادار است و runner همان helper را صدا می‌زند. این حکم static محدود است؛ pin تازهٔ source/template و trusted integration کامل پس از freeze هنوز لازم‌اند. علت تاریخی preflight پیشین همچنان نامعلوم است و این نقایص آینده به آن نسبت داده نمی‌شوند.

## حکم نهایی source pin،CSS وterminal-message — a264f455

diff نهاییBOM/config وexactreviewedCSS مستقلاً به‌صورت فقط‌خواندنی بررسی شد؛یافتهٔP1/P2 باز دراین دامنه نیست. CSS فقطوقتی `Object.hasOwn(template.sourceFiles,source)` استپذیرفته می‌شود؛CSS ناشناخته باHEAD/cohort تازه هم پیش ازcredential/loadRemote رد می‌شود. closure نهایی۱۸۸source شامل۵۱supportmember/CSSstub،۳۴فایلworkspace،Shared/Private/types/factory、vite وbuild/prerender/sync helpers است؛self-template جداست وچرخهٔhash ندارد. config کامل باهمانprefix/size/nlink/O_EXCL/O_NOFOLLOW وSHAهرسهblob پیش ازparse/importاعتبارسنجی می‌شود؛contractBytes/nonce مورداعتماد برconfig تقدم دارد. decoderfatal+ignoreBOM:true فقطCRLF را normalize می‌کند؛BOM به‌اشتباه حذف نمی‌شود. سقف۷۰۰۰/reserve۱۰۲۴ عوض نشده است.

delta آخر metadata نیز بررسی شد: shortcut قبلی برابری دوmessageمفقود/null/empty/number/boolean راexact می‌گرفت. whole-caller RED واقعی،missing-both را تا۱بارload/۲۶command می‌رساند؛matrix۹مورد،۵FAILواقعی داشت. اصلاح فقطexactshortcut را به هر دوnonemptystring وبرابریexact محدود کرد؛fallback truncation بی‌تغییر ماند وpolicyتازهٔtrim حدس زده نشد. آزمون‌ها۷malformed،positiveexact قبلی،validtruncation وmissing/wrong-runtimeproof رادرcaller واقعی می‌سنجند؛ردmalformed قبل ازcredential/transport است. اینP2ساختارmetadata است؛علتhistoricalpreflight همچنانUNKNOWN می‌ماند.

شاهد worker خوانده شد،بازاجرای تست توسط ممیز انجام نشد: `preflight-terminal-message-focused-final.log` **۵۵/۵۵PASS،صفرskip/cancel،exit0**. commit `a264f45537fb7aac1a6a0cddd8154b6d1e48b6a8`؛`preflight-terminal-message-head-fs-binding.json` تمام۱۸۸source+self راregular/FSexact/actualHEADbound تأیید می‌کند. templateSHA=`443e508a8deef968ccb41813f74d85ea6d7793dd83f8424f76b7d9d1a86aadce`. `preflight-terminal-message-local-runtime-inventory.json` همه۱۹۷runtimehash قبلی راهمان یافت؛۳۳command/max۴۹۹۹ بایت باهمانlimit/reserve است. app/build/runtime بااینdelta تغییرنکرد؛بعداًHEAD0d2 فقطtooling۵ رااضافهکرد وartifactcanonical جدا bind شد.

default همچنانOFFLINE؛collector ازمسیرثابت trusted وmirror بایت‌برابر است؛همهگیت‌هایcandidate/template/source/HEAD/runtime/budget قبل ازauth/network هستند وخطا finite stage/reason است. هیچ credential،networkproduction،--run واقعی یا مجوزlive دراین review/آزمون‌هایsynthetic استفاده نشد. اینapproval برایگیت آینده است؛unknown علت اجرای تاریخی راحل‌شده معرفی نمی‌کند.



## نتیجهٔ کامل هماهنگ‌کننده پس از سنجش نهایی

واحد تازهٔ۳۰۶فایلی روی b054:۲۴۱۳تست،۲۴۱۲PASS،۰FAIL/۰cancel،۱portableSKIP،exit0 وsourceUnchanged=true. شکست نخست۲۴۰۹تستی با۱FAILساختاری وraw/SHA خود مستقل حفظ شد؛ اصلاح b054 فقط assertionِ Node وبدون تغییر app/build/browser/runtime بود. portable دقیق مستقل۱/۱PASS وtrial۶/۶PASS است؛trial درfullunit نیزاجرا شد وبهشمارکل اضافه نمی‌شود.

مرورگر کامل:۱۲۶/۱۲۶فایل،۲۳۲تست،صفرskip/failedfile،همهexit0،بدونwatchdog/interruption وتمامsourceinputs/testsourceها ثابت. SHAخلاصه اصلی829b849c824478fe3caf8972b7ba42405fd6a03e83c10e21850694118c9dd234 است. proof پس ازهردوگیت درfinal-production-source-business-preservation.json،همان۴۵۸source/hash38e4،۱۷۰businessdigest26a60 وschema485aa را تأیید کرد.

سنجش formalِ HEAD0d2 رویcanonical مستقل حفظ شده است:۰۵=۴۰/۴۰ و۰۶/۰۷=۸۰/۸۰؛جمع۱۲۰نمونه و۱۲primeمجزا. ایننتیجه بهCIانتشارآینده یا۶۰پذیرشزنده تبدیل نمی‌شود؛live۰ ووالدها بازند. ممیزی مستقل per-ac-readonly-audit-20261030.json اکنون۶۰متن مستقلAC+۲child را با۸۴فایل واقعی کد/تست/شاهد وSHA آنها تطبیق می‌دهد؛اینممیز درآنمرحله تست تازه اجرا نکرد. summaryامن گیت‌ها full-gates-local-safe-summary.json است.

</div>
