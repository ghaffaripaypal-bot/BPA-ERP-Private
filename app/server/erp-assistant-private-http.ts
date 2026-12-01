import { apiKeyJson } from '../lib/api-key-http';

export class AssistantPrivateIssue extends Error {
  constructor(readonly code: string, readonly status: number) { super(code); }
}

const errors: Record<string, string> = {
  AUTH_REQUIRED: 'نشست فعال سامانه لازم است.',
  ACCESS_DENIED: 'دسترسی به این اطلاعات مجاز نیست.',
  ORIGIN_REQUIRED: 'مبدأ درخواست معتبر نیست.',
  INVALID_ARGUMENTS: 'شناسه یا ورودی معتبر نیست.',
  ALIAS_TARGET_NOT_FOUND: 'رکورد فعال با این کد در دسترس نیست.',
  ALIAS_CONFLICT: 'این نام مستعار قبلاً برای رکورد دیگری تأیید یا رزرو شده است.',
  EXTERNAL_FILE_DISABLED: 'دستیار فقط از داده‌های ثبت‌شده در سامانه گزارش می‌دهد.',
  ALIAS_LIMIT: 'فهرست نام‌های مستعار به سقف ۳۲ مورد رسیده است.',
  ALIAS_BODY_TOO_LARGE: 'ورودی نام مستعار بیش از حد طولانی است.',
  IMAGE_NOT_FOUND: 'پیوست پیدا نشد.',
  IMAGE_CONFLICT: 'این شناسه قبلاً برای پیوست دیگری استفاده شده است.',
  IMAGE_FORMAT: 'قالب پیوست شناخته نشد یا فایل معتبر نیست.',
  IMAGE_TOO_LARGE: 'حجم پیوست باید حداکثر ۴ مگابایت باشد.',
  IMAGE_QUOTA: 'سقف بارگذاری پیوست امروز پر شده است.',
  ASSISTANT_UNAVAILABLE: 'دستیار ERP فعلاً در دسترس نیست.',
  ARTIFACT_NOT_FOUND: 'فایل این گزارش در دسترس نیست.',
  SNAPSHOT_CHANGED: 'موجودی یا مبنای گزارش تغییر کرده است. گزارش تازه بگیرید.',
  PDF_RENDER_BUSY: 'ساخت PDF دیگری در حال انجام است. چند لحظه بعد دوباره تلاش کنید.',
  REPORT_TOO_LARGE: 'تعداد ردیف‌ها برای یک فایل زیاد است. بازهٔ کوتاه‌تری را انتخاب کنید.',
};

export function assistantPrivateJson(body: unknown, status = 200) {
  const response = apiKeyJson(body, status);
  response.headers.set('Cross-Origin-Resource-Policy', 'same-origin');
  return response;
}

export function assistantPrivateError(error: unknown) {
  const unauthorized = error instanceof Error && error.message === 'AUTH_REQUIRED';
  const denied = (error as { code?: string })?.code === 'ACCESS_OPERATION_DENIED' || (error instanceof Error &&
    (error.message === 'ROLE_PERMISSION_DENIED' || error.message === 'PIN_CHANGE_REQUIRED'));
  const status = error instanceof AssistantPrivateIssue ? error.status : unauthorized ? 401 : denied ? 403 : 503;
  const code = error instanceof AssistantPrivateIssue ? error.code : unauthorized ? 'AUTH_REQUIRED' : denied ? 'ACCESS_DENIED' : 'ASSISTANT_UNAVAILABLE';
  return assistantPrivateJson({ error: { code, message: errors[code] ?? errors.ASSISTANT_UNAVAILABLE } }, status);
}

export function assistantUuid(value: unknown) {
  return typeof value === 'string' && value.length === 36 && /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(value)
    ? value.toLowerCase() : null;
}

export function conversationKey(value: unknown) {
  return value === undefined || value === 'default' ? 'default' : assistantUuid(value);
}

export function requireAssistantOrigin(request: Request, writing = false) {
  const origin = request.headers.get('origin');
  if (request.headers.get('sec-fetch-site') === 'cross-site' || ((writing || origin !== null) && origin !== new URL(request.url).origin)) {
    throw new AssistantPrivateIssue('ORIGIN_REQUIRED', 403);
  }
}
