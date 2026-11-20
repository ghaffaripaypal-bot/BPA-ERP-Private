import {physicalPackagingCustody,physicalPackagingCustodyFence} from './packaging-custody.mjs';
import {inheritedPackagingLot} from './packaging-lot.mjs';
import {packagingMaterialKind} from './packaging-consumption.mjs';
import {PHYSICAL_PACKAGING_VERSION,splitPhysicalPackaging,packagingFreeStockGuard,validateDeferredPackagingLines} from './physical-packaging-policy.mjs';
import {cartonStageInsert} from './physical-packaging.mjs';
import {readyProducts,readyBomPlan,READY_BOM_VERSION} from './ready-product-packaging-policy.mjs';
import {actualDateError,productionDateKey} from './factory-integrity.mjs';
import {qcStockMovementGuard} from './qc-receipt-policy.mjs';
import {beginOperation} from './operation-guard.mjs';

export class ReadyPackingError extends Error{constructor(message,status=400){super(message);this.status=status;}}
const fail=(message,status=400)=>{throw new ReadyPackingError(message,status);};
export const READY_PACKING_SCHEMA=`CREATE TABLE IF NOT EXISTS ready_packaging_evidence (
 packaging_batch_id TEXT PRIMARY KEY NOT NULL,product_code TEXT NOT NULL,rule_version TEXT NOT NULL,
 width15_count INTEGER NOT NULL DEFAULT 0,width20_count INTEGER NOT NULL DEFAULT 0,
 authenticity_label_count INTEGER NOT NULL,snapshot_json TEXT NOT NULL,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)`;
export async function ensureReadyPackingSchema(db){await db.prepare(READY_PACKING_SCHEMA).run();}
const placeholders=values=>values.map(()=>'?').join(',');
const uniqueCatalog=(rows,codes,legacyId)=>{
 const found=rows.filter(r=>codes.includes(legacyId?String(r.code).toUpperCase():r.code));
 if(found.length!==1||!found[0].is_active||!codes.includes(found[0].code))return null;
 if(found[0].code==='ITM-E72434FC'&&found[0].id!==legacyId)return null;
 return found[0];
};
const dateValue=(value,start='')=>{
 if(typeof value!=='string')fail('تاریخ ثبت واقعی را انتخاب کنید.');
 const invalid=actualDateError(value,start);if(invalid)fail(invalid);
 return productionDateKey(value);
};
const audit=(db,user,action,id,before,after)=>db.prepare(`INSERT INTO audit_events
 (id,area,action,entity_type,entity_id,summary,before_data,after_data,created_by_user_id,created_by_name)
 VALUES(?,'packaging',?,'ready_packaging',?,?,?,?,?,?)`).bind('AUD-'+crypto.randomUUID(),action,id,
 action==='receive_ready'?'دریافت شمارش‌شده محصول آماده در انبار بسته‌بندی':'بسته‌بندی محصول آماده بدون مصرف ماژول',JSON.stringify(before),JSON.stringify(after),user.id,user.displayName);

async function context(db){
 const catalog=(await db.prepare('SELECT id,code,name,base_unit,is_active FROM inventory_catalog').all()).results;
 const masters=(await db.prepare("SELECT id,code,name,is_active FROM products WHERE code IN ('HPB-L','PA-BF-18','PA-BF-23')").all()).results;
 const revisions=(await db.prepare("SELECT r.id,r.product_id AS productId,r.revision_no AS revisionNo,r.status,r.bom_name AS bomName,r.source_name AS sourceName,r.notes FROM bom_revisions r JOIN products p ON p.id=r.product_id WHERE p.code IN ('HPB-L','PA-BF-18','PA-BF-23') ORDER BY r.revision_no DESC,r.id").all()).results;
 const bomLines=(await db.prepare("SELECT l.id,l.bom_revision_id AS bomRevisionId,l.section,l.item_name AS itemName,l.item_code AS itemCode,l.catalog_item_id AS catalogItemId,l.quantity,l.unit,l.notes,lp.policy AS el009LinePolicy FROM bom_lines l JOIN bom_revisions r ON r.id=l.bom_revision_id JOIN products p ON p.id=r.product_id LEFT JOIN el009_line_policy lp ON lp.line_id=l.id WHERE p.code IN ('HPB-L','PA-BF-18','PA-BF-23') ORDER BY l.id").all()).results;
 const warehouses=(await db.prepare("SELECT id,code,name,keeper_user_id AS keeperUserId FROM warehouses WHERE is_active=1 AND (code IN ('WH-PACK','WH-FP','WH-FIN') OR warehouse_type='finished')").all()).results;
 const packs=warehouses.filter(w=>w.code==='WH-PACK'),pack=packs.length===1?packs[0]:null;
 const finals=warehouses.filter(w=>w.code!=='WH-PACK'),preferred=finals.filter(w=>w.code==='WH-FP');
 const final=preferred.length===1?preferred[0]:null;
 const items=pack?(await db.prepare(`SELECT id,warehouse_id AS warehouseId,catalog_item_id AS catalogItemId,item_name AS itemName,
 unit,lot_number AS lotNumber,current_qty AS currentQty FROM inventory_items WHERE warehouse_id=? ORDER BY item_name,lot_number,id`).bind(pack.id).all()).results:[];
 return{catalog,pack,final,items,masters,revisions,bomLines};
}
function identities(ctx,definition){
 const bulk=uniqueCatalog(ctx.catalog,definition.bulkCodes,definition.legacyCatalogId),output=uniqueCatalog(ctx.catalog,definition.outputCodes||[definition.outputCode],definition.legacyCatalogId);
 const errors=[];if(!ctx.pack)errors.push('انبار بسته‌بندی فعال و یکتا نیست.');if(!ctx.final)errors.push('انبار محصول نهایی فعال و یکتا نیست.');
 if(!bulk||bulk.base_unit!=='عدد')errors.push('کالای ورودی آماده، واحد عدد و نگاشت یکتای معتبر ندارد.');
 if(!output||output.base_unit!=='عدد')errors.push('کالای خروجی نهایی، واحد عدد و نگاشت یکتای معتبر ندارد.');
 return{bulk,output,errors};
}
const publicCatalog=rows=>rows.map(c=>({id:c.id,code:c.code,name:c.name,baseUnit:c.base_unit,isActive:c.is_active}));
function bomContext(ctx,definition,identity,revision){
 const master=ctx.masters.find(p=>p.id===revision?.productId);
 return {...revision,productCode:master?.code||'',productActive:Boolean(master?.is_active),bulkCatalogItemId:identity.bulk?.id||'',lines:ctx.bomLines.filter(l=>l.bomRevisionId===revision?.id)};
}
function materialsFor(ctx,plan){
 return plan.lines.map(line=>({...line,catalog:ctx.catalog.find(c=>c.id===line.catalogItemId),items:ctx.items.filter(i=>i.catalogItemId===line.catalogItemId&&i.unit===line.unit)}));
}
export async function readyPackingData(db,user,{canRecord=false}={}){
 const ctx=await context(db);
 const allowed=Boolean(canRecord&&ctx.pack&&await physicalPackagingCustody(db,user.id,ctx.pack.id));
 const products=readyProducts.map(def=>{
  const identity=identities(ctx,def),master=ctx.masters.find(p=>p.code===def.code),revisions=ctx.revisions.filter(r=>r.productId===master?.id&&r.status==='active');
  const blockers=[...identity.errors];if(canRecord&&!allowed)blockers.push('مجوز مسئولیت انبار بسته‌بندی فعال نیست؛ دریافت و مصرف مجاز نیست.');
  if(!master?.is_active)blockers.push('تعریف فعال محصول در محصولات و BOM موجود نیست.');
  if(revisions.length!==1)blockers.push('BOM فعال و کامل بسته‌بندی را در محصولات و BOM تعریف کنید.');
  const boms=revisions.map(revision=>{const bom=bomContext(ctx,def,identity,revision);let errors=[];try{const plan=readyBomPlan(def.code,1,bom,publicCatalog(ctx.catalog)),carton=splitPhysicalPackaging(plan.lines).carton;if(!carton.some(l=>packagingMaterialKind(l)==='carton'))throw Error('ردیف واقعی کارتن در BOM این محصول مشخص نیست؛ مرجع محصول را پیش از مصرف تکمیل کنید.');validateDeferredPackagingLines(carton.map(l=>l.rawLine),1,publicCatalog(ctx.catalog),identity.output?.name||'');}catch(e){errors=[e.message];}return{...bom,blockers:errors};});
  const linkedCodes=new Set(ctx.catalog.filter(c=>boms.some(b=>b.lines.some(l=>l.catalogItemId===c.id))).map(c=>c.code));
  const catalogItems=publicCatalog(ctx.catalog.filter(c=>linkedCodes.has(c.code)));
  const ids=new Set(catalogItems.map(c=>c.id));
  return{code:def.code,name:def.name,ruleVersion:READY_BOM_VERSION,blockers,boms,catalogItems,
   sources:identity.bulk?ctx.items.filter(i=>i.catalogItemId===identity.bulk.id&&i.unit==='عدد'):[],
   materials:ctx.items.filter(i=>ids.has(i.catalogItemId))};
 });
 const transfers=ctx.pack?(await db.prepare(`SELECT t.id,t.transfer_no AS transferNo,t.item_name AS itemName,t.quantity,t.lot_number AS lotNumber,
 t.qc_status AS qcStatus,t.dispatched_at AS dispatchedAt,i.catalog_item_id AS catalogItemId,w.name AS sourceWarehouseName
 FROM warehouse_transfers t JOIN inventory_items i ON i.id=t.item_id JOIN warehouses w ON w.id=t.source_warehouse_id
 WHERE t.target_warehouse_id=? AND t.status='dispatched' AND w.is_active=1 ORDER BY t.dispatched_at DESC,t.id`).bind(ctx.pack.id).all()).results:[];
 const incoming=transfers.filter(t=>readyProducts.some(p=>identities(ctx,p).bulk?.id===t.catalogItemId)).map(t=>({...t,canReceive:allowed}));
 const history=(await db.prepare(`SELECT b.id,b.batch_no AS batchNo,b.product_name AS productName,b.packed_qty AS packedQty,b.final_lot AS finalLot,
 b.packaging_date AS packagingDate,b.box_consumed_qty AS boxes,b.carton_consumed_qty AS cartons,b.created_by_name AS createdByName,
 e.product_code AS productCode,e.rule_version AS ruleVersion,e.width15_count AS width15,e.width20_count AS width20,
 COALESCE(q.status,b.status) AS status FROM ready_packaging_evidence e JOIN packaging_batches b ON b.id=e.packaging_batch_id
 LEFT JOIN quality_releases q ON q.source_type='packaging' AND q.source_record_id=b.id ORDER BY b.created_at DESC,b.id LIMIT 100`).all()).results;
 return{flowVersion:PHYSICAL_PACKAGING_VERSION,products,incoming,history,canRecord:Boolean(allowed)};
}
function catalogFence(db,catalog,codes){
 return db.prepare(`SELECT CASE WHEN (SELECT COUNT(*) FROM inventory_catalog WHERE ${codes.length>1?'UPPER(code)':'code'} IN (${placeholders(codes)}))=1
 AND EXISTS(SELECT 1 FROM inventory_catalog WHERE id=? AND code=? AND name=? AND base_unit=? AND is_active=1)
 THEN 1 ELSE json('PACKAGING_TRANSACTION_CONFLICT') END`).bind(...codes,catalog.id,catalog.code,catalog.name,catalog.base_unit);
}
function itemFence(db,item,warehouseId,warehouseCode='WH-PACK'){
 return db.prepare(`SELECT CASE WHEN EXISTS(SELECT 1 FROM inventory_items i JOIN warehouses w ON w.id=i.warehouse_id
 WHERE i.id=? AND i.warehouse_id=? AND i.catalog_item_id=? AND i.item_name=? AND i.unit=? AND i.lot_number=? AND w.code=? AND w.is_active=1)
 THEN 1 ELSE json('PACKAGING_TRANSACTION_CONFLICT') END`).bind(item.id,warehouseId,item.catalogItemId,item.itemName,item.unit,item.lotNumber,warehouseCode);
}

function bomFence(db,ctx,bom){
 const master=ctx.masters.find(p=>p.id===bom.productId);
 return db.prepare(`SELECT CASE WHEN EXISTS(SELECT 1 FROM products WHERE id=? AND code=? AND name=? AND is_active=1)
 AND EXISTS(SELECT 1 FROM bom_revisions WHERE id=? AND product_id=? AND revision_no=? AND status='active' AND bom_name=? AND source_name=? AND notes=?)
 AND (SELECT COUNT(*) FROM bom_revisions WHERE product_id=? AND status='active')=1
 AND (SELECT COUNT(*) FROM bom_lines WHERE bom_revision_id=?)=?
 THEN 1 ELSE json('PACKAGING_TRANSACTION_CONFLICT') END`).bind(master.id,master.code,master.name,bom.id,bom.productId,bom.revisionNo,bom.bomName,bom.sourceName,bom.notes,bom.productId,bom.id,bom.lines.length);
}
function lineFence(db,line){return db.prepare(`SELECT CASE WHEN EXISTS(SELECT 1 FROM bom_lines WHERE id=? AND bom_revision_id=? AND section=? AND item_name=? AND item_code=? AND catalog_item_id=? AND quantity=? AND unit=? AND notes=?) AND EXISTS(SELECT 1 FROM el009_line_policy WHERE line_id=? AND policy=?) THEN 1 ELSE json('PACKAGING_TRANSACTION_CONFLICT') END`).bind(line.id,line.bomRevisionId,line.section,line.itemName,line.itemCode,line.catalogItemId,line.quantity,line.unit,line.notes,line.id,line.el009LinePolicy);}
export async function recordReadyPacking(db,user,input,request,{canUseWarehouse=async(_warehouseId)=>true}={}){
 const activeCustody=await physicalPackagingCustody(db,user.id);
 if(!activeCustody||!await canUseWarehouse(activeCustody.id))return Response.json({error:'مجوز مسئولیت انبار بسته‌بندی فعال نیست.'},{status:403});
 const operation=await beginOperation(db,request,user.id,'packaging:ready-create',input);
 return operation.run(async()=>{
  let commitStarted=false;
  try{
  if(input.flowVersion!==PHYSICAL_PACKAGING_VERSION)fail('فرم بسته‌بندی تغییر کرده است؛ صفحه را تازه کنید.',409);
  if(input.ruleVersion!==READY_BOM_VERSION)fail('قواعد بسته‌بندی تغییر کرده است؛ فرم را تازه کنید.',409);
  const definition=readyProducts.find(p=>p.code===input.productCode);if(!definition)fail('محصول آماده معتبر را انتخاب کنید.');
  const ctx=await context(db),identity=identities(ctx,definition);
  if(identity.errors.length)fail(identity.errors.join(' '));
  const custody=await physicalPackagingCustody(db,user.id,ctx.pack.id);if(!custody||!await canUseWarehouse(ctx.pack.id))fail('ثبت فقط در انبار فعال با مجوز مسئولیت بسته‌بندی مجاز است.',403);
  const revision=ctx.revisions.find(r=>r.id===input.bomRevisionId);
  if(!revision||revision.revisionNo!==input.bomRevisionNo)fail('نسخهٔ فعال و منطبق BOM همین محصول را انتخاب کنید.');
  const bom=bomContext(ctx,definition,identity,revision);
  if(ctx.revisions.filter(r=>r.productId===revision.productId&&r.status==='active').length!==1)fail('نسخهٔ فعال BOM یکتا نیست؛ محصولات و BOM را بررسی کنید.');
  let plan;try{plan=readyBomPlan(input.productCode,input.packedQty,bom,publicCatalog(ctx.catalog));}catch(e){fail(e.message);}
  const split=splitPhysicalPackaging(plan.lines);
  if(!split.carton.some(l=>packagingMaterialKind(l)==='carton'))fail('ردیف واقعی کارتن در BOM این محصول مشخص نیست؛ مرجع محصول را پیش از مصرف تکمیل کنید.',409);
  // Validate the later executor's unit contract before consuming Danesh stock.
  // Carton availability remains the receiving warehouse's responsibility.
  let cartonLines;try{cartonLines=validateDeferredPackagingLines(split.carton.map(l=>l.rawLine),plan.count,publicCatalog(ctx.catalog),identity.output.name);}catch(e){fail(e.message);}
  plan={...plan,lines:split.product,cartons:0};
  const materials=materialsFor(ctx,plan);
  const source=ctx.items.find(i=>i.id===input.sourceInventoryItemId&&i.catalogItemId===identity.bulk.id&&i.unit==='عدد');
  if(!source||!Number.isFinite(Number(source.currentQty))||Number(source.currentQty)<plan.count)fail('موجودی محصول آماده در انبار بسته‌بندی کافی نیست؛ ابتدا حوالهٔ تحویل را دریافت کنید.');
  const date=dateValue(input.packagingDate),lotReview=inheritedPackagingLot(source.lotNumber,input.finalLot);
  if(lotReview.error)fail(lotReview.error);
  const lot=lotReview.lot;
  // eslint-disable-next-line no-control-regex -- the pattern deliberately matches control characters
  if(lot.length>120||/[\x00-\x1f]/.test(lot))fail('شماره لات ورودی معتبر نیست؛ مرجع موجودی را بررسی کنید.');
  if(input.widths!==undefined&&(!input.widths||!['width15','width20'].every(k=>Number.isSafeInteger(input.widths[k])&&input.widths[k]>=0)||input.widths.width15+input.widths.width20!==plan.count))fail('جزئیات اختیاری عرض رول باید با تعداد محصول تطبیق داشته باشد.');
  if(!input.materials||typeof input.materials!=='object'||Array.isArray(input.materials)||Object.keys(input.materials).length!==materials.length)fail('همهٔ ردیف‌های مصرفی BOM را به موجودی واقعی متصل کنید.');
  const chosen=materials.map(m=>{const item=m.items.find(i=>i.id===input.materials[m.id]);if(!item||item.id===source.id||!Number.isFinite(Number(item.currentQty))||Number(item.currentQty)<m.quantity)fail(`موجودی واقعی «${m.name}» کافی یا معتبر نیست.`);return{...m,item};});
  const required=new Map([[source.id,plan.count]]);for(const m of chosen)required.set(m.item.id,Math.round(((required.get(m.item.id)||0)+m.quantity)*1e6)/1e6);
  for(const [itemId,qty]of required)if(!Number.isSafeInteger(Math.round(qty*1e6))||Number(ctx.items.find(i=>i.id===itemId)?.currentQty)<qty)fail('موجودی تجمیعی ردیف‌های BOM کافی نیست؛ مقدار و لات را بررسی کنید.');
  const id='PKB-'+crypto.randomUUID(),batchNo='PK-R-'+crypto.randomUUID().slice(0,8).toUpperCase();
  const snapshot={sourceCustody:'selected-existing-physical-WH-PACK-stock',ruleVersion:READY_BOM_VERSION,productCode:plan.product.code,source,output:identity.output,finalWarehouseId:ctx.final.id,boxes:plan.boxes,cartons:plan.cartons,
   bom,sourceLines:plan.sourceLines,nonInventoryLines:plan.nonInventoryLines,authenticityLabelCount:plan.authenticityLabelCount,widths:input.widths||{},materials:chosen.map(({catalog,items,...m})=>m)};
  const statements=[physicalPackagingCustodyFence(db,user.id,ctx.pack.id,custody.keeperUserId),bomFence(db,ctx,bom),...bom.lines.map(l=>lineFence(db,l)),catalogFence(db,identity.bulk,definition.bulkCodes),catalogFence(db,identity.output,definition.outputCodes||[definition.outputCode]),
   itemFence(db,source,ctx.pack.id),await qcStockMovementGuard(db,source.itemName,source.lotNumber),
   db.prepare("SELECT CASE WHEN EXISTS(SELECT 1 FROM warehouses WHERE id=? AND is_active=1 AND code='WH-FP') THEN 1 ELSE json('PACKAGING_TRANSACTION_CONFLICT') END").bind(ctx.final.id)];
  for(const [itemId,qty]of required)statements.push(db.prepare(`SELECT CASE WHEN EXISTS(SELECT 1 FROM inventory_items WHERE id=? AND warehouse_id=? AND ROUND(current_qty*1000000)>=?) THEN 1 ELSE json('PACKAGING_TRANSACTION_CONFLICT') END`).bind(itemId,ctx.pack.id,Math.round(qty*1e6)));
  for(const m of chosen)statements.push(catalogFence(db,m.catalog,[m.code]),itemFence(db,m.item,ctx.pack.id),await qcStockMovementGuard(db,m.item.itemName,m.item.lotNumber));
  statements.push(db.prepare(`INSERT INTO packaging_batches(id,batch_no,source_release_id,source_workflow_record_id,source_inventory_item_id,product_name,bom_revision_id,bom_revision_no,source_lot,final_lot,packed_qty,packaging_counter,delivered_qty,box_consumed_qty,carton_consumed_qty,packaging_date,notes,created_by_user_id,created_by_name)
   VALUES(?,?,?,'',?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).bind(id,batchNo,'ready-stock:'+source.id,source.id,identity.output.name,bom.id,bom.revisionNo,source.lotNumber,lot,plan.count,String(input.packagingCounter||'').slice(0,120),plan.count,plan.boxes,plan.cartons,date,'بسته‌بندی محصول آماده؛ '+READY_BOM_VERSION+'؛ '+String(input.notes||'').slice(0,1000),user.id,user.displayName),
   db.prepare(`INSERT INTO ready_packaging_evidence(packaging_batch_id,product_code,rule_version,width15_count,width20_count,authenticity_label_count,snapshot_json) VALUES(?,?,?,?,?,?,?)`).bind(id,plan.product.code,READY_BOM_VERSION,input.widths?.width15||0,input.widths?.width20||0,plan.authenticityLabelCount,JSON.stringify(snapshot)),
   db.prepare(`INSERT INTO quality_releases(id,release_no,source_type,source_record_id,target_warehouse_id,item_name,unit,quantity,lot_number,created_by_user_id,created_by_name) VALUES(?,?,'packaging',?, ?,?,'عدد',?,?,?,?)`).bind('QRL-'+crypto.randomUUID(),'QC-R-'+crypto.randomUUID().slice(0,8),id,ctx.final.id,identity.output.name,plan.count,lot,user.id,user.displayName));
  const movements=[{item:source,quantity:plan.count,notes:'مصرف محصول آماده برای بسته‌بندی'},...chosen.map(m=>({item:m.item,quantity:m.quantity,notes:'مصرف BOM بسته‌بندی؛ '+m.name}))];
  for(const m of movements)statements.push(db.prepare('UPDATE inventory_items SET current_qty=ROUND(current_qty-?,6),last_movement_at=? WHERE id=?').bind(m.quantity,date,m.item.id),
   db.prepare(`INSERT INTO inventory_movements(id,movement_type,warehouse_id,item_id,item_name,unit,quantity,lot_number,movement_date,reference_no,notes,created_by_user_id,created_by_name) VALUES(?,'out',?,?,?,?,?,?,?,?,?,?,?)`).bind('MOV-'+crypto.randomUUID(),ctx.pack.id,m.item.id,m.item.itemName,m.item.unit,m.quantity,m.item.lotNumber,date,batchNo,m.notes,user.id,user.displayName));
  for(const m of chosen)statements.push(db.prepare('INSERT INTO packaging_consumptions(id,packaging_batch_id,bom_line_id,inventory_item_id,item_name,lot_number,unit,quantity) VALUES(?,?,?,?,?,?,?,?)').bind('PKC-'+crypto.randomUUID(),id,m.id,m.item.id,m.item.itemName,m.item.lotNumber,m.item.unit,m.quantity));
  const aggregate=new Map([[source.itemName,plan.count]]);for(const m of chosen)aggregate.set(m.item.itemName,(aggregate.get(m.item.itemName)||0)+m.quantity);
  for(const line of split.carton){const catalog=ctx.catalog.find(c=>c.id===line.catalogItemId);statements.unshift(catalogFence(db,catalog,[catalog.code]));}
  statements.unshift(...[...aggregate].map(([name,qty])=>packagingFreeStockGuard(db,ctx.pack.id,name,qty)));
  statements.push(cartonStageInsert(db,id,plan.count,{lines:cartonLines,output:identity.output,productCode:plan.product.code,bomRevisionId:bom.id,bomRevisionNo:bom.revisionNo}),db.prepare("UPDATE packaging_batches SET status='ready_carton' WHERE id=?").bind(id),db.prepare("UPDATE quality_releases SET status='pending_carton' WHERE source_type='packaging' AND source_record_id=?").bind(id));
  statements.push(audit(db,user,'pack_ready',id,{sourceStock:source.currentQty},snapshot));commitStarted=true;await operation.commit(statements,{id});
  return Response.json({documentId:id,batchNo,boxes:plan.boxes,cartons:plan.cartons},{status:201});
  }catch(error){if(!commitStarted&&error instanceof ReadyPackingError)return Response.json({error:error.message},{status:error.status});throw error;}
 },async result=>Response.json({documentId:result.id,replayed:true},{status:201}));
}

export async function receiveReadyTransfer(db,user,input,request,{canUseWarehouse=async(_warehouseId)=>true}={}){
 const activeCustody=await physicalPackagingCustody(db,user.id);
 if(!activeCustody||!await canUseWarehouse(activeCustody.id))fail('مجوز مسئولیت انبار بسته‌بندی فعال نیست.',403);
 const operation=await beginOperation(db,request,user.id,'packaging:ready-receive',input);
 return operation.run(async()=>{
  const ctx=await context(db);if(!ctx.pack)fail('انبار بسته‌بندی فعال و یکتا نیست.');const custody=await physicalPackagingCustody(db,user.id,ctx.pack.id);if(!custody||!await canUseWarehouse(ctx.pack.id))fail('دریافت فقط در انبار فعال با مجوز مسئولیت بسته‌بندی مجاز است.',403);
  const t=await db.prepare(`SELECT t.*,i.catalog_item_id AS catalogItemId,i.item_name AS sourceItemName,i.lot_number AS sourceItemLot,i.unit AS sourceItemUnit,w.code AS sourceWarehouseCode
   FROM warehouse_transfers t JOIN inventory_items i ON i.id=t.item_id AND i.warehouse_id=t.source_warehouse_id JOIN warehouses w ON w.id=t.source_warehouse_id AND w.is_active=1 WHERE t.id=? AND t.target_warehouse_id=?`).bind(String(input.transferId||''),ctx.pack.id).first();
  const def=t&&readyProducts.find(p=>identities(ctx,p).bulk?.id===t.catalogItemId);
  if(!t||!def||t.status!=='dispatched')fail('حوالهٔ ارسال‌شده و مجازِ محصول آماده برای انبار بسته‌بندی را انتخاب کنید.',409);
  if(typeof input.receivedQty!=='number'||!Number.isSafeInteger(input.receivedQty)||input.receivedQty<=0||input.receivedQty!==t.quantity)fail('تعداد شمارش‌شده با حواله یکسان نیست؛ پیش از دریافت، سند تحویل باید توسط انبار مبدأ اصلاح و تعیین تکلیف شود.',409);
  if(t.unit!=='عدد'||t.sourceItemUnit!==t.unit||t.sourceItemName!==t.item_name||t.sourceItemLot!==t.lot_number)fail('هویت کالا و لات حواله با موجودی مبدأ تطبیق ندارد.',409);
  const date=dateValue(input.movementDate,t.dispatched_at),bulk=identities(ctx,def).bulk;
  const same=ctx.items.filter(i=>i.itemName===t.item_name&&i.lotNumber===t.lot_number);
  if(same.length>1||same.some(i=>i.catalogItemId!==t.catalogItemId||i.unit!=='عدد'))fail('موجودی مقصد برای این کالا و لات چندمعناست.',409);
  const itemId=same[0]?.id||'ITEM-'+crypto.randomUUID(),statements=[physicalPackagingCustodyFence(db,user.id,ctx.pack.id,custody.keeperUserId),catalogFence(db,bulk,def.bulkCodes),
   await qcStockMovementGuard(db,t.item_name,t.lot_number),
   db.prepare(`SELECT CASE WHEN EXISTS(SELECT 1 FROM warehouse_transfers t JOIN warehouses w ON w.id=t.target_warehouse_id JOIN inventory_items i ON i.id=t.item_id
    WHERE t.id=? AND t.status='dispatched' AND t.quantity=? AND t.item_name=? AND t.unit='عدد' AND t.lot_number=? AND t.target_warehouse_id=? AND t.item_id=? AND i.catalog_item_id=? AND i.item_name=t.item_name AND i.unit=t.unit AND i.lot_number=t.lot_number AND w.code='WH-PACK' AND w.is_active=1)
    AND (SELECT COUNT(*) FROM inventory_items WHERE warehouse_id=? AND item_name=? AND lot_number=?)=? THEN 1 ELSE json('PACKAGING_TRANSACTION_CONFLICT') END`).bind(t.id,t.quantity,t.item_name,t.lot_number,ctx.pack.id,t.item_id,t.catalogItemId,ctx.pack.id,t.item_name,t.lot_number,same.length)];
  if(same.length)statements.push(itemFence(db,same[0],ctx.pack.id));
  else statements.push(db.prepare('INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,unit,lot_number,current_qty) VALUES(?,?,?,?,?,?,0)').bind(itemId,ctx.pack.id,t.catalogItemId,t.item_name,t.unit,t.lot_number));
  statements.push(db.prepare('UPDATE inventory_items SET current_qty=current_qty+?,last_movement_at=? WHERE id=?').bind(t.quantity,date,itemId),
   db.prepare(`INSERT INTO inventory_movements(id,movement_type,warehouse_id,item_id,item_name,unit,quantity,lot_number,movement_date,reference_no,notes,created_by_user_id,created_by_name) VALUES(?,'in',?,?,?,?,?,?,?,?,?,?,?)`).bind('MOV-'+crypto.randomUUID(),ctx.pack.id,itemId,t.item_name,t.unit,t.quantity,t.lot_number,date,t.transfer_no,'دریافت شمارش‌شدهٔ محصول آماده در انبار بسته‌بندی',user.id,user.displayName),
   db.prepare("UPDATE warehouse_transfers SET status='received',received_by_user_id=?,received_by_name=?,received_at=CURRENT_TIMESTAMP WHERE id=?").bind(user.id,user.displayName,t.id),
   audit(db,user,'receive_ready',t.id,{status:t.status,quantity:t.quantity},{status:'received',receivedQty:t.quantity,inventoryItemId:itemId}));
  await operation.commit(statements,{id:t.id});return Response.json({documentId:t.id,receivedQty:t.quantity},{status:201});
 },async result=>Response.json({documentId:result.id,replayed:true},{status:201}));
}

// A pending final receipt must use the identity packed into the signed evidence,
// never remap an already-packed output by a mutable display name. Legacy batches
// without ready evidence keep their existing receipt path.
export async function readyPackingOutputPin(db,release){
 if(release.rawSourceType!=='packaging')return null;
 const table=await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='ready_packaging_evidence'").first();if(!table)return null;
 const evidence=await db.prepare('SELECT snapshot_json,product_code FROM ready_packaging_evidence WHERE packaging_batch_id=?').bind(release.sourceRecordId).first();if(!evidence)return null;
 const message='هویت کالای بسته‌بندی یا انبار مقصد تغییر کرده است؛ ابتدا مغایرت مرجع بررسی شود.';
 let snapshot;try{snapshot=JSON.parse(evidence.snapshot_json);}catch{fail(message,409);}
 const expected=snapshot?.output;
 if(!expected?.id||snapshot.productCode!==evidence.product_code||expected.name!==release.itemName||expected.base_unit!==release.unit||snapshot.finalWarehouseId!==release.targetWarehouseId)fail(message,409);
 const catalog=await db.prepare('SELECT id,code,name,base_unit,is_active FROM inventory_catalog WHERE id=?').bind(expected.id).first();
 if(!catalog?.is_active||catalog.code!==expected.code||catalog.name!==expected.name||catalog.base_unit!==expected.base_unit)fail(message,409);
 return{catalog,fence(existingId=''){
  return db.prepare(`SELECT CASE WHEN EXISTS(SELECT 1 FROM inventory_catalog WHERE id=? AND code=? AND name=? AND base_unit=? AND is_active=1)
   AND (SELECT COUNT(*) FROM inventory_catalog WHERE name=? AND base_unit=? AND is_active=1)=1
   AND EXISTS(SELECT 1 FROM warehouses WHERE id=? AND code='WH-FP' AND is_active=1)
   AND (SELECT COUNT(*) FROM inventory_items WHERE warehouse_id=? AND item_name=? AND lot_number=?)=?
   AND (?='' OR EXISTS(SELECT 1 FROM inventory_items WHERE id=? AND warehouse_id=? AND catalog_item_id=? AND item_name=? AND lot_number=? AND unit=?))
   THEN 1 ELSE json('QUALITY_RECEIVE_CONFLICT') END`)
   .bind(expected.id,expected.code,expected.name,expected.base_unit,expected.name,expected.base_unit,release.targetWarehouseId,
    release.targetWarehouseId,release.itemName,release.lotNumber,existingId?1:0,existingId,existingId,release.targetWarehouseId,expected.id,release.itemName,release.lotNumber,release.unit);
 }};
}
