<div dir="rtl" style="font-family:Vazir,sans-serif;text-align:right">

# اصلاح فقط ابزار انتشار: هویت منطقی فایل‌های backup

اشکال پیش از maintenance با دو FileBucket موقت واقعی بازتولید شد: key، body، HTTP/custom metadata و importedUploaded یکسان، اما blob/version UUID متفاوت بود. مقایسه فیزیکی متفاوت و آزمون fallback قبلی RED شد. هیچ پایگاه یا فایل واقعی کارخانه استفاده نشد.

تابع self-contained جدید logicalObjectDigest فقط refs و blobs را مستقیم می‌خواند؛ list/init یا ساخت directory ندارد. کلید فعال با نام ref مبتنی بر SHA تطبیق دارد؛ blob امن، فایل واقعی بدون symlink، body SHA/size/etag و uploaded ISO کنترل می‌شوند. digest نهایی شامل keyهای مرتب، محتوا و metadata canonical است؛ شناسه داخلی blob/version در مقایسه backup وارد نمی‌شود. خروجی فقط count/bytes/digest است و raw key یا metadata چاپ نمی‌شود.

probeScript هر دو شاهد را برمی‌گرداند و ثبات فیزیکی قبل/بعد واقعی را نگه می‌دارد. prepareExpected فقط backupLogicalObjects از نسخه مستقل بازیابی‌شده می‌سازد. در intent، تطبیق backup با live.logicalObjects انجام و سپس live.objects واقعی در expected.objects به‌عنوان baseline فیزیکی ذخیره می‌شود. finalize هم baseline فیزیکی و هم هویت منطقی backup را بررسی می‌کند. کنترل‌های قبلی schema/سلول‌ها و rollback و سقف فرمان ۷۰۰۰ حذف یا ضعیف نشده‌اند.

هفت تست آفلاین موفق‌اند: UUID تازه با هویت یکسان، canonical metadata، تغییر metadata و HTTP/uploaded، دستکاری body، ref غلط، blob ناامن، عدم ساخت پوشه، serialization مستقل و رد symlink/junction. فرمان‌های تولیدشده probe برای هر دو نسخه با همان liaraMaintenanceCommand سنجیده شدند؛ اگر expected-preservation واقعی موجود باشد همان projection استفاده می‌شود و در نبود آن fixture schema آزموده می‌شود. syntax سه helper موفق و diff-check پاک است.

فقط preservation.mjs، ops-common.mjs، release-operator.mjs، فایل تست آفلاین جدید و این گزارش تغییر کردند. **commit انجام نشد**؛ HEAD همچنان 2652c092483a79eef034772ee8c93b4855d00c80 است. app، artifact و stage تغییر نکردند؛ شبکه، production، maintenance و full suite اجرا نشدند. بازبینی مستقل root پیش از استفاده لازم است.

</div>
