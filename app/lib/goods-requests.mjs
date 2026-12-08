import {existingPackingMovementAllowed,historicalWarehouseActionAllowed} from './warehouse-settings.mjs';
import {prepareOutboundLotGuard} from './outbound-lot-metadata.mjs';
import {isPurchaseCountUnit} from './purchase-shortage-presentation.mjs';
import {factoryManagerAccountId} from './factory-hr-approval.mjs';
import {factoryManagerRole,goodsKeeperId,isGoodsKeeper} from './jk4-access-names.mjs';
import {purchaseCreateQuantity,purchaseCreateQuantityIssues} from './purchase-form.mjs';
import {inventoryUnitOptions,isInventoryUnit} from './inventory-units.mjs';
import {OperationError} from './operation-state.mjs';

const fail=(message,status=400)=>{throw new OperationError(message,status);};
const text=(value,max)=>typeof value==='string'&&value.trim().length<=max?value.trim():'';
const fields=`g.id,g.requester_id AS requesterId,g.requester_name AS requesterName,
 g.catalog_item_id AS catalogItemId,g.item_name AS itemName,g.unit,g.quantity,g.delivered,
 g.notes,g.revision,g.created_at AS createdAt,p.id AS purchaseId,p.request_no AS purchaseNo,
 p.status AS purchaseStatus,
 CASE WHEN p.status='received' THEN link.quantity-COALESCE((SELECT SUM(r.quantity)
  FROM purchase_receipt_lines r WHERE r.request_id=p.id),0) END AS unreceivedPurchaseQty,
 COALESCE(a.status,'legacy') AS approvalStatus,
 a.decided_name AS decidedName,a.decided_at AS decidedAt,a.reason AS decisionReason`;
const join=`FROM goods_requests g LEFT JOIN goods_request_approvals a ON a.goods_request_id=g.id LEFT JOIN goods_request_purchases link ON link.purchase_id=(
 SELECT l.purchase_id FROM goods_request_purchases l WHERE l.goods_request_id=g.id ORDER BY l.revision DESC LIMIT 1) LEFT JOIN purchase_requests p ON p.id=link.purchase_id`;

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
export function isGoodsReviewer(user){
 return user?.id===factoryManagerAccountId && user.roleTitle===factoryManagerRole;
}
export function requireGoodsReviewer(user){
 if(!isGoodsReviewer(user))fail('بررسی این درخواست فقط برای مدیر کارخانه فعال است.',403);
}
function managerGuard(db){
 return db.prepare(`SELECT CASE WHEN EXISTS(SELECT 1 FROM factory_users WHERE id=? AND role_title=? AND is_active=1)
  THEN 1 ELSE json('STOCK_TRANSACTION_CONFLICT') END`).bind(factoryManagerAccountId,factoryManagerRole);
}
const visible=`(g.requester_id=? OR (?=1 AND (a.status IS NULL OR a.status='approved')) OR (?=1 AND a.reviewer_id=?))`;
function visibility(user){return [user.id,Number(isGoodsKeeper(user)),Number(isGoodsReviewer(user)),user.id];}
function revisionGuard(db,row){
 return db.prepare(`SELECT CASE WHEN EXISTS(SELECT 1 FROM goods_requests WHERE id=? AND revision=?
   AND delivered<? AND NOT EXISTS(SELECT 1 FROM goods_request_approvals WHERE goods_request_id=? AND status<>'approved'))
   THEN 1 ELSE json('STOCK_TRANSACTION_CONFLICT') END`).bind(row.id,row.revision,row.quantity,row.id);
}
/**
 * @typedef {{
 *  id:string, requesterId:string, requesterName:string, catalogItemId:string, itemName:string, unit:string,
 *  quantity:number, delivered:number, notes:string, revision:number, createdAt:string,
 *  purchaseId:string|null, purchaseNo:string|null, purchaseStatus:string|null, unreceivedPurchaseQty:number|null,
 *  approvalStatus:'legacy'|'pending'|'approved'|'rejected', decidedName:string|null, decidedAt:string|null,
 *  decisionReason:string|null
 * }} GoodsRequestQueryRow
 */

/** @param {GoodsRequestQueryRow} result */
function withPurchaseAction({unreceivedPurchaseQty,...row}){
 const remaining=Number((row.quantity-row.delivered).toFixed(3));
 /** @type {'buy'|'deliver'|'open'|'complete'} */
 let purchaseAction='buy';
 if(remaining<=0)purchaseAction='complete';
 else if(row.purchaseStatus==='received'){
  if(unreceivedPurchaseQty==null||remaining>Number(unreceivedPurchaseQty.toFixed(3)))purchaseAction='deliver';
 }else if(row.purchaseId&&!['cancelled','rejected'].includes(row.purchaseStatus))purchaseAction='open';
 return {...row,purchaseAction};
}
const inboxOrder=`ORDER BY (CASE WHEN ?=1 AND a.status='pending' THEN 0 ELSE 1 END),
  (g.delivered<g.quantity) DESC,g.created_at DESC,g.id DESC`;
/** واحدهای مجاز درخواست کالای تازه: همان مرجع تعاریف پایه با دستهٔ unit و در نبود آن فهرست مشترک. */
export async function goodsRequestUnitOptions(db){
 try{
  const rows=await db.prepare("SELECT name FROM master_definitions WHERE category='unit' AND is_active=1 ORDER BY sort_order,name").all();
  return inventoryUnitOptions(rows.results.map(row=>row.name));
 }catch{return inventoryUnitOptions([]);}
}
export async function listGoods(db,user,offset=0){
 const reviewer=isGoodsReviewer(user);
 const result=await db.prepare(`SELECT ${fields} ${join} WHERE ${visible} ${inboxOrder} LIMIT 51 OFFSET ?`)
  .bind(...visibility(user),Number(reviewer),offset).all();
 return {rows:result.results.slice(0,50).map(withPurchaseAction),hasMore:result.results.length>50,keeper:isGoodsKeeper(user),reviewer,
  units:await goodsRequestUnitOptions(db)};
}
// Same inbox rules as the workspace. Notes, decisions' free text and linked purchase documents stay outside the assistant projection.
export async function goodsSummaryRows(db,user,mine,limit){
 const mineClause=mine?' AND g.requester_id=?':'';
 const result=await db.prepare(`SELECT g.id,g.item_name AS itemName,g.unit,g.quantity,g.delivered,
  g.created_at AS createdAt,COALESCE(a.status,'legacy') AS approvalStatus,p.status AS purchaseStatus
  ${join} WHERE ${visible}${mineClause} ${inboxOrder} LIMIT ?`)
  .bind(...visibility(user),...(mine?[user.id]:[]),Number(isGoodsReviewer(user)),limit).all();
 return result.results;
}
export async function goodsSummaryRefsVisible(db,user,mine,ids){
 if(!ids.length)return true;
 const count=await db.prepare(`SELECT COUNT(*) AS n FROM goods_requests g LEFT JOIN goods_request_approvals a ON a.goods_request_id=g.id
  WHERE ${visible}${mine?' AND g.requester_id=?':''} AND g.id IN (SELECT value FROM json_each(?))`)
  .bind(...visibility(user),...(mine?[user.id]:[]),JSON.stringify(ids)).first();
 return count?.n===ids.length;
}
export async function readGoods(db,user,id){
 const row=await db.prepare(`SELECT ${fields} ${join} WHERE g.id=? AND ${visible}`).bind(id,...visibility(user)).first();
 if(!row)fail('درخواست کالا پیدا نشد.',404);
 return withPurchaseAction(row);
}
// The menu is available to every signed-in employee; each notice still requires its own document scope.
export async function visibleGoodsNotificationTargets(db,user,keys){
 if(!keys.length)return new Map();
 const result=await db.prepare(`WITH keys AS (SELECT value AS key FROM json_each(?))
  SELECT k.key,g.id FROM keys k
  LEFT JOIN goods_request_deliveries d ON k.key LIKE 'goods-delivery-%' AND d.movement_id=substr(k.key,16)
  LEFT JOIN goods_request_purchases l ON k.key LIKE 'goods-purchase-%' AND l.purchase_id=substr(k.key,16)
  JOIN goods_requests g ON g.id=COALESCE(d.goods_request_id,l.goods_request_id,
   CASE WHEN k.key LIKE 'goods-review-%' THEN substr(k.key,14)
    WHEN k.key LIKE 'goods-rejected-%' THEN substr(k.key,16) WHEN k.key LIKE 'goods-request-%' THEN substr(k.key,15) END)
  LEFT JOIN goods_request_approvals a ON a.goods_request_id=g.id
  WHERE (k.key LIKE 'goods-review-%' AND ?=1 AND a.reviewer_id=? AND a.status='pending')
  OR (k.key LIKE 'goods-request-%' AND ?=1 AND (a.status IS NULL OR a.status='approved') AND g.delivered<g.quantity)
  OR (g.requester_id=? AND ((k.key LIKE 'goods-rejected-%' AND a.status='rejected') OR d.movement_id IS NOT NULL OR l.purchase_id IS NOT NULL))`)
  .bind(JSON.stringify(keys),Number(isGoodsReviewer(user)),user.id,Number(isGoodsKeeper(user)),user.id).all();
 return new Map(result.results.map(row=>[row.key,row.id]));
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
 // انتخاب کالای کاتالوگ واحد خودش را دارد؛ فقط درخواست آزاد از فهرست واحدهای مجاز پذیرفته می‌شود.
 if(!catalogId){
  const units=await goodsRequestUnitOptions(db);
  if(!isInventoryUnit(unit,units))fail(`واحد «${unit}» در فهرست واحدهای مجاز نیست؛ یکی از این واحدها را انتخاب کنید: ${units.join('، ')}.`);
 }
 const qty=quantity(payload.quantity,unit),id='GR-'+crypto.randomUUID(),notes=text(payload.notes,1500);
 const automatic=isGoodsReviewer(user),status=automatic?'approved':'pending';
 statements.push(db.prepare(`INSERT INTO goods_requests(id,requester_id,requester_name,catalog_item_id,item_name,unit,quantity,notes)
  VALUES(?,?,?,?,?,?,?,?)`).bind(id,user.id,user.displayName,catalogId,name,unit,qty,notes),
  db.prepare(`INSERT INTO goods_request_approvals(goods_request_id,reviewer_id,status,decided_by,decided_name,decided_at)
   VALUES(?,?,?,?,?,CASE WHEN ?='approved' THEN CURRENT_TIMESTAMP ELSE '' END)`)
   .bind(id,factoryManagerAccountId,status,automatic?user.id:'',automatic?user.displayName:'',status));
 if(automatic){
  statements.push(managerGuard(db),notify(db,goodsKeeperId,'goods-request-'+id,'درخواست کالا برای بررسی انبار',user.displayName+' · '+name));
 }else{
  statements.push(db.prepare('INSERT INTO goods_approval_sms(goods_request_id) VALUES(?)').bind(id),
   notify(db,factoryManagerAccountId,'goods-review-'+id,'درخواست کالا منتظر تأیید شماست',user.displayName+' · '+name));
 }
 return {id,statements};
}
export async function decideGoods(db,user,payload){
 requireGoodsReviewer(user);
 const id=text(payload.id,100),row=await readGoods(db,user,id);
 const rejected=payload.action==='reject',reason=rejected?text(payload.reason,1000):'';
 if(rejected&&!reason)fail('علت رد درخواست را بنویسید (حداکثر ۱۰۰۰ نویسه).');
 if(row.approvalStatus!=='pending'||row.requesterId===user.id||row.revision!==payload.revision)
  fail('این درخواست در وضعیت قابل بررسی نیست. فهرست را تازه کنید.',409);
 return {id,statements:[managerGuard(db),
  db.prepare(`UPDATE goods_request_approvals SET status=?,reason=?,decided_by=?,decided_name=?,decided_at=CURRENT_TIMESTAMP
   WHERE goods_request_id=? AND reviewer_id=? AND status='pending' AND EXISTS(
    SELECT 1 FROM goods_requests WHERE id=? AND revision=? AND requester_id<>?)`)
   .bind(rejected?'rejected':'approved',reason,user.id,user.displayName,id,user.id,id,row.revision,user.id),
  db.prepare("SELECT CASE WHEN changes()=1 THEN 1 ELSE json('STOCK_TRANSACTION_CONFLICT') END"),
  db.prepare("UPDATE goods_approval_sms SET state='cancelled',finished_at=CURRENT_TIMESTAMP WHERE goods_request_id=? AND state='queued'").bind(id),
  rejected?notify(db,row.requesterId,'goods-rejected-'+id,'درخواست کالای شما رد شد',row.itemName+' · '+reason):
   notify(db,goodsKeeperId,'goods-request-'+id,'درخواست کالا برای بررسی انبار',row.requesterName+' · '+row.itemName)]};
}
async function pending(db,user,payload){
 keeper(user);
 const row=await readGoods(db,user,text(payload.goodsRequestId,100));
 if(!['approved','legacy'].includes(row.approvalStatus))fail('تحویل و خرید پس از تأیید مدیر کارخانه امکان دارد.',409);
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
 if(row.purchaseAction==='open')fail('برای این درخواست خرید باز وجود دارد.',409);
 if(row.purchaseAction==='deliver')fail('کالای خرید قبلی را به درخواست‌کننده تحویل دهید.',409);
 if(items.length!==1||!line||line.unit!==row.unit||line.quantity!==remaining||
   (line.catalogItemId||'')!==row.catalogItemId||(!row.catalogItemId&&line.itemName!==row.itemName)||payload.confirmShortage!==true)
  fail('قلم خرید باید مطابق ماندهٔ تأمین‌نشدهٔ درخواست کالا باشد.',409);
 return [revisionGuard(db,row),...await goodsShortageGuards(db,user,row,line.warehouseId),
  db.prepare('UPDATE goods_requests SET revision=revision+1 WHERE id=?').bind(row.id),
  db.prepare('INSERT INTO goods_request_purchases(purchase_id,goods_request_id,revision,quantity,created_by) VALUES(?,?,?,?,?)')
   .bind(purchaseId,row.id,row.revision+1,remaining,user.id),
  notify(db,row.requesterId,'goods-purchase-'+purchaseId,'ماندهٔ درخواست کالا به خرید ارجاع شد',row.itemName+' · '+remaining+' '+row.unit)];
}
