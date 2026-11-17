import { withStaplerPackagingRequirements } from './stapler-packaging-rules.mjs';
import { packagingMaterialKind, packagingUnit, PackagingInputError } from './packaging-consumption.mjs';
import { safeBomAmount } from './bom-amount.mjs';

export const DANESH_LABEL_HANDOFF_RULE = 'labels-at-danesh-14050803-v1';
export const DANESH_LABEL_HANDOFF_SOURCE = 'تأیید مدیر۱۴۰۵/۰۸/۰۳؛همه محصولات بدون لیبل به دانش تحویل می‌شوند؛لیبلCبرای60PوJبرایJNJ';
export const DANESH_AUTHENTICITY_RULE_SOURCE = DANESH_LABEL_HANDOFF_RULE + ':owner-C-EL004';
const itemName = line => String(line?.itemName ?? line?.name ?? '');
const isLabel = line => /لیبل|برچسب|label/i.test(itemName(line));

export function isDaneshDeferredLine(line) {
  return isLabel(line) || Boolean(packagingMaterialKind({ itemName: itemName(line) }));
}

export function moduleDeferredInputs(inputs = []) {
  const labels = inputs.filter(isLabel), containers = inputs.filter(line => !isLabel(line) && isDaneshDeferredLine(line));
  return { kept: inputs.filter(line => !isDaneshDeferredLine(line)), deferred: inputs.filter(isDaneshDeferredLine), labels, containers };
}

// Only server-loaded operational provenance activates the new custody rule.
// Historical unmarked records retain their original complete packaging recipe.
export function readLabelHandoff(value) {
  try {
    let parsed = typeof value === 'string' ? JSON.parse(value) : value;
    if (parsed?.details_json !== undefined) parsed = typeof parsed.details_json === 'string' ? JSON.parse(parsed.details_json) : parsed.details_json;
    const marker = parsed?.labelsDeferred ?? parsed?.labelHandoff ?? parsed;
    return marker?.rule === DANESH_LABEL_HANDOFF_RULE && typeof marker.source === 'string' && marker.source.trim()
      && typeof marker.sourceModuleId === 'string' && marker.sourceModuleId.trim() && Array.isArray(marker.deferredInputs) ? marker : null;
  } catch { return null; }
}

export function packagingHandoffLines(source, bomLines = []) {
  const lines = withStaplerPackagingRequirements(source, bomLines);
  if (!readLabelHandoff(source?.labelHandoff)) return lines;
  const deferred = lines.filter(isDaneshDeferredLine);
  const authCode = source.productCode === 'STP-60P' ? 'EL004' : /JNJ/i.test(String(source.productCode || '') + ' ' + String(source.productName || '')) ? 'EL005' : '';
  if (!authCode) return deferred;
  const authenticity = deferred.filter(line => /اصالت|authenticity/i.test(itemName(line)) || ['EL004', 'EL005'].includes(line.itemCode));
  if (authenticity.length > 1) throw new PackagingInputError('بیش از یک ردیف برچسب اصالت در BOM وجود دارد؛ هویت واقعی باید مشخص شود.');
  if (authenticity.length) {
    const auth = authenticity[0], code = String(auth.itemCode || '').trim();
    if ((code && code !== '/' && code !== authCode) || (authCode === 'EL004' && auth.catalogItemId === 'CAT-AO-EL005') || (authCode === 'EL005' && auth.catalogItemId === 'CAT-AO-EL004')) throw new PackagingInputError(`هویت برچسب اصالت با تأیید مدیر تطابق ندارد؛ کد ${authCode} الزامی است.`);
    if (!code || code === '/') return deferred.map(line => line === auth ? { ...line, itemCode: authCode, catalogItemId: 'CAT-AO-' + authCode, ruleSource: DANESH_AUTHENTICITY_RULE_SOURCE } : line);
    return deferred;
  }
  // The frozen 60P packing recipe requires exactly one 10001 authenticity
  // label. Owner 1405/08/03 identifies that existing part as C / EL004.
  if (source.productCode === 'STP-60P') deferred.push({ id: 'STP-PACK-AUTH-C-EL004', section: 'بسته‌بندی', itemName: 'Cلیبل اصالت استپلر', itemCode: 'EL004', catalogItemId: 'CAT-AO-EL004', quantity: '1', unit: 'عدد', ruleSource: DANESH_AUTHENTICITY_RULE_SOURCE, ruleProvenance: DANESH_LABEL_HANDOFF_SOURCE, virtual: true });
  return deferred;
}

export function calculateHandoffLabelQuantity(line, packedQty, catalogItems = [], productName = '') {
  if (!Number.isSafeInteger(packedQty) || packedQty <= 0) throw new PackagingInputError('تعداد بسته‌بندی باید عدد صحیح مثبت باشد.');
  const catalog = catalogItems.find(item => line.catalogItemId ? item.id === line.catalogItemId : item.code === line.itemCode);
  const mappedLine = { ...line, productName, ...(catalog ? { catalogItemId: catalog.id } : {}) };
  const parsed = safeBomAmount(mappedLine, catalog ? [catalog] : []);
  if (!parsed.valid || parsed.amount <= 0) throw new PackagingInputError(`ضریب واقعی BOM قلم «${itemName(line)}» معتبر نیست: ${parsed.reason || 'مقدار باید بیشتر از صفر باشد.'}`);
  const unit = catalog?.baseUnit || line.unit || String(line.quantity).match(/[\p{L}]+$/u)?.[0] || '';
  const scale = ['عدد', 'جعبه', 'کارتن', 'بسته'].includes(packagingUnit(unit)) ? 1 : 1000;
  const raw = parsed.amount * packedQty, quantity = Math.ceil(raw * scale - Number.EPSILON * Math.max(1, raw * scale) * 4) / scale;
  if (!Number.isFinite(quantity) || quantity <= 0 || quantity > Number.MAX_SAFE_INTEGER) throw new PackagingInputError(`مقدار مصرف «${itemName(line)}» معتبر نیست.`);
  return { quantity, unit, ...(parsed.conversion ? { conversion: parsed.conversion } : {}), ...(parsed.amountApproval ? { amountApproval: parsed.amountApproval } : {}) };
}
