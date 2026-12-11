import {effectiveInjectionDeliverySql,lateReturnedKgSql} from './injection-material-settlement.mjs';
import {actualDateError,todayInTehran} from './factory-integrity.mjs';
import {shiftMass,stockQuantity} from './injection-material-delivery.mjs';
import {compareExactQuantity,exactQuantityDifference,exactQuantitySum} from './purchase-receipts.mjs';

const programSql=`SELECT COALESCE(
 (SELECT program_row_id FROM injection_workflow_program_links WHERE workflow_record_id=?),
 (SELECT program_row_id FROM injection_material_program_links WHERE request_id=?),'') AS programId`;

const availableSql=`SELECT r.id,r.request_no AS requestNo,r.status,${lateReturnedKgSql('r')} AS lateReturnedKg,${effectiveInjectionDeliverySql('r')} AS deliveredKg,r.consumed_kg AS consumedKg,
 r.delivery_original_kg AS originalKg,r.delivered_at AS deliveredAt,julianday(r.delivered_at) AS deliveryDay,r.material_lot AS recordedLot,i.id AS stockId
 FROM injection_material_requests r
 JOIN inventory_items i ON i.id=r.material_item_id AND i.lot_number=r.material_lot
 JOIN warehouses w ON w.id=i.warehouse_id AND w.code='WH-RAW' AND w.is_active=1
 JOIN inventory_catalog c ON c.id=i.catalog_item_id AND c.is_active=1
 LEFT JOIN injection_material_program_links p ON p.request_id=r.id
 WHERE i.catalog_item_id=? AND COALESCE(p.program_row_id,'')=?
 AND (?='' OR EXISTS(SELECT 1 FROM injection_return_stock_origins o WHERE o.item_id=i.id AND o.return_audit_id=?))
 AND r.status IN ('delivered','in_use') AND r.delivery_original_kg>0 AND (${effectiveInjectionDeliverySql('r')})>r.consumed_kg
 AND (julianday(r.delivered_at)<=julianday(?) OR julianday(r.delivered_at) IS NULL)
 ORDER BY julianday(r.delivered_at),r.id`;

/** Post one unknown physical receipt. The associated delivery reductions are book settlement only. */
export async function preparePooledInjectionReturn(d1,user,{report,kg,declaredKg,correctionReason,auditId,reportFence}){
 const err=(message,status=409)=>({response:Response.json({error:message},{status})});
 const marker=await d1.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='injection_return_stock_origins'").first();
 if(!marker)return err('ساختار ثبت منشأ برگشت مواد اولیه آماده نیست.',503);
 const raw=await d1.prepare(`SELECT w.id AS warehouseId,c.id AS catalogId,c.name,c.category,c.barcode,c.base_unit AS unit
  FROM warehouses w CROSS JOIN inventory_catalog c WHERE w.code='WH-RAW' AND w.is_active=1 AND c.id=? AND c.is_active=1`).bind(report.catalogItemId).first();
 if(!raw)return err('انبار مواد اولیه یا شناسنامهٔ فعال ماده پیدا نشد.');
 const {programId}=await d1.prepare(programSql).bind(report.id,report.reportSourceId).first();
 const args=[report.catalogItemId,programId,report.returnOriginId,report.returnOriginId,report.reportedAt];
 const {results:rows}=await d1.prepare(availableSql).bind(...args).all();
 if(rows.some(row=>row.deliveryDay==null))return err('ترتیب دفتری به‌دلیل تاریخ نامعتبر یکی از تحویل‌ها مشخص نیست.');
 if(rows.some(row=>![row.deliveredKg,row.consumedKg,row.originalKg].every(n=>Number.isFinite(n)&&n>=0)||row.deliveredKg>row.originalKg)){
  return err('ماندهٔ یکی از سندهای تحویل برای تسویه معتبر نیست.');
 }
 const settlements=[];
 let remaining=String(kg);
 for(const row of rows){
  const free=exactQuantityDifference(row.deliveredKg,row.consumedKg);
  const booked=compareExactQuantity(free,remaining)<0?free:remaining;
  const next=exactQuantityDifference(row.deliveredKg,booked);
  const nextKg=Number(next),bookKg=Number(booked);
  if(compareExactQuantity(next,nextKg)!==0||compareExactQuantity(booked,bookKg)!==0)return err('دقت سهم دفتری برگشت قابل ثبت نیست.');
  settlements.push({requestId:row.id,requestNo:row.requestNo,bookKg,beforeDeliveredKg:row.deliveredKg,afterDeliveredKg:nextKg,consumedKg:row.consumedKg});
  remaining=exactQuantityDifference(remaining,booked);
  if(compareExactQuantity(remaining,0)===0)break;
 }
 if(compareExactQuantity(remaining,0)>0)return err('ماندهٔ تحویل‌های قابل تسویه برای این ماده و برنامه کافی نیست.');
 const rawQuantity=stockQuantity(shiftMass(kg,3),raw.unit);
 if(!Number.isFinite(rawQuantity)||rawQuantity<=0||rawQuantity>Number.MAX_SAFE_INTEGER)return err('وزن برگشت در واحد انبار قابل ثبت نیست.');
 const date=todayInTehran(),dateError=actualDateError(date);
 if(dateError)return err(dateError,400);
 const itemId='ITEM-'+crypto.randomUUID(),movementId='MOV-'+crypto.randomUUID();
 const guard=(condition,...values)=>d1.prepare(`SELECT CASE WHEN ${condition} THEN 1 ELSE json('INJECTION_RETURN_CONFLICT') END`).bind(...values);
 const after={reportId:report.id,reportSourceId:report.reportSourceId,precedingUnknownReturnReceiptId:report.returnOriginId||null,programId,declaredKg,actualKg:kg,correctionReason:correctionReason||null,
  settlementRule:'book_fifo_only',physicalLotStatus:'unknown',physicalStockItemId:itemId,movementId,movementDate:date,
  materialCatalogId:raw.catalogId,rawQuantity,rawUnit:raw.unit,settlements};
 const statements=[
  reportFence,
  guard(`(SELECT programId FROM (${programSql}))=? AND (SELECT COUNT(*) FROM (${availableSql}))=?`,report.id,report.reportSourceId,programId,...args,rows.length),
  guard(`EXISTS(SELECT 1 FROM warehouses w CROSS JOIN inventory_catalog c WHERE w.id=? AND w.code='WH-RAW'
   AND w.is_active=1 AND c.id=? AND c.is_active=1 AND c.name=? AND c.base_unit=? AND c.category=? AND c.barcode=?)`,
   raw.warehouseId,raw.catalogId,raw.name,raw.unit,raw.category,raw.barcode),
  ...rows.map(row=>guard(`EXISTS(SELECT 1 FROM (${availableSql}) WHERE id=? AND status=? AND deliveredKg=? AND consumedKg=?
   AND originalKg=? AND deliveredAt=? AND recordedLot=? AND stockId=?)`,...args,row.id,row.status,row.deliveredKg,row.consumedKg,row.originalKg,row.deliveredAt,row.recordedLot,row.stockId)),
 ];
 for(const line of settlements){
  const source=rows.find(row=>row.id===line.requestId);
  const status=line.afterDeliveredKg===line.consumedKg?(line.consumedKg>0?'consumed':'closed'):source.status;
  const exact=exactQuantitySum([line.afterDeliveredKg,source.lateReturnedKg]),stored=Number(exact);
  if(compareExactQuantity(stored,exact)!==0)return err('دقت سهم دفتری برگشت قابل ثبت نیست.');
  statements.push(d1.prepare('UPDATE injection_material_requests SET delivered_kg=?,status=? WHERE id=?').bind(stored,status,line.requestId));
 }
 statements.push(
  d1.prepare(`INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,barcode,item_category,unit,supplier,lot_number,current_qty,last_movement_at)
   VALUES(?,?,?,?,?,?,?,'','',?,?)`).bind(itemId,raw.warehouseId,raw.catalogId,raw.name,raw.barcode,raw.category,raw.unit,rawQuantity,date),
  d1.prepare(`INSERT INTO inventory_movements(id,movement_type,warehouse_id,item_id,item_name,unit,quantity,supplier,lot_number,movement_date,requester_name,deliverer_name,keeper_name,reference_no,notes,created_by_user_id,created_by_name)
   VALUES(?,'return',?,?,?,?,?,'','',?,?,?,?,?,?,?,?)`).bind(movementId,raw.warehouseId,itemId,raw.name,raw.unit,rawQuantity,date,report.reportedBy,user.displayName,user.displayName,auditId,'برگشت تجمیعی تزریق · Lot نامشخص · گزارش '+report.id,user.id,user.displayName),
  d1.prepare(`INSERT INTO audit_events(id,area,action,entity_type,entity_id,summary,before_data,after_data,created_by_user_id,created_by_name)
   VALUES(?,'injection','confirm_report_return','workflow',?,?,?,?,?,?)`).bind(auditId,report.id,'تأیید برگشت تجمیعی با Lot نامشخص و تسویهٔ دفتری',
   JSON.stringify({declaredKg,programId}),JSON.stringify(after),user.id,user.displayName),
  d1.prepare('INSERT INTO injection_return_stock_origins(item_id,return_audit_id) VALUES(?,?)').bind(itemId,auditId)
 );
 return {statements};
}
