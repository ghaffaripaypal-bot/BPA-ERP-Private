import {OperationError} from './operation-state.mjs';
import {exactQuantitySum,exactQuantityDifference,compareExactQuantity} from './purchase-receipts.mjs';
const fail=()=>{throw new OperationError('تخصیص خرید در انتظار تحویل با دفتر رسید و موجودی یکسان نیست؛ پیش از خروج بررسی کنید.',409)};
const sourceType='purchase_cleanroom';
const receiptSql=`SELECT c.receipt_line_id,l.inventory_item_id,l.quantity,l.quantity_text FROM purchase_cleanroom_custody c JOIN purchase_receipt_lines l ON l.id=c.receipt_line_id WHERE l.inventory_item_id=?`;
const handoffSql=`SELECT h.transfer_id,t.quantity FROM purchase_cleanroom_handoffs h JOIN warehouse_transfers t ON t.id=h.transfer_id JOIN purchase_receipt_lines l ON l.id=h.receipt_line_id WHERE l.inventory_item_id=?`;
function projectionGuard(db,itemId,receipts,handoffs,reservation){
 const predicates=[],args=[];
 for(const [sql,rows,fields] of [[receiptSql,receipts,['receipt_line_id','inventory_item_id','quantity','quantity_text']],[handoffSql,handoffs,['transfer_id','quantity']]]){
  predicates.push(`(SELECT count(*) FROM (${sql}))=json_array_length(?) AND NOT EXISTS(SELECT ${fields.join(',')} FROM (${sql}) EXCEPT SELECT ${fields.map(f=>`json_extract(value,'$.${f}')`).join(',')} FROM json_each(?))`);args.push(itemId,JSON.stringify(rows),itemId,JSON.stringify(rows));
 }
 const rs=reservation?[reservation]:[],fields=['id','source_type','source_id','source_line_id','warehouse_id','catalog_item_id','quantity','fulfilled_qty','status'];
 predicates.push(`(SELECT count(*) FROM stock_reservations WHERE source_type='${sourceType}' AND source_line_id=?)=json_array_length(?) AND NOT EXISTS(SELECT ${fields.join(',')} FROM stock_reservations WHERE source_type='${sourceType}' AND source_line_id=? EXCEPT SELECT ${fields.map(f=>`json_extract(value,'$.${f}')`).join(',')} FROM json_each(?))`);args.push(itemId,JSON.stringify(rs),itemId,JSON.stringify(rs));
 return db.prepare(`SELECT CASE WHEN ${predicates.join(' AND ')} THEN 1 ELSE json('STOCK_TRANSACTION_CONFLICT') END`).bind(...args);
}
/** Exact aggregate hold projected from immutable custody evidence. It is a reservation, never a physical issue.
 * @param {D1Database} db
 */
export async function purchaseCustodyHoldState(db,itemId){
 const receipts=(await db.prepare(receiptSql).bind(itemId).all()).results,handoffs=(await db.prepare(handoffSql).bind(itemId).all()).results;
 const reservations=(await db.prepare("SELECT * FROM stock_reservations WHERE source_type='purchase_cleanroom' AND source_line_id=?").bind(itemId).all()).results;
 const heldText=exactQuantityDifference(exactQuantitySum(receipts.map(l=>l.quantity_text)),exactQuantitySum(handoffs.map(h=>h.quantity)));const held=Number(heldText);
 if(compareExactQuantity(heldText,0)<0||!Number.isFinite(held)||held>Number.MAX_SAFE_INTEGER||compareExactQuantity(held,heldText)!==0||reservations.length>1)fail();
 const reservation=reservations[0];
 if(reservation){if(reservation.source_id!==itemId||reservation.fulfilled_qty!==0||compareExactQuantity(reservation.quantity,heldText)!==0||reservation.status!==(held>0?'active':'fulfilled'))fail();}
 else if(receipts.length)fail();
 return {itemId,heldText,reservation,guard:projectionGuard(db,itemId,receipts,handoffs,reservation)};
}
/** @param {D1Database} db */
export function purchaseCustodyHoldWrite(db,state,nextText,user,stock,date){
 const quantity=Number(nextText);if(!Number.isFinite(quantity)||quantity<0||quantity>Number.MAX_SAFE_INTEGER||compareExactQuantity(quantity,nextText)!==0)fail();
 const status=quantity>0?'active':'fulfilled';
 if(state.reservation)return db.prepare("UPDATE stock_reservations SET quantity=?,fulfilled_qty=0,status=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND source_type='purchase_cleanroom' AND source_id=? AND source_line_id=?").bind(quantity,status,state.reservation.id,state.itemId,state.itemId);
 return db.prepare("INSERT INTO stock_reservations(id,warehouse_id,catalog_item_id,item_name,source_type,source_id,source_line_id,quantity,fulfilled_qty,status,needed_date,created_by_user_id,created_by_name) VALUES(?,?,?,?,'purchase_cleanroom',?,?,?,0,?,?,?,?)").bind('PCRSV-'+state.itemId,stock.warehouseId,stock.catalogItemId||'',stock.itemName,state.itemId,state.itemId,quantity,status,date,user.id,user.displayName);
}
