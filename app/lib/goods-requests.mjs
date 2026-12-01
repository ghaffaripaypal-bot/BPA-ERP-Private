import {existingPackingMovementAllowed,historicalWarehouseActionAllowed} from './warehouse-settings.mjs';
import {prepareOutboundLotGuard} from './outbound-lot-metadata.mjs';
import {isPurchaseCountUnit} from './purchase-shortage-presentation.mjs';
import {goodsKeeperId,isGoodsKeeper} from './jk4-access-names.mjs';
import {purchaseCreateQuantity,purchaseCreateQuantityIssues} from './purchase-form.mjs';
import {OperationError} from './operation-state.mjs';

const fail=(message,status=400)=>{throw new OperationError(message,status);};
const text=(value,max)=>typeof value==='string'&&value.trim().length<=max?value.trim():'';
const fields=`g.id,g.requester_id AS requesterId,g.requester_name AS requesterName,
 g.catalog_item_id AS catalogItemId,g.item_name AS itemName,g.unit,g.quantity,g.delivered,
 g.notes,g.revision,g.created_at AS createdAt,p.id AS purchaseId,p.request_no AS purchaseNo,
 p.status AS purchaseStatus`;
const join=`FROM goods_requests g LEFT JOIN purchase_requests p ON p.id=(
 SELECT l.purchase_id FROM goods_request_purchases l WHERE l.goods_request_id=g.id ORDER BY l.revision DESC LIMIT 1)`;

function quantity(value,unit){
 const qty=purchaseCreateQuantity(value);
 if(!Number.isFinite(qty)||!Number.isSafeInteger(Math.round(qty*1000))||Number(qty.toFixed(3))!==qty)
  fail('مقدار مثبت با حداکثر سه رقم اعشار وارد کنید.');
 const issue=purchaseCreateQuantityIssues([{unit,quantity:qty}])[0];
 if(issue)fail(issue.message);
 return qty;
}

function notify(db,userId,key,title,detail){
 return db.prepare(`INSERT OR IGNORE INTO user_notifications(id,dedupe_key,user_id,title,detail,target_view)
  VALUES(?,?,?,?,?,'goods-requests')`).bind('NTF-'+crypto.randomUUID(),key,userId,title,detail);
}
function keeper(user){
 if(!isGoodsKeeper(user))fail('این کار فقط برای مسئول انبار فعال است.',403);
}
function revisionGuard(db,row){
 return db.prepare(`SELECT CASE WHEN EXISTS(SELECT 1 FROM goods_requests WHERE id=? AND revision=?
   AND delivered<?) THEN 1 ELSE json('STOCK_TRANSACTION_CONFLICT') END`).bind(row.id,row.revision,row.quantity);
}
export async function listGoods(db,user,offset=0){
 const keeperAccess=isGoodsKeeper(user);
 const result=await db.prepare(`SELECT ${fields} ${join} ${keeperAccess?'':'WHERE g.requester_id=?'}
  ORDER BY (g.delivered<g.quantity) DESC,g.created_at DESC,g.id DESC LIMIT 51 OFFSET ?`)
  .bind(...(keeperAccess?[]:[user.id]),offset).all();
 return {rows:result.results.slice(0,50),hasMore:result.results.length>50,keeper:keeperAccess};
}
export async function readGoods(db,user,id){
 const row=await db.prepare(`SELECT ${fields} ${join} WHERE g.id=? AND (g.requester_id=? OR ?=1)`).bind(id,user.id,Number(isGoodsKeeper(user))).first();
 if(!row)fail('درخواست کالا پیدا نشد.',404);
 return row;
}
export async function goodsHistory(db,user,id){
 const row=await readGoods(db,user,id);
 const deliveries=await db.prepare(`SELECT m.id,m.movement_date AS date,m.quantity,m.unit,m.lot_number AS lot,
  m.deliverer_name AS actor,w.name AS warehouse FROM goods_request_deliveries d
  JOIN inventory_movements m ON m.id=d.movement_id JOIN warehouses w ON w.id=m.warehouse_id
  WHERE d.goods_request_id=? ORDER BY d.revision`).bind(id).all();
 const purchases=await db.prepare(`SELECT p.request_no AS number,p.status,l.quantity,
  CASE WHEN p.status='rejected' THEN (SELECT h.comment FROM purchase_request_history h
    WHERE h.purchase_request_id=p.id AND h.action='reject' ORDER BY h.created_at DESC,h.id DESC LIMIT 1) END AS rejectionReason
  FROM goods_request_purchases l JOIN purchase_requests p ON p.id=l.purchase_id WHERE l.goods_request_id=? ORDER BY l.revision`).bind(id).all();
 return {row,deliveries:deliveries.results,purchases:purchases.results};
}
export async function createGoods(db,user,payload){
 let name=text(payload.itemName,250),unit=text(payload.unit,60);
 if(typeof payload.notes!=='string'&&payload.notes!==undefined||String(payload.notes||'').trim().length>1500)fail('توضیح باید حداکثر ۱۵۰۰ نویسه باشد.');
 const catalogId=text(payload.catalogItemId,180),statements=[];
 if(payload.catalogItemId&&!catalogId)fail('شناسهٔ کالای پایه معتبر نیست.');
 if(catalogId){
  const catalog=await db.prepare('SELECT name,base_unit AS unit FROM inventory_catalog WHERE id=? AND is_active=1').bind(catalogId).first();
  if(!catalog)fail('کالای انتخاب‌شده فعال نیست.');
  name=catalog.name;unit=catalog.unit;
  statements.push(db.prepare(`SELECT CASE WHEN EXISTS(SELECT 1 FROM inventory_catalog WHERE id=? AND is_active=1 AND name=? AND base_unit=?) THEN 1 ELSE json('STOCK_TRANSACTION_CONFLICT') END`).bind(catalogId,name,unit));
 }
 if(!name||!unit)fail('نام و واحد کالا را وارد کنید.');
 const qty=quantity(payload.quantity,unit),id='GR-'+crypto.randomUUID(),notes=text(payload.notes,1500);
 statements.push(db.prepare(`INSERT INTO goods_requests(id,requester_id,requester_name,catalog_item_id,item_name,unit,quantity,notes)
  VALUES(?,?,?,?,?,?,?,?)`).bind(id,user.id,user.displayName,catalogId,name,unit,qty,notes),
  notify(db,goodsKeeperId,'goods-request-'+id,'درخواست کالا برای بررسی انبار',user.displayName+' · '+name));
 return {id,statements};
}
async function pending(db,user,payload){
 keeper(user);
 const row=await readGoods(db,user,text(payload.goodsRequestId,100));
 if(typeof payload.goodsRevision!=='number'||row.revision!==payload.goodsRevision||row.delivered>=row.quantity)
  fail('وضعیت درخواست تغییر کرده است. فهرست را تازه کنید.',409);
 return row;
}
export async function goodsDelivery(db,user,payload,item,movementId,qty){
 const row=await pending(db,user,payload);
 if(payload.movementType!=='out'||payload.itemId!==item.id||!item.catalogItemId||row.unit!==item.unit||
   (row.catalogItemId?row.catalogItemId!==item.catalogItemId:payload.confirmCatalogId!==item.catalogItemId))
  fail('کالا، واحد و ردیف خروج باید با درخواست یکسان باشند.',409);
 const amount=quantity(payload.quantity,row.unit),remaining=Number((row.quantity-row.delivered).toFixed(3));
 if(amount!==qty||amount>remaining)fail('مقدار تحویل بیش از ماندهٔ درخواست است.',409);
 const delivered=Number((row.delivered+qty).toFixed(3));
 return {row,statements:[revisionGuard(db,row),
  db.prepare('UPDATE goods_requests SET delivered=?,revision=revision+1,catalog_item_id=? WHERE id=?')
   .bind(delivered,item.catalogItemId,row.id),
  db.prepare('INSERT INTO goods_request_deliveries(movement_id,goods_request_id,revision,delivered_by) VALUES(?,?,?,?)')
   .bind(movementId,row.id,row.revision+1,user.id),
  notify(db,row.requesterId,'goods-delivery-'+movementId,delivered===row.quantity?'درخواست کالا تحویل و بسته شد':'تحویل بخشی از درخواست کالا',row.itemName+' · '+qty+' '+row.unit)]};
}
// The same physical stock, scoped warehouses, item/pool holds and explicit QC blocks as outbound.
async function goodsShortageGuards(db,user,row,destination){
 const warehouses=await db.prepare(`SELECT w.id,w.code,w.name,w.is_active AS isActive,w.keeper_user_id AS keeper,
  EXISTS(SELECT 1 FROM warehouse_user_access a WHERE a.warehouse_id=w.id AND a.user_id=? AND a.can_view=1 AND a.can_record=1) AS assigned
  FROM warehouses w WHERE w.is_active=1 AND w.code NOT IN ('WH-CLEAN','WH-INJECTION') ORDER BY w.id`).bind(user.id).all();
 const scoped=warehouses.results.filter(w=>w.keeper===user.id||w.assigned||existingPackingMovementAllowed(user,w,'out')||
    w.code==='WH-ASSEMBLY'&&historicalWarehouseActionAllowed(user,w,'record'));
 if(!scoped.some(w=>w.id===destination))fail('این انبار در محدودهٔ ثبت تحویل شما نیست.',403);
 const sql=`SELECT json_group_array(json_object('id',id,'warehouse',warehouse,'qty',qty)) AS snapshot FROM (
 SELECT i.id,w.name AS warehouse, MIN(
 i.current_qty-COALESCE((SELECT SUM(MAX(0,r.quantity-r.fulfilled_qty)) FROM production_stock_allocations a
     JOIN stock_reservations r ON r.id=a.reservation_id WHERE a.item_id=i.id AND r.status='active'),0),
 i.current_qty-COALESCE((SELECT MAX(r.quantity) FROM stock_reservations r WHERE r.source_type='purchase_cleanroom' AND r.source_line_id=i.id AND r.status='active'),0),
 (SELECT SUM(j.current_qty) FROM inventory_items j WHERE j.warehouse_id=i.warehouse_id AND j.item_name=i.item_name)-
 COALESCE((SELECT SUM(MAX(r.quantity-r.fulfilled_qty,0)) FROM stock_reservations r
    WHERE r.warehouse_id=i.warehouse_id AND r.item_name=i.item_name AND r.status='active'),0)) AS qty
 FROM inventory_items i JOIN warehouses w ON w.id=i.warehouse_id AND w.is_active=1
 WHERE i.warehouse_id IN (SELECT value FROM json_each(?)) AND i.unit=? AND i.current_qty>0 AND i.catalog_item_id<>''
 AND (CASE WHEN ?<>'' THEN i.catalog_item_id=? ELSE i.item_name=? END)
 AND NOT EXISTS(SELECT 1 FROM injection_output_receipts io WHERE io.inventory_item_id=i.id)
 ORDER BY i.id)`;
 const args=[JSON.stringify(scoped.map(w=>w.id)),row.unit,row.catalogItemId,row.catalogItemId,row.itemName];
 const {snapshot}=await db.prepare(sql).bind(...args).first();
 const guards=[db.prepare(`SELECT CASE WHEN (${sql})=? THEN 1 ELSE json('STOCK_TRANSACTION_CONFLICT') END`).bind(...args,snapshot)];
 const smallest=isPurchaseCountUnit(row.unit)?1:0.001;
 for(const entry of JSON.parse(snapshot)){
  if(entry.qty<smallest)continue;
  const {metadata,guard}=await prepareOutboundLotGuard(db,entry.id,{includeBlocked:true});
  if(!metadata.blocked)fail('موجودی قابل تحویل در «'+entry.warehouse+'» وجود دارد؛ ابتدا تحویل واقعی را ثبت کنید و سپس مانده را به خرید بفرستید.',409);
  guards.push(guard);
 }
 return guards;
}
// A linked line represents a confirmed shortage. Decision and actual receipt keep their normal workflows.
export async function validateGoodsPurchaseEdit(db,id,items,previousItems){
 const installed=await db.prepare("SELECT 1 FROM sqlite_schema WHERE name='goods_request_purchases'").first();
 if(!installed)return;
 const linked=await db.prepare('SELECT quantity FROM goods_request_purchases WHERE purchase_id=?').bind(id).first();
 if(!linked)return;
 const line=items[0],prior=previousItems[0];
 if(items.length!==1||!prior||line.quantity!==linked.quantity||line.unit!==prior.unit||line.warehouseId!==prior.warehouseId||
   (line.catalogItemId||'')!==(prior.catalogItemId||'')||(!prior.catalogItemId&&line.itemName!==prior.itemName))
  fail('هویت، واحد و تعداد این قلم از ماندهٔ درخواست کالا تعیین شده است.',409);
}
export async function goodsPurchase(db,user,payload,items,purchaseId){
 const row=await pending(db,user,payload),remaining=Number((row.quantity-row.delivered).toFixed(3)),line=items[0];
 if(row.purchaseId&&!['rejected','cancelled','received'].includes(row.purchaseStatus))fail('برای این درخواست خرید باز وجود دارد.',409);
 if(row.purchaseStatus==='received'){
  const last=await db.prepare(`SELECT l.quantity AS requested,COALESCE((SELECT SUM(r.quantity) FROM purchase_receipt_lines r WHERE r.request_id=l.purchase_id),0) AS received
   FROM goods_request_purchases l WHERE l.purchase_id=?`).bind(row.purchaseId).first();
  if(!last||remaining>Number((last.requested-last.received).toFixed(3)))fail('کالای خرید قبلی را به درخواست‌کننده تحویل دهید.',409);
 }
 if(items.length!==1||!line||line.unit!==row.unit||line.quantity!==remaining||
   (line.catalogItemId||'')!==row.catalogItemId||(!row.catalogItemId&&line.itemName!==row.itemName)||payload.confirmShortage!==true)
  fail('قلم خرید باید مطابق ماندهٔ تأمین‌نشدهٔ درخواست کالا باشد.',409);
 return [revisionGuard(db,row),...await goodsShortageGuards(db,user,row,line.warehouseId),
  db.prepare('UPDATE goods_requests SET revision=revision+1 WHERE id=?').bind(row.id),
  db.prepare('INSERT INTO goods_request_purchases(purchase_id,goods_request_id,revision,quantity,created_by) VALUES(?,?,?,?,?)')
   .bind(purchaseId,row.id,row.revision+1,remaining,user.id),
  notify(db,row.requesterId,'goods-purchase-'+purchaseId,'ماندهٔ درخواست کالا به خرید ارجاع شد',row.itemName+' · '+remaining+' '+row.unit)];
}
