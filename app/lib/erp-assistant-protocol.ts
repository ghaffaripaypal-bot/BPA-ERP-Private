export const assistantResponseType = 'application/x-ndjson';
export const assistantQuestionLimit = 1200;
export const assistantReportLimit = 5;
export const assistantProviderLabels = { openai: 'OpenAI', deepseek: 'DeepSeek' } as const;
export type AssistantProviderIdentity = keyof typeof assistantProviderLabels;

export function isAssistantReportIndex(value: string | null): value is string {
  return value !== null && /^\d$/.test(value) && Number(value) < assistantReportLimit;
}

export const assistantMessages = {
  ASSISTANT_UNAVAILABLE: 'دستیار ERP فعلاً پاسخ نمی‌دهد.',
  AUTH_REQUIRED: 'نشست فعال سامانه لازم است.',
  ACCESS_DENIED: 'مجوز فعلی مشاهدهٔ این اطلاعات کافی نیست.',
  ORIGIN_REQUIRED: 'مبدأ درخواست معتبر نیست.',
  JSON_REQUIRED: 'قالب درخواست معتبر نیست.',
  INVALID_ARGUMENTS: 'پرسش یا اطلاعات مورد نیاز آن معتبر نیست.',
  EXTERNAL_FILE_DISABLED: 'دستیار از گزارش‌های ثبت‌شده در ERP پاسخ می‌دهد. نام گزارش را بنویسید.',
  IMAGE_NOT_FOUND: 'پیوست این پیام در دسترس نیست.',
  IMAGE_CONFLICT: 'این شناسه قبلاً برای پیوست دیگری استفاده شده است.',
  IMAGE_FORMAT: 'قالب پیوست شناخته نشد یا فایل معتبر نیست.',
  IMAGE_TOO_LARGE: 'حجم پیوست باید حداکثر ۴ مگابایت باشد.',
  IMAGE_QUOTA: 'سقف بارگذاری پیوست امروز پر شده است.',
  HISTORY_UNAVAILABLE: 'خواندن یا ذخیرهٔ سابقهٔ گفتگو انجام نشد.',
  TURN_IN_PROGRESS: 'پاسخ همین گفتگو هنوز در حال آماده‌شدن است.',
  TURN_CONFLICT: 'شناسهٔ ارسال با پیام دیگری استفاده شده است.',
  TURN_FAILED: 'ارسال قبلی کامل نشد. پرسش را دوباره بفرستید.',
  ARTIFACT_NOT_FOUND: 'فایل این گزارش در دسترس نیست.',
  SNAPSHOT_CHANGED: 'موجودی یا مبنای گزارش تغییر کرده است. گزارش تازه بگیرید.',
  PDF_RENDER_BUSY: 'ساخت PDF دیگری در حال انجام است. چند لحظه بعد دوباره تلاش کنید.',
  REPORT_TOO_LARGE: 'تعداد ردیف‌ها برای یک فایل زیاد است. بازهٔ کوتاه‌تری را انتخاب کنید.',
  INVALID_IMAGE: 'پیوست معتبر و قابل‌خواندن نیست.',
  REQUEST_TOO_LARGE: 'پرسش طولانی است. آن را کوتاه‌تر کنید.',
  TOOL_NOT_ALLOWED: 'این گزارش در دستیار ERP در دسترس نیست.',
  TOOL_LIMIT: 'برای این پرسش تعداد گزارش‌های بیشتری لازم است. آن را به چند پرسش کوچک‌تر تقسیم کنید.',
  DATA_REQUIRED: 'برای پاسخ، اطلاعات کافی از گزارش‌های ERP دریافت نشد.',
  DATA_CHANGED: 'اطلاعات مبنا تغییر کرد. پرسش را دوباره بفرستید.',
  ERP_UNAVAILABLE: 'خواندن اطلاعات از ERP انجام نشد.',
  ASSISTANT_ACCOUNT_LIMIT: 'سهم درخواست‌های این حساب برای دستیار تمام شد. بعداً دوباره تلاش کنید.',
  ASSISTANT_SHARED_LIMIT: 'سهم مشترک درخواست‌های دستیار تمام شد. بعداً دوباره تلاش کنید.',
  ASSISTANT_COUNTER_UNAVAILABLE: 'کنترل سهم مصرف دستیار در دسترس نیست.',
  PROVIDER_CONFIG_INVALID: 'تنظیمات سرویس هوش مصنوعی کامل نیست.',
  PROVIDER_ACCESS_DENIED: 'سرویس هوش مصنوعی دسترسی این پروژه را تأیید نکرد.',
  PROVIDER_QUOTA: 'سقف مصرف یا اعتبار سرویس هوش مصنوعی مانع دریافت پاسخ شد.',
  PROVIDER_RESPONSES_UNAVAILABLE: 'مسیر Responses برای این پروژه در دسترس نیست.',
  PROVIDER_REQUEST_REJECTED: 'سرویس هوش مصنوعی درخواست را نپذیرفت.',
  PROVIDER_CONNECTION_LOST: 'ارتباط با سرویس هوش مصنوعی قطع شد. دوباره تلاش کنید.',
  PROVIDER_OUTPUT_LIMIT: 'پاسخ به سقف طول رسید. بخش موردنیاز را در یک سؤال کوتاه‌تر بپرسید.',
  PROVIDER_MODEL_UNVERIFIED: 'سرویس هوش مصنوعی مدل درخواستی را تأیید نکرد.',
  PROVIDER_TIER_UNVERIFIED: 'سرویس هوش مصنوعی اجرای حالت Fast را تأیید نکرد.',
  PROVIDER_REASONING_UNVERIFIED: 'سرویس هوش مصنوعی سطح استدلال درخواستی را تأیید نکرد.',
  PROVIDER_STREAM_INVALID: 'پاسخ تدریجی سرویس هوش مصنوعی کامل یا تأیید نشد.',
  RESPONSE_INTERRUPTED: 'ارتباط با ERP پیش از پایان پاسخ قطع شد. دوباره تلاش کنید.',
  TIMEOUT: 'زمان دریافت پاسخ تمام شد. دوباره تلاش کنید.',
};

export type AssistantCode = keyof typeof assistantMessages;
export type AssistantSource = { label: string; href: string; readAt: string };
export type AssistantFrame =
  | { type: 'delta'; text: string }
  | { type: 'source'; source: AssistantSource }
  | { type: 'artifact'; artifact: AssistantArtifact }
  | { type: 'error'; error: { code: AssistantCode; message: string } }
  | { type: 'done'; mode?: AssistantMode };

export type AssistantMode = 'erp' | 'chat';
export type AssistantRequestMode = AssistantMode | 'auto';
export type AssistantFileFormat = 'xlsx' | 'pdf';
export const assistantFileMime: Record<AssistantFileFormat, string> = {
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pdf: 'application/pdf',
};
export type AssistantArtifact = { format: AssistantFileFormat; filename: string; href: string };
export type AssistantImageRef = { id: string; contentType: string; href: string; filename?: string };
export type AssistantStoredTurn = {
  requestId: string;
  conversationId: string;
  mode: AssistantMode;
  question: string;
  answer: string | null;
  redacted?: true;
  status: 'pending' | 'complete' | 'failed';
  createdAt: string;
  sources: AssistantSource[];
  artifacts?: AssistantArtifact[];
  image: AssistantImageRef | null;
};
export type AssistantConversation = { id: string; lastAt: string };
export type AssistantHistoryListing = {
  conversationId: string;
  turns: AssistantStoredTurn[];
  hasMore: boolean;
  conversations: AssistantConversation[];
  nextBefore?: string | null;
  nextConversationBefore?: string | null;
};
