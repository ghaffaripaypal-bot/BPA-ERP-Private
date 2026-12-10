import { normalizeSelectSearch } from './select-search.mjs';

export const qcSections = [
  ['injection', 'قطعات تزریقی'], ['imported', 'قطعات وارداتی'],
  ['in_process', 'حین تولید'], ['final', 'محصول نهایی'], ['trace_form', 'شناسایی ردیابی محصول'], ['release', 'تعیین تکلیف بچ'], ['definitions', 'تعریف و تأیید قالب‌ها'],
];
export const qcSection = value => qcSections.some(([id]) => id === value) ? value : 'in_process';
export const qcPartCode = value => String(value ?? '').toUpperCase();
const normalize = value => normalizeSelectSearch(value).replace(/\u200c/g, ' ').replace(/\s+/g, ' ');

/** @returns {'imported' | 'injection' | ''} */
export function qcPartStage(stage, sourceType) {
  if (stage === 'incoming' && sourceType === 'imported') return 'imported';
  return stage === 'injection' && sourceType === 'injection' ? 'injection' : '';
}

export function qcChangedPartStage(template) {
  if (!template.catalogItemId || !template.sourceTemplateId) return '';
  const layout = JSON.parse(template.layoutJson || '{}');
  return layout.partStageChange === true && !layout.sourceKey ? qcPartStage(template.stage, template.sourceType) : '';
}

// An approved correction governs placement even when the latest version is
// paused. Only an approved successor can replace the existing placement.
export function qcPartStageVersions(templates) {
  const revisions = templates.filter(t => t.governanceStatus === 'Official Controlled Current'
    && Number(t.ready) === 1 && qcChangedPartStage(t));
  const predecessors = new Set(revisions.map(t => t.sourceTemplateId));
  const byCatalogId = new Map();
  for (const revision of revisions) {
    if (predecessors.has(revision.id)) continue;
    byCatalogId.set(revision.catalogItemId, [...(byCatalogId.get(revision.catalogItemId) || []), revision]);
  }
  return byCatalogId;
}

// Same current-version selector in write transactions, where the database
// must recheck the read decision before recording an inspection or approval.
export function qcPartStageVersionsSql({byCatalog=true}={}) {
  const approved = alias => `${alias}.governance_status='Official Controlled Current' AND ${alias}.erp_ready=1
    AND json_extract(${alias}.layout_json, '$.partStageChange')=1 AND COALESCE(json_extract(${alias}.layout_json, '$.sourceKey'), '')=''
    AND ((${alias}.stage='incoming' AND ${alias}.source_type='imported') OR (${alias}.stage='injection' AND ${alias}.source_type='injection'))`;
  return `SELECT q.id, q.is_active, q.catalog_item_id FROM qc_templates q JOIN qc_template_versions v ON v.template_id=q.id
    WHERE ${byCatalog ? 'q.catalog_item_id=? AND ' : ''}v.source_template_id<>'' AND ${approved('q')}
    AND NOT EXISTS (SELECT 1 FROM qc_templates n JOIN qc_template_versions nv ON nv.template_id=n.id
      WHERE n.catalog_item_id=q.catalog_item_id AND nv.source_template_id=q.id AND ${approved('n')})`;
}

// Approval is for the stage, scope and ordered set of criteria the reviewer
// opened. Use the same SQLite representation when reading and confirming it.
export function qcPartStageReviewSql(alias) {
  return `json_array(${alias}.name,${alias}.stage,${alias}.source_type,${alias}.product_pattern,${alias}.module_pattern,
    ${alias}.is_active,${alias}.catalog_item_id,${alias}.layout_json,
    (SELECT json_group_array(json_array(id,sort_order,category,criterion,specification,result_type,options_json,min_value,max_value,unit,method_tool,check_frequency,is_required))
      FROM (SELECT * FROM qc_template_items WHERE template_id=${alias}.id ORDER BY sort_order,id)))`;
}

// A missing or ambiguous mapping must not select the first approximate template.
export function resolveQcTemplate(templates, entity) {
  const stage = entity.stage === 'imported' ? 'incoming' : entity.stage;
  const correction = entity.catalogItemId && !entity.sourceKey && ['imported','injection'].includes(entity.stage)
    ? qcPartStageVersions(templates).get(entity.catalogItemId) : null;
  const eligible = correction ? (correction.length === 1 ? correction : []) : templates;
  const candidates = eligible.filter(t => Number(t.isActive) === 1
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
