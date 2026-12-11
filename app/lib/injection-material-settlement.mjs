import {normalizeDateSql} from './production-period.mjs';
import {compareExactQuantity,exactQuantitySum} from './purchase-receipts.mjs';

const requestEntity="'injection_material_request'";
const lateReturnAction="'settle_late_return'";

export const settledUndeliveredSql = alias => `EXISTS(SELECT 1 FROM audit_events a
 WHERE a.id='injection-undelivered:'||${alias}.id AND a.entity_type=${requestEntity} AND a.action='settle-undelivered')`;

export function undeliveredKgSql(alias){
 // Physical deliveries are one-shot. Returns do not reopen the undelivered portion.
 const original=`CASE WHEN ${alias}.status IN ('requested','approved') THEN 0 ELSE COALESCE(${alias}.delivery_original_kg,
  (SELECT CASE WHEN m.unit IN ('g','gr','gram','grams','گرم') THEN m.quantity/1000 ELSE m.quantity END
   FROM inventory_movements m WHERE m.reference_no=${alias}.request_no AND m.item_id=${alias}.material_item_id
     AND m.movement_type='out' AND m.notes='تحویل مواد برای برنامه تزریق' LIMIT 1),
  ${alias}.delivered_kg) END`;
 return `CASE WHEN ${alias}.status IN ('requested','approved','delivered','in_use','consumed','closed')
 AND EXISTS(SELECT 1 FROM injection_material_program_links l WHERE l.request_id=${alias}.id)
 AND NOT ${settledUndeliveredSql(alias)}
 THEN MAX(0,ROUND(MAX(${alias}.requested_kg,${alias}.approved_kg)-${original},9)) ELSE 0 END`;
}

export async function planMaterialBlockers(db,planId){
 const {results}=await db.prepare(`SELECT r.request_no AS requestNo,${undeliveredKgSql('r')} AS undeliveredKg
  FROM injection_material_program_links l JOIN injection_material_requests r ON r.id=l.request_id
  WHERE l.program_row_id=? AND undeliveredKg>0 ORDER BY r.request_no,r.id`).bind(planId).all();
 return results;
}

export const planMaterialCloseGuard=(db,planId)=>db.prepare(`SELECT CASE WHEN NOT EXISTS(
 SELECT 1 FROM injection_material_program_links l JOIN injection_material_requests r ON r.id=l.request_id
 WHERE l.program_row_id=? AND (${undeliveredKgSql('r')})>0
 ) THEN 1 ELSE json('INJECTION_PLAN_MATERIAL_CONFLICT') END`).bind(planId);

export const lateReturnedKgSql = alias => `COALESCE((SELECT json_extract(a.after_data,'$.totalReturnedKg') FROM audit_events a
 WHERE a.entity_type=${requestEntity} AND a.entity_id=${alias}.id AND a.action=${lateReturnAction}
 ORDER BY a.rowid DESC LIMIT 1),0)`;

export const effectiveInjectionDeliverySql = alias => `CASE WHEN (${lateReturnedKgSql(alias)})=0 THEN ${alias}.delivered_kg
 ELSE ROUND(${alias}.delivered_kg-(${lateReturnedKgSql(alias)}),9) END`;

export const effectiveInjectionStatusSql = alias => `CASE WHEN ${alias}.status IN ('delivered','in_use')
 AND (${lateReturnedKgSql(alias)})>0 AND (${effectiveInjectionDeliverySql(alias)})<=${alias}.consumed_kg
 THEN 'closed' ELSE ${alias}.status END`;

export async function injectionPeriodClosed(db,date){
 if(!await db.prepare("SELECT 1 FROM sqlite_master WHERE type='view' AND name='closed_production_periods'").first())return false;
 const day=normalizeDateSql('input.date');
 return Boolean(await db.prepare(`WITH input(date) AS (VALUES(?)) SELECT 1 FROM closed_production_periods p CROSS JOIN input WHERE p.invalid=1
 OR ${day} NOT GLOB '[0-9][0-9][0-9][0-9]/[0-9][0-9]/[0-9][0-9]'
 OR (${day}>=p.start_date AND ${day}<p.end_date)
 OR (substr(${day},1,4)>='1700' AND (p.gregorian_start IS NULL OR (${day}>=p.gregorian_start AND ${day}<p.gregorian_end))) LIMIT 1`).bind(date).first());
}

export async function injectionOriginalMovement(db,{requestNo,stockId,unit,lot,warehouseId}){
 const {results}=await db.prepare(`SELECT id,unit,lot_number,warehouse_id FROM inventory_movements
  WHERE reference_no=? AND item_id=? AND movement_type='out' AND notes='تحویل مواد برای برنامه تزریق' LIMIT 2`).bind(requestNo,stockId).all();
 const original=results[0];
 return {
  matches:results.length<=1&&(!original||original.unit===unit&&original.lot_number===lot&&original.warehouse_id===warehouseId),
  originalMovementId:original?.id??null,
 };
}

/** Open-period returns keep the existing balance update. After closing, append a linked event. */
export async function injectionReturnBalanceStatement(db,user,source,{kg,nextDelivered,date,movementId,reportId=null}){
 if(!await injectionPeriodClosed(db,source.requestDate)){
  const stored=exactQuantitySum([nextDelivered,source.lateReturnedKg]),nextStored=Number(stored);
  if(compareExactQuantity(nextStored,stored)!==0){
   throw Error('INJECTION_INPUT:ماندهٔ برگشت با این دقت قابل ثبت نیست.');
  }
  return db.prepare('UPDATE injection_material_requests SET delivered_kg=?,status=? WHERE id=?')
   .bind(nextStored,nextDelivered===source.consumedKg?'closed':source.status,source.id);
 }
 const total=exactQuantitySum([source.lateReturnedKg,kg]);
 const totalReturnedKg=Number(total);
 if(compareExactQuantity(total,totalReturnedKg)!==0||compareExactQuantity(totalReturnedKg,Math.round(totalReturnedKg*1e9)/1e9)!==0
  ||Math.round((source.storedDeliveredKg-totalReturnedKg)*1e9)/1e9!==nextDelivered){
  throw Error('INJECTION_INPUT:ماندهٔ برگشت با این دقت قابل ثبت نیست.');
 }
 return db.prepare(`INSERT INTO audit_events(id,area,action,entity_type,entity_id,summary,before_data,after_data,created_by_user_id,created_by_name)
  VALUES(?,'injection',${lateReturnAction},${requestEntity},?,?,?,?,?,?)`).bind('injection-late-return:'+movementId,source.id,
   'تسویهٔ برگشت مواد تزریق در ماه باز',JSON.stringify({deliveredKg:source.deliveredKg,consumedKg:source.consumedKg}),
   JSON.stringify({requestNo:source.requestNo,requestDate:source.requestDate,stockId:source.stockId,lot:source.lot,unit:source.unit,
    kg,totalReturnedKg,movementDate:date,movementId,originalMovementId:source.originalMovementId,reportId,deliveredKg:nextDelivered}),user.id,user.displayName);
}
