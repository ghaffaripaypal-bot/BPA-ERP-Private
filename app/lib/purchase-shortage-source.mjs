import {PURCHASE_TERMINAL_STATUSES} from './purchase-list-filters.mjs';
import {exactQuantitySum,exactQuantityDifference,compareExactQuantity} from './purchase-receipts.mjs';
import {purchaseGlobalCoverageState,purchaseCoverageSnapshotGuard,validatePurchaseCoverageLedger,remainingPurchaseCoverage,allocatePurchaseCoverage,purchaseCoverageInstalled,purchaseCoverageRows,uncoveredPurchaseQuantity,purchaseItemNeedsCoverageLedger} from './purchase-shortage-coverage.mjs';
import {OperationError} from './operation-state.mjs';
import {productionSupplyProjection} from './production-supply.mjs';
import {cancelledPurchaseConflictSql,minimumCommitmentSnapshotSql} from './purchase-minimum.mjs';
import {isMoldedCatalogItem} from './injection-mold-catalog.mjs';
import {purchasedOrderQuantity} from './purchase-actual-quantities.mjs';
import {purchaseShortageOrderQuantity} from './purchase-shortage-presentation.mjs';
const failure=(message,status=409)=>{throw new OperationError(message,status)};
const isMolded=line=>isMoldedCatalogItem({id:line.catalogItemId,code:line.itemCode});
const all=async(db,sql,...args)=>(await db.prepare(sql).bind(...args).all()).results;
const itemKey=item=>JSON.stringify([item?.catalogItemId,item?.unit]);
const claimKey=claim=>JSON.stringify([claim.catalog_item_id,claim.unit]);
// Read from the document as well: an absent claim cannot appear in the coverage ledger.
// Also use the independent claim identity when a cancelled document lost its items.
const missingClaimsSql=`SELECT catalog_item_id,unit FROM (
 SELECT p.id request_id,json_extract(i.value,'$.catalogItemId') catalog_item_id,json_extract(i.value,'$.unit') unit
 FROM purchase_request_sources s JOIN purchase_requests p ON p.id=s.request_id
 JOIN json_each(CASE WHEN p.status='cancelled' AND NOT json_valid(p.items) THEN '[]' ELSE p.items END) i
 LEFT JOIN json_each(CASE WHEN p.status='cancelled' AND i.type<>'object' THEN '{}' ELSE i.value END,'$.workOrderIds') o
 WHERE (p.status<>'cancelled' OR i.type='object') AND ((p.status NOT IN (SELECT value FROM json_each(?))
 AND NOT EXISTS (SELECT 1 FROM purchase_shortage_claims c
  WHERE c.request_id=p.id AND c.line_id=json_extract(i.value,'$.lineId') AND c.active=1
  AND c.catalog_item_id=json_extract(i.value,'$.catalogItemId') AND c.unit=json_extract(i.value,'$.unit')
  AND (o.value IS NULL OR c.order_id=o.value)))
  OR (${cancelledPurchaseConflictSql}))
 UNION ALL
 SELECT c.request_id,c.catalog_item_id,c.unit FROM purchase_shortage_claims c
 JOIN purchase_requests p ON p.id=c.request_id WHERE ${cancelledPurchaseConflictSql}
 ) WHERE request_id<>?`;
const terminalStatuses=JSON.stringify(PURCHASE_TERMINAL_STATUSES);
async function unresolvedSplits(db,coverage,excludeRequest=''){
 const missing=await all(db,missingClaimsSql,terminalStatuses,excludeRequest);
 return new Set([...coverage.filter(c=>c.quantity_text==null),...missing].map(claimKey));
}
const uncertainStock=projection=>new Set(projection.orders.flatMap(order=>
 order.lines.filter(line=>line.stockUncertain||order.unresolvedPreproduction).map(itemKey)));
const sharedShortage=(projection,item)=>exactQuantitySum(projection.orders.flatMap(order=>
 order.lines.filter(line=>line.catalogItemId===item.catalogItemId&&line.unit===item.unit).map(line=>line.shortage)));
// A priority change can move the same physical shortage to a different order.
// Use the admission cap for the entire pool, even when the caller selected one order.
async function productionPurchaseLimits(db,coverage,items,projection,excludeRequest=''){
 const {snapshot}=await db.prepare(minimumCommitmentSnapshotSql).first(),data=JSON.parse(snapshot),keys=new Map();
 const relevant=new Set(items.map(itemKey));
 for(const request of data.purchases)if(request.id!==excludeRequest&&request.status!=='rejected')for(const item of JSON.parse(request.items))if(item?.minimumSource&&relevant.has(itemKey(item)))keys.set(itemKey(item),item);
 for(const claim of coverage){
  const key=claimKey(claim);
  if(relevant.has(key))keys.set(key,{catalogItemId:claim.catalog_item_id,unit:claim.unit});
 }
 const limits=new Map();
 for(const [key,item] of keys){
  try{
   const shortage=sharedShortage(projection,item);
   const covered=await purchaseGlobalCoverageState(db,item.catalogItemId,item.unit,excludeRequest),remaining=exactQuantityDifference(shortage,covered.covered);
   limits.set(key,compareExactQuantity(remaining,0)>0?purchaseShortageOrderQuantity(Number(remaining),item.unit):0);
  }catch{limits.set(key,null);}
 }
 return limits;
}
export async function purchaseSourceInstalled(db){return Boolean(await db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='purchase_shortage_claims'").first());}
// Match material-needs stock authority exactly; receiving/purchase rights grant no stock view.
export async function purchaseSourceWarehouses(db,user,isProductionManager){
 if(isProductionManager||user.roleTitle.includes('سرپرست انبارها'))return null;
 return (await all(db,'SELECT w.id FROM warehouses w WHERE w.is_active=1 AND (w.keeper_user_id=? OR EXISTS(SELECT 1 FROM warehouse_user_access a WHERE a.warehouse_id=w.id AND a.user_id=? AND a.can_view=1))',user.id,user.id)).map(r=>r.id);
}
/** @param {any} db @param {any[]} orders @param {{sql:string,args:string[]}} purchaseScope @param {{orders:any[]}|null} [fullProjection] */
export async function decoratePurchaseSupply(db,orders,purchaseScope={sql:'0',args:[]},fullProjection=null){
 const installed=await purchaseSourceInstalled(db),coverageReady=installed&&await purchaseCoverageInstalled(db),claims=installed?await all(db,`SELECT c.catalog_item_id,c.unit,c.order_id,c.line_id,c.active,p.id,p.request_no,CASE WHEN (${purchaseScope.sql}) THEN 1 ELSE 0 END visible FROM purchase_shortage_claims c JOIN purchase_requests p ON p.id=c.request_id ${coverageReady?'LEFT JOIN purchase_shortage_coverage q USING(request_id,line_id,order_id)':''} WHERE p.status NOT IN ('rejected','cancelled') AND ${coverageReady?'(c.active=1 OR q.quantity_text IS NOT NULL)':'c.active=1'}`, ...purchaseScope.args):[];
 const coverage=coverageReady?await purchaseCoverageRows(db):null;
 const projection=fullProjection??await productionSupplyProjection(db,{stockScope:'all-active'});
 const limits=await productionPurchaseLimits(db,coverage||[],orders.flatMap(order=>order.lines),projection);
 const unknownStock=uncertainStock(projection);
 const unresolved=installed?await unresolvedSplits(db,coverage??claims):new Set();
 const uncertainItems=new Set((coverage||[]).filter(c=>c.relocationUncertain).map(claimKey));
 return orders.map(order=>({...order,lines:order.lines.map(line=>{
  const positive=Number(line.shortage)>0,known=Boolean(line.catalogItemId&&line.itemCode&&line.unit)&&!line.stockUncertain&&!order.unresolvedPreproduction,mold=isMolded(line);
  const matches=claims.filter(c=>c.catalog_item_id===line.catalogItemId&&c.unit===line.unit&&c.order_id===order.id&&(c.active===1||coverage?.some(q=>q.request_id===c.id&&q.line_id===c.line_id&&q.order_id===c.order_id&&q.quantity_text!=null&&compareExactQuantity(remainingPurchaseCoverage(q.quantity_text,q.eligible_received_quantity_text??q.received_quantity_text),0)>0)));
  const available=coverage?uncoveredPurchaseQuantity(line.shortage,coverage.filter(c=>c.catalog_item_id===line.catalogItemId&&c.unit===line.unit&&c.order_id===order.id)):{remaining:matches.length?'0':String(line.shortage),legacyBlocked:matches.length>0};
  const key=itemKey(line),limit=limits.get(key),legacyBlocked=unresolved.has(key);
  const uncertain=Boolean(legacyBlocked||available.relocationUncertain||uncertainItems.has(key)||limit===null);
  const stockUncertain=unknownStock.has(key)||line.stockUncertain;
  return {...line,stockUncertain,
   purchaseGlobalUncoveredQuantity:uncertain||stockUncertain?null:limit,
   purchaseUncoveredQuantity:uncertain||stockUncertain?null:Math.min(Number(available.remaining),limit??Infinity),
   purchaseCoverageUncertain:uncertain,purchaseCoverageLegacyBlocked:legacyBlocked,
   purchaseEligible:positive&&known&&!mold&&!uncertain&&!stockUncertain,
   purchaseReason:uncertain?'پوشش خرید قابل تأیید نیست؛ ردیابی رسید و درخواست‌ها باید بررسی شود.':mold?'این قطعه مسیر قالبِ مرجع دارد؛ از پیشنهاد تزریق استفاده کنید.':!positive?'کسری مثبت ندارد.':!known?'هویت یا واحد مرجع معتبر نیست.':'',openPurchases:matches.map(c=>c.visible?{requestId:c.id,requestNo:c.request_no}:{blocked:true})};
 })}));
}
export function readPurchaseSourceType(payload,currentType=''){
 const a=String(payload.sourceType??'').trim(),b=String(payload.source_type??'').trim();
 if(a&&b&&a!==b)failure('نوع منبع درخواست با هم سازگار نیست.',400);
 const type=a||b||currentType;
 if(type&&type!=='production_shortage')failure('نوع منبع درخواست معتبر نیست.',400);
 if(currentType&&type!==currentType)failure('منبع درخواست پیوندشده قابل حذف نیست.');
 return type;
}
export async function purchaseSourceStatements(db,{id,items,sourceType,user,manager,canReadSupply}){
 if(!sourceType){if(items.some(i=>i.sourceType||i.workOrderIds?.length))failure('نوع منبع درخواست را مشخص کنید.',400);return [];}
 if(!canReadSupply)failure('مجوز مشاهده و انتخاب کسری مواد برای این حساب فعال نیست.',403);
 if(!await purchaseSourceInstalled(db))failure('زیرساخت ارجاع کسری هنوز آماده نیست؛ بعداً تلاش کنید.');
 const before=await db.prepare('SELECT revision FROM production_supply_revision WHERE id=1').first();
 const warehouseIds=await purchaseSourceWarehouses(db,user,manager);
 const projection=await productionSupplyProjection(db,{stockScope:'all-active'});
 const revision=before?.revision;
 if(!Number.isInteger(revision)||(await db.prepare('SELECT revision FROM production_supply_revision WHERE id=1').first())?.revision!==revision)failure('مبنای کسری تغییر کرده است؛ تازه‌سازی کنید.');
 const ss=[db.prepare("SELECT CASE WHEN (SELECT revision FROM production_supply_revision WHERE id=1)=? THEN 1 ELSE json('STOCK_TRANSACTION_CONFLICT') END").bind(revision)];
 if(!await purchaseCoverageInstalled(db))failure('زیرساخت پوشش مقداری خرید آماده نیست.');
 const coverage=await purchaseCoverageRows(db,id);
 const refs=[],coverageProbes=[],unresolved=await unresolvedSplits(db,coverage,id),unknownStock=uncertainStock(projection);
 for(const item of items){
  if(item.sourceType!=='production_shortage'||!item.catalogItemId||!Array.isArray(item.workOrderIds)||!item.workOrderIds.length||item.workOrderIds.some(v=>typeof v!=='string'||!v.trim())||new Set(item.workOrderIds).size!==item.workOrderIds.length)failure('ارجاع دقیق دستور برای هر قلم کسری الزامی است.',400);
  if(!Number.isFinite(item.expectedShortage)||item.expectedShortage<=0||item.readRevision!==revision)failure('پیشنهاد کسری قدیمی است؛ تازه‌سازی و دوباره انتخاب کنید.');
  if(warehouseIds&&!warehouseIds.includes(item.warehouseId))failure('انبار مقصد در دامنهٔ مجاز شما نیست.',403);
  ss.push(db.prepare(`SELECT CASE WHEN EXISTS(SELECT 1 FROM warehouses w WHERE w.id=? AND w.is_active=1 ${warehouseIds?'AND (w.keeper_user_id=? OR EXISTS(SELECT 1 FROM warehouse_user_access a WHERE a.warehouse_id=w.id AND a.user_id=? AND a.can_view=1))':''}) THEN 1 ELSE json('STOCK_TRANSACTION_CONFLICT') END`).bind(item.warehouseId,...(warehouseIds?[user.id,user.id]:[])));
  if(unknownStock.has(itemKey(item)))failure('موجودی یا پیش‌تولید مشترک نامشخص است؛ ابتدا دستورها را بررسی کنید.');
  if(unresolved.has(itemKey(item)))failure('پوشش درخواست قدیمی تفکیک دستور ندارد؛ ابتدا مبنای همان درخواست را تعیین تکلیف کنید.');
  ss.push(db.prepare(`SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM (${missingClaimsSql}) WHERE catalog_item_id=? AND unit=?) THEN 1 ELSE json('STOCK_TRANSACTION_CONFLICT') END`).bind(terminalStatuses,id,item.catalogItemId,item.unit));
  let shortage=0;const orderReferences=[],slots=[];
  for(const orderId of [...item.workOrderIds].sort()){
   const order=projection.orders.find(o=>o.id===orderId),line=order?.lines.find(l=>l.catalogItemId===item.catalogItemId&&l.unit===item.unit);
   if(!order||!line||line.stockUncertain||order.unresolvedPreproduction||!(line.shortage>0)||isMolded(line))failure('دستور یا مسیر خرید کسری معتبر نیست؛ تازه‌سازی کنید.');
   shortage+=line.shortage;orderReferences.push({id:order.id,orderCode:order.orderCode});
   const relevant=coverage.filter(c=>c.catalog_item_id===item.catalogItemId&&c.unit===item.unit&&c.order_id===order.id);
   const available=uncoveredPurchaseQuantity(line.shortage,relevant);
   if(available.relocationUncertain)failure('ردیابی انتقال رسید از انبار خارج از محدوده نامشخص است؛ پوشش خرید باید بررسی شود.');
   ss.push(purchaseCoverageSnapshotGuard(db,item.catalogItemId,item.unit,order.id,id,relevant));
   slots.push({orderId:order.id,remaining:purchaseShortageOrderQuantity(available.remaining,item.unit)});
   ss.push(db.prepare("SELECT CASE WHEN EXISTS(SELECT 1 FROM production_orders WHERE id=? AND status='released' AND bom_revision_id=?) THEN 1 ELSE json('STOCK_TRANSACTION_CONFLICT') END").bind(order.id,order.bomRevisionId));
   refs.push({item,order,line});
  }
  if(Math.abs(shortage-item.expectedShortage)>1e-7)failure('کسری محاسبه‌شده تغییر کرده است؛ تازه‌سازی کنید.');
  const factoryShortage=sharedShortage(projection,item),factoryCoverage=await purchaseGlobalCoverageState(db,item.catalogItemId,item.unit,id);
  const exactRemaining=exactQuantityDifference(factoryShortage,factoryCoverage.covered);
  if(compareExactQuantity(item.quantity,purchaseShortageOrderQuantity(exactRemaining,item.unit))>0)failure('پوشش کل درخواست‌ها و خریدهای در راه از کسری واقعی بیشتر می‌شود؛ مبنا را تازه‌سازی کنید.');
  ss.push(factoryCoverage.guard,factoryCoverage.minimumGuard);coverageProbes.push(factoryCoverage.snapshotChanged);
  const allocations=allocatePurchaseCoverage(item,slots);
  item.orderQuantities=allocations.map(a=>({orderId:a.orderId,quantity:Number(a.quantityText)}));
  item.workOrderIds=orderReferences.map(o=>o.id);item.orderReferences=orderReferences;
 }
 // Runs BEFORE the document mutation; caller appends persistence after inserting/updating document.
 return {coverageConflictChanged:async()=>{try{if((await db.prepare('SELECT revision FROM production_supply_revision WHERE id=1').first())?.revision!==revision)return false;for(const probe of coverageProbes)if(await probe())return (await db.prepare('SELECT revision FROM production_supply_revision WHERE id=1').first())?.revision===revision;return false;}catch{return false;}},guards:ss,persist:[db.prepare("INSERT OR IGNORE INTO purchase_request_sources(request_id,source_type) VALUES(?,'production_shortage')").bind(id),db.prepare('DELETE FROM purchase_shortage_coverage WHERE request_id=?').bind(id),db.prepare('DELETE FROM purchase_shortage_claims WHERE request_id=?').bind(id),...refs.flatMap(({item,order,line})=>[db.prepare(`INSERT INTO purchase_shortage_claims(request_id,line_id,order_id,catalog_item_id,unit,bom_revision_id,expected_shortage,read_revision,active) VALUES(?,?,?,?,?,?,?,?,1)`).bind(id,item.lineId,order.id,item.catalogItemId,item.unit,order.bomRevisionId,line.shortage,revision),db.prepare('INSERT INTO purchase_shortage_coverage(request_id,line_id,order_id,quantity_text) VALUES(?,?,?,?)').bind(id,item.lineId,order.id,String(item.orderQuantities.find(a=>a.orderId===order.id).quantity))])]};
}
/** Attach only minimal issued-order identities, independently of purchase-row rights. */
export async function purchaseSourceReadback(db,requests,canReadSupply,canAllocateReceipts=false){
 if(!await purchaseSourceInstalled(db))return requests;
 for(const request of requests){
  const source=await db.prepare('SELECT source_type FROM purchase_request_sources WHERE request_id=?').bind(request.id).first();
  if(!source)continue;
  request.sourceType=source.source_type;request.source_type=source.source_type;
  const refs=canReadSupply||canAllocateReceipts?await all(db,'SELECT c.line_id,c.order_id,o.order_code FROM purchase_shortage_claims c JOIN production_orders o ON o.id=c.order_id WHERE c.request_id=? ORDER BY c.order_id',request.id):[];
  const coverageReady=await purchaseCoverageInstalled(db);
  if((canReadSupply||canAllocateReceipts)&&coverageReady)await validatePurchaseCoverageLedger(db);
  const quantities=(canReadSupply||canAllocateReceipts)&&coverageReady?(await db.prepare('SELECT * FROM purchase_shortage_coverage WHERE request_id=?').bind(request.id).all()).results:[];
  let items;try{items=JSON.parse(request.items)}catch{items=[]}
  if(!coverageReady&&items.some(item=>purchaseItemNeedsCoverageLedger(item)))failure('دفتر تخصیص دریافت خرید آماده نیست؛ مقدار تفکیک‌شده قابل تأیید نیست.');
  const extraReceipts=(canReadSupply||canAllocateReceipts)&&coverageReady?(await db.prepare("SELECT r.request_line_id,q.order_id,q.quantity_text FROM purchase_shortage_receipt_coverage q JOIN purchase_receipt_lines r ON r.id=q.receipt_line_id WHERE r.request_id=?").bind(request.id).all()).results:[];
  for(const item of items)if(item.actualPurchaseVersion===1&&!item.orderQuantities?.length&&item.workOrderIds?.length===1&&!quantities.some(q=>q.line_id===item.lineId)&&refs.filter(r=>r.line_id===item.lineId).length===1&&refs.some(r=>r.line_id===item.lineId&&r.order_id===item.workOrderIds[0]))quantities.push({line_id:item.lineId,order_id:item.workOrderIds[0],quantity_text:String(item.quantity),received_quantity_text:exactQuantitySum(extraReceipts.filter(r=>r.request_line_id===item.lineId&&r.order_id===item.workOrderIds[0]).map(r=>r.quantity_text)),legacyActualProjection:true});
  request.items=JSON.stringify(items.map(item=>({...item,expectedShortage:canReadSupply?item.expectedShortage:undefined,readRevision:canReadSupply?item.readRevision:undefined,purchasedOrderQuantities:canReadSupply||canAllocateReceipts?item.purchasedOrderQuantities:undefined,receiptUnallocatedRemainingQuantity:canAllocateReceipts&&item.actualPurchaseVersion===1?Number(remainingPurchaseCoverage(item.purchasedUnallocatedQuantity,exactQuantitySum(extraReceipts.filter(r=>r.request_line_id===item.lineId&&r.order_id==='').map(r=>r.quantity_text)))):0,receiptAllocationSlots:canAllocateReceipts?quantities.filter(q=>q.line_id===item.lineId).map(q=>({orderId:q.order_id,orderCode:refs.find(r=>r.line_id===item.lineId&&r.order_id===q.order_id)?.order_code||q.order_id,remainingQuantity:Number(remainingPurchaseCoverage(purchasedOrderQuantity(item,q.order_id,q.quantity_text),q.received_quantity_text))})):[],orderQuantities:canReadSupply?quantities.filter(q=>q.line_id===item.lineId&&!q.legacyActualProjection).map(q=>({orderId:q.order_id,quantity:Number(q.quantity_text)})):[],orderCoverage:canReadSupply?quantities.filter(q=>q.line_id===item.lineId).map(q=>({orderId:q.order_id,remainingQuantity:Number(remainingPurchaseCoverage(purchasedOrderQuantity(item,q.order_id,q.quantity_text),q.received_quantity_text))})):[],workOrderIds:canReadSupply?refs.filter(r=>r.line_id===item.lineId).map(r=>r.order_id):[],orderReferences:canReadSupply?refs.filter(r=>r.line_id===item.lineId).map(r=>({id:r.order_id,orderCode:r.order_code})):[]})));
 }
 return requests;
}

/** Historical JSON can contain nested serialized item arrays; apply the same reference authority. */
export function redactPurchaseSourceHistory(history){
 const redact=value=>{
  if(Array.isArray(value))return value.map(redact);
  if(value&&typeof value==='object')return Object.fromEntries(Object.entries(value).filter(([key])=>!['workOrderIds','orderReferences','orderQuantities','purchasedOrderQuantities','orderCoverage','receiptAllocationSlots','expectedShortage','readRevision'].includes(key)).map(([key,v])=>[key,redact(v)]));
  if(typeof value==='string'&&/^[[{]/.test(value)){try{return JSON.stringify(redact(JSON.parse(value)))}catch{ /* best-effort: failure is intentionally ignored */ }}
  return value;
 };
 return history.map(row=>({...row,beforeData:redact(row.beforeData),afterData:redact(row.afterData)}));
}

/** Explicit edit rebase only: never writes persisted source evidence or substitutes a source identity. */
/** @param {any} db @param {any} request @param {any} user @param {boolean} manager @param {string[]|null} lineIds */
export async function refreshPurchaseSourceDraft(db,request,user,manager,lineIds=null){
 if(!await purchaseSourceInstalled(db)||!await db.prepare("SELECT 1 FROM purchase_request_sources WHERE request_id=? AND source_type='production_shortage'").bind(request.id).first())failure('این درخواست منشأ کسری تولید ندارد؛ خرید عمومی را از فرم خودش ویرایش کنید.');
 let items;try{items=JSON.parse(request.items)}catch{failure('اقلام درخواست قابل خواندن نیستند؛ ابتدا سابقه را بررسی کنید.');}
 if(!Array.isArray(items)||!items.length)failure('اقلام منشأ کسری قابل بازاعتبارسنجی نیستند.');
 if(lineIds!==null){
  if(!Array.isArray(lineIds)||!lineIds.length||lineIds.some(id=>typeof id!=='string'||!id)||new Set(lineIds).size!==lineIds.length||lineIds.some(id=>!items.some(item=>item?.lineId===id)))failure('شناسهٔ ردیف‌های باقی‌مانده متعلق به این درخواست نیست یا تکراری است.',400);
  items=items.filter(item=>lineIds.includes(item.lineId));
 }
 const before=await db.prepare('SELECT revision FROM production_supply_revision WHERE id=1').first();
 await purchaseSourceWarehouses(db,user,manager);
 let projection;try{projection=await productionSupplyProjection(db,{stockScope:'all-active'});}catch(error){
  if(error instanceof Error&&/BOM|PRODUCTION_RESERVATION_CONFLICT|دستور تولید پیدا نشد/.test(error.message))failure('نسخهٔ BOM یا مبنای دستور تغییر کرده است؛ ارجاع را بررسی و ردیف نامعتبر را حذف یا درخواست را تعیین تکلیف کنید.');
  throw error;
 }
 if(!Number.isInteger(before?.revision)||(await db.prepare('SELECT revision FROM production_supply_revision WHERE id=1').first())?.revision!==before.revision)failure('مبنای کسری هم‌زمان تغییر کرد؛ دوباره تازه‌سازی کنید.');
 const claims=await all(db,'SELECT * FROM purchase_shortage_claims WHERE request_id=?',request.id),otherCoverage=await purchaseCoverageRows(db,request.id),fresh=[];
 const limits=await productionPurchaseLimits(db,otherCoverage,items,projection,request.id),unresolved=await unresolvedSplits(db,otherCoverage,request.id),unknownStock=uncertainStock(projection);
 for(const item of items){
  if(item?.sourceType!=='production_shortage'||!item.lineId||!item.catalogItemId||!item.unit||!Array.isArray(item.workOrderIds)||!item.workOrderIds.length||new Set(item.workOrderIds).size!==item.workOrderIds.length)failure('ارجاع ذخیره‌شده معتبر نیست؛ سابقهٔ درخواست را بررسی کنید.');
  const limit=limits.get(itemKey(item));
  if(unknownStock.has(itemKey(item)))failure('موجودی یا پیش‌تولید مشترک نامشخص است؛ ابتدا دستورها را بررسی کنید.');
  if(unresolved.has(itemKey(item))||limit===null)failure('پوشش خرید قابل تأیید نیست؛ ردیابی رسید و درخواست‌ها باید بررسی شود.');
  let shortage=0;const refs=[],orderCoverage=[];
  for(const orderId of [...item.workOrderIds].sort()){
   const claim=claims.find(c=>c.line_id===item.lineId&&c.order_id===orderId&&c.catalog_item_id===item.catalogItemId&&c.unit===item.unit&&c.active===1),order=projection.orders.find(o=>o.id===orderId),line=order?.lines.find(l=>l.catalogItemId===item.catalogItemId&&l.unit===item.unit);
   if(!claim||!order||order.bomRevisionId!==claim.bom_revision_id||!line||line.stockUncertain||order.unresolvedPreproduction||!(line.shortage>0)||isMolded(line))failure('دستور، نسخهٔ BOM، واحد یا کسری مثبت این ارجاع تغییر کرده است؛ ردیف نامعتبر را حذف یا درخواست را تعیین تکلیف کنید.');

   const available=uncoveredPurchaseQuantity(line.shortage,otherCoverage.filter(c=>c.catalog_item_id===item.catalogItemId&&c.unit===item.unit&&c.order_id===orderId));
   if(available.relocationUncertain)failure('ردیابی انتقال رسید از انبار خارج از محدوده نامشخص است؛ پوشش خرید باید بررسی شود.');
   orderCoverage.push({orderId,remainingQuantity:purchaseShortageOrderQuantity(Math.min(Number(available.remaining),limit??Infinity),item.unit)});
   shortage+=line.shortage;refs.push({id:order.id,orderCode:order.orderCode});
  }
  fresh.push({...item,purchaseGlobalUncoveredQuantity:limit,orderCoverage,workOrderIds:refs.map(r=>r.id),orderReferences:refs,expectedShortage:shortage,readRevision:before.revision});
 }
 if((await db.prepare('SELECT revision FROM production_supply_revision WHERE id=1').first())?.revision!==before.revision)failure('مبنای کسری هم‌زمان تغییر کرد؛ دوباره تازه‌سازی کنید.');
 return {requestId:request.id,sourceType:'production_shortage',source_type:'production_shortage',items:fresh};
}
