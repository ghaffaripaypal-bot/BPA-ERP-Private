import { normalizeSelectSearch } from './select-search.mjs';

export const qcSections = [
  ['incoming', 'اقلام ورودی'], ['injection', 'قطعات تزریقی'], ['imported', 'قطعات وارداتی'],
  ['in_process', 'حین تولید'], ['final', 'محصول نهایی'], ['trace_form', 'شناسایی ردیابی محصول'], ['release', 'تعیین تکلیف بچ'], ['definitions', 'تعریف و تأیید قالب‌ها'],
];
export const qcSection = value => qcSections.some(([id]) => id === value) ? value : 'in_process';
const normalize = value => normalizeSelectSearch(value).replace(/\u200c/g, ' ').replace(/\s+/g, ' ');

// A missing or ambiguous mapping must not select the first approximate template.
export function resolveQcTemplate(templates, entity) {
  const stage = entity.stage === 'imported' ? 'incoming' : entity.stage;
  const candidates = templates.filter(t => Number(t.isActive) === 1
    && t.governanceStatus === 'Official Controlled Current' && Number(t.ready) === 1
    && t.stage === stage && (entity.stage === 'imported' ? t.sourceType === 'imported' : t.sourceType !== 'imported')
    && (entity.sourceKey ? JSON.parse(t.layoutJson||'{}').sourceKey===entity.sourceKey
      : entity.catalogItemId ? t.catalogItemId === entity.catalogItemId && !JSON.parse(t.layoutJson||'{}').sourceKey
      : entity.productId && t.productId === entity.productId && t.productFamily === entity.productFamily)
    && (stage !== 'in_process' || (entity.moduleName && normalize(t.modulePattern) === normalize(entity.moduleName))));
  if (candidates.length !== 1) return { template: null, message: candidates.length
    ? 'بیش از یک قالب رسمی برای این انتخاب فعال است؛ مسئول QC باید نسخه جاری را مشخص کند.'
    : 'برای این انتخاب پارامتر کنترل کیفیت تأییدشده و دارای نگاشت دقیق تعریف نشده است.' };
  if (!candidates[0].items?.length) return { template: null, message: 'قالب انتخاب‌شده مشخصه کنترل ندارد.' };
  return { template: candidates[0], message: '' };
}

export function qcOperators(personnel, stage, includeAll = false) {
  if (includeAll || !['injection', 'in_process', 'final'].includes(stage)) return personnel;
  return personnel.filter(p => stage === 'injection' ? /تزریق/.test(normalize(p.jobTitle))
    : stage === 'final' ? /مونتاژ|تولید/.test(normalize(p.jobTitle)) : /مونتاژ/.test(normalize(p.jobTitle)));
}

export function qcResultStatus(item, value, selectedStatus = '') {
  const text = String(value ?? '').trim();
  if (item.resultType === 'number') {
    if (!text || !Number.isFinite(Number(text))) return '';
    if (item.minValue == null && item.maxValue == null) return ['pass','fail'].includes(selectedStatus) ? selectedStatus : '';
    return (item.minValue == null || Number(text) >= item.minValue) && (item.maxValue == null || Number(text) <= item.maxValue) ? 'pass' : 'fail';
  }
  if (item.resultType === 'text' && !text) return '';
  return ['pass','fail'].includes(selectedStatus) ? selectedStatus : '';
}

export function validateQcResults(items, submitted, visitCount) {
  if (!Number.isSafeInteger(visitCount) || visitCount < 1 || visitCount > 100 || !Array.isArray(submitted)) throw new Error('نوبت‌های بازرسی معتبر نیست.');
  const keys = new Set();
  for (const row of submitted) {
    const key = `${row.visitNo}:${row.templateItemId}`;
    if (!Number.isInteger(row.visitNo) || row.visitNo < 0 || row.visitNo >= visitCount || keys.has(key)
      || !items.some(item => item.id === row.templateItemId)) throw new Error('نتیجه تکراری یا نامرتبط با نوبت و مشخصه کنترل ارسال شده است.');
    keys.add(key);
  }
  return Array.from({length:visitCount}, (_, visitNo) => items.map(item => {
    const row = submitted.find(r => r.visitNo === visitNo && r.templateItemId === item.id);
    const value = String(row?.resultValue ?? '').trim();
    const status = qcResultStatus(item, value, row?.status);
    if ((Number(item.isRequired) && !status) || (value && !status)) throw new Error(`نتیجه معتبر «${item.criterion}» در نوبت ${visitNo+1} الزامی است.`);
    return { item, value, status:status || 'not_recorded', notes:String(row?.notes || '').trim(), visitNo };
  })).flat();
}

export function validateQcScrap(fields, rows, parts) {
  if (!Array.isArray(rows) || rows.length !== fields.length) throw new Error('ردیف‌های ضایعات باید مطابق فرم مرجع باشند.');
  return fields.map((field, index) => {
    const row = rows[index];
    const part = parts.find(p => p.catalogItemId === row.catalogItemId);
    const quantity = Number(row.quantity);
    if (row.label !== field.label || !Number.isSafeInteger(quantity) || quantity < 0 || (!part && (quantity>0 || Boolean(row.catalogItemId)))) throw new Error(`قطعه مرتبط و تعداد صحیح ضایعات «${field.label}» را مشخص کنید.`);
    return { label:field.label, catalogItemId:part?.catalogItemId || '', partName:part?.name || '', quantity };
  });
}
