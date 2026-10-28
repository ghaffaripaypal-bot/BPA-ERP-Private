import {purchaseCustodyHoldState,purchaseCustodyHoldWrite} from './purchase-cleanroom-holds.mjs';
import {OperationError} from './operation-state.mjs';
import {purchaseReceiptReadback,exactQuantitySum,exactQuantityDifference,compareExactQuantity} from './purchase-receipts.mjs';
import {stockResultGuard,stockTransactionGuard} from './stock-transaction-guard.mjs';
const fail=(message,status=409)=>{throw new OperationError(message,status)};
const id=prefix=>prefix+'-'+crypto.randomUUID();
/** @param {D1Database} d1 */
export async function purchaseCleanroomRows(d1){
 const rows=(await d1.prepare(`SELECT c.*,l.*,r.request_no,r.requested_by_name,h.received_by_name,h.movement_date,
 s.name as source_name,t.name as target_name FROM purchase_cleanroom_custody c
 JOIN purchase_receipt_lines l ON l.id=c.receipt_line_id JOIN purchase_receipts h ON h.id=l.receipt_id
 JOIN purchase_requests r ON r.id=l.request_id JOIN warehouses s ON s.id=c.source_warehouse_id JOIN warehouses t ON t.id=c.target_warehouse_id ORDER BY l.rowid DESC`).all()).results;
 const requests=(await d1.prepare('SELECT id,items,status,warehouse_id,receipt_tracking_version FROM purchase_requests WHERE id IN (SELECT request_id FROM purchase_receipt_lines WHERE id IN (SELECT receipt_line_id FROM purchase_cleanroom_custody))').all()).results;
 await purchaseReceiptReadback(d1,requests);
 const handoffs=(await d1.prepare('SELECT h.*,t.* FROM purchase_cleanroom_handoffs h JOIN warehouse_transfers t ON t.id=h.transfer_id ORDER BY t.rowid').all()).results;
 const counts=(await d1.prepare('SELECT * FROM purchase_cleanroom_counts ORDER BY rowid').all()).results;
 const stockStates=new Map();for(const row of rows)if(!stockStates.has(row.inventory_item_id)){const hold=await purchaseCustodyHoldState(d1,row.inventory_item_id),stock=await d1.prepare('SELECT current_qty FROM inventory_items WHERE id=?').bind(row.inventory_item_id).first();stockStates.set(row.inventory_item_id,{sourcePhysicalQuantity:stock?.current_qty,protectedQuantityText:hold.heldText,freeQuantityText:exactQuantityDifference(stock?.current_qty||0,hold.heldText)});}
 return rows.map(row=>{const transfers=handoffs.filter(h=>h.receipt_line_id===row.id).map(h=>{const receipts=counts.filter(c=>c.transfer_id===h.transfer_id);const received=exactQuantitySum(receipts.map(c=>c.quantity_text));if(compareExactQuantity(received,h.quantity)>0)fail('شمارش تحویل با مقدار حواله یکسان نیست.');return {...h,counts:receipts,receivedQuantityText:received,remainingQuantityText:exactQuantityDifference(h.quantity,received)};});const dispatched=exactQuantitySum(transfers.map(h=>h.quantity));if(compareExactQuantity(dispatched,row.quantity_text)>0)fail('جمع تحویل از رسید خرید بیشتر است.');return {...row,...stockStates.get(row.inventory_item_id),handoffs:transfers,dispatchedQuantityText:dispatched,remainingDispatchQuantityText:exactQuantityDifference(row.quantity_text,dispatched)};});
}
/** @param {D1Database} d1 */
export async function purchaseCleanroomScope(d1,user,row,receive=false){
 if(!row||user.id!==(receive?'usr-vahedi':'usr-ghavamzadeh'))return false;
 return Boolean(await d1.prepare("SELECT s.id FROM warehouses s JOIN warehouses t ON t.id=? JOIN factory_users u ON u.id=t.keeper_user_id AND u.is_active=1 WHERE s.id=? AND s.is_active=1 AND s.keeper_user_id='usr-ghavamzadeh' AND s.code<>'WH-CLEAN' AND t.code='WH-CLEAN' AND t.is_active=1 AND t.keeper_user_id='usr-vahedi'").bind(row.target_warehouse_id,row.source_warehouse_id).first());
}
const positive=value=>{if(typeof value!=='number'||!Number.isFinite(value)||value<=0||value>Number.MAX_SAFE_INTEGER)fail('مقدار باید عدد مثبت و متناهی با دقت قابل ثبت باشد.',400);return value;};
const exactStock=(quantity,delta)=>{const exact=exactQuantitySum([quantity,delta]),value=Number(exact);if(!Number.isFinite(value)||Math.abs(value)>Number.MAX_SAFE_INTEGER||compareExactQuantity(value,exact)!==0)fail('مقدار با دقت موجودی قابل ثبت نیست.');return value;};
/** Snapshot both immutable event ledgers before any new effect.
 * @param {D1Database} d1
 */
function ledgerGuard(d1,row){
 const handoffs=row.handoffs.map(h=>({transfer_id:h.transfer_id,receipt_line_id:h.receipt_line_id,dispatch_movement_id:h.dispatch_movement_id}));
 const counts=row.handoffs.flatMap(h=>h.counts);
 const predicates=[],args=[];
 for(const [table,rows] of [['purchase_cleanroom_handoffs',handoffs],['purchase_cleanroom_counts',counts]]){
  const where=table==='purchase_cleanroom_handoffs'?'receipt_line_id=?':'transfer_id IN (SELECT transfer_id FROM purchase_cleanroom_handoffs WHERE receipt_line_id=?)';
  const fields=table==='purchase_cleanroom_handoffs'?['transfer_id','receipt_line_id','dispatch_movement_id']:['id','transfer_id','quantity','quantity_text','inventory_item_id','movement_id','completes_handoff','reason','counted_by_user_id','counted_by_name','counted_at','movement_date'];
  predicates.push(`(SELECT count(*) FROM ${table} WHERE ${where})=json_array_length(?) AND NOT EXISTS(SELECT ${fields.join(',')} FROM ${table} WHERE ${where} EXCEPT SELECT ${fields.map(f=>`json_extract(value,'$.${f}')`).join(',')} FROM json_each(?))`);args.push(row.id,JSON.stringify(rows),row.id,JSON.stringify(rows));
 }
 return d1.prepare(`SELECT CASE WHEN ${predicates.join(' AND ')} THEN 1 ELSE json('STOCK_TRANSACTION_CONFLICT') END`).bind(...args);
}
/** The exact source receipt and both warehouse custodians must still match under the write lock.
 * @param {D1Database} d1
 */
function custodyGuard(d1,row){return d1.prepare(`SELECT CASE WHEN EXISTS(SELECT 1 FROM purchase_cleanroom_custody c JOIN purchase_receipt_lines l ON l.id=c.receipt_line_id JOIN inventory_items i ON i.id=l.inventory_item_id JOIN inventory_movements m ON m.id=l.movement_id JOIN warehouses s ON s.id=c.source_warehouse_id JOIN warehouses t ON t.id=c.target_warehouse_id JOIN factory_users u ON u.id=t.keeper_user_id AND u.is_active=1
 WHERE c.receipt_line_id=? AND c.source_warehouse_id=? AND c.target_warehouse_id=? AND l.warehouse_id=t.id AND l.quantity_text=? AND l.quantity=? AND l.inventory_item_id=? AND l.catalog_item_id=? AND l.item_name=? AND l.unit=? AND l.lot_number=? AND l.supplier_name=?
 AND i.warehouse_id=s.id AND i.unit=l.unit AND i.lot_number=l.lot_number AND i.supplier=l.supplier_name AND (l.catalog_item_id='' OR i.catalog_item_id=l.catalog_item_id)
 AND m.item_id=i.id AND m.warehouse_id=s.id AND m.movement_type='in' AND m.quantity=l.quantity AND m.lot_number=l.lot_number AND m.unit=l.unit
 AND s.is_active=1 AND s.keeper_user_id='usr-ghavamzadeh' AND s.code<>'WH-CLEAN' AND t.is_active=1 AND t.code='WH-CLEAN' AND t.keeper_user_id='usr-vahedi') THEN 1 ELSE json('STOCK_TRANSACTION_CONFLICT') END`).bind(row.id,row.source_warehouse_id,row.target_warehouse_id,row.quantity_text,row.quantity,row.inventory_item_id,row.catalog_item_id,row.item_name,row.unit,row.lot_number,row.supplier_name);}
/** @param {D1Database} d1 */
function movement(d1,row,user,movementId,itemId,warehouseId,quantity,date,type,reference,notes){return d1.prepare(`INSERT INTO inventory_movements(id,movement_type,warehouse_id,item_id,item_name,unit,quantity,supplier,lot_number,movement_date,requester_name,deliverer_user_id,deliverer_name,keeper_user_id,keeper_name,reference_no,notes,created_by_user_id,created_by_name) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).bind(movementId,type,warehouseId,itemId,row.item_name,row.unit,quantity,row.supplier_name,row.lot_number,date,row.requested_by_name,type==='out'?user.id:'usr-ghavamzadeh',type==='out'?user.displayName:row.received_by_name,user.id,user.displayName,reference,notes,user.id,user.displayName);}
/** @param {D1Database} d1 */
export async function purchaseCleanroomDispatch(d1,user,row,payload,operation){
 const quantity=positive(payload.quantity),date=String(payload.movementDate||'').trim();if(!date)fail('تاریخ تحویل الزامی است.',400);
 if(compareExactQuantity(quantity,row.remainingDispatchQuantityText)>0)fail('مقدار تحویل از ماندهٔ رسید خرید بیشتر است.',400);
 const source=await d1.prepare('SELECT * FROM inventory_items WHERE id=?').bind(row.inventory_item_id).first();if(!source||compareExactQuantity(source.current_qty,quantity)<0)fail('موجودی دریافت اولیه برای تحویل کافی نیست.');
 const next=exactStock(source.current_qty,-quantity),transferId=id('TR'),movementId=id('MOV'),transferNo=id('HVL');
 const hold=await purchaseCustodyHoldState(d1,source.id),remainingHold=exactQuantityDifference(hold.heldText,String(quantity));
 const statements=[custodyGuard(d1,row),ledgerGuard(d1,row),hold.guard,purchaseCustodyHoldWrite(d1,hold,remainingHold,user,{warehouseId:row.source_warehouse_id,catalogItemId:source.catalog_item_id,itemName:source.item_name},date),stockTransactionGuard(d1,source.id,row.source_warehouse_id,quantity),stockResultGuard(d1,source.id,row.source_warehouse_id,-quantity),d1.prepare("SELECT CASE WHEN EXISTS(SELECT 1 FROM inventory_items WHERE id=? AND current_qty=?) THEN 1 ELSE json('STOCK_TRANSACTION_CONFLICT') END").bind(source.id,source.current_qty),
 d1.prepare('UPDATE inventory_items SET current_qty=?,last_movement_at=? WHERE id=?').bind(next,date,source.id),
 movement(d1,row,user,movementId,source.id,row.source_warehouse_id,quantity,date,'out',transferNo,'تحویل خرید به کلین‌روم؛ در انتظار شمارش واحدی'),
 d1.prepare(`INSERT INTO warehouse_transfers(id,transfer_no,status,source_warehouse_id,target_warehouse_id,item_id,item_name,unit,quantity,lot_number,supplier,notes,requested_by_user_id,requested_by_name,dispatched_by_user_id,dispatched_by_name,requested_at,dispatched_at,qc_status) VALUES(?,?,'dispatched',?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,'not_required')`).bind(transferId,transferNo,row.source_warehouse_id,row.target_warehouse_id,source.id,row.item_name,row.unit,quantity,row.lot_number,row.supplier_name,`رسید خرید ${row.receipt_id}`,user.id,user.displayName,user.id,user.displayName,date,date),
 d1.prepare('INSERT INTO purchase_cleanroom_handoffs(transfer_id,receipt_line_id,dispatch_movement_id) VALUES(?,?,?)').bind(transferId,row.id,movementId),d1.prepare("SELECT CASE WHEN EXISTS(SELECT 1 FROM inventory_items i JOIN purchase_cleanroom_handoffs h ON h.transfer_id=? JOIN warehouse_transfers t ON t.id=h.transfer_id JOIN inventory_movements m ON m.id=h.dispatch_movement_id WHERE i.id=? AND i.current_qty=? AND t.item_id=i.id AND t.quantity=? AND m.item_id=i.id AND m.quantity=t.quantity AND m.movement_type='out' AND m.reference_no=t.transfer_no AND m.warehouse_id=i.warehouse_id AND m.created_by_user_id='usr-ghavamzadeh') THEN 1 ELSE json('STOCK_TRANSACTION_CONFLICT') END").bind(transferId,source.id,next,quantity)];
 await operation.commit(statements,{id:transferId});return transferId;
}
/** @param {D1Database} d1 */
export async function purchaseCleanroomReceive(d1,user,row,handoff,payload,operation){
 const quantity=positive(payload.quantity),date=String(payload.movementDate||'').trim(),reason=String(payload.reason||'').trim();if(!date)fail('تاریخ شمارش الزامی است.',400);
 if(handoff.status!=='dispatched'||compareExactQuantity(quantity,handoff.remainingQuantityText)>0)fail('مقدار شمارش از ماندهٔ تحویل بیشتر است.',400);
 const complete=compareExactQuantity(quantity,handoff.remainingQuantityText)===0;if(!complete&&!reason)fail('برای شمارش کمتر از مانده، علت اختلاف را ثبت کنید.',400);
 const catalog=(await d1.prepare('SELECT catalog_item_id FROM inventory_items WHERE id=?').bind(row.inventory_item_id).first())?.catalog_item_id||'';
 const identityWhere=catalog?'warehouse_id=? AND catalog_item_id=? AND lot_number=? AND supplier=?':"warehouse_id=? AND COALESCE(catalog_item_id,'')='' AND item_name=? AND lot_number=? AND supplier=?";
 const identityArgs=[row.target_warehouse_id,catalog||row.item_name,row.lot_number,row.supplier_name];
 const matches=(await d1.prepare(`SELECT * FROM inventory_items WHERE ${identityWhere} LIMIT 2`).bind(...identityArgs).all()).results;
 if(matches.some(i=>i.unit!==row.unit))fail('واحد موجودی کلین‌روم با رسید خرید یکسان نیست.');
 if(matches.length>1)fail('هویت موجودی کلین‌روم مبهم است.');
 const existing=matches[0],itemId=existing?.id||id('ITEM'),movementId=id('MOV'),countId=id('PCR'),next=exactStock(existing?.current_qty||0,quantity);
 const statements=[custodyGuard(d1,row),ledgerGuard(d1,row),d1.prepare(`SELECT CASE WHEN EXISTS(SELECT 1 FROM warehouse_transfers WHERE id=? AND status='dispatched' AND source_warehouse_id=? AND target_warehouse_id=? AND item_id=? AND item_name=? AND unit=? AND quantity=? AND lot_number=? AND supplier=? AND dispatched_by_user_id='usr-ghavamzadeh') THEN 1 ELSE json('STOCK_TRANSACTION_CONFLICT') END`).bind(handoff.transfer_id,row.source_warehouse_id,row.target_warehouse_id,row.inventory_item_id,row.item_name,row.unit,handoff.quantity,row.lot_number,row.supplier_name),
 d1.prepare(`SELECT CASE WHEN (SELECT count(*) FROM inventory_items WHERE ${identityWhere})=? THEN 1 ELSE json('STOCK_TRANSACTION_CONFLICT') END`).bind(...identityArgs,existing?1:0),d1.prepare("SELECT CASE WHEN EXISTS(SELECT 1 FROM inventory_items WHERE id=? AND COALESCE(catalog_item_id,'')=?) THEN 1 ELSE json('STOCK_TRANSACTION_CONFLICT') END").bind(row.inventory_item_id,catalog)];
 if(existing)statements.push(d1.prepare("SELECT CASE WHEN EXISTS(SELECT 1 FROM inventory_items WHERE id=? AND current_qty=? AND warehouse_id=? AND COALESCE(catalog_item_id,'')=? AND item_name=? AND unit=? AND lot_number=? AND supplier=?) THEN 1 ELSE json('STOCK_TRANSACTION_CONFLICT') END").bind(itemId,existing.current_qty,row.target_warehouse_id,catalog,existing.item_name,row.unit,row.lot_number,row.supplier_name));
 else statements.push(d1.prepare("INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,item_category,unit,supplier,lot_number,current_qty,last_movement_at) VALUES(?,?,?,?,'purchase-cleanroom',?,?,?,0,?)").bind(itemId,row.target_warehouse_id,catalog,row.item_name,row.unit,row.supplier_name,row.lot_number,date));
 statements.push(stockResultGuard(d1,itemId,row.target_warehouse_id,quantity),d1.prepare('UPDATE inventory_items SET current_qty=?,last_movement_at=? WHERE id=?').bind(next,date,itemId),movement(d1,row,user,movementId,itemId,row.target_warehouse_id,quantity,date,'in',handoff.transfer_no,reason||'دریافت شمارش‌شده خرید کلین‌روم'),
 d1.prepare('INSERT INTO purchase_cleanroom_counts(id,transfer_id,quantity,quantity_text,inventory_item_id,movement_id,completes_handoff,reason,counted_by_user_id,counted_by_name,movement_date) VALUES(?,?,?,?,?,?,?,?,?,?,?)').bind(countId,handoff.transfer_id,quantity,String(quantity),itemId,movementId,complete?1:0,reason,user.id,user.displayName,date));
 if(complete)statements.push(d1.prepare("UPDATE warehouse_transfers SET status='received',received_by_user_id=?,received_by_name=?,received_at=? WHERE id=?").bind(user.id,user.displayName,date,handoff.transfer_id));
 await operation.commit(statements,{id:countId});return countId;
}
