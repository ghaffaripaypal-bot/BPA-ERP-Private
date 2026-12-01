import type { AssistantFileFormat } from '../lib/erp-assistant-protocol';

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
const excelFormat = '(?:اکسل|\\b(?:excel{1,2}e?|xlsx)\\b)';
const pdfFormat = '(?:پی\\s*دی\\s*اف|\\bpdf\\b)';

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
  const text = normalizedQuestion(question).trim().replace(/[؟?!.،]+$/,'');
  if (!assistantRequestedFormats(text).length || reportReference.test(text)) return false;
  const format = '(?:' + excelFormat + '|' + pdfFormat + ')';
  const formats = format + '(?:\\s*(?:و|and|va|o|,|،)\\s*' + format + ')?';
  const make = '(?:کن(?:\\s*بده)?|بده|بساز|بفرست|می\\s*خوام|kon(?:\\s+bede)?|bede|besaz|befrest)';
  const same = '(?:همین|همان|همون|این|اون)\\s*(?:گزارش|نتیجه|فایل)?\\s*(?:رو|را|و)?';
  const sameLatin = '(?:hamin|hamoon|hamun|in|oon|un)(?:o|\\s+(?:gozaresh|natije|file)(?:o|ro)?(?:\\s+ro)?)?';
  if(new RegExp('^'+formats+'\\s+(?:bede|besaz|befrest|کن|بده|بفرست)\\s+(?:ino|in[o]?|hamino|همینو|اینو|این را)$','i').test(text))return true;
  return new RegExp('^(?:' + same + '|' + sameLatin + ')\\s*(?:(?:به|be)\\s*)?' + formats + '(?:\\s*' + make + ')?$', 'i').test(text)
    || new RegExp('^' + formats + '\\s*ش?(?:و|رو)?\\s*' + make + '$', 'i').test(text)
    || new RegExp('^(?:export\\s+)?(?:the\\s+)?(?:same|this|that|hamin)\\s+(?:report|file|gozaresh)\\s+(?:(?:as|in)\\s+)?' + formats + '$', 'i').test(text);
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

export function assistantRequestedProductionDates(question: string) {
  return /تاریخ\s*تولید|\b(?:production\s*dates?|tarikh(?:e)?\s*tolid\w*)\b/i.test(normalizedQuestion(question));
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

export function assistantReferencesPreviousSubject(question: string) {
  return /همان|همون|همین|قبلی|جزئیاتش|ریز[‌ ]?(?:تر|ش)|ادامه|\b(?:same|previous|those|these|it|ham[oui]+n|hamin|ghabli|jozeyat)\b/i.test(question);
}
