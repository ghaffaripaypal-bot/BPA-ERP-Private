import {lateReturnedKgSql} from './injection-material-settlement.mjs';
import {shiftMass,stockQuantity} from './injection-material-delivery.mjs';
import {exactQuantitySum,compareExactQuantity} from './purchase-receipts.mjs';
import {todayInTehran} from './factory-integrity.mjs';

const conflict=()=>{throw Error('INJECTION_VOID_CONFLICT');};
const fence=(db,condition,...args)=>db.prepare("SELECT CASE WHEN "+condition+" THEN 1 ELSE json('INJECTION_VOID_CONFLICT') END").bind(...args);
const unused=`NOT EXISTS(SELECT 1 FROM injection_material_allocations WHERE request_id=r.id)
 AND NOT EXISTS(SELECT 1 FROM workflow_records WHERE injection_material_request_id=r.id)
 AND NOT EXISTS(SELECT 1 FROM injection_material_program_links WHERE request_id=r.id)`;

export async function voidInjectionDelivery(db,row,user,reason){
 if(!reason||reason.length>1000)throw Error('INJECTION_INPUT:علت ابطال تحویل را در حداکثر ۱۰۰۰ نویسه وارد کنید.');
 const auditId='injection-delivery-void:'+row.id;
 if(row.status==='cancelled'){
  const saved=await db.prepare("SELECT created_by_user_id,summary FROM audit_events WHERE id=? AND entity_id=? AND action='void-delivery'").bind(auditId,row.id).first();
  if(saved?.created_by_user_id===user.id&&saved.summary===reason)return true;
  conflict();
 }
 if(row.status!=='delivered'||Number(row.consumedKg)!==0||!(row.deliveredKg>0)||row.deliveredKg!==row.deliveryOriginalKg||row.deliveredColorGrams==null)conflict();
 const lines=[{item:row.materialItemId,grams:shiftMass(row.deliveredKg,3),label:'تحویل مواد برای برنامه تزریق'}];
 if(row.deliveredColorGrams>0)lines.push({item:row.deliveredColorItemId,grams:row.deliveredColorGrams,label:'تحویل رنگ برای برنامه تزریق'});
 const hasSoftener=await db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='injection_softener_deliveries'").first();
 const softener=hasSoftener?await db.prepare('SELECT grams,stock_item_id FROM injection_softener_deliveries WHERE request_id=?').bind(row.id).first():null;
 if(softener?.grams>0)lines.push({item:softener.stock_item_id,grams:softener.grams,label:'تحویل نرم‌کننده برای برنامه تزریق'});
 const linked=(await db.prepare(`SELECT m.*,i.current_qty,i.item_name AS stock_name,i.unit AS stock_unit,i.lot_number AS stock_lot,i.warehouse_id AS stock_warehouse,w.code,w.is_active
 FROM inventory_movements m LEFT JOIN inventory_items i ON i.id=m.item_id LEFT JOIN warehouses w ON w.id=i.warehouse_id WHERE m.reference_no=?`).bind(row.requestNo).all()).results;
 if(linked.length!==lines.length||new Set(lines.map(l=>l.item)).size!==lines.length)conflict();
 const statements=[fence(db,`EXISTS(SELECT 1 FROM injection_material_requests r WHERE r.id=? AND r.request_no=? AND r.status='delivered' AND r.consumed_kg=0 AND r.delivered_kg=r.delivery_original_kg AND r.delivered_kg=?
 AND r.material_item_id=? AND r.delivered_color_item_id=? AND r.delivered_color_grams=? AND r.delivery_user_id=? AND (${lateReturnedKgSql('r')})=0 AND ${unused})`,row.id,row.requestNo,row.deliveredKg,row.materialItemId,row.deliveredColorItemId,row.deliveredColorGrams,row.deliveryUserId),
 fence(db,'(SELECT COUNT(*) FROM inventory_movements WHERE reference_no=?)=?',row.requestNo,lines.length)];
 if(hasSoftener)statements.push(softener?fence(db,'EXISTS(SELECT 1 FROM injection_softener_deliveries WHERE request_id=? AND grams=? AND stock_item_id IS ?)',row.id,softener.grams,softener.stock_item_id):fence(db,'NOT EXISTS(SELECT 1 FROM injection_softener_deliveries WHERE request_id=?)',row.id));
 const before=[],after=[],date=todayInTehran();
 for(const line of lines){
  const m=linked.find(m=>m.item_id===line.item);
  if(!m||m.movement_type!=='out'||m.notes!==line.label||m.created_by_user_id!==row.deliveryUserId||m.code!=='WH-RAW'||m.is_active!==1||m.item_name!==m.stock_name||m.unit!==m.stock_unit||m.lot_number!==m.stock_lot||m.warehouse_id!==m.stock_warehouse||m.quantity!==stockQuantity(line.grams,m.unit)||!Number.isFinite(m.current_qty)||m.current_qty<0)conflict();
  const exact=exactQuantitySum([m.current_qty,m.quantity]),next=Number(exact);
  if(!Number.isFinite(next)||next<=m.current_qty||compareExactQuantity(next,exact)!==0)conflict();
  const reversalId='MOV-VOID-'+m.id;
  statements.push(fence(db,`EXISTS(SELECT 1 FROM inventory_movements m JOIN inventory_items i ON i.id=m.item_id JOIN warehouses w ON w.id=i.warehouse_id
   WHERE m.id=? AND m.movement_type='out' AND m.reference_no=? AND m.item_id=? AND m.warehouse_id=? AND m.notes=? AND m.quantity=? AND m.unit=? AND m.lot_number=? AND m.item_name=? AND m.created_by_user_id=?
   AND w.code='WH-RAW' AND w.is_active=1 AND i.warehouse_id=m.warehouse_id AND i.unit=m.unit AND i.item_name=m.item_name AND i.lot_number=m.lot_number AND i.current_qty=?)`,
   m.id,row.requestNo,m.item_id,m.warehouse_id,m.notes,m.quantity,m.unit,m.lot_number,m.item_name,row.deliveryUserId,m.current_qty),
   db.prepare('UPDATE inventory_items SET current_qty=?,last_movement_at=? WHERE id=?').bind(next,date,m.item_id),
   db.prepare(`INSERT INTO inventory_movements(id,movement_type,warehouse_id,item_id,item_name,unit,quantity,lot_number,movement_date,requester_name,deliverer_name,keeper_name,reference_no,notes,created_by_user_id,created_by_name)
   VALUES(?,'return',?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).bind(reversalId,m.warehouse_id,m.item_id,m.item_name,m.unit,m.quantity,m.lot_number,date,row.requestedByName,user.displayName,user.displayName,row.requestNo,'ابطال گردش '+m.id+' · '+reason,user.id,user.displayName));
  before.push({movementId:m.id,itemId:m.item_id,lot:m.lot_number,unit:m.unit,quantity:m.quantity,balance:m.current_qty});after.push({movementId:reversalId,itemId:m.item_id,balance:next});
 }
 statements.push(db.prepare("UPDATE injection_material_requests SET status='cancelled',delivered_kg=0 WHERE id=?").bind(row.id),
 db.prepare(`INSERT INTO audit_events(id,area,action,entity_type,entity_id,summary,before_data,after_data,created_by_user_id,created_by_name)
 VALUES(?,'warehouse','void-delivery','injection_material_request',?,?,?,?,?,?)`).bind(auditId,row.id,reason,JSON.stringify({status:row.status,deliveredKg:row.deliveredKg,lines:before}),JSON.stringify({status:'cancelled',deliveredKg:0,lines:after}),user.id,user.displayName));
 await db.batch(statements);
 return false;
}
