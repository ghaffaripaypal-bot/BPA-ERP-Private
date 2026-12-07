import {isAssemblyStatisticsObservation} from './assembly-statistics-observations.mjs';
import {isReadyProduct,readyProductCodes} from './ready-product-identity.mjs';
import {readyPackagingStatisticsContext,READY_PACKAGING_STATISTICS_MODULE,isReadyPackagingStatisticsManager} from './ready-packaging-statistics.mjs';
import {assemblyConversionStatements,AssemblyInputAuthorityError,assemblyRawStockSql} from './assembly-flow.mjs';
import {ModuleInventoryShortageError} from './module-inventory-error.mjs';
import {reservationStock} from './production-supply.mjs';
import {productionDateKey} from './factory-integrity.mjs';
import {canRecordIndependentStatistics} from './production-record-mode.mjs';
import {activeInventoryConsolidationView,inventoryConsolidationAction} from './inventory-catalog-consolidation.mjs';
const installed=db=>db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='production_consumption_receipts'").first();
const obsoleteSpringId='CAT-DA639947-2';
const canonicalSpringId='CAT-29810109-5';
const compensationStockIdentity='i.id=? AND i.warehouse_id=? AND i.item_name=? AND i.unit=? AND i.lot_number=?';
const appliedSpringRelink=`SELECT a.audit_id FROM ${activeInventoryConsolidationView} a
  JOIN inventory_catalog c ON c.id=a.target_id AND c.code='ET022' AND c.base_unit=a.unit AND c.is_active=1
  JOIN inventory_items i ON i.catalog_item_id=c.id AND i.item_name=a.source_name AND i.unit=a.unit
  WHERE a.source_id=? AND a.source_code='ITM-55B210CF' AND a.target_id=? AND a.target_code='ET022'
    AND a.action=? AND a.unit='عدد' AND ${compensationStockIdentity}
    AND json_extract(CASE WHEN json_valid(a.after_data) THEN a.after_data ELSE '{}' END,'$.sourceId')=a.source_id
    AND json_extract(CASE WHEN json_valid(a.after_data) THEN a.after_data ELSE '{}' END,'$.targetId')=a.target_id
    AND NOT EXISTS(SELECT 1 FROM inventory_catalog WHERE id=a.source_id OR upper(code)=a.source_code)
    AND (SELECT COUNT(*) FROM inventory_catalog WHERE upper(code)='ET022' AND is_active=1)=1
    AND EXISTS(SELECT 1 FROM json_each(CASE WHEN json_valid(a.before_data) THEN a.before_data ELSE '{}' END,'$.lotIds')
      WHERE type='text' AND value=i.id)`;

async function compensationStockFence(db,line,sourceKind){
 const stock=[line.item_id,line.warehouse_id,line.item_name,line.unit,line.lot_number];
 const legacySpring=line.catalog_item_id===obsoleteSpringId&&sourceKind==='canonical_assembly_inputs';
 const oldCatalogExists=legacySpring?" AND EXISTS(SELECT 1 FROM inventory_catalog c WHERE c.id=i.catalog_item_id AND c.code='ITM-55B210CF' AND c.base_unit=i.unit AND c.is_active=1)":'';
 const direct={catalogId:line.catalog_item_id,sql:`SELECT 1 FROM inventory_items i
   WHERE ${compensationStockIdentity} AND i.catalog_item_id=?${oldCatalogExists}`,args:[...stock,line.catalog_item_id]};
 // Immutable receipts keep their original code, while the applied audit identifies
 // which physical stock rows are eligible for compensation under the active code.
 if(!legacySpring||!await db.prepare("SELECT 1 FROM sqlite_master WHERE type='view' AND name=?").bind(activeInventoryConsolidationView).first())return direct;
 const relinkArgs=[obsoleteSpringId,canonicalSpringId,`${inventoryConsolidationAction}:apply`,...stock];
 const relink=await db.prepare(appliedSpringRelink).bind(...relinkArgs).first();
 if(!relink)return direct;
 return {catalogId:canonicalSpringId,sql:appliedSpringRelink+' AND a.audit_id=?',args:[...relinkArgs,relink.audit_id]};
}
export function validateConsumptionPolicy(user,payload,statistics,{managerReadyPackaging=false}={}){
 if(payload.inventoryPolicy===undefined)return;
 if(payload.inventoryPolicy!=='if_available'||!statistics)throw Object.assign(Error('سیاست مصرف فقط برای آمار مستقل معتبر است.'),{status:400});
 if(!canRecordIndependentStatistics(user)&&!(managerReadyPackaging&&isReadyPackagingStatisticsManager(user)))throw Object.assign(Error('مجوز مصرف اختیاری آمار مستقل ندارید.'),{status:403});
}
export async function readConsumption(db,id){
 if(!await installed(db))return null;
 const row=await db.prepare('SELECT * FROM production_consumption_receipts WHERE record_id=? ORDER BY revision DESC LIMIT 1').bind(id).first();if(!row)return null;
 const lines=(await db.prepare('SELECT * FROM production_consumption_lines WHERE receipt_id=? ORDER BY id').bind(row.id).all()).results;
 const history=(await db.prepare('SELECT revision,status,reason,message,source_kind AS sourceKind,source_id AS sourceId,authority_version AS authorityVersion,actor_id AS actorId,actor_name AS actorName,created_at AS at FROM production_consumption_receipts WHERE record_id=? ORDER BY revision').bind(id).all()).results;
 for(const h of history)h.allocations=(await db.prepare('SELECT item_id AS itemId,unit,quantity,lot_number AS lot FROM production_consumption_lines WHERE receipt_id IN(SELECT id FROM production_consumption_receipts WHERE record_id=? AND revision=?) ORDER BY id').bind(id,h.revision).all()).results;
 return {history,status:row.status,reason:row.reason,message:row.message,sourceKind:row.source_kind,sourceId:row.source_id,authorityVersion:row.authority_version,sourceRevision:row.authority_version,schemaVersion:1,revision:row.revision,actorId:row.actor_id,actorName:row.actor_name,at:row.created_at,allocations:lines.map(l=>({itemId:l.item_id,unit:l.unit,quantity:l.quantity,lot:l.lot_number})),receiptId:row.id};
}
export async function attachConsumption(db,records){return Promise.all(records.map(async r=>({...r,consumption:await readConsumption(db,r.id)})));}
async function fence(db,table,excludeId){
 const args=excludeId?[excludeId]:[];
 const columns=(await db.prepare('PRAGMA table_info('+table+')').all()).results.map(c=>c.name);
 const q=`SELECT COALESCE(json_group_array(json_object(${columns.flatMap(c=>["'"+c+"'",'"'+c+'"']).join(',')})),'[]') value FROM (SELECT * FROM ${table} ${excludeId?'WHERE id<>?':''} ORDER BY rowid)`;
 return {q,args,value:(await db.prepare(q).bind(...args).first()).value};
}
export async function statisticsConsumptionSources(db,productId,{restored=new Map()}={}){
 const product=await db.prepare('SELECT id,code,name FROM products WHERE id=? AND is_active=1').bind(productId).first();if(!product||isReadyProduct(product))return [];
 const canonical=new Set((await db.prepare("SELECT m.id FROM module_records m JOIN assembly_record_routes r ON r.record_id=m.id JOIN inventory_items i ON i.id='ASMOUT-'||m.id JOIN assembly_flow_stock_entities link ON link.item_id=i.id AND link.version_id=r.version_id AND link.entity_key=r.entity_key JOIN assembly_flow_entities e ON e.version_id=r.version_id AND e.entity_key=r.entity_key AND e.kind='ready' WHERE m.record_mode='operational' AND m.product_name=? AND m.work_order=''").bind(product.name).all()).results.map(r=>r.id));
 const stocks=(await reservationStock(db)).map(s=>({...s,available:s.available+(restored.get(s.id)||0)}));
 return stocks.filter(s=>s.warehouse_code==='WH-ASSEMBLY'&&s.flow_kind==='ready'&&s.source_product===product.name&&s.id.startsWith('ASMOUT-')&&!s.source_work_order&&s.unit==='عدد'&&s.available>0&&canonical.has(s.id.slice(7))).map(s=>({id:s.id.slice(7),label:s.item_name+' · '+(s.lot_number||'بدون لات'),availableQty:s.available,unit:s.unit,lotNumber:s.lot_number,sourceKind:'canonical_ready_module'}));
}
export async function optionalConsumptionStatements(db,user,p){
 if(!await installed(db))throw Error('OPTIONAL_CONSUMPTION_SCHEMA_REQUIRED');
 const revision=(p.revision??0)+1,id='PCR-'+crypto.randomUUID();
 let status='applied',reason='consumed',message='مصرف مواد ثبت شد',allocations=[],authorityVersion='',sourceKind=p.sourceType==='workflow'?'canonical_ready_module':'canonical_assembly_inputs',sourceId=p.actualConsumptionSource||'';
 const skipped=(why,text)=>{status='skipped';reason=why;message='فقط آمار ثبت شد؛ '+text;};
 const supply=await db.prepare('SELECT revision FROM production_supply_revision WHERE id=1').first();
 const fences=[];
 for(const table of ['assembly_flow_versions','assembly_flow_entities','assembly_flow_inputs','assembly_flow_stock_entities','assembly_module_washes','inventory_catalog','stock_reservations','production_stock_allocations','warehouses','products','cleanroom_material_requests','cleanroom_material_request_lines'])fences.push(await fence(db,table));
 fences.push(await fence(db,'module_records',p.recordId));
 const readyModuleProduct=p.sourceType==='module'&&p.activityType!=='support'?await db.prepare('SELECT code,is_active AS isActive FROM products WHERE name=? AND code IN(SELECT value FROM json_each(?)) LIMIT 1').bind(p.productName,JSON.stringify(readyProductCodes)).first():null;
 if(p.activityType==='support'){status='not_required';reason='no_inputs';message='این فعالیت مصرف مواد ندارد';}
 else if(readyModuleProduct){
  const context=readyPackagingStatisticsContext(readyModuleProduct,'statistics_only');
  const selected=context?.routes.find(row=>row.label===p.moduleName);
  if(!selected||p.actualConsumptionSource||(p.wasteRows||[]).some(row=>!selected.wasteParts?.includes(row.part)))
   throw Object.assign(Error('آمار بسته‌بندی محصول آماده معتبر نیست.'),{status:400});
  const packaging=p.moduleName===READY_PACKAGING_STATISTICS_MODULE;
  status='not_required';reason=packaging?'ready_product_packaging_statistics':'ready_product_activity_statistics';sourceKind=reason;sourceId='';message=packaging?'این ثبت فقط آمار بسته‌بندی است؛ عملیات و مصرف واقعی در بخش بسته‌بندی انجام می‌شود':'فقط آمار فعالیت و کارکرد ثبت شد؛ گردش انبار ندارد';
 }
 else if(p.sourceType==='module'&&isAssemblyStatisticsObservation(p.productName,p.moduleName)){
  if(p.actualConsumptionSource)throw Object.assign(Error('این آمار ماژول منبع مصرف ندارد.'),{status:400});
  status='not_required';reason='assembly_statistics_observation';sourceKind='assembly_statistics_observation';sourceId='';message='فقط آمار مرحله ثبت شد؛ گردش انبار ندارد';
 }
 else if(p.sourceType==='workflow'){
  const product=await db.prepare('SELECT code FROM products WHERE id=? AND is_active=1').bind(p.productId).first();
  if(isReadyProduct(product)){
   if(sourceId)throw Object.assign(Error('این محصول آماده، منبع مصرف مونتاژ ندارد.'),{status:400});
   status='not_required';reason='ready_product_statistics';sourceKind='ready_product_statistics';message='فقط آمار محصول آماده ثبت شد؛ این فرم مصرف مونتاژ یا بسته‌بندی ندارد';
  }
  else if(!sourceId)skipped('source_not_selected','منبع واقعی آماده انتخاب نشده است');
  else{
   const rows=await statisticsConsumptionSources(db,p.productId,{restored:p.restored}),selected=rows.find(r=>r.id===sourceId);
   const source=selected?await db.prepare("SELECT i.*,r.version_id,m.work_date,m.record_mode,m.product_name,m.work_order FROM inventory_items i JOIN module_records m ON i.id='ASMOUT-'||m.id JOIN assembly_record_routes r ON r.record_id=m.id JOIN assembly_flow_stock_entities link ON link.item_id=i.id AND link.version_id=r.version_id AND link.entity_key=r.entity_key JOIN assembly_flow_entities e ON e.version_id=r.version_id AND e.entity_key=r.entity_key AND e.kind='ready' WHERE m.record_mode='operational' AND m.work_order='' AND m.id=?").bind(sourceId).first():null;
   if(!source||productionDateKey(source.work_date)>productionDateKey(p.workDate))skipped('source_unavailable','منبع آماده آزاد و معتبر برای این محصول و تاریخ موجود نیست');
   else if(selected.availableQty<p.totalCount)skipped('insufficient_stock','ماندهٔ آزاد منبع آماده کافی نیست');
   else {authorityVersion=source.version_id;allocations=[{itemId:source.id,warehouseId:source.warehouse_id,itemName:source.item_name,unit:source.unit,quantity:p.totalCount,lot:source.lot_number,catalogItemId:source.catalog_item_id||'',entityKey:''}];fences.push(await fence(db,'assembly_record_routes'));}
  }
 }else{
  try{
   const plan=await assemblyConversionStatements(db,{...p,userId:user.id,userName:user.displayName,captureInputs:true,workOrder:''});
   if(plan===null)skipped('authority_unavailable','مسیر مصرف مصوب و قابل نگاشت موجود نیست');
   else if(Array.isArray(plan)||!plan.allocations.length){status='not_required';reason='no_inputs';message='این فعالیت مصرف مواد ندارد';}
   else {allocations=plan.allocations;authorityVersion=plan.versionId;sourceId=plan.entityKey;}
  }catch(e){if(e instanceof ModuleInventoryShortageError)skipped('insufficient_stock',e.message);else if(e instanceof AssemblyInputAuthorityError)skipped('authority_unavailable',e.message);else throw e;}
 }
 for(const a of allocations.filter(a=>a.itemId.startsWith('CRASM-'))){
  const line=await db.prepare("SELECT l.id FROM cleanroom_material_request_lines l JOIN cleanroom_material_requests r ON r.id=l.request_id WHERE 'CRASM-'||l.id=? AND l.item_name=? AND l.unit=?").bind(a.itemId,a.itemName,a.unit).first();
  if(!line){skipped('source_lineage_unavailable','سند تحویل قطعه با هویت و واحد موجودی تطابق ندارد');break;}
 }
 // The receipt decides inside the SAME transaction as statistics and every MOV.
 // A changed authority/reservation/stock snapshot is a typed skip, never a retry
 // after an uncertain commit. Inventory triggers invalidate supply on deduction.
 const terms=['(SELECT revision FROM production_supply_revision WHERE id=1)=?'],args=[Number(supply?.revision||0)+(p.reversalUpdates||0)];
 for(const f of fences){terms.push('('+f.q+')=?');args.push(...f.args,f.value);}
 const grouped=new Map();for(const a of allocations)grouped.set(a.itemId,(grouped.get(a.itemId)||0)+a.quantity);
 for(const a of allocations){terms.push('EXISTS(SELECT 1 FROM inventory_items WHERE id=? AND warehouse_id=? AND item_name=? AND unit=? AND lot_number=? AND catalog_item_id=? AND current_qty>=?-0.0000001)');args.push(a.itemId,a.warehouseId,a.itemName,a.unit,a.lot,a.catalogItemId,grouped.get(a.itemId));}
 for(const a of allocations.filter(a=>a.rawInput)){
  terms.push(`EXISTS(SELECT 1 FROM inventory_items i WHERE i.id=? AND ${assemblyRawStockSql})`);
  args.push(a.itemId);
 }
 for(const a of allocations.filter(a=>a.entityKey)){terms.push('EXISTS(SELECT 1 FROM assembly_flow_stock_entities WHERE item_id=? AND version_id=? AND entity_key=?)');args.push(a.itemId,authorityVersion,a.entityKey);}
 const condition=status==='applied'?terms.join(' AND '):'1',decisionStatus=status==='applied'?"CASE WHEN "+condition+" THEN 'applied' ELSE 'skipped' END":"'"+status+"'";
 const ss=[db.prepare(`INSERT INTO production_consumption_receipts(id,record_id,source_type,revision,policy,status,reason,message,source_kind,source_id,authority_version,actor_id,actor_name) SELECT ?,?,?,?,'if_available',decision,CASE WHEN decision='skipped' AND ?='applied' THEN 'concurrent_state_changed' ELSE ? END,CASE WHEN decision='skipped' AND ?='applied' THEN 'فقط آمار ثبت شد؛ موجودی، رزرو یا مرجع مصرف هم‌زمان تغییر کرده است' ELSE ? END,?,?,?,?,? FROM (SELECT ${decisionStatus} decision)`).bind(id,p.recordId,p.sourceType,revision,status,reason,status,message,sourceKind,sourceId,authorityVersion,user.id,user.displayName,...(status==='applied'?args:[]))];
 // Persist the concurrency reason and message with the decision.
 // allocations exist only if the persisted decision is applied.
 for(const a of allocations){const mov='PCMOV-'+crypto.randomUUID(),asc='PCASC-'+crypto.randomUUID();
  ss.push(db.prepare(`INSERT INTO production_consumption_lines(id,receipt_id,item_id,warehouse_id,item_name,unit,quantity,lot_number,catalog_item_id,entity_key,movement_id,assembly_consumption_id) SELECT ?,?,?,?,?,?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM production_consumption_receipts WHERE id=? AND status='applied')`).bind('PCL-'+crypto.randomUUID(),id,a.itemId,a.warehouseId,a.itemName,a.unit,a.quantity,a.lot,a.catalogItemId,a.entityKey,mov,asc,id),db.prepare("UPDATE inventory_items SET current_qty=current_qty-?,last_movement_at=? WHERE id=? AND EXISTS(SELECT 1 FROM production_consumption_receipts WHERE id=? AND status='applied')").bind(a.quantity,p.workDate,a.itemId,id),db.prepare(`INSERT INTO inventory_movements(id,movement_type,warehouse_id,item_id,item_name,unit,quantity,lot_number,movement_date,reference_no,notes,created_by_user_id,created_by_name) SELECT ?,'production_consume',?,?,?,?,?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM production_consumption_receipts WHERE id=? AND status='applied')`).bind(mov,a.warehouseId,a.itemId,a.itemName,a.unit,-a.quantity,a.lot,p.workDate,p.recordId,'مصرف واقعی اختیاری آمار مستقل؛ سند '+id,user.id,user.displayName,id));
  ss.push(db.prepare("INSERT INTO assembly_consumptions(id,workflow_record_id,production_order_id,cleanroom_request_id,request_line_id,item_name,unit,quantity,created_by_user_id,created_by_name) SELECT ?,?,r.production_order_id,r.id,l.id,l.item_name,l.unit,?,?,? FROM cleanroom_material_request_lines l JOIN cleanroom_material_requests r ON r.id=l.request_id WHERE 'CRASM-'||l.id=? AND EXISTS(SELECT 1 FROM production_consumption_receipts WHERE id=? AND status='applied')").bind(asc,p.recordId,a.quantity,user.id,user.displayName,a.itemId,id));
 }
 ss.push(db.prepare("INSERT INTO audit_events(id,area,action,entity_type,entity_id,summary,after_data,created_by_user_id,created_by_name) SELECT ?,'production','optional_consumption',?,?,message,json_object('receiptId',id,'status',status,'reason',reason),?,? FROM production_consumption_receipts WHERE id=?").bind(crypto.randomUUID(),p.sourceType,p.recordId,user.id,user.displayName,id));
 return ss;
}
export async function reviseConsumptionStatements(db,user,p,{cancel=false}={}){
 const previous=await readConsumption(db,p.recordId);
 if(!previous||previous.status!=='applied')return [];
 if(!canRecordIndependentStatistics(user))throw Object.assign(Error('مجوز اصلاح مصرف آمار مستقل ندارید.'),{status:403});
 const lines=(await db.prepare('SELECT * FROM production_consumption_lines WHERE receipt_id=? ORDER BY id').bind(previous.receiptId).all()).results;
 const reverseId='PCR-'+crypto.randomUUID(),restored=new Map(),priorSpringCatalogIds=[];
 const ss=[db.prepare("SELECT CASE WHEN (SELECT id FROM production_consumption_receipts WHERE record_id=? ORDER BY revision DESC LIMIT 1)=? THEN 1 ELSE json('PRODUCTION_REVISION_CONFLICT') END").bind(p.recordId,previous.receiptId),db.prepare("INSERT INTO production_consumption_receipts(id,record_id,source_type,revision,policy,status,reason,message,source_kind,source_id,authority_version,actor_id,actor_name) VALUES(?,?,?,?,'if_available','reversed','compensated','مصرف قبلی با سند جبرانی برگشت شد',?,?,?,?,?)").bind(reverseId,p.recordId,p.sourceType,previous.revision+1,previous.sourceKind,previous.sourceId,previous.authorityVersion,user.id,user.displayName)];
 for(const l of lines){const mov='PCMOV-'+crypto.randomUUID();restored.set(l.item_id,(restored.get(l.item_id)||0)+l.quantity);
  const source=await compensationStockFence(db,l,previous.sourceKind);
  priorSpringCatalogIds.push(source.catalogId);
  ss.push(db.prepare(`SELECT CASE WHEN EXISTS(${source.sql}) THEN 1 ELSE json('PRODUCTION_REVISION_CONFLICT') END`).bind(...source.args),db.prepare('UPDATE inventory_items SET current_qty=current_qty+?,last_movement_at=? WHERE id=?').bind(l.quantity,p.workDate,l.item_id),db.prepare('INSERT INTO production_consumption_lines(id,receipt_id,item_id,warehouse_id,item_name,unit,quantity,lot_number,catalog_item_id,entity_key,movement_id) VALUES(?,?,?,?,?,?,?,?,?,?,?)').bind('PCL-'+crypto.randomUUID(),reverseId,l.item_id,l.warehouse_id,l.item_name,l.unit,l.quantity,l.lot_number,l.catalog_item_id,l.entity_key,mov),db.prepare("INSERT INTO inventory_movements(id,movement_type,warehouse_id,item_id,item_name,unit,quantity,lot_number,movement_date,reference_no,notes,created_by_user_id,created_by_name) VALUES(?,'production_consume',?,?,?,?,?,?,?,?,?,?,?)").bind(mov,l.warehouse_id,l.item_id,l.item_name,l.unit,l.quantity,l.lot_number,p.workDate,p.recordId,'برگشت مصرف آمار مستقل؛ سند '+reverseId,user.id,user.displayName));
  ss.push(db.prepare("INSERT INTO assembly_consumptions(id,workflow_record_id,production_order_id,cleanroom_request_id,request_line_id,item_name,unit,quantity,created_by_user_id,created_by_name) SELECT ?,workflow_record_id,production_order_id,cleanroom_request_id,request_line_id,item_name,unit,-quantity,?,? FROM assembly_consumptions WHERE id=?").bind('PCASC-'+crypto.randomUUID(),user.id,user.displayName,l.assembly_consumption_id));
 }
 ss.push(db.prepare("INSERT INTO audit_events(id,area,action,entity_type,entity_id,summary,after_data,created_by_user_id,created_by_name) VALUES(?,'production','reverse_optional_consumption',?,?,'برگشت دقیق مصرف پیشین',?,?,?)").bind(crypto.randomUUID(),p.sourceType,p.recordId,JSON.stringify({receiptId:reverseId,reverses:previous.receiptId}),user.id,user.displayName));
 if(!cancel)ss.push(...await optionalConsumptionStatements(db,user,{...p,actualConsumptionSource:p.sourceType==='workflow'?previous.sourceId:undefined,restored,priorSpringCatalogIds,reversalUpdates:lines.length,revision:previous.revision+1}));
 return ss;
}
