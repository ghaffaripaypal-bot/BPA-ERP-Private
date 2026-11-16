import {exactQuantitySum,exactQuantityDifference,compareExactQuantity} from './purchase-receipts.mjs';
const conflict=message=>{throw Error('STOCK_TRANSACTION_CONFLICT: '+message)};
const safe=value=>typeof value==='number'&&Number.isFinite(value)&&Math.abs(value)<=Number.MAX_SAFE_INTEGER;
/** The generic path consumes free stock only. Exact arithmetic is done before the transaction;
 * the transaction compares both immutable numeric snapshots before creating or debiting anything.
 * @param {D1Database} db
 * @param {string} itemId
 * @param {string} warehouseId
 * @param {number} quantity
 * @param {string} [stockConflictSql] Static internal SQL for a tagged balance conflict.
 */
export async function exactTransferAvailability(db,itemId,warehouseId,quantity,stockConflictSql="json('STOCK_TRANSACTION_CONFLICT')"){
 const stock=await db.prepare('SELECT current_qty FROM inventory_items WHERE id=? AND warehouse_id=?').bind(itemId,warehouseId).first();
 if(!stock||!safe(stock.current_qty)||!safe(quantity)||quantity<=0)conflict('invalid transfer stock');
 const installed=await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='stock_reservations'").first();
 const rows=installed?(await db.prepare("SELECT id,source_id,source_line_id,warehouse_id,catalog_item_id,quantity,fulfilled_qty,status FROM stock_reservations WHERE source_type='purchase_cleanroom' AND source_line_id=?").bind(itemId).all()).results:[];
 if(rows.length>1)conflict('purchase cleanroom custody hold');const hold=rows[0];
 if(hold&&(!safe(hold.quantity)||hold.quantity<0||hold.fulfilled_qty!==0||hold.source_id!==itemId||hold.warehouse_id!==warehouseId||hold.status!==(hold.quantity>0?'active':'fulfilled')))conflict('purchase cleanroom custody hold');
 const held=hold?.quantity||0,freeText=exactQuantityDifference(stock.current_qty,held);
 if(compareExactQuantity(quantity,freeText)>0)conflict('purchase cleanroom custody reserved');
 const stockGuard=db.prepare(`SELECT CASE WHEN EXISTS(SELECT 1 FROM inventory_items WHERE id=? AND warehouse_id=? AND current_qty=?) THEN 1 ELSE ${stockConflictSql} END`).bind(itemId,warehouseId,stock.current_qty);
 const fields=['id','source_id','source_line_id','warehouse_id','catalog_item_id','quantity','fulfilled_qty','status'];
 const holdGuard=installed?db.prepare(`SELECT CASE WHEN (SELECT count(*) FROM stock_reservations WHERE source_type='purchase_cleanroom' AND source_line_id=?)=json_array_length(?) AND NOT EXISTS(SELECT ${fields.join(',')} FROM stock_reservations WHERE source_type='purchase_cleanroom' AND source_line_id=? EXCEPT SELECT ${fields.map(f=>`json_extract(value,'$.${f}')`).join(',')} FROM json_each(?)) THEN 1 ELSE json('STOCK_TRANSACTION_CONFLICT') END`).bind(itemId,JSON.stringify(rows),itemId,JSON.stringify(rows)):
 db.prepare("SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM sqlite_master WHERE type='table' AND name='stock_reservations') THEN 1 ELSE json('STOCK_TRANSACTION_CONFLICT') END");
 return {currentQuantity:stock.current_qty,freeQuantityText:freeText,guards:[stockGuard,holdGuard]};
}
/** @param {D1Database} db
 * @param {string} itemId
 * @param {string} warehouseId
 * @param {number} currentQuantity
 * @param {number} delta
 * @param {boolean} [allowLegacyRoundoff] Generic movements only: preserve the
 * stock engine's existing 1e-7 allowance for legacy REAL arithmetic tails.
 * @param {string} [conflictSql] Static internal SQL for a tagged stock conflict.
 */
export function exactTransferBalance(db,itemId,warehouseId,currentQuantity,delta,allowLegacyRoundoff=false,conflictSql="json('STOCK_TRANSACTION_CONFLICT')"){
 if(!safe(currentQuantity)||!safe(delta))conflict('invalid exact transfer balance');
 const nextText=exactQuantitySum([currentQuantity,delta]),nextQuantity=Number(nextText);
 if(!safe(nextQuantity))conflict('unrepresentable exact transfer balance');
 const error=exactQuantityDifference(nextQuantity,nextText);
 // Compare decimal spellings, not (next-current)-delta: floating subtraction
 // itself loses precision on otherwise valid large canonical balances.
 if(compareExactQuantity(error,0)!==0&&(!allowLegacyRoundoff||compareExactQuantity(error,'0.0000001')>0||compareExactQuantity(error,'-0.0000001')<0))conflict('unrepresentable exact transfer balance');
 if((delta>0&&nextQuantity<=currentQuantity)||(delta<0&&nextQuantity>=currentQuantity))conflict('unrepresentable exact transfer balance');
 return {nextQuantity,guard:db.prepare(`SELECT CASE WHEN EXISTS(SELECT 1 FROM inventory_items WHERE id=? AND warehouse_id=? AND current_qty=?) THEN 1 ELSE ${conflictSql} END`).bind(itemId,warehouseId,currentQuantity)};
}
