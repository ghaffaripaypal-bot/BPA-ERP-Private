// Factory custody ends at dispatch. Completing these documents never returns stock.
export const sterileDocumentTypes = Object.freeze({
  'exit-form': 'فرم خروج امضاشده',
  'sterile-request': 'نامهٔ درخواست استریل',
  'packing-list': 'فهرست بسته‌بندی',
  'sterile-receipt': 'رسید انبار شرکت استریل',
  'production-certificate': 'گواهی تولید',
  'production-minutes': 'صورت‌جلسهٔ تولید',
  declaration: 'اظهارنامه',
  other: 'مدرک تکمیلی',
});
export const requiredSterileDocuments = Object.freeze(['exit-form','sterile-request','packing-list','sterile-receipt']);

export const sterileCaseSchema = [
  `CREATE TABLE IF NOT EXISTS sterile_dispatch_documents (
    id TEXT PRIMARY KEY NOT NULL, dispatch_id TEXT NOT NULL REFERENCES sterile_dispatches(id),
    document_type TEXT NOT NULL, file_key TEXT NOT NULL UNIQUE, file_name TEXT NOT NULL,
    content_type TEXT NOT NULL, size_bytes INTEGER NOT NULL CHECK(size_bytes > 0),
    created_by_user_id TEXT NOT NULL, created_by_name TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`,
  'CREATE INDEX IF NOT EXISTS idx_sterile_documents_dispatch ON sterile_dispatch_documents(dispatch_id,created_at)',
  `CREATE TABLE IF NOT EXISTS sterile_dispatch_events (
    id TEXT PRIMARY KEY NOT NULL, dispatch_id TEXT NOT NULL REFERENCES sterile_dispatches(id),
    event_type TEXT NOT NULL, details_json TEXT NOT NULL DEFAULT '{}',
    created_by_user_id TEXT NOT NULL, created_by_name TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`,
  'CREATE INDEX IF NOT EXISTS idx_sterile_events_dispatch ON sterile_dispatch_events(dispatch_id,created_at)',
];

export async function ensureSterileCaseSchema(d1) {
  await d1.batch(sterileCaseSchema.map(sql=>d1.prepare(sql)));
}

const warehouseFields='id,keeper_user_id AS keeperUserId,keeper_name AS keeperName';
const preferredWarehouse=`SELECT ${warehouseFields} FROM warehouses WHERE code='WH-FIN' AND is_active=1 LIMIT 1`;
const fallbackWarehouses=`SELECT ${warehouseFields} FROM warehouses WHERE warehouse_type='finished' AND is_active=1 ORDER BY code LIMIT 2`;
const warehouseGrant='SELECT can_view AS canView,can_record AS canRecord FROM warehouse_user_access WHERE warehouse_id=? AND user_id=? LIMIT 1';

export async function resolveSterileWarehouseAccess(d1,user,{canView,canRecord,isManager}) {
  if(!canView)return {warehouse:null,canView:false,canCreate:false,configurationError:''};
  let warehouse=await d1.prepare(preferredWarehouse).first();
  if(!warehouse){
    const candidates=await d1.prepare(fallbackWarehouses).all();
    if(candidates.results.length!==1)return {warehouse:null,canView:false,canCreate:false,configurationError:candidates.results.length>1?'بیش از یک انبار محصول نهایی فعال است؛ انبار مرجع خروج باید به‌صورت مشخص تعیین شود.':'انبار فعال محصول نهایی تعریف نشده است؛ تنظیمات انبارها را بررسی کنید.'};
    warehouse=candidates.results[0];
  }
  if(isManager)return {warehouse,canView:true,canCreate:canRecord,configurationError:''};
  const access=await d1.prepare(warehouseGrant).bind(warehouse.id,user.id).first();
  return {warehouse,configurationError:'',canView:warehouse.keeperUserId===user.id||Boolean(access?.canView),canCreate:canRecord&&(warehouse.keeperUserId===user.id||Boolean(access?.canView&&access?.canRecord))};
}

// Recheck the same warehouse resolution and custody immediately before writes.
export function sterileWarehouseMutationGuard(d1,warehouseId,userId,isManager) {
  return d1.prepare(`WITH preferred AS (${preferredWarehouse}), fallback AS (${fallbackWarehouses}), selected AS (
    SELECT * FROM preferred
    UNION ALL
    SELECT * FROM fallback WHERE NOT EXISTS(SELECT 1 FROM preferred) AND (SELECT COUNT(*) FROM fallback)=1
  )
  SELECT CASE WHEN EXISTS(
    SELECT 1 FROM selected w WHERE w.id=? AND (
      ?=1 OR w.keeperUserId=? OR EXISTS(SELECT 1 FROM (${warehouseGrant}) a WHERE a.canView<>0 AND a.canRecord<>0)
    )
  ) THEN 1 ELSE json('STERILE_WAREHOUSE_SCOPE_CHANGED') END`)
    .bind(warehouseId,Number(isManager),userId,warehouseId,userId);
}

export async function loadSterileCase(d1,id,warehouseId) {
  const item=await d1.prepare(`SELECT id,dispatch_no as dispatchNo,warehouse_id as warehouseId,
    item_name as itemName,quantity,unit,lot_number as lotNumber,dispatch_date as dispatchDate,
    destination_name as destinationName,status FROM sterile_dispatches WHERE id=? AND warehouse_id=?`).bind(id,warehouseId).first();
  if(!item)return null;
  const documents=await d1.prepare(`SELECT id,document_type as documentType,file_key as fileKey,file_name as fileName,
    content_type as contentType,size_bytes as sizeBytes,created_by_name as createdByName,created_at as createdAt
    FROM sterile_dispatch_documents WHERE dispatch_id=? ORDER BY created_at,rowid`).bind(id).all();
  const events=await d1.prepare(`SELECT id,event_type as eventType,details_json as detailsJson,
    created_by_name as createdByName,created_at as createdAt FROM sterile_dispatch_events WHERE dispatch_id=? ORDER BY created_at,rowid`).bind(id).all();
  const missingDocuments=requiredSterileDocuments.filter(type=>!documents.results.some(d=>d.documentType===type));
  return {...item,documents:documents.results,events:events.results,missingDocuments};
}

export function sterileCaseWriteGuard(d1,id,warehouseId,documentCount) {
  return d1.prepare(`SELECT CASE WHEN EXISTS(SELECT 1 FROM sterile_dispatches WHERE id=? AND warehouse_id=? AND status='dispatched_open')
    AND (SELECT COUNT(*) FROM sterile_dispatch_documents WHERE dispatch_id=?)=? THEN 1 ELSE json('STERILE_CASE_CHANGED') END`)
    .bind(id,warehouseId,id,documentCount);
}

export function sterileCaseEvent(d1,id,type,user,details={}) {
  return d1.prepare(`INSERT INTO sterile_dispatch_events(id,dispatch_id,event_type,details_json,created_by_user_id,created_by_name) VALUES(?,?,?,?,?,?)`)
    .bind(crypto.randomUUID(),id,type,JSON.stringify(details),user.id,user.displayName);
}
