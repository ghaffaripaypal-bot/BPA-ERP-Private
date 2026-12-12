import {todayInTehran} from './factory-integrity.mjs';
import {OperationError} from './operation-state.mjs';
import {stockResultGuard} from './stock-transaction-guard.mjs';
import {exactTransferBalance} from './warehouse-transfer-exact.mjs';

// Only hydrate events for transfers already selected by the caller's warehouse scope.
export async function withReturnHistory(db,rows){
 const ids=rows.filter(t=>t.status==='returning'||t.status==='returned').map(t=>t.id);
 if(!ids.length)return rows;
 const events=await db.prepare(`SELECT a.entity_id AS id,a.created_by_name AS rejectedByName,
  a.created_at AS rejectedAt,CASE WHEN json_valid(a.after_data) THEN json_extract(a.after_data,'$.reason') END AS returnReason,
  b.created_by_name AS returnedByName,b.created_at AS returnedAt
  FROM audit_events a LEFT JOIN audit_events b ON b.id='AUD-RETURN-'||a.entity_id
  WHERE a.id='AUD-REJECT-'||a.entity_id AND a.entity_type='warehouse_transfer'
    AND a.entity_id IN (SELECT value FROM json_each(?))`).bind(JSON.stringify(ids)).all();
 const byId=new Map(events.results.map(e=>[e.id,e]));
 return rows.map(t=>({...t,...byId.get(t.id)}));
}

// The original dispatch, not a name lookup or a client-supplied quantity, is the return voucher.
const proof=`FROM warehouse_transfers t
 JOIN inventory_items i ON i.id=t.item_id AND i.warehouse_id=t.source_warehouse_id
 JOIN inventory_movements m ON m.reference_no=t.transfer_no AND m.movement_type='out'
 WHERE t.id=? AND t.status=? AND t.source_warehouse_id<>t.target_warehouse_id
 AND t.dispatched_at<>'' AND t.received_at='' AND t.quantity>0
 AND i.item_name=t.item_name AND i.unit=t.unit AND i.lot_number=t.lot_number
 AND m.warehouse_id=t.source_warehouse_id AND m.item_id=t.item_id AND m.item_name=t.item_name
 AND m.quantity=t.quantity AND m.lot_number=t.lot_number AND m.unit=t.unit
 AND (SELECT count(*) FROM inventory_movements peer WHERE peer.reference_no=t.transfer_no)=1`;

export async function transferReturnStatements(db,user,action,id,t,payload){
 const rejecting=action==='reject-delivery';
 const before=rejecting?'dispatched':'returning',after=rejecting?'returning':'returned';
 if(t.status!==before)throw new OperationError('وضعیت حواله تغییر کرده است. فهرست را تازه کنید.',409);
 if(Object.keys(payload).some(k=>!['action','id','reason','movementDate'].includes(k)))
  throw new OperationError('برگشت فقط برای کل حواله مجاز است.',400);
 let reason=typeof payload.reason==='string'?payload.reason.trim():'';
 if(rejecting&&(!reason||reason.length>500))throw new OperationError('علت رد حواله را در ۱ تا ۵۰۰ نویسه بنویسید.',400);
 const stock=await db.prepare(`SELECT m.id AS dispatchId,i.current_qty AS qty,coalesce(i.catalog_item_id,'') AS catalogId ${proof}`).bind(id,before).first();
 if(!stock||!Number.isFinite(t.quantity))throw new OperationError('سند خروج یکتا با ردیف، مقدار، واحد و سری حواله تطبیق ندارد. سابقه را بررسی کنید.',409);
 const identity={transferNo:t.transferNo,source:t.sourceWarehouseId,target:t.targetWarehouseId,itemId:t.itemId,
  quantity:t.quantity,unit:t.unit,lot:t.lotNumber,dispatchId:stock.dispatchId,catalogId:stock.catalogId};
 const warehouseId=rejecting?identity.target:identity.source;
 const guard=db.prepare(`SELECT CASE WHEN EXISTS(SELECT 1 ${proof}
  AND t.transfer_no=? AND t.source_warehouse_id=? AND t.target_warehouse_id=? AND t.item_id=?
  AND t.item_name=? AND t.quantity=? AND t.unit=? AND t.lot_number=? AND m.id=? AND coalesce(i.catalog_item_id,'')=?
  AND EXISTS(SELECT 1 FROM warehouses w JOIN factory_users u ON u.id=w.keeper_user_id
    WHERE w.id=? AND w.is_active=1 AND u.is_active=1 AND u.id=?))
  THEN 1 ELSE json('TRANSFER_RETURN_CONFLICT') END`).bind(id,before,t.transferNo,identity.source,identity.target,
   t.itemId,t.itemName,t.quantity,t.unit,t.lotNumber,stock.dispatchId,stock.catalogId,warehouseId,user.id);
 const statements=[guard];
 const movementId='MOV-RETURN-'+id;
 if(!rejecting){
  const event=await db.prepare("SELECT after_data FROM audit_events WHERE id=? AND json_valid(after_data) AND entity_id=? AND entity_type='warehouse_transfer' AND action='reject-delivery'").bind('AUD-REJECT-'+id,id).first();
  const rejection=event&&JSON.parse(event.after_data);
  if(!rejection?.reason||Object.entries(identity).some(([k,v])=>rejection[k]!==v))
   throw new OperationError('سابقهٔ رد با حواله یا شناسنامهٔ ردیف مبدأ تطبیق ندارد.',409);
  reason=rejection.reason;
  const balance=exactTransferBalance(db,t.itemId,identity.source,stock.qty,t.quantity);
  const date=todayInTehran();
  statements.push(
   db.prepare("SELECT CASE WHEN EXISTS(SELECT 1 FROM audit_events WHERE id=? AND after_data=?) THEN 1 ELSE json('TRANSFER_RETURN_CONFLICT') END").bind('AUD-REJECT-'+id,event.after_data),
   balance.guard,stockResultGuard(db,t.itemId,identity.source,t.quantity),
   db.prepare('UPDATE inventory_items SET current_qty=?,last_movement_at=? WHERE id=?').bind(balance.nextQuantity,date,t.itemId),
   db.prepare(`INSERT INTO inventory_movements(id,movement_type,warehouse_id,item_id,item_name,unit,quantity,supplier,lot_number,
    movement_date,deliverer_name,keeper_user_id,keeper_name,reference_no,notes,created_by_user_id,created_by_name)
    VALUES(?,'return',?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).bind(movementId,identity.source,t.itemId,t.itemName,t.unit,t.quantity,t.supplier,
     t.lotNumber,date,'',user.id,user.displayName,t.transferNo,'وصول برگشت حواله · '+reason,user.id,user.displayName)
  );
 }
 statements.push(
  db.prepare('UPDATE warehouse_transfers SET status=? WHERE id=? AND status=?').bind(after,id,before),
  db.prepare(`INSERT INTO audit_events(id,area,action,entity_type,entity_id,summary,before_data,after_data,created_by_user_id,created_by_name)
   VALUES(?,'inventory',?,'warehouse_transfer',?,?,?,?,?,?)`).bind((rejecting?'AUD-REJECT-':'AUD-RETURN-')+id,action,id,
    (rejecting?'رد مقصد ':'وصول برگشت مبدأ ')+t.transferNo,JSON.stringify({status:before}),
    JSON.stringify({...identity,status:after,reason,...(rejecting?{}:{movementId})}),user.id,user.displayName)
 );
 return statements;
}
