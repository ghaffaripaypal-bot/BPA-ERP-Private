import type { AssistantFileFormat } from '../lib/erp-assistant-protocol';

// The planner selects a response type. Text, quantities and row labels always come
// from this application or its authorized readers, never from planner output.
export const conceptDefinitions = {
  bom: 'ساختار محصول (BOM) مشخص می‌کند برای ساخت یک واحد محصول، چه قطعه‌ها و موادی و از هرکدام چه مقدار لازم است.',
  lot: 'لات یا بچ، شناسهٔ یک دستهٔ محصول یا ماده است. با آن می‌شود سوابق همان دسته را از ورود یا تولید تا مصرف و تحویل دنبال کرد.',
  cardex: 'کاردکس، ریز ورود و خروج یک کالا به‌ترتیب زمان است. موجودی، ماندهٔ کالا در یک زمان مشخص است.',
  shortage: 'کسری وقتی پیش می‌آید که مقدار موردنیاز برنامه از مقدار قابل‌مصرف بیشتر باشد. اگر مقدار نیاز یا موجودی معلوم نباشد، کسری هم نامشخص است.',
  payroll: 'حقوق و دستمزد، محاسبهٔ دریافتی هر نفر از روی کارکرد، مزایا و کسورات اوست.',
  qc: 'کنترل کیفیت یعنی بررسی اینکه کالا یا فرایند با معیارهای پذیرش مطابقت دارد. نتیجه می‌تواند پذیرش، رد یا نیاز به اصلاح باشد.',
  scrap: 'ضایعات، مقداری است که از چرخهٔ تولید قابل‌استفاده خارج شده است. قطعهٔ تعمیری برای اصلاح جدا می‌شود و لزوماً ضایعات نیست.',
  workOrder: 'دستور کار مشخص می‌کند چه محصولی، با چه مقدار و برای کدام عملیات باید ساخته شود. ثبت تولید نشان می‌دهد چه مقدار واقعاً ساخته شده است.',
};

const clarificationPrompts = {
  product: 'کدام کالا را می‌گویید؟ اسم یا کدش را بفرستید.',
  warehouse: 'موجودی کدام انبار را می‌خواهید؟',
  period: 'چه بازه‌ای را بررسی کنم؟',
  report: 'کدام گزارش را می‌گویید؟',
  metric: 'کدام عدد گزارش را می‌خواهید؟ مثلاً تعداد کل، تعداد پذیرفته یا ضایعات؟',
};
export const dialogueOptions = {
  language: {type:'string',enum:['translate','rewrite','define'],description:'برای ترجمه یا بازنویسی متن خود کاربر یا تعریف مستقل یک مفهوم؛ حتی اگر موضوع متن نام یک بخش شرکت باشد. برای پرسش دربارهٔ داده‌های واقعی این شرکت این گزینه را انتخاب نکن.'},
  general: {type:'string',enum:['new','continue'],description:'درخواست مستقل روزمره یا بازنویسی و ترجمهٔ متن ارسالی: new. پیگیری پاسخ عمومی قبلی: continue. برای داده‌های واقعی این شرکت یا پیگیری گزارش استفاده نکن.'},
  explain: {type:'boolean',description:'برای توضیح عمومی یک مفهوم ERP به زبان خود کاربر true بده؛ فقط وقتی سؤال کاملاً مستقل از داده یا وضعیت این شرکت است. برای راهنمایی دربارهٔ مسیر خاص در سایت یا رکورد واقعی این گزینه مجاز نیست.'},
  concept: {type:'string', enum:Object.keys(conceptDefinitions), description:'برای تعریف یا توضیح مفهومی ERP، مفهوم مرتبط را انتخاب کن. برای پرسش دربارهٔ مقادیر واقعی از ابزار خواندن استفاده کن.'},
  clarify: {type:'string', enum:Object.keys(clarificationPrompts), description:'اگر فقط یک مشخصهٔ ضروری از درخواست معلوم نیست، همان را بپرس.'},
  greeting: {type:'boolean', description:'برای سلام یا احوالپرسی مستقل true بده.'},
};

export function dialogueReply(args:unknown) {
  if (!args || typeof args !== 'object' || Array.isArray(args)) return null;
  const entries = Object.entries(args);
  if (!entries.length) return '';
  if (entries.length !== 1) return null;
  const [key, value] = entries[0];
  if (key === 'greeting' && value === true) return 'سلام! کدام گزارش یا سؤال ERP را بررسی کنیم؟';
  if (typeof value !== 'string') return null;
  if (key === 'concept' && Object.hasOwn(conceptDefinitions, value)) return conceptDefinitions[value as keyof typeof conceptDefinitions];
  if (key === 'clarify' && Object.hasOwn(clarificationPrompts, value)) return clarificationPrompts[value as keyof typeof clarificationPrompts];
  return null;
}

export const operations = ['summary', 'countRows', 'sum', 'maximum', 'minimum'] as const;
export type ReportPresentation = { operation: typeof operations[number]; column?: string };
export const presentationSchema = {
  type: 'object', additionalProperties: false, required: ['operation'],
  description: 'شکل جواب را از معنی سؤال (حتی فینگلیش) انتخاب کن. برای جدول فقط ردیف‌های منطبق را با فیلترهای خواننده بگیر. countRows تعداد ردیف است، نه مقدار تولید. برای جمع/کمترین/بیشترین، کلید یا عنوان دقیق ستون را هم بده؛ مثلاً scrapCount برای تعداد ضایعات و acceptedCount برای تعداد پذیرفته. برای گزارش فهرستی این گزینه را حذف کن.',
  properties: {operation:{type:'string', enum:operations}, column:{type:'string', maxLength:100}},
};
export function parsePresentation(input:unknown): ReportPresentation | undefined {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return;
  const { operation, column } = input as Record<string,unknown>;
  if (!operations.includes(operation as ReportPresentation['operation'])) return;
  const op = operation as ReportPresentation['operation'];
  if (op === 'summary' || op === 'countRows') return {operation:op};
  if (typeof column !== 'string' || !column.trim() || column.length > 100) return;
  return {operation:op,column:column.trim()};
}

export const reportFormatsSchema = {
  type: 'array', uniqueItems: true, maxItems: 2,
  items: {type: 'string', enum: ['xlsx','pdf']},
  description: 'فقط قالب‌هایی که کاربر برای این نتیجه می‌خواهد، با درک معنی و کاربرد گفته‌شده. برای مشاهدهٔ گزارش، مفاهیم فایل یا پاسخ متنی، آرایهٔ خالی بده. نوع فایل یا مجوز را حدس نزن.',
};

export function parseReportFormats(value:unknown): AssistantFileFormat[] | null {
  if(!Array.isArray(value) || value.length>2 || new Set(value).size!==value.length) return null;
  if(!value.every((format):format is AssistantFileFormat=>format==='xlsx'||format==='pdf')) return null;
  return (['xlsx','pdf'] as const).filter(format=>value.includes(format));
}
