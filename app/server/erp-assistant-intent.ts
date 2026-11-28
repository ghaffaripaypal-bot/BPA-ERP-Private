import type { AssistantFileFormat } from '../lib/erp-assistant-protocol';

const reportTerms = /موجودی|کاردکس|انبار|کسری|برنامه\s*(?:ریزی|تولید)|(?:آمار|توقف|پیشنهاد)\s*(?:تولید|تزریق)|حواله|رسید\s*انبار|درخواست\s*(?:خرید|مواد|مرخصی)|اضافه\s*کاری|حقوق|تنخواه|تردد|شیفت|ماموریت|تایید|وظایف|نفر\s*ساعت|فاکتور|پرداخت|پرسنل|گزارش\s*کار|گفت\s*و\s*گوی\s*سازمانی|\b(?:inventory|stock|bom|erp|mojoo?di\w*|anbar\w*|darkhast\w*|tolid\w*)\b/i;
const explanatoryQuestion = /(?:چیست|یعنی\s*چه|توضیح\s*بده|^how\s*to\b|^what\s*is\b|^ch[iı]e\b)/i;
const reportReference = /\b[A-Z]{2,}[-\s]?[A-Z0-9]*\d[A-Z0-9-]*\b|[0-9۰-۹]{4}[-/][0-9۰-۹]{1,2}|(?:امروز|دیروز|این هفته|ماه جاری|آخرین)/;
const siteContext = /(?:توی|در|داخل)\s*(?:سامانه|سیستم|ERP)|(?:گزارش|سند|حواله)\s*(?:قبلی|همان)|آمار\s*کارخانه/i;

function normalizedQuestion(question: string) {
  return question.normalize('NFKC').replace(/[\u200c\u200d]/g, ' ').replace(/ي/g, 'ی').replace(/ك/g, 'ک').replace(/أ/g, 'ا');
}

export function assistantRequestedFormats(question: string): AssistantFileFormat[] {
  const text = normalizedQuestion(question);
  const formats: AssistantFileFormat[] = [];
  if (/اکسل|\b(?:excel{1,2}|xlsx)\b/i.test(text)) formats.push('xlsx');
  if (/پی\s*دی\s*اف|\bpdf\b/i.test(text)) formats.push('pdf');
  return formats;
}

export function assistantRequestedProductionDates(question: string) {
  return /تاریخ\s*تولید|\b(?:production\s*dates?|tarikh(?:e)?\s*tolid\w*)\b/i.test(normalizedQuestion(question));
}

export function assistantNeedsExactReport(question: string) {
  const text = normalizedQuestion(question);
  return reportTerms.test(text) && (!explanatoryQuestion.test(text) || reportReference.test(text) || assistantRequestedFormats(text).length > 0);
}

export function assistantMayReadReport(question: string) {
  const text = normalizedQuestion(question);
  return assistantNeedsExactReport(text) || (!explanatoryQuestion.test(text) && siteContext.test(text));
}

export function assistantReportClarification(question: string) {
  return /موجودی|کاردکس|انبار|\b(?:inventory|stock|mojoo?di\w*|anbar\w*)\b/i.test(normalizedQuestion(question))
    ? 'برای تهیهٔ گزارش موجودی، نام یا کد دقیق کالا را بفرستید. اگر انبار یا بازهٔ مشخصی مدنظر است، آن را هم بنویسید.'
    : 'برای خواندن این گزارش، نام بخش و کد، تاریخ یا بازهٔ موردنظر را مشخص کنید.';
}
