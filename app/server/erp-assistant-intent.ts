import type { AssistantFileFormat } from '../lib/erp-assistant-protocol';
import { jalaliMonths, latinDigits } from '../lib/production-period.mjs';

const reportVocabulary = [
  /موجودی|کاردکس|انبار|کسری|حواله|گردش\s*کالا|شمارش|رهگیری|سری\s*ساخت|لات|بچ|استریل/,
  /برنامه\s*(?:ریزی|تولید|تزریق)|(?:آمار|توقف|پیشنهاد|تاریخ)\s*(?:تولید|تزریق)|ماژول|دستور\s*کار|ساختار\s*محصول|مواد\s*اولیه|انحراف\s*مصرف|بسته\s*بندی/,
  /کنترل\s*کیفیت|بازرسی|عدم\s*انطباق|درخواست\s*(?:خرید|مواد|مرخصی)|خرید|تامین\s*کننده|ت[اأ]مین\s*کننده|ت[اأ]یید|فاکتور/,
  /حقوق|تنخواه|تردد|حضور\s*و\s*غیاب|شیفت|ماموریت|اضافه\s*کاری|مرخصی|پرسنل|گردش\s*حساب|پرداخت|نفر\s*ساعت/,
  /وظایف|وظیفه|پروژه|بستن\s*ماه|چارت\s*سازمانی|گفت\s*و\s*(?:گو|گوی)\s*سازمانی|گزارش\s*(?:کار|روزانه)|اعلان|بکاپ|پشتیبان\s*گیری|کاربران\s*سامانه|نقش\s*(?:های\s*)?عملیاتی|تعاریف\s*پایه/,
  /\b(?:inventory|stock|bom|erp|qc|lot|mojoo?di\w*|anbar\w*|darkhast\w*|tolid\w*|vazife\w*|prozhe\w*|backu?p|hoghoogh\w*)\b/i,
];
const explanatoryQuestion = /(?:چیست|یعنی\s*چه|توضیح\s*بده|^how\s*to\b|^what\s*is\b|^ch[iı]e\b)/i;
const reportReference = /\b[A-Z]{2,}[-\s]?[A-Z0-9]*\d[A-Z0-9-]*\b|[0-9۰-۹]{4}[-/][0-9۰-۹]{1,2}|(?:امروز|دیروز|این هفته|ماه جاری|آخرین)/;
// In colloquial Persian the conjunction, possessive and object marker can attach
// directly to a Latin format name (e.g. "Excello pdfesho") or a Persian one.
const colloquialEnding = '(?:e?sh(?:o|ro)?|ro|o)?';
const persianEnding = '(?:\\s*(?:اش|ش)(?:و|رو|م)?|و)?';
const excelFormat = '(?:(?:اکسل|صفحه\\s*گسترده)' + persianEnding + '(?![آ-ی])|\\b(?:excel{1,2}e?|xlsx|spreadsheet)' + colloquialEnding + '\\b)';
const pdfFormat = '(?:(?:پی\\s*دی\\s*اف|نسخه(?:[ٔی]|\\s*ی)?\\s+(?:قابل\\s+چاپ|چاپی))' + persianEnding + '(?![آ-ی])|\\bpdf' + colloquialEnding + '\\b)';

function normalizedQuestion(question: string) {
  return question.normalize('NFKC').replace(/[\u200c\u200d]/g, ' ').replace(/ي/g, 'ی').replace(/ك/g, 'ک').replace(/أ/g, 'ا');
}

export function assistantRequestedFormats(question: string): AssistantFileFormat[] {
  const text = normalizedQuestion(question);
  const formats: AssistantFileFormat[] = [];
  if (new RegExp(excelFormat,'i').test(text)) formats.push('xlsx');
  if (new RegExp(pdfFormat,'i').test(text)) formats.push('pdf');
  return formats;
}

export function assistantRequestsPreviousReport(question: string) {
  const text = normalizedQuestion(question)
    .replace(new RegExp(excelFormat,'gi'), ' xlsx ').replace(new RegExp(pdfFormat,'gi'), ' pdf ')
    .replace(/(?:لطفاً?|lotfan|please)|[؟?!.]/gi,' ').replace(/\s+/g,' ').trim()
    .replace(/^(?:دوباره|مجدد(?:اً)?|dobare|again)\s+/i,'');
  if (/^(?:فایل(?:ش|شو|ش رو|ش را)|فایل همین گزارش|(?:file|fayl)(?:e?sh[o]?)?)\s*(?:رو |را )?(?:بده|بفرست|بذار|bede|befrest)$/i.test(text)) return true;
  if (!assistantRequestedFormats(text).length || reportReference.test(text)) return false;
  const format = '(?:xlsx|pdf)';
  const formats = format + '(?:\\s*(?:و|and|va|o|,|،)?\\s*' + format + ')?';
  const make = '(?:(?:تبدیل\\s+)?کن(?:\\s*بده)?|بده|بساز|بفرست|می\\s*خوام|kon(?:\\s+bede)?|bede|besaz|befrest)';
  const same = '(?:همین|همان|همون|این|اون)\\s*(?:گزارش|نتیجه|فایل|خروجی)?\\s*(?:رو|را|و)?';
  const sameLatin = '(?:hamin|hamoon|hamun|in|oon|un)(?:o|\\s+(?:gozaresh|natije|file)(?:o|ro)?(?:\\s+ro)?)?';
  return new RegExp('^(?:' + same + '|' + sameLatin + ')\\s*(?:(?:به|be)\\s*)?(?:فایل\\s+)?' + formats + '(?:\\s*' + make + ')?$', 'i').test(text)
    || new RegExp('^(?:خروجی\\s+)?' + formats + '(?:\\s*(?:(?:اش|ش)(?:و|رو|م)?|و|رو|را|ro))?(?:\\s*' + make + ')?$', 'i').test(text)
    || new RegExp('^' + formats + '\\s+' + make + '\\s+(?:ino?|hamino|همینو|اینو|این را)$','i').test(text)
    || new RegExp('^(?:export\\s+)?(?:the\\s+)?(?:same|this|that|hamin)\\s+(?:report|file|gozaresh)\\s+(?:(?:as|in)\\s+)?' + formats + '$', 'i').test(text);
}

export const assistantChooseExportFormat = 'خروجی همین گزارش رو به چه شکل می‌خوای؟ اکسل، PDF یا هر دو؟';

export function assistantChoosesBothFormats(question: string) {
  return /^(?:هر\s*(?:دو|۲|2)(?:\s*(?:تا|تاش|شون|ش))?|هردوش|جفت(?:ش|شو|شون)?|both(?: of them)?|har\s*(?:do|2)(?:ta|tash)?|joftesh)(?:\s+(?:رو|را))?(?:\s+(?:بده|بفرست|bede))?[؟?!.]*$/i.test(normalizedQuestion(question).trim());
}

const namedMonth = new RegExp(
  `(?:^|[\\s،؛])(?:(?:برای|در|طی|از|تا)\\s+(?:\\d{1,2}\\s+)?(?:${jalaliMonths.join('|')})(?=[\\s،؛؟?!]|$)|(?:${jalaliMonths.join('|')})\\s+1[2-6]\\d{2}(?=[\\s،؛؟?!]|$))`,
  'u',
);
const namedReportScope = /(?:^|[\s،؛])(?:انبار|پرسنل|کارمند|کالای?|محصول|قطعه|دوره|بازه|لات|سری ساخت|warehouse|anbar(?:e)?|personnel|employee|karmand|person|product|item|period)\s+([\p{L}\p{N}_.-]+)/giu;
const sameReportScope = /^(?:قبلی|پیشین|همان|همون|همین|را|رو|به|از|در|برای|فقط|و|هم|ش|اش|گزارش|فایل|خروجی|چاپی|قابل|نسخه|بده|بفرست|بذار|کن|same|previous|it|as|in|ro|bede|befrest|kon|please)$/iu;

// Reusing the previous file is safe only when the request keeps its scope.
// A named selection must be resolved by a new read rather than the file tool.
export function assistantSpecifiesNewSelection(question:string) {
  const text = latinDigits(normalizedQuestion(question)).replace(/[\u064B-\u065F]/gu,'');
  if (reportReference.test(text) || namedMonth.test(text) || /\bWH-[a-z0-9]+(?:-[a-z0-9]+)*\b/i.test(text) ||
    /(?:ماه|هفته|سال)\s*(?:قبل|گذشته|بعد|بعدی)|(?:from|since|between)\s+\d|\b(?:yesterday|tomorrow|today|last (?:week|month|year)|dirooz|emrooz|farda)\b/i.test(text)) return true;
  const withoutFormat = text.replace(new RegExp(excelFormat+'|'+pdfFormat,'gi'), ' ');
  return [...withoutFormat.matchAll(namedReportScope)].some(([,selection]) => !sameReportScope.test(selection));
}

// Match only a complete warehouse inventory request. A product, amount, date,
// stage or other qualifier must go through the normal scoped report planner.
export function assistantWarehouseInventory(question: string): {code: string} | {finished: true} | null {
  const text = normalizedQuestion(question).toLowerCase().replace(/[؟?!.،,]/g,' ').trim();
  if (!/(?:موجودی|مانده|\b(?:mojo+di(?:e|ye)?|inventory|stock)\b)/.test(text)) return null;
  const subject = text.replace(new RegExp(excelFormat+'|'+pdfFormat,'gi'),' ').trim().split(/\s+/)
    .filter(word => !/^(?:موجودی|مانده|انبار|از|را|رو|بده|بفرست|فایل|خروجی|گزارش|لطفا|کن|بگیر|و|کل|همه|mojo+di(?:e|ye)?|anbar(?:e)?|inventory|stock|warehouse|bede|befrest|kon|az|file|gozaresh|lotfan|o|va|and|of|the|export|as|please)$/i.test(word))
    .join(' ');
  if (/^wh-[a-z0-9]+(?:-[a-z0-9]+)*$/i.test(subject)) return {code:subject.toUpperCase()};
  if (/^(?:محصول(?:ات)? نهایی|(?:mah[sa]o+l(?:at)?) naha(?:i+|yi|ee)|finished (?:goods|products))$/i.test(subject)) return {finished:true};
  return null;
}

// A plain stock request has one item and one warehouse. A historic snapshot
// must never be replaced with current stock.
export function assistantNamedWarehouseStock(question: string) {
  const text = latinDigits(normalizedQuestion(question)).replace(/[\u064B-\u065F]/gu,'').trim().replace(/\s+/g,' ');
  const match = /^(?:لطفا\s+)?(?:موجودی|مانده)\s+(.{2,120}?)\s+(?:در|توی|از)\s+انبار\s+(.{2,120}?)(?:\s+(?:چقدر(?: است| هست| موجود است|ه)?|چند(?: عدد)?(?: است|ه)?|را (?:بگو|نشان بده)|رو (?:بگو|نشون بده)|بگو|نشان بده))?[؟?!.]*$/u.exec(text);
  if (!match || /(?:\sلات(?=\s|[؟?!]|$)|سری ساخت|تاریخ تولید|\blot\b)/i.test(text)) return null;
  if (/(?:\b(?:1[2-6]\d{2}|20\d{2})[/-]\d{1,2}|\s(?:دیروز|پریروز|پارسا[ل]|(?:روز|هفته|ماه|سال)(?: ی)? (?:قبل|گذشته|پیش))(?=\s|[؟?!]|$))/u.test(text)) {
    return {historical:true as const};
  }
  if (/(?:مقایسه|[،؛]|\s(?:و|یا)\s)/u.test(text) || assistantRequestedFormats(question).length) return null;
  return {item:match[1].trim(),warehouse:match[2].trim()};
}

export function assistantRequestedProductionDates(question: string) {
  return /تاریخ\s*تولید|\b(?:production\s*dates?|tarikh(?:e)?\s*tolid\w*)\b/i.test(normalizedQuestion(question));
}

export function assistantConceptQuestion(question:string) {
  const text=normalizedQuestion(question);
  const educational=/(?:چیست|یعنی\s*چ[یه]|چی(?:ه|ست)\s*[؟?]?$|چطور(?:ی)? کار می|چه فرقی|تفاوت|فرق.{1,55}چیه|توضیح (?:بده|بدید)|\b(?:what (?:is|are)|how (?:to|does)|explain|difference between|chie|yani chi|che farghi|fargh.{1,45}chie|tozih bede|tafavot\w*)\b)/i;
  const operational=/(?:من(?:$|\s)|کارمند|پرسنل|وضعیت|مبلغ|سامانه|سایت|کارخانه|شرکت|حسابم|دیروز|امروز|پارسا[ل]|این ماه|گزارش قبلی|\b(?:my|our|today|yesterday|emrooz|dirooz|sherkat|hesabam)\b|[0-9۰-۹٠-٩])/i;
  return educational.test(text) && !operational.test(text) && !reportReference.test(text) && !assistantRequestedFormats(text).length;
}

// A model's guess that a data question is a translation is insufficient.
// The user must give the text to transform, e.g. a quotation or a colon.
export function assistantSuppliesTextToTransform(question:string) {
  const text=normalizedQuestion(question);
  const action=/ترجمه|بازنویسی|(?:رو|را)\s+به\s+(?:انگلیسی|فارسی|عربی|ترکی)\s+(?:بگو|بنویس)|\b(?:translate|rewrite|rephrase|tarjomeh?)\b/i;
  const quote=/«[^»]+»|“[^”]+”|"[^"]+"/;
  if(quote.test(text))return action.test(text.replace(quote,''));
  const separator=text.indexOf(':');
  return separator>0 && text.slice(separator+1).trim().length>0 && action.test(text.slice(0,separator));
}

export function assistantNeedsExactReport(question: string) {
  const text = normalizedQuestion(question);
  return reportVocabulary.some(pattern => pattern.test(text))
    && (!explanatoryQuestion.test(text) || reportReference.test(text) || assistantRequestedFormats(text).length > 0);
}

export function assistantReportClarification(question: string) {
  return /موجودی|کاردکس|انبار|\b(?:inventory|stock|mojoo?di\w*|anbar\w*)\b/i.test(normalizedQuestion(question))
    ? 'برای تهیهٔ گزارش موجودی، نام یا کد دقیق کالا را بفرستید. اگر انبار یا بازهٔ مشخصی مدنظر است، آن را هم بنویسید.'
    : 'برای خواندن این گزارش، نام بخش و کد، تاریخ یا بازهٔ موردنظر را مشخص کنید.';
}

export function assistantAnswerStyle(question:string) {
  const text=normalizedQuestion(question);
  return {
    total:/مجموع|جمع کل|جمع مبلغ|جمع پرداخت|جمع دریافت|جمع کارکرد|جمع تعداد|جمعش|\b(?:total|sum)\b/i.test(text),
    metric:text,
    reasons:/چرا|علت|دلیل|\b(?:why|chera|dalil\w*)\b/i.test(text),
    concise:/خلاصه|جمع بندی|تیتر|در یک جمله|\b(?:summary|kholase\w*|summari[sz]e)\b/i.test(text),
    details:/جزئیات|ریز|فهرست|لیست|تک تک|همه.{0,8}ردیف|\b(?:details?|list|joz[ei]yat\w*|rizesh)\b/i.test(text),
  };
}
export function assistantNeedsPreviousSubject(question:string) {
  const text=normalizedQuestion(question).trim().replace(/[؟?!.،]+$/,'').trim();
  return /^(?:چرا(?:ش| کم (?:شد|شده))?|علتش چیه|دلیلش چیه|چقدر(?:ه| شد| کم داریم| مونده)?|چند(?:تا| تا| نفر| مورد| ردیف)(?: شد| بود| هست|ه)?|(?:جمع|خلاصه|جزئیات|ریز)(?:ش| اش)?(?: (?:رو |را )?(?:بگو|بده|کن))?|بیشتر توضیح بده|why|how (?:many|much)|tell me more|chera|cheghadr(?:e| kam darim)?|chandta|kholase(?:sh)?(?: kon)?|dalilesh chie)$/i.test(text);
}
export function assistantReferencesPreviousSubject(question:string) {
  const text=normalizedQuestion(question);
  return assistantNeedsPreviousSubject(question)||/همان|همون|همین|قبلی|جزئیاتش|ریز[‌ ]?(?:تر|ش)|ادامه|\b(?:same|previous|those|these|it|ham[oui]+n|hamin|ghabli|jozeyat)\b/i.test(text);
}
