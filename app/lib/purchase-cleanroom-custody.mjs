import {purchaseCustodyHoldState,purchaseCustodyHoldWrite} from './purchase-cleanroom-holds.mjs';
import {exactQuantitySum} from './purchase-receipts.mjs';
import {OperationError} from './operation-state.mjs';
const fail=(message,status=409)=>{throw new OperationError(message,status)};
/** Resolve the actual receipt warehouse without changing the frozen ordered destination.
 * @param {D1Database} d1
 * @param {{id:string}} user
 * @param {string} destinationId
 * @param {unknown} stagingId
 * @param {D1PreparedStatement[]} statements
 */
export async function purchaseReceiptPhysicalWarehouse(d1,user,destinationId,stagingId,statements){
 const destination=await d1.prepare('SELECT id,code,keeper_user_id as keeperUserId,keeper_name as keeperName FROM warehouses WHERE id=? AND is_active=1').bind(destinationId).first();
 if(!destination)return null;
 if(destination.code!=='WH-CLEAN')return destination;
 if(user.id!=='usr-ghavamzadeh')fail('دریافت اولیه خرید فقط برای قوام‌زاده مجاز است.',403);
 const clean=await d1.prepare("SELECT w.id FROM warehouses w JOIN factory_users u ON u.id=w.keeper_user_id AND u.is_active=1 WHERE w.id=? AND w.code='WH-CLEAN' AND w.is_active=1 AND w.keeper_user_id='usr-vahedi'").bind(destinationId).first();
 if(!clean)fail('مسئول فعال کلین‌روم برای دریافت شمارش‌شده مشخص نیست.');
 if(typeof stagingId!=='string'||!stagingId)fail('انبار دریافت اولیه نزد قوام‌زاده را انتخاب کنید؛ ورود کلین‌روم پس از شمارش واحدی ثبت می‌شود.',400);
 const source=await d1.prepare("SELECT id,code,keeper_user_id as keeperUserId,keeper_name as keeperName FROM warehouses WHERE id=? AND is_active=1 AND keeper_user_id='usr-ghavamzadeh' AND code<>'WH-CLEAN'").bind(stagingId).first();
 if(!source)fail('انبار دریافت اولیه باید انبار فعال با مسئولیت قوام‌زاده باشد.',403);
 statements.push(d1.prepare("SELECT CASE WHEN EXISTS(SELECT 1 FROM warehouses WHERE id=? AND is_active=1 AND keeper_user_id='usr-ghavamzadeh' AND code<>'WH-CLEAN') AND EXISTS(SELECT 1 FROM warehouses w JOIN factory_users u ON u.id=w.keeper_user_id AND u.is_active=1 WHERE w.id=? AND w.is_active=1 AND w.code='WH-CLEAN' AND w.keeper_user_id='usr-vahedi') THEN 1 ELSE json('STOCK_TRANSACTION_CONFLICT') END").bind(source.id,destinationId));
 return source;
}
/** @param {D1Database} d1 */
export async function purchaseReceiptCustodyStatements(d1,receiptLineId,sourceId,targetId,itemId,item,quantityText,user,date,plannedHolds){
 if(sourceId===targetId)return[];let state=plannedHolds.get(itemId),statements=[];
 if(!state){state=await purchaseCustodyHoldState(d1,itemId);statements.push(state.guard);plannedHolds.set(itemId,state);}
 const next=exactQuantitySum([state.heldText,quantityText]);statements.push(purchaseCustodyHoldWrite(d1,state,next,user,{warehouseId:sourceId,catalogItemId:item.catalogItemId,itemName:item.itemName},date),d1.prepare('INSERT INTO purchase_cleanroom_custody(receipt_line_id,source_warehouse_id,target_warehouse_id) VALUES(?,?,?)').bind(receiptLineId,sourceId,targetId));
 state.heldText=next;if(!state.reservation)state.reservation={id:'PCRSV-'+itemId};return statements;
}
/** Add explicit physical custody beside immutable ordered-destination evidence.
 * @param {D1Database} d1
 */
export async function purchaseReceiptCustodyReadback(d1,requests){
 const ids=requests.flatMap(r=>r.receiptState?.receipts.flatMap(h=>h.lines.map(l=>l.id))||[]);if(!ids.length)return;
 const installed=await d1.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='purchase_cleanroom_custody'").first();if(!installed)return;
 const rows=await d1.prepare(`SELECT receipt_line_id as receiptLineId,source_warehouse_id as sourceWarehouseId,target_warehouse_id as targetWarehouseId FROM purchase_cleanroom_custody WHERE receipt_line_id IN (${ids.map(()=>'?').join(',')})`).bind(...ids).all();
 for(const request of requests)for(const receipt of request.receiptState?.receipts||[])for(const line of receipt.lines){const custody=rows.results.find(c=>c.receiptLineId===line.id);if(custody)line.custody=custody;}
}
