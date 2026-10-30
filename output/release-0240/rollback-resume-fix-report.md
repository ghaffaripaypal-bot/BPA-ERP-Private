<div dir="rtl" style="font-family:Vazir,sans-serif;text-align:right">

# ادامهٔ محدود rollback پس از READY و قطع probe

فاز `--resume-rollback` فقط برای ادامهٔ rollback موجود افزوده شد؛ هیچ deploy، migration، restore یا بازنویسی baseline/journal/terminal ندارد. دو آزمون pure ابتدا RED شدند؛ شرط رد ENV_UPDATE شکست‌خورده نیز جدا RED و سپس اصلاح شد.

فاز زیر همان lock موجود اجرا می‌شود. وجود یا ابهام rollback-enable-attempt یا rollback-verified، binding ناسازگار، HEAD متفاوت، terminal ناشناخته/غیرREADY یا history مبهم رد می‌شود. frozenOld و boundExpected دقیق، baseline همان run/intent/backup، journal و terminal نسخه قدیمی و context/commit همان snapshot کنترل می‌شوند؛ history واقعی تازه با bindTerminal به همان READY شناخته‌شده متصل و همه freshها باید READY باشند. terminal بازنویسی نمی‌شود.

پروژه باید از قبل enabled0 و HTTP503 باشد؛ فاز ENV0 نمی‌نویسد. پیش از enable، probe native فقط‌خواندنی نسخه۰٫۲۳٫۱ با SHA receipt، تمام schema/سلول‌های baseline تخلیه‌شده و objectهای فیزیکی و منطقی را دقیق تطبیق می‌دهد؛ تمام hashهای runtime قدیمی و frozenOld دوباره بررسی می‌شوند. سپس provider/history و نبود marker و env0/503 مجدداً احراز می‌شوند. فقط بعد از این کنترل‌ها marker انحصاری writeNew و enable1 و انتظار۴۰۱ انجام می‌شود.

پس از enable، probe فقط‌خواندنی نسخه/env، schema، integrity/FK و runtime و frozenOld را دوباره کنترل و rollback-verified با همان شکل قبلی و resumed=true ذخیره می‌کند. قطع پس از marker به‌عنوان وضعیت مبهم قابل replay خودکار نیست و نیازمند بررسی مالک می‌ماند. دادهٔ مشروع پیش از drain از baseline تازه حفظ می‌شود؛ نسخهٔ backup قدیمی روی داده‌ها restore نمی‌شود.

۱۸ تست متمرکز (۴ resume، ۷ provider و ۷ هویت object)، syntax دو فایل و diff-check موفق‌اند. سقف بودجه probe با guard موجود آزموده شده است. worker هیچ phase، شبکه، CLI، ENV/restart، DB واقعی یا commit اجرا نکرد. app و artifact و HEAD نامزد تغییر نکرده‌اند. اجرای واقعی تنها توسط root پس از بازبینی مستقل انجام می‌شود.

</div>
