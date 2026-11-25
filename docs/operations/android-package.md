# بستهٔ آزمایشی اندروید BPA ERP

برنامه آیکون فعلی ERP را روی صفحهٔ برنامه‌ها نشان می‌دهد و داشبورد سامانهٔ اصلی را در Custom Tab مرورگر باز می‌کند. نسخهٔ سایت از خود سرور بارگذاری می‌شود. کوکی، ورود، مجوزهای وب، دانلود و اعلان وب تابع قابلیت و تنظیمات همان مرورگر هستند. مقصد آغاز ثابت است و از ورودی‌های Intent خوانده نمی‌شود.

```text
https://erp.evotecmed.com/?view=dashboard
```

پیاده‌سازی با AndroidX Browser انجام شده است. کلاینت وب فعلی از [اعلان وب](web-push.md) استفاده می‌کند و مدیریت آن در مرورگر می‌ماند. TWA تمام‌صفحه به اعلام رابطهٔ دامنه و هش گواهی در Digital Asset Links وابسته است. پاسخ مسیر فعلی `/.well-known/assetlinks.json` در بررسی مرحلهٔ ۱ و ۲ برابر ۴۰۴ بود. [راهنمای Custom Tabs](https://developer.chrome.com/docs/android/custom-tabs)، [راهنمای TWA](https://developer.android.com/develop/ui/views/layout/webapps/trusted-web-activities)

## شناسه و ترتیب به‌روزرسانی

| بسته | شناسه | امضا |
| --- | --- | --- |
| آزمایشی | `com.evotecmed.bpaerp.debug` | کلید Debug محلی Gradle |
| رسمی | `com.evotecmed.bpaerp` | در مرحلهٔ جداگانه تعیین می‌شود |

نسخه از `package.json` مخزن می‌آید و به نسخهٔ بستهٔ اندروید اشاره می‌کند. بخش Debug پسوند `-debug` دارد. کد نسخه اندروید برابر `major × ۱٬۰۰۰٬۰۰۰ + minor × ۱٬۰۰۰ + patch` است. برای نسخهٔ `0.65.0-debug` مقدار کد `65000` است. نسخه‌های جدید وب پس از انتشار، با همان APK قابل بارگذاری‌اند. برای به‌روزرسانی درجا، بستهٔ جدید باید همان شناسه و همان کلید امضا را داشته باشد و کد نسخه افزایش پیدا کند.

## ساخت و آزمون

از ریشهٔ مخزن، با JDK ۱۷، Gradle ۸٫۱۱٫۱، Android SDK Platform ۳۶ و Build Tools ۳۵٫۰٫۰ اجرا کنید. `JAVA_HOME` و `ANDROID_HOME` باید به ابزارهای نصب‌شده اشاره کنند. Gradle برای ساخت نخست به مخازن رسمی وابستگی دسترسی می‌خواهد. [سازگاری ابزار ساخت اندروید](https://developer.android.com/build/releases/agp-8-10-0-release-notes)

```powershell
gradle -p deployment/android :app:assembleDebug :app:lintDebug
apksigner verify --verbose --print-certs deployment/android/app/build/outputs/apk/debug/app-debug.apk
aapt2 dump badging deployment/android/app/build/outputs/apk/debug/app-debug.apk
```

خروجی Debug روی دستگاه آزمایشی دارای Android ۶ یا جدیدتر و مرورگر به‌روز باز شود. پس از نصب، آیکون «BPA ERP آزمایشی» و باز شدن نشانی ERP را بررسی کنید. ورود با حساب مجاز، دریافت اعلان پس‌زمینه و باز شدن مقصد اعلان پس از لمس، آزمون جداگانهٔ دستگاه‌اند.

## شواهد ساخت ۰٫۶۵٫۰ آزمایشی

ساخت `:app:assembleDebug` و `:app:lintDebug` از پایهٔ `6b450b24` موفق بود. Lint خطا نداشت و دو هشدار دربارهٔ شکل آیکون و تنظیمات پشتیبان‌گیری Android ۱۲ به بالا گزارش کرد. `apksigner` امضای آزمایشی v1/v2 را تأیید کرد. `zipalign`، مانیفست، منابع و DEX نیز بررسی شدند. مانیفست مجوز اجرایی درخواست نمی‌کند. لانچر، نشانی ثابت داشبورد را به AndroidX Custom Tabs می‌دهد. پاسخ عمومی داشبورد و مانیفست HTTP ۲۰۰ بود.

فایل تحویل `BPA-ERP-0.65.0-debug.apk` با اندازهٔ ۱٬۲۱۵٬۱۹۸ بایت و فایل `.sha256` در پوشهٔ `android` کنار بایگانی نسخهٔ ۰٫۶۵٫۰ قرار دارند.

```text
392cbf4bc2875c34a0cbef8d6c4fe9d5ea1af50a2dbf9b539e411f416fed1588
```

اجرای APK روی اندروید در انتظار آزمون است. این میزبان شبیه‌ساز نصب‌شده ندارد و قابلیت Windows Hypervisor Platform فعال نبود. آزمون پایهٔ وب `tests/mobile-install.test.mjs` در worktree اولیه به علت نبود وابستگی `sharp` اجرا نشد. هیچ کد اجرایی سایت یا دادهٔ عملیاتی در این مرحله تغییر نکرد.
