# راهنمای مستندات BPA ERP

این پوشه مرجع پایدار پروژه است. Chatها برای انجام کارند؛ تصمیم‌های ماندگار، وضعیت و معیار پذیرش باید اینجا ثبت شوند.

## مسیر مطالعه

| نیاز | سند مرجع |
|---|---|
| وضعیت فعلی نسخه و مخزن | [project-state.md](project-state.md) |
| هدف، محدوده و قواعد کارخانه | [product/vision-and-scope.md](product/vision-and-scope.md) |
| گردش متصل تولید تا خروج | [product/workflows.md](product/workflows.md) |
| نقش‌ها و دسترسی‌ها | [product/roles-and-permissions.md](product/roles-and-permissions.md) |
| معماری، D1، R2 و API | [architecture/system-overview.md](architecture/system-overview.md) |
| فایل‌ها و داده‌های مرجع | [data/source-register.md](data/source-register.md) |
| نقشه راه و کارهای باز | [plans/master-roadmap.md](plans/master-roadmap.md) |
| چک‌لیست آمادگی نسخه ۱ | [plans/v1-readiness-checklist.md](plans/v1-readiness-checklist.md) |
| تقسیم کار بین Taskها | [chat-routing.md](chat-routing.md) |
| توسعه، Git و انتشار | [operations/development-and-deployment.md](operations/development-and-deployment.md) |
| تست و مدرک پذیرش | [operations/testing-and-evidence.md](operations/testing-and-evidence.md) |

## سلسله‌مراتب اعتبار

در تعارض اطلاعات، اولویت چنین است:

1. فایل یا فرم واقعی و جدید تأییدشده BPA
2. رفتار فعلی تأییدشده در محیط عملیاتی
3. کد، Migration و تست‌های همین Commit
4. اسناد این پوشه
5. Memory و Chatهای قدیمی

هر تغییری که تصمیم محصول، گردش، نقش، ساختار داده یا روش انتشار را عوض می‌کند باید سند مربوط را نیز به‌روزرسانی کند.
