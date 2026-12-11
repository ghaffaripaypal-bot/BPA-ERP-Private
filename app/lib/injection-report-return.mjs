import {effectiveInjectionDeliverySql,injectionOriginalMovement,injectionPeriodClosed,injectionReturnBalanceStatement,lateReturnedKgSql} from './injection-material-settlement.mjs';
import {actualDateError,todayInTehran} from './factory-integrity.mjs';
import {deliveryAmount,shiftMass,stockQuantity} from './injection-material-delivery.mjs';
import {compareExactQuantity,exactQuantityDifference,exactQuantitySum} from './purchase-receipts.mjs';
import {preparePooledInjectionReturn} from './injection-pooled-return.mjs';

const detailsSql=includeOrigins=>`
 SELECT r.id,r.work_date AS workDate,r.material_name AS materialName,r.created_by_name AS reportedBy,r.created_by_user_id AS reporterId,r.created_at AS reportedAt,
  r.injection_material_request_id AS reportSourceId,d.details_json AS evidence,c.id AS catalogItemId,
  ${includeOrigins?`COALESCE((SELECT o.return_audit_id FROM injection_material_requests src
    JOIN injection_return_stock_origins o ON o.item_id=src.material_item_id WHERE src.id=r.injection_material_request_id),'')`:"''"} AS returnOriginId,
  json_extract(d.details_json,'$.injection.returnedMaterialKg') AS kg
 FROM workflow_records r JOIN record_operation_details d ON d.record_id=r.id AND json_valid(d.details_json)
 LEFT JOIN inventory_catalog c ON c.id=json_extract(d.details_json,'$.injection.returnMaterialCatalogId') AND c.is_active=1
 WHERE r.form_type='injection' AND r.result<>'cancelled'
 AND json_extract(d.details_json,'$.injection.returnDeclarationVersion')=1`;
const auditId=id=>'INJECTION-REPORT-RETURN-'+id;

export function prepareInjectionReturnDeclaration(details,catalogItemId){
 const raw=details.injection.returnedMaterialKg;
 if(raw===undefined||raw===null||raw==='')return;
 const kg=deliveryAmount(raw,'وزن مواد برگشتی');
 if(kg>0){
  details.injection.returnDeclarationVersion=1;
  details.injection.returnMaterialCatalogId=catalogItemId;
 }
}

export const pendingInjectionReturnsSql=(includeOrigins=false)=>detailsSql(includeOrigins)+`
 AND NOT EXISTS(SELECT 1 FROM audit_events a WHERE a.id='INJECTION-REPORT-RETURN-'||r.id)
 ORDER BY r.created_at DESC,r.id LIMIT 100`;

export async function injectionReturnDeclarations(d1,includeOrigins=false){
 const rows=await d1.prepare(pendingInjectionReturnsSql(includeOrigins)).all();
 return rows.results.map(({id,workDate,materialName,reportedBy,catalogItemId,kg,returnOriginId})=>({
  id,workDate,materialName,reportedBy,catalogItemId,kg:deliveryAmount(kg,'وزن مواد برگشتی'),requiresUnknownLot:Boolean(returnOriginId),
 }));
}

export async function confirmInjectionReportReturn(d1,user,input){
 const id=String(input.reportId||'').trim(),requestId=String(input.materialRequestId||'').trim();
 const err=(msg,status=409)=>({response:Response.json({error:msg},{status})});
 const pooled=input.returnMode==='unknown-lot';
 if((input.returnMode!==undefined&&!pooled)||(pooled&&requestId))return err('برای برگشت بدون Lot، سند فیزیکی انتخاب نکنید.',400);
 if(!['string','number'].includes(typeof input.returnedKg))return err('وزن برگشت شمارش‌شده را صریح وارد کنید.',400);
 const kg=deliveryAmount(input.returnedKg,'وزن برگشت شمارش‌شده');
 if(input.correctionReason!==undefined&&typeof input.correctionReason!=='string')return err('علت اختلاف وزن معتبر نیست.',400);
 const correctionReason=input.correctionReason?.trim()||'';
 if(correctionReason.length>1000)return err('علت اختلاف وزن حداکثر ۱۰۰۰ نویسه است.',400);
 if(!id||(!pooled&&!requestId)||kg<=0)return err('گزارش و وزن مثبت برگشت را وارد کنید و برای Lot معلوم، سند اصلی را انتخاب کنید.',400);
 if(await d1.prepare("SELECT 1 FROM audit_events WHERE id=?").bind(auditId(id)).first())return err('برگشت این گزارش قبلاً تأیید شده است.');
 const includeOrigins=Boolean(await d1.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='injection_return_stock_origins'").first());
 const reportSql=detailsSql(includeOrigins);
 const report=await d1.prepare(reportSql+' AND r.id=?').bind(id).first();
 if(!report?.catalogItemId)return err('گزارش برگشتِ قابل‌تأیید پیدا نشد.');
 if(report.returnOriginId&&!pooled)return err('برگشت از تحویلِ بی‌Lot فقط با منشأ نامشخص ثبت می‌شود.');
 const declaredKg=deliveryAmount(report.kg,'وزن مواد برگشتی');
 if(declaredKg<=0)return err('وزن اعلامی گزارش برای تأیید برگشت معتبر نیست.');
 if(declaredKg!==kg&&!correctionReason)return err('برای تأیید وزن واقعی متفاوت با اعلام گزارش، علت اختلاف وزن را وارد کنید.');
 const reportFence=d1.prepare(`SELECT CASE WHEN EXISTS(SELECT 1 FROM (${reportSql} AND r.id=?) AS report WHERE evidence=? AND catalogItemId=? AND reportedAt=? AND returnOriginId=?)
  AND NOT EXISTS(SELECT 1 FROM audit_events WHERE id=?) THEN 1 ELSE json('INJECTION_RETURN_CONFLICT') END`)
  .bind(id,report.evidence,report.catalogItemId,report.reportedAt,report.returnOriginId,auditId(id));
 if(pooled)return preparePooledInjectionReturn(d1,user,{report,kg,declaredKg,correctionReason,auditId:auditId(id),reportFence});
 const ordinaryStock=includeOrigins?' AND NOT EXISTS(SELECT 1 FROM injection_return_stock_origins o WHERE o.item_id=i.id)':'';
 const source=await d1.prepare(`SELECT r.id,r.request_no AS requestNo,r.status,r.request_date AS requestDate,r.delivered_kg AS storedDeliveredKg,
  ${lateReturnedKgSql('r')} AS lateReturnedKg,${effectiveInjectionDeliverySql('r')} AS deliveredKg,r.consumed_kg AS consumedKg,
  r.delivery_original_kg AS originalKg,r.material_lot AS lot,i.id AS stockId,i.current_qty AS stockQty,i.unit,i.item_name AS itemName,
  i.warehouse_id AS warehouseId,i.catalog_item_id AS catalogItemId
  FROM injection_material_requests r JOIN inventory_items i ON i.id=r.material_item_id
  JOIN warehouses w ON w.id=i.warehouse_id JOIN inventory_catalog c ON c.id=i.catalog_item_id AND c.is_active=1
  WHERE r.id=? AND r.status IN ('delivered','in_use') AND r.delivery_original_kg IS NOT NULL AND r.delivery_original_kg>0
  AND w.code='WH-RAW' AND w.is_active=1 AND i.lot_number=r.material_lot AND i.catalog_item_id=?${ordinaryStock}`)
  .bind(requestId,report.catalogItemId).first();
 if(!source)return err('سند تحویل با ماده، انبار و Lot قطعی انتخاب کنید.');
 const original=await injectionOriginalMovement(d1,source);
 if(!original.matches)return err('واحد، Lot یا انبار با گردش تحویل اصلی مطابقت ندارد.');
 if(![source.deliveredKg,source.consumedKg,source.originalKg].every(n=>Number.isFinite(n)&&n>=0)||!Number.isFinite(source.stockQty)){
  return err('ماندهٔ سند تحویل یا موجودی انبار معتبر نیست.');
 }
 const remainingDelivery=exactQuantityDifference(source.deliveredKg,kg);
 if(compareExactQuantity(remainingDelivery,source.consumedKg)<0||source.deliveredKg>source.originalKg)return err('ماندهٔ همین سند تحویل برای برگشت کافی نیست.');
 const nextDelivered=Number(remainingDelivery);
 const quantity=stockQuantity(shiftMass(kg,3),source.unit),newStock=exactQuantitySum([source.stockQty,quantity]),nextStock=Number(newStock);
 if(!Number.isFinite(nextStock)||!Number.isFinite(source.stockQty)||nextStock<=source.stockQty||nextStock>Number.MAX_SAFE_INTEGER)return err('مقدار جدید موجودی قابل ثبت نیست.');
 if(compareExactQuantity(nextDelivered,remainingDelivery)!==0||compareExactQuantity(nextStock,newStock)!==0)return err('ماندهٔ این سند یا موجودی انبار با دقت وزن برگشت قابل ثبت نیست.');
 const date=todayInTehran();
 const dateError=actualDateError(date);if(dateError)return err(dateError,400);
 if(await injectionPeriodClosed(d1,date))return err('ماه تاریخ واقعی برگشت بسته است.');
 const movementId='MOV-'+crypto.randomUUID();
 const after={reportId:id,requestId,requestNo:source.requestNo,reportSourceId:report.reportSourceId,stockId:source.stockId,
  lot:source.lot,kg,declaredKg,actualKg:kg,correctionReason:correctionReason||null,movementId,
  deliveredKg:nextDelivered,consumedKg:source.consumedKg,originalKg:source.originalKg,stockQty:nextStock,movementDate:date};
 const balance=await injectionReturnBalanceStatement(d1,user,{...source,originalMovementId:original.originalMovementId},{kg,nextDelivered,date,movementId,reportId:id});
 const statements=[
  reportFence,
  d1.prepare(`SELECT CASE WHEN EXISTS(SELECT 1 FROM injection_material_requests r WHERE id=? AND status=? AND material_item_id=? AND material_lot=? AND delivered_kg=? AND consumed_kg=? AND delivery_original_kg=?
   AND r.request_date=? AND (${lateReturnedKgSql('r')})=?)
   AND EXISTS(SELECT 1 FROM inventory_items i JOIN warehouses w ON w.id=i.warehouse_id JOIN inventory_catalog c ON c.id=i.catalog_item_id AND c.is_active=1
    WHERE i.id=? AND i.warehouse_id=? AND i.catalog_item_id=? AND i.lot_number=? AND i.unit=? AND i.current_qty=? AND w.code='WH-RAW' AND w.is_active=1${ordinaryStock})
   THEN 1 ELSE json('INJECTION_RETURN_CONFLICT') END`).bind(requestId,source.status,source.stockId,source.lot,source.storedDeliveredKg,source.consumedKg,source.originalKg,source.requestDate,source.lateReturnedKg,
     source.stockId,source.warehouseId,source.catalogItemId,source.lot,source.unit,source.stockQty),
  balance,
  d1.prepare('UPDATE inventory_items SET current_qty=?,last_movement_at=? WHERE id=?').bind(nextStock,date,source.stockId),
  d1.prepare(`INSERT INTO inventory_movements(id,movement_type,warehouse_id,item_id,item_name,unit,quantity,lot_number,movement_date,requester_name,deliverer_name,keeper_name,reference_no,notes,created_by_user_id,created_by_name)
    VALUES(?,'return',?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).bind(movementId,source.warehouseId,source.stockId,source.itemName,source.unit,quantity,source.lot,date,report.reportedBy,user.displayName,user.displayName,source.requestNo,'برگشت تأییدشده مواد تزریق · گزارش '+id,user.id,user.displayName),
  d1.prepare(`INSERT INTO audit_events(id,area,action,entity_type,entity_id,summary,before_data,after_data,created_by_user_id,created_by_name)
    VALUES(?,'injection','confirm_report_return','workflow',?,?,?,?,?,?)`).bind(auditId(id),id,'تأیید انباردار و بازگشت وزنی به مواد اولیه',
     JSON.stringify({requestId,declaredKg,deliveredKg:source.deliveredKg,consumedKg:source.consumedKg,originalKg:source.originalKg,stockQty:source.stockQty}),JSON.stringify(after),user.id,user.displayName),
 ];
 return {statements};
}
