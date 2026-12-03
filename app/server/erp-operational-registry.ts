import {v1ResourceSelection, type Resource} from '../api/v1/_phase1';
import {productionDateKey, todayInTehran} from '../lib/factory-integrity.mjs';
import {isValidJalaliDate, jalaliMonthDays, jalaliMonths, latinDigits, productionPeriod} from '../lib/production-period.mjs';
import {warehouseTransferReadScope} from '../lib/warehouse-settings.mjs';

export class OperationalReportError extends Error {
  constructor(readonly code: string, readonly status: number) { super(code); }
}

type Definition = {
  label: string; view: string; scope: string; fields: string[];
  section?: string; dependencies?: string[];
};

function definition(label: string, view: string, scope: string, fields: string, section?: string, dependencies?: string[]): Definition {
  return {label, view, scope, fields: fields.split(' '), section, dependencies};
}

const definitions = {
  warehouses: definition('انبارها', 'warehouse', 'warehouse:stock', 'code name warehouseType isActive', 'stock'),
  'inventory-catalog': definition('شناسنامهٔ کالاهای انبار', 'warehouse', 'warehouse:catalog', 'code name category baseUnit barcode isActive', 'catalog'),
  'inventory-items': definition('ردیف‌های موجودی انبار', 'warehouse', 'warehouse:stock', 'warehouseCode itemName itemCategory lotNumber currentQty unit minQty reorderQty lastMovementAt', 'stock'),
  'inventory-movements': definition('گردش و سوابق انبار', 'warehouse', 'warehouse:history', 'warehouseCode movementType itemName lotNumber quantity unit movementDate referenceNo', 'history'),
  'warehouse-transfers': definition('انتقال‌های انبار', 'transfer', 'transfer', 'transferNo sourceWarehouseCode targetWarehouseCode status itemName lotNumber quantity unit requestedAt dispatchedAt receivedAt qcStatus'),
  'inventory-counts': definition('شمارش‌های موجودی', 'inventory-counts', 'inventory-counts', 'countNo warehouseName countDate status submittedAt approvedAt updatedAt'),
  'cleanroom-material-requests': definition('درخواست مواد کلین‌روم', 'cleanroom-requests', 'cleanroom-requests', 'requestNo orderCode productName bomRevisionNo status neededDate completedAt createdAt'),
  products: definition('محصولات', 'bom', 'bom', 'code name variant bomStatus isActive'),
  'bom-revisions': definition('نسخه‌های ساختار محصول', 'bom', 'bom', 'revisionNo status bomName createdAt'),
  'bom-lines': definition('ردیف‌های ساختار محصول', 'bom', 'bom', 'section itemName itemCode quantity unit'),
  'material-needs': definition('نیاز مواد بر اساس ساختار محصول', 'material-needs', 'material-needs', 'section itemName itemCode targetCount perUnitQty requiredQty unit reason', undefined, ['bom']),
  'purchase-requests': definition('درخواست‌های خرید', 'purchase', 'purchase', 'requestNo status supplierName priority items approvedAt purchasedAt receivedAt createdAt'),
  'purchase-receipts': definition('رسیدهای تکمیل‌شدهٔ خرید', 'purchase', 'purchase', 'requestNo status supplierName items receivedAt'),
  'purchase-history': definition('تاریخچهٔ درخواست خرید', 'purchase', 'purchase', 'requestNo action createdAt'),
  'production-plans': definition('برنامهٔ ماهانهٔ تولید', 'plan', 'plan', 'planCode planBatchCode planMonth productName bomRevisionNo targetCount startDate dueDate lotNumber priority status'),
  'production-orders': definition('دستورهای کار تولید', 'work-orders', 'work-orders', 'orderCode planCode productName bomRevisionNo workDate lotNumber targetCount completedDate status'),
  'workflow-records': definition('ثبت‌های عملیاتی تولید', 'forms', 'forms', 'formType planCode workOrderCode productName workDate shift moduleName machineCode moldCode materialName colorName materialLot qcStage plannedCount totalCount acceptedCount repairedCount scrapCount rejectedCount result'),
  'module-records': definition('ثبت‌های ماژول تولید', 'module', 'module', 'workDate shift moduleName productName activityType activityName workOrder totalCount healthyCount repairedCount repairPendingCount washingCount returnedCount scrapCount actualMinutes downtimeMinutes'),
  'injection-weekly-plans': definition('برنامهٔ هفتگی تزریق', 'injection-plan', 'injection-plan', 'weekLabel productName partName machineCode moldCode replacementMoldCode replacementTargetCount replacementMaterialName replacementColorName targetCount startDate endDate materialName colorName status'),
  'injection-material-requests': definition('درخواست مواد تزریق', 'injection-materials', 'warehouse:injection', 'requestNo requestDate machineCode moldCode partName materialName materialLot requestedKg approvedKg deliveredKg consumedKg colorType colorName colorCode colorWeightKg colorPercent dryingTemperature status approvedAt deliveredAt'),
  'packaging-batches': definition('بچ‌های بسته‌بندی', 'packaging', 'packaging:batches', 'batchNo productName bomRevisionNo sourceLot finalLot packedQty scrapQty packagingCounter deliveredQty boxConsumedQty boxScrapQty cartonConsumedQty cartonScrapQty discrepancyQty packagingDate status'),
  'sterile-dispatches': definition('ارسال‌های استریل', 'sterile-dispatch', 'sterile-dispatch', 'dispatchNo warehouseCode itemName lotNumber quantity unit dispatchDate dispatchTime destinationName waybillNo status'),
  'qc-inspections': definition('بازرسی‌های کنترل کیفیت', 'qc-inspections', 'qc-inspections', 'inspectionNo templateName stage productName lotNumber supplierName moduleName partName productionDate batchCounter inspectionTime receivedQty sampleSize acceptedQty rejectedQty result finalizedRelease inspectedAt'),
  nonconformities: definition('عدم انطباق‌ها', 'nonconformities', 'nonconformities', 'ncrNo productName lotNumber sourceType unit rejectedQty status disposition dueDate createdAt closedAt'),
  'quality-releases': definition('رسیدهای کنترل کیفیت', 'qc-inspections', 'qc-inspections', 'releaseNo sourceType itemName unit quantity lotNumber status qcAt receivedAt createdAt'),
  'reports/summary': definition('خلاصهٔ عملیاتی', 'reports', 'reports', 'workflowRecords stockRows purchaseRequests', undefined, ['forms', 'warehouse:stock', 'purchase']),
  'reports/production': definition('گزارش تولید', 'reports', 'reports', 'workDate productName formType moduleName recordCount totalCount acceptedCount repairedCount scrapCount rejectedCount', undefined, ['forms']),
  'reports/inventory': definition('گزارش موجودی انبار', 'reports', 'reports', 'warehouseCode itemName unit onHandQty lotCount itemRows', undefined, ['warehouse:stock']),
  'reports/purchases': definition('گزارش خرید', 'reports', 'reports', 'workDate warehouseCode status requestCount', undefined, ['purchase']),
  'reports/consumption-variance': definition('انحراف مصرف', 'consumption-variance', 'consumption-variance', 'stage itemName itemCode unit bomQuantity perUnitQty basisQty standardQty actualQty varianceQty variancePercent status reason', undefined, ['reports', 'work-orders', 'forms', 'packaging:batches', 'warehouse:stock', 'bom']),
  'reports/lot-traceability': definition('رهگیری Lot', 'lot-traceability', 'lot-traceability', 'stage eventDate itemName lotNumber quantity unit status requestedLot', undefined, ['reports', 'forms', 'qc-inspections', 'packaging:batches', 'warehouse:history', 'sterile-dispatch', 'plan']),
  'settings/general': definition('اطلاعات عمومی سامانه', 'admin', 'admin', 'service apiVersion appVersion locale timeZone direction font'),
  'settings/master-definitions': definition('تعاریف پایه', 'master-definitions', 'master-definitions', 'category code name sortOrder isActive createdAt updatedAt'),
  'settings/shifts': definition('تعریف شیفت‌ها', 'shift-definitions', 'shift-definitions', 'code name startTime endTime breakMinutes isActive'),
  'settings/roles': definition('دسترسی نقش‌های عملیاتی', 'admin', 'admin:roles', 'roleTitle viewId canView canRecord canEdit canApprove'),
};

export type OperationalResource = keyof typeof definitions;
export const operationalReportResources = Object.freeze(Object.keys(definitions) as OperationalResource[]);
type FieldType = 'text' | 'number' | 'date';
type Column = {key: string; label: string; type: FieldType};
const labels: Record<string, string> = {
  code: 'کد', name: 'نام', warehouseCode: 'انبار', sourceWarehouseCode: 'انبار مبدأ', targetWarehouseCode: 'انبار مقصد',
  warehouseName: 'انبار', warehouseType: 'نوع انبار', isActive: 'وضعیت فعال', category: 'دسته‌بندی', baseUnit: 'واحد پایه', barcode: 'بارکد',
  itemName: 'کالا', itemCategory: 'دسته‌بندی کالا', itemCode: 'کد کالا', lotNumber: 'Lot', requestedLot: 'Lot درخواستی', materialLot: 'Lot ماده',
  sourceLot: 'Lot مبدأ', finalLot: 'Lot نهایی', currentQty: 'موجودی فیزیکی', onHandQty: 'ماندهٔ فیزیکی', unit: 'واحد',
  minQty: 'حداقل', reorderQty: 'حد سفارش', movementType: 'نوع گردش', quantity: 'مقدار', referenceNo: 'شمارهٔ مرجع',
  transferNo: 'شمارهٔ انتقال', status: 'وضعیت', qcStatus: 'وضعیت QC', countNo: 'شمارهٔ شمارش', requestNo: 'شمارهٔ درخواست',
  orderCode: 'کد دستور کار', workOrderCode: 'کد دستور کار', workOrder: 'دستور کار', productName: 'محصول', variant: 'نوع محصول',
  bomRevisionNo: 'نسخهٔ BOM', revisionNo: 'نسخه', bomStatus: 'وضعیت BOM', bomName: 'نام ساختار', section: 'بخش',
  targetCount: 'هدف تولید', perUnitQty: 'مقدار هر واحد', requiredQty: 'مقدار مورد نیاز', reason: 'دلیل',
  supplierName: 'تأمین‌کننده', priority: 'اولویت', items: 'اقلام', action: 'نوع اقدام',
  planCode: 'کد برنامه', planBatchCode: 'کد گروه برنامه', planMonth: 'ماه برنامه', formType: 'نوع ثبت', moduleName: 'ماژول',
  machineCode: 'دستگاه', moldCode: 'قالب', materialName: 'ماده', colorName: 'رنگ', colorCode: 'کد رنگ', colorType: 'نوع رنگ',
  qcStage: 'مرحلهٔ QC', stage: 'مرحله', plannedCount: 'تعداد برنامه', totalCount: 'تعداد کل', acceptedCount: 'تعداد پذیرفته',
  repairedCount: 'تعداد تعمیری', scrapCount: 'تعداد ضایعات', rejectedCount: 'تعداد مردود', result: 'نتیجه',
  shift: 'شیفت', activityType: 'نوع فعالیت', activityName: 'فعالیت', healthyCount: 'تعداد سالم',
  repairPendingCount: 'در انتظار تعمیر', washingCount: 'تعداد شست‌وشو', returnedCount: 'تعداد برگشت',
  actualMinutes: 'مدت واقعی (دقیقه)', downtimeMinutes: 'توقف (دقیقه)', weekLabel: 'هفته', partName: 'قطعه',
  replacementMoldCode: 'قالب جایگزین', replacementTargetCount: 'هدف جایگزین', replacementMaterialName: 'مادهٔ جایگزین', replacementColorName: 'رنگ جایگزین',
  requestedKg: 'درخواست (کیلوگرم)', approvedKg: 'تأیید (کیلوگرم)', deliveredKg: 'تحویل (کیلوگرم)', consumedKg: 'مصرف (کیلوگرم)',
  colorWeightKg: 'وزن رنگ (کیلوگرم)', colorPercent: 'درصد رنگ', dryingTemperature: 'دمای خشک‌کن',
  batchNo: 'شمارهٔ بچ', packedQty: 'مقدار بسته‌بندی', scrapQty: 'ضایعات', packagingCounter: 'شمارندهٔ بسته‌بندی',
  deliveredQty: 'تحویلی', boxConsumedQty: 'جعبهٔ مصرف‌شده', boxScrapQty: 'ضایعات جعبه', cartonConsumedQty: 'کارتن مصرف‌شده',
  cartonScrapQty: 'ضایعات کارتن', discrepancyQty: 'مغایرت مقدار', dispatchNo: 'شمارهٔ ارسال', dispatchTime: 'ساعت ارسال',
  destinationName: 'مقصد', waybillNo: 'شمارهٔ بارنامه', inspectionNo: 'شمارهٔ بازرسی', templateName: 'فرم QC',
  batchCounter: 'شمارندهٔ بچ', inspectionTime: 'ساعت بازرسی', receivedQty: 'مقدار دریافتی', sampleSize: 'تعداد نمونه',
  acceptedQty: 'مقدار پذیرفته‌شده',
  finalizedRelease: 'آزادسازی نهایی', ncrNo: 'شمارهٔ عدم انطباق', sourceType: 'نوع منبع', rejectedQty: 'مقدار مردود',
  disposition: 'تصمیم', releaseNo: 'شمارهٔ رسید QC', workflowRecords: 'تعداد ثبت‌های تولید', stockRows: 'تعداد ردیف‌های موجودی',
  purchaseRequests: 'تعداد درخواست‌های خرید', recordCount: 'تعداد ثبت', lotCount: 'تعداد Lot', itemRows: 'ردیف‌های کالا',
  requestCount: 'تعداد درخواست', bomQuantity: 'مقدار BOM', basisQty: 'مقدار مبنا', standardQty: 'مقدار استاندارد',
  actualQty: 'مقدار واقعی', varianceQty: 'انحراف مصرف', variancePercent: 'درصد انحراف', service: 'نام سامانه',
  apiVersion: 'نسخهٔ API', appVersion: 'نسخهٔ برنامه', locale: 'زبان', timeZone: 'منطقهٔ زمانی', direction: 'جهت',
  font: 'قلم', sortOrder: 'ترتیب', startTime: 'ساعت شروع', endTime: 'ساعت پایان', breakMinutes: 'استراحت (دقیقه)',
  roleTitle: 'نقش', viewId: 'شناسهٔ بخش', canView: 'مشاهده', canRecord: 'ثبت', canEdit: 'ویرایش', canApprove: 'تأیید',
  lastMovementAt: 'تاریخ آخرین گردش', movementDate: 'تاریخ گردش', requestedAt: 'تاریخ درخواست', dispatchedAt: 'تاریخ ارسال',
  receivedAt: 'تاریخ دریافت', countDate: 'تاریخ شمارش', submittedAt: 'تاریخ ارسال برای تأیید', approvedAt: 'تاریخ تأیید',
  updatedAt: 'تاریخ به‌روزرسانی', neededDate: 'تاریخ نیاز', completedAt: 'تاریخ تکمیل', createdAt: 'تاریخ ثبت',
  purchasedAt: 'تاریخ خرید', startDate: 'تاریخ شروع', dueDate: 'تاریخ موعد', workDate: 'تاریخ کار', completedDate: 'تاریخ تکمیل',
  endDate: 'تاریخ پایان', requestDate: 'تاریخ درخواست', deliveredAt: 'تاریخ تحویل', packagingDate: 'تاریخ بسته‌بندی',
  dispatchDate: 'تاریخ ارسال', productionDate: 'تاریخ تولید', inspectedAt: 'تاریخ بازرسی', closedAt: 'تاریخ بستن',
  qcAt: 'تاریخ QC', eventDate: 'تاریخ رویداد',
};
const numericColumns = new Set(`currentQty onHandQty minQty reorderQty quantity revisionNo bomRevisionNo targetCount perUnitQty requiredQty
  plannedCount totalCount acceptedCount repairedCount scrapCount rejectedCount healthyCount repairPendingCount washingCount returnedCount
  actualMinutes downtimeMinutes replacementTargetCount requestedKg approvedKg deliveredKg consumedKg colorWeightKg colorPercent
  dryingTemperature packedQty scrapQty deliveredQty boxConsumedQty boxScrapQty cartonConsumedQty cartonScrapQty discrepancyQty receivedQty
  sampleSize acceptedQty rejectedQty workflowRecords stockRows purchaseRequests recordCount lotCount itemRows requestCount basisQty standardQty
  actualQty varianceQty variancePercent sortOrder breakMinutes`.trim().split(/\s+/));
const textQuantity = new Set(['bom-lines', 'material-needs']);

export function reportColumns(resource: OperationalResource) {
  return definitions[resource].fields.map((key): Column => ({
    key, label: labels[key], type: labels[key]?.startsWith('تاریخ') ? 'date' :
      numericColumns.has(key) && !(key === 'quantity' && textQuantity.has(resource)) ? 'number' : 'text',
  }));
}

const publicIds: Record<string, string> = {
  warehouseId: 'warehouseCode', sourceWarehouseId: 'sourceWarehouseCode', targetWarehouseId: 'targetWarehouseCode',
  catalogItemId: 'itemCode', productId: 'productCode', orderId: 'orderCode', productionOrderId: 'orderCode',
};
const directFields: Record<string, string> = {
  order_code: 'orderCode', batch_no: 'batchNo', dispatch_no: 'dispatchNo', reference_no: 'referenceNo',
  inspection_no: 'inspectionNo', ncr_no: 'ncrNo', release_no: 'releaseNo', transfer_no: 'transferNo', request_no: 'requestNo',
  count_no: 'countNo', item_name: 'itemName',
  mold_code: 'moldCode', part_name: 'partName', material_name: 'materialName',
};

function sessionTransfers(resource: Resource): Resource {
  const endpoints = ['source_warehouse_id', 'target_warehouse_id'];
  const fields = resource.fields.filter(field => ![...endpoints, 'item_id'].includes(field));
  const transferColumns = [...fields, ...endpoints].map(field => `t.${field}`).join(', ');
  return {...resource,
    views: ['transfer'],
    warehouses: undefined,
    table: `(SELECT ${transferColumns}, s.code AS source_warehouse_code, d.code AS target_warehouse_code
      FROM warehouse_transfers t JOIN warehouses s ON s.id = t.source_warehouse_id
      JOIN warehouses d ON d.id = t.target_warehouse_id)`,
    fields: [...fields, 'source_warehouse_code', 'target_warehouse_code'],
    filters: {status: 'status', sourceWarehouseCode: 'source_warehouse_code', targetWarehouseCode: 'target_warehouse_code'},
    rowScope: (reader, values) => {
      if (!reader.site) return '0 = 1';
      const scope = warehouseTransferReadScope(reader.userId, reader.existingWarehouseReadIds ?? [], reader.site.seesAllWarehouseTransfers, 'r');
      values.push(...scope.args);
      return scope.sql;
    },
  };
}

export function operationalDefinition(resource: string) {
  if (!Object.hasOwn(definitions, resource)) throw new OperationalReportError('INVALID_ARGUMENTS', 400);
  const key = resource as OperationalResource;
  const native = v1ResourceSelection(key);
  if (!native) throw new OperationalReportError('REPORT_UNAVAILABLE', 503);
  const selection = key === 'warehouse-transfers' ? {...native, resource: sessionTransfers(native.resource)} : native;
  const config = definitions[key];
  const filters = {...selection.resource.filters};
  for (const [column, selector] of Object.entries(directFields)) {
    if (selection.mode === 'list' && selection.resource.fields.includes(column) && !filters[selector]) filters[selector] = column;
  }
  if (key === 'products') filters.productCode = 'code';
  if (key === 'warehouses') filters.warehouseCode = 'code';
  if (key === 'inventory-catalog') filters.itemCode = 'code';
  if (key === 'settings/master-definitions') filters.definitionCode = 'code';
  const publicFilters = Object.fromEntries(Object.entries(filters).flatMap(([native, column]) =>
    native.endsWith('Id') && !publicIds[native] ? [] : [[publicIds[native] ?? native, {native, column}]]));
  const selectors = new Set(Object.keys(publicFilters));
  if (selection.mode === 'lines' || selection.mode === 'needs') {
    selectors.add('productCode'); selectors.add('revision');
  }
  if (selection.mode === 'needs') selectors.add('targetCount');
  if (selection.mode === 'history') selectors.add('requestNo');
  if (key === 'reports/production') selectors.add('month');
  if (selection.resource.date) {
    selectors.add('from'); selectors.add('to');
  }
  return {
    key, ...config, publicFilters, selectors: [...selectors],
    selection: {...selection, resource: {...selection.resource, filters}},
  };
}

type Filter = string | number;
export type OperationalFilters = Record<string, Filter>;
const exact = new Set(['requestNo', 'lot', 'lotNumber', 'materialLot', 'finalLot', 'orderCode', 'workOrderCode',
  'referenceNo', 'batchNo', 'dispatchNo', 'inspectionNo', 'releaseNo', 'ncrNo', 'countNo', 'transferNo', 'planCode', 'planMonth']);
const code = /(?:Code|No)$/;
const dayMilliseconds = 86400000;

function recordedDay(value: Filter) {
  if (typeof value !== 'string') throw new OperationalReportError('INVALID_ARGUMENTS', 400);
  const day = latinDigits(value).replaceAll('-', '/');
  if (!/^\d{4}\/\d{2}\/\d{2}$/.test(day)) throw new OperationalReportError('INVALID_ARGUMENTS', 400);
  const [year, month, number] = day.split('/').map(Number);
  if (year >= 1700) {
    const instant = Date.parse(day.replaceAll('/', '-') + 'T00:00:00Z');
    if (!Number.isFinite(instant) || new Date(instant).toISOString().slice(0, 10).replaceAll('-', '/') !== day) {
      throw new OperationalReportError('INVALID_ARGUMENTS', 400);
    }
    const jalali = productionDateKey(day);
    if (!jalali) throw new OperationalReportError('INVALID_ARGUMENTS', 400);
    return {jalali, gregorian: day, instant};
  }
  if (!isValidJalaliDate(day)) throw new OperationalReportError('INVALID_ARGUMENTS', 400);
  const monthStart = productionPeriod(`${jalaliMonths[month - 1]} ${year}`).gregorianStart;
  const instant = Date.parse(monthStart.replaceAll('/', '-') + 'T00:00:00Z') + (number - 1) * dayMilliseconds;
  return {jalali: day, gregorian: new Date(instant).toISOString().slice(0, 10).replaceAll('-', '/'), instant};
}

export function operationalDateWindows(filters: OperationalFilters) {
  if (!filters.from || !filters.to) return undefined;
  const from = recordedDay(filters.from);
  const to = recordedDay(filters.to);
  if (from.instant > to.instant || to.instant - from.instant > 119 * dayMilliseconds) {
    throw new OperationalReportError('INVALID_ARGUMENTS', 400);
  }
  return [{from: from.jalali, to: to.jalali}, {from: from.gregorian, to: to.gregorian}];
}

function jalaliMonthRange(value: unknown) {
  const name = typeof value === 'string' ? latinDigits(value.trim()) : '';
  const numbered = /^(1[34]\d{2})\/(0[1-9]|1[0-2])$/.exec(name);
  const named = /^(\S+)(?:\s+(1[34]\d{2}))?$/.exec(name);
  const month = numbered ? Number(numbered[2]) : jalaliMonths.indexOf(named?.[1] ?? '') + 1;
  const year = numbered?.[1] ?? named?.[2] ?? todayInTehran().slice(0, 4);
  const key = year + '/' + String(month).padStart(2, '0');
  const days = jalaliMonthDays(key);
  if (!days) throw new OperationalReportError('INVALID_ARGUMENTS', 400);
  return {from: key + '/01', to: key + '/' + days};
}

export function operationalFilters(def: ReturnType<typeof operationalDefinition>, input: unknown) {
  if (input !== undefined && (!input || typeof input !== 'object' || Array.isArray(input))) {
    throw new OperationalReportError('INVALID_ARGUMENTS', 400);
  }
  const filters: OperationalFilters = {};
  for (const [key, value] of Object.entries(input ?? {}).sort(([left], [right]) => left.localeCompare(right))) {
    if (!def.selectors.includes(key)) throw new OperationalReportError('INVALID_ARGUMENTS', 400);
    if (key === 'month') {
      if (Object.hasOwn(input as object, 'from') || Object.hasOwn(input as object, 'to')) throw new OperationalReportError('INVALID_ARGUMENTS', 400);
      Object.assign(filters, jalaliMonthRange(value));
    } else if (key === 'revision' || key === 'targetCount') {
      if (typeof value !== 'number' || !Number.isSafeInteger(value) || value <= 0 || value > 1_000_000_000) {
        throw new OperationalReportError('INVALID_ARGUMENTS', 400);
      }
      filters[key] = value;
    } else {
      if (typeof value !== 'string' || !value.trim() || value.length > 160) throw new OperationalReportError('INVALID_ARGUMENTS', 400);
      const normal = value.trim();
      filters[key] = code.test(key) ? latinDigits(normal).toUpperCase() :
        key === 'from' || key === 'to' ? recordedDay(normal).jalali : normal;
    }
  }
  if (filters.isActive && filters.isActive !== '0' && filters.isActive !== '1') throw new OperationalReportError('INVALID_ARGUMENTS', 400);
  if (Boolean(filters.from) !== Boolean(filters.to)) throw new OperationalReportError('REQUIRED_FILTERS', 400);
  if ((def.selection.mode === 'lines' || def.selection.mode === 'needs') && !filters.productCode ||
      def.selection.mode === 'needs' && !filters.targetCount || def.selection.mode === 'history' && !filters.requestNo ||
      def.selection.resource.requiredParams?.some(key => !filters[key === 'orderId' ? 'orderCode' : key]) ||
      def.selection.resource.date && !filters.from && !Object.keys(filters).some(key => exact.has(key))) {
    throw new OperationalReportError('REQUIRED_FILTERS', 400);
  }
  const windows = operationalDateWindows(filters);
  return {filters, windows};
}
