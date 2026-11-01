<div dir="rtl" style="font-family:Vazir,sans-serif;text-align:right">

# بازبینی مستقل اتصال preflight احرازشده

**نتیجه: P1 قبلی بسته است؛ یک P2 دربارهٔ کامل‌بودن فهرست runtime باز می‌ماند.** محدوده، تغییر `275ea1d` و اتصال آن به اپراتور موجود است؛ این بازبینی مجوز پذیرش زنده یا اثبات وضعیت واقعی میزبان نیست.

## P2 — فهرست runtime با کل فایل‌های stage تطبیق داده نمی‌شود

`validateCandidateMetadata` در `live-authenticated-preflight.mjs` فقط بررسی می‌کند که تمام `intent.artifactHashes` داخل `candidate-pinned.runtime` باشند. `assertStageFrozen` نیز snapshot کل stage را بررسی می‌کند، اما بررسی نمی‌کند `candidate-pinned.runtime` دقیقاً همان نتیجهٔ `treeHashes(stage/app-code)` باشد. بنابراین اگر یک فایل اجرایی یا asset خارج از `releasePaths` از فهرست runtime در metadata حذف شود، بررسی metadata و stage همچنان می‌تواند موفق شود و collector همان فایل را در `/app` هش نمی‌کند. این با ادعای بررسی کامل runtime در مرز proof مغایر است؛ سندی از حذف واقعی یا ناسازگاری میزبان در دست نیست.

**اصلاح:** پیش از خواندن credential و جمع‌آوری remote، کل `stage/app-code` را دوباره با `treeHashes` هش و دقیقاً با `candidate-pinned.runtime` مقایسه کنید. آزمون منفی حذف یا افزودن یک فایل خارج از manifest و تغییر hash آن را رد کند. پس از بررسی اولیه، اگر stage می‌تواند هم‌زمان تغییر کند، پیش از پذیرش proof نیز دوباره freeze شود.

## P1 قبلی و حدود

اپراتور دیگر proof یا هویت را از CLI نمی‌گیرد؛ پس از کنترل فایل‌های ثابت، HEAD، intent، stage، binding و بودجهٔ فرمان، یک collector تازه را با wrapper احرازشده اجرا و nonce پاسخ همان اجرا را بررسی می‌کند. پایگاه، نسخه و محیط از مسیر و فرایند واقعی میزبان خوانده می‌شوند و SQLite با readonly/query_only باز می‌شود. JSON محلی diagnostic به‌تنهایی مجوز اجرای پذیرش نیست. اعتبار این نتیجه به wrapper احرازشده و فایل‌های واقعی عملیات وابسته است؛ collector یا production در این بازبینی اجرا نشد.

سه فایل آزمون آفلاین با concurrency=1 مستقل اجرا شدند: **۳۴ موفق، صفر شکست، صفر skip**. پیش‌شرط‌های واقعی finalization، CI، انتشار، schema و پذیرش زنده جداگانه بازند. هیچ شبکه، نشست خصوصی یا پایگاه واقعی خوانده نشد.

</div>
