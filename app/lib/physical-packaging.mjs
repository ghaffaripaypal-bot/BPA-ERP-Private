import {stockResultGuard} from './stock-transaction-guard.mjs';
import {PHYSICAL_PACKAGING_VERSION} from './physical-packaging-policy.mjs';
import {calculateHandoffLabelQuantity} from './assembly-label-handoff.mjs';
import {calculatePackagingConsumption,packagingMaterialKind} from './packaging-consumption.mjs';
import {beginOperation} from './operation-guard.mjs';
import {actualDateError,productionDateKey} from './factory-integrity.mjs';
import {cartonWarehouseCustody} from './packaging-custody.mjs';
import {inboundInvoiceText} from './inbound-invoice.mjs';
export class PhysicalPackingError extends Error{constructor(message,status=400){super(message);this.status=status;}}
const fail=(m,s=400)=>{throw new PhysicalPackingError(m,s);};
export function cartonStageInsert(db,batchId,count,recipe){return db.prepare('INSERT INTO packaging_carton_stages(packaging_batch_id,flow_version,recipe_json,declared_qty) VALUES(?,?,?,?)').bind(batchId,PHYSICAL_PACKAGING_VERSION,JSON.stringify(recipe),count);}
export async function hasCartonStage(db,batchId){
 const table=await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='packaging_carton_stages'").first();
 return table?await db.prepare('SELECT packaging_batch_id FROM packaging_carton_stages WHERE packaging_batch_id=?').bind(batchId).first():null;
}
export async function physicalPackagingData(db,user,warehouseIds=[]){
 const rows=(await db.prepare(`WITH recent_completed AS (
  SELECT b.id FROM packaging_carton_stages s JOIN packaging_batches b ON b.id=s.packaging_batch_id
  WHERE s.completed_at<>'' ORDER BY b.created_at DESC,b.id LIMIT 200
 )
 SELECT s.*,b.batch_no AS batchNo,b.product_name AS productName,b.final_lot AS finalLot,b.bom_revision_id AS bomRevisionId,b.bom_revision_no AS bomRevisionNo
 FROM packaging_carton_stages s JOIN packaging_batches b ON b.id=s.packaging_batch_id
 WHERE s.completed_at='' OR b.id IN (SELECT id FROM recent_completed)
 ORDER BY b.created_at DESC,b.id`).all()).results;
 const items=(await db.prepare(`SELECT i.id,i.warehouse_id AS warehouseId,i.catalog_item_id AS catalogItemId,i.item_name AS itemName,i.lot_number AS lotNumber,i.unit,i.current_qty AS currentQty,c.code AS catalogCode,w.name AS warehouseName
 FROM inventory_items i JOIN warehouses w ON w.id=i.warehouse_id AND w.is_active=1 JOIN inventory_catalog c ON c.id=i.catalog_item_id AND c.is_active=1 WHERE i.current_qty>0 ORDER BY w.name,i.item_name,i.lot_number`).all()).results.filter(i=>warehouseIds.includes(i.warehouseId));
 const custody=await cartonWarehouseCustody(db,user.id);
 return {flowVersion:PHYSICAL_PACKAGING_VERSION,canRecord:Boolean(custody&&warehouseIds.includes(custody.id)),items,batches:rows.map(row=>{const {recipe_json,...r}=row;let recipe;try{recipe=JSON.parse(recipe_json);}catch{recipe={lines:[],error:'سند مصرف مرحله کارتن خوانا نیست.'};}return {...r,recipe};})};
}
function fence(db,row){return db.prepare(`SELECT CASE WHEN EXISTS(SELECT 1 FROM packaging_carton_stages WHERE packaging_batch_id=? AND flow_version=? AND recipe_json=? AND declared_qty=? AND received_qty IS ? AND received_at=? AND completed_at='') THEN 1 ELSE json('PACKAGING_TRANSACTION_CONFLICT') END`).bind(row.packaging_batch_id,row.flow_version,row.recipe_json,row.declared_qty,row.received_qty,row.received_at);}
const audit=(db,user,action,id,data)=>db.prepare(`INSERT INTO audit_events(id,area,action,entity_type,entity_id,summary,after_data,created_by_user_id,created_by_name) VALUES(?,'packaging',?,'packaging_carton',?,?,?, ?,?)`).bind('AUD-'+crypto.randomUUID(),action,id,action==='receive_carton'?'دریافت شمارش‌شده توسط قوام‌زاده':'تکمیل کارتن و ورود محصول نهایی',JSON.stringify(data),user.id,user.displayName);
export async function recordPhysicalPackaging(db,user,input,request,{canUseWarehouse=async(_warehouseId)=>false}={}){
 if(user.id!=='usr-ghavamzadeh')fail('دریافت و تکمیل کارتن فقط برای قوام‌زاده فعال است.',403);
 const custody=await cartonWarehouseCustody(db,user.id);
 if(!custody||!await canUseWarehouse(custody.id))return Response.json({error:'مجوز یا هویت انبار محصول نهایی معتبر نیست.'},{status:403});
 const row=await db.prepare(`SELECT s.*,b.final_lot,b.product_name,b.batch_no,b.packaging_date,q.id AS release_id,q.target_warehouse_id,q.item_name,q.unit,q.lot_number,q.status AS release_status FROM packaging_carton_stages s JOIN packaging_batches b ON b.id=s.packaging_batch_id JOIN quality_releases q ON q.source_type='packaging' AND q.source_record_id=b.id WHERE s.packaging_batch_id=?`).bind(String(input.batchId||'')).first();
 if(!row)return Response.json({error:'بچ آمادهٔ دریافت یا تکمیل کارتن موجود نیست.'},{status:409});
 if(row.target_warehouse_id!==custody.id)return Response.json({error:'این بچ به انبار محصول نهایی تحت مسئولیت شما تعلق ندارد.'},{status:403});
 const operation=await beginOperation(db,request,user.id,'packaging:carton:'+input.action,input);
 return operation.run(async()=>{
  try {
  if(input.flowVersion!==PHYSICAL_PACKAGING_VERSION)return Response.json({error:'فرم بسته‌بندی تغییر کرده است؛ صفحه را تازه کنید.'},{status:409});
  if(row.completed_at||row.release_status==='received')fail('بچ آمادهٔ دریافت یا تکمیل کارتن موجود نیست.',409);
  if(input.action==='receive-carton'){
   if(row.received_at)fail('این بچ قبلاً شمارش و دریافت شده است.',409);
   const qty=input.receivedQty,reason=String(input.discrepancyReason||'').trim();
   if(!Number.isSafeInteger(qty)||qty<=0||qty>row.declared_qty)fail('تعداد واقعی باید صحیح، بیشتر از صفر و حداکثر برابر تعداد تحویلی باشد.');
   if(qty!==row.declared_qty&&!reason)fail('علت رفع مغایرت با دانش الزامی است.');
   const targetFence=db.prepare(`SELECT CASE WHEN EXISTS(
     SELECT 1 FROM quality_releases q JOIN warehouses w ON w.id=q.target_warehouse_id
     WHERE q.id=? AND q.source_type='packaging' AND q.source_record_id=? AND q.status=?
       AND w.id=? AND w.code='WH-FP' AND w.is_active=1 AND w.keeper_user_id=?
    ) THEN 1 ELSE json('PACKAGING_TRANSACTION_CONFLICT') END`).bind(row.release_id,row.packaging_batch_id,row.release_status,custody.id,user.id);
   await operation.commit([fence(db,row),targetFence,db.prepare(`UPDATE packaging_carton_stages SET received_qty=?,discrepancy_reason=?,received_by_user_id=?,received_by_name=?,received_at=CURRENT_TIMESTAMP WHERE packaging_batch_id=?`).bind(qty,reason,user.id,user.displayName,row.packaging_batch_id),audit(db,user,'receive_carton',row.packaging_batch_id,{declaredQty:row.declared_qty,receivedQty:qty,reason})],{id:row.packaging_batch_id});
   return Response.json({documentId:row.packaging_batch_id},{status:201});
  }
  if(input.action!=='complete-carton'||!row.received_at||row.received_qty===null)fail('ابتدا دریافت واقعی شمارش‌شده را ثبت کنید.',409);
  if(!Number.isSafeInteger(row.received_qty)||row.received_qty<=0)fail('تعداد دریافت‌شده برای ساخت Lot محصول نهایی باید عدد صحیح بیشتر از صفر باشد.');
  const invoiceNo=inboundInvoiceText(input.invoiceNo);
  const invalid=actualDateError(input.completionDate,row.packaging_date);if(invalid)fail(invalid);const date=productionDateKey(input.completionDate);
  let recipe;try{recipe=JSON.parse(row.recipe_json);}catch{fail('نسخهٔ مصرف مرحله کارتن خوانا نیست.',409);}
  const catalog=(await db.prepare('SELECT id,code,name,base_unit AS baseUnit,is_active AS isActive FROM inventory_catalog').all()).results;
  const policyRows=(await db.prepare('SELECT line_id,policy FROM el009_line_policy').all()).results,policyById=new Map(policyRows.map(p=>[p.line_id,p.policy]));
  const lines=(recipe.lines||[]).map(line=>({...line,bomRevisionId:line.bomRevisionId||recipe.bomRevisionId||row.bom_revision_id,el009LinePolicy:policyById.get(line.id)}));if(!lines.some(l=>packagingMaterialKind(l)==='carton'))fail('ردیف واقعی کارتن در BOM این بچ مشخص نیست؛ مرجع محصول را تکمیل کنید.',409);const calculated=calculatePackagingConsumption(lines,row.received_qty);
  if(!input.materials||typeof input.materials!=='object'||Array.isArray(input.materials)||Object.keys(input.materials).length!==(row.received_qty?lines.length:0))fail('همه اقلام کارتن را به موجودی واقعی متصل کنید.');
  const selected=[];
  for(const line of row.received_qty?lines:[]){
   const label=calculated.quantities[line.id]===undefined?calculateHandoffLabelQuantity(line,row.received_qty,catalog,row.product_name):null;
   const qty=calculated.quantities[line.id]??label.quantity;
   const item=await db.prepare(`SELECT i.*,c.code AS catalogCode,c.is_active AS catalogActive,c.base_unit AS baseUnit FROM inventory_items i JOIN warehouses w ON w.id=i.warehouse_id AND w.is_active=1 LEFT JOIN inventory_catalog c ON c.id=i.catalog_item_id WHERE i.id=?`).bind(String(input.materials[line.id]||'')).first();
   if(!item||!await canUseWarehouse(item.warehouse_id)||!item.catalogActive||item.unit!==item.baseUnit||item.unit!==(catalog.find(c=>c.id===line.catalogItemId)?.baseUnit||line.unit)||Number(item.current_qty)<qty)fail(`موجودی یا مجوز انبار قلم «${line.itemName}» کافی نیست.`);
   if(line.catalogItemId?item.catalog_item_id!==line.catalogItemId:line.itemCode?item.catalogCode!==line.itemCode:item.item_name!==line.itemName)fail(`هویت قلم «${line.itemName}» با BOM ثبت‌شده تطبیق ندارد.`);
   selected.push({line,item,qty,...(label?.conversion?{conversion:label.conversion,amountApproval:label.amountApproval||null}:{})});
  }
  const target=await db.prepare("SELECT id FROM warehouses WHERE id=? AND code='WH-FP' AND is_active=1").bind(row.target_warehouse_id).first();
  if(!target||!await canUseWarehouse(target.id))fail('مجوز یا هویت انبار محصول نهایی معتبر نیست.',403);
  const output=recipe.output;
  const outputs=output?.id?catalog.filter(c=>c.id===output.id&&c.isActive&&c.name===row.item_name&&c.baseUnit===row.unit&&c.code===output.code):catalog.filter(c=>c.isActive&&c.name===row.item_name&&c.baseUnit===row.unit);
  if(outputs.length!==1)fail('نگاشت یکتای محصول نهایی مشخص نیست؛ مرجع محصول را تکمیل کنید.',409);
  const outputId=outputs[0].id,existing=(await db.prepare('SELECT id,item_name,catalog_item_id,unit FROM inventory_items WHERE warehouse_id=? AND lot_number=? AND (item_name=? OR catalog_item_id=?)').bind(target.id,row.lot_number,row.item_name,outputId).all()).results;
  if(existing.length>1||existing.some(i=>i.item_name!==row.item_name||i.catalog_item_id!==outputId||i.unit!==row.unit))fail('هویت محصول نهایی و لات چندمعناست.',409);
  const itemId=existing[0]?.id||'ITEM-'+crypto.randomUUID(),statements=[fence(db,row),db.prepare(`SELECT CASE WHEN EXISTS(SELECT 1 FROM quality_releases WHERE id=? AND source_type='packaging' AND source_record_id=? AND target_warehouse_id=? AND item_name=? AND unit=? AND lot_number=? AND status=?) AND EXISTS(SELECT 1 FROM warehouses WHERE id=? AND code='WH-FP' AND is_active=1) AND EXISTS(SELECT 1 FROM inventory_catalog WHERE id=? AND code=? AND name=? AND base_unit=? AND is_active=1) AND (SELECT COUNT(*) FROM inventory_items WHERE warehouse_id=? AND lot_number=? AND (item_name=? OR catalog_item_id=?))=? THEN 1 ELSE json('PACKAGING_TRANSACTION_CONFLICT') END`).bind(row.release_id,row.packaging_batch_id,target.id,row.item_name,row.unit,row.lot_number,row.release_status,target.id,outputId,outputs[0].code,row.item_name,row.unit,target.id,row.lot_number,row.item_name,outputId,existing.length)];
  const required=new Map();for(const s of selected)required.set(s.item.id,(required.get(s.item.id)||0)+s.qty);
  const warehouseIds=new Set([target.id,...selected.map(s=>s.item.warehouse_id)]);
  for(const id of warehouseIds)statements.push(db.prepare("SELECT CASE WHEN EXISTS(SELECT 1 FROM warehouses WHERE id=? AND keeper_user_id=? AND is_active=1) THEN 1 ELSE json('PACKAGING_TRANSACTION_CONFLICT') END").bind(id,user.id));
  const aggregate=new Map();for(const s of selected){const key=JSON.stringify([s.item.warehouse_id,s.item.item_name]);aggregate.set(key,(aggregate.get(key)||0)+s.qty);}
  for(const [key,qty]of aggregate){const [wh,name]=JSON.parse(key);statements.push(db.prepare(`SELECT CASE WHEN (SELECT COALESCE(SUM(current_qty),0) FROM inventory_items WHERE warehouse_id=? AND item_name=?)-(SELECT COALESCE(SUM(MAX(quantity-fulfilled_qty,0)),0) FROM stock_reservations WHERE warehouse_id=? AND item_name=? AND status='active')>=? THEN 1 ELSE json('PACKAGING_TRANSACTION_CONFLICT') END`).bind(wh,name,wh,name,qty));}
  for(const s of selected)if(String(s.item.catalogCode||'').toUpperCase()==='EL009')statements.push(db.prepare("SELECT CASE WHEN EXISTS(SELECT 1 FROM el009_line_policy WHERE line_id=? AND policy=?) THEN 1 ELSE json('PACKAGING_TRANSACTION_CONFLICT') END").bind(s.line.id,s.line.el009LinePolicy));
  for(const [id,qty]of required)statements.push(db.prepare(`SELECT CASE WHEN EXISTS(SELECT 1 FROM inventory_items WHERE id=? AND current_qty>=?) THEN 1 ELSE json('PACKAGING_TRANSACTION_CONFLICT') END`).bind(id,qty));
  for(const {line,item,qty}of selected)statements.push(db.prepare(`SELECT CASE WHEN EXISTS(SELECT 1 FROM inventory_items i JOIN warehouses w ON w.id=i.warehouse_id JOIN inventory_catalog c ON c.id=i.catalog_item_id WHERE i.id=? AND i.warehouse_id=? AND i.catalog_item_id=? AND i.item_name=? AND i.lot_number=? AND i.unit=? AND c.code=? AND c.is_active=1 AND c.base_unit=i.unit AND w.is_active=1) THEN 1 ELSE json('PACKAGING_TRANSACTION_CONFLICT') END`).bind(item.id,item.warehouse_id,item.catalog_item_id,item.item_name,item.lot_number,item.unit,item.catalogCode),db.prepare('UPDATE inventory_items SET current_qty=ROUND(current_qty-?,6),last_movement_at=? WHERE id=?').bind(qty,date,item.id),db.prepare(`INSERT INTO packaging_carton_consumptions(id,packaging_batch_id,bom_line_id,inventory_item_id,warehouse_id,item_name,lot_number,unit,quantity) VALUES(?,?,?,?,?,?,?,?,?)`).bind('PCC-'+crypto.randomUUID(),row.packaging_batch_id,line.id,item.id,item.warehouse_id,item.item_name,item.lot_number,item.unit,qty),db.prepare('INSERT INTO packaging_consumptions(id,packaging_batch_id,bom_line_id,inventory_item_id,item_name,lot_number,unit,quantity) VALUES(?,?,?,?,?,?,?,?)').bind('PKC-'+crypto.randomUUID(),row.packaging_batch_id,line.id,item.id,item.item_name,item.lot_number,item.unit,qty),movement(db,user,item.warehouse_id,item.id,item.item_name,item.unit,qty,item.lot_number,date,row.batch_no,'out','مصرف مرحله کارتن قوام‌زاده'));
  if(!existing.length)statements.push(db.prepare('INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,unit,lot_number,current_qty) VALUES(?,?,?,?,?,?,0)').bind(itemId,target.id,outputId,row.item_name,row.unit,row.lot_number));
  else statements.push(db.prepare(`SELECT CASE WHEN EXISTS(SELECT 1 FROM inventory_items WHERE id=? AND warehouse_id=? AND catalog_item_id=? AND item_name=? AND unit=? AND lot_number=?) THEN 1 ELSE json('PACKAGING_TRANSACTION_CONFLICT') END`).bind(itemId,target.id,outputId,row.item_name,row.unit,row.lot_number));
  statements.push(stockResultGuard(db,itemId,target.id,row.received_qty),db.prepare('UPDATE inventory_items SET current_qty=current_qty+?,last_movement_at=? WHERE id=?').bind(row.received_qty,date,itemId),movement(db,user,target.id,itemId,row.item_name,row.unit,row.received_qty,row.lot_number,date,row.batch_no,'in','تکمیل کارتن؛ دریافت شمارش‌شده قوام‌زاده',invoiceNo),db.prepare(`UPDATE quality_releases SET quantity=?,status='received',received_by_user_id=?,received_by_name=?,received_at=CURRENT_TIMESTAMP WHERE id=?`).bind(row.received_qty,user.id,user.displayName,row.release_id),db.prepare("UPDATE packaging_batches SET carton_consumed_qty=?,status='received' WHERE id=?").bind(calculated.cartonConsumedQty,row.packaging_batch_id),db.prepare(`UPDATE packaging_carton_stages SET completed_at=CURRENT_TIMESTAMP,completion_date=?,completed_by_user_id=?,completed_by_name=?,carton_consumed_qty=? WHERE packaging_batch_id=?`).bind(date,user.id,user.displayName,calculated.cartonConsumedQty,row.packaging_batch_id),audit(db,user,'complete_carton',row.packaging_batch_id,{receivedQty:row.received_qty,materials:selected,outputInventoryItemId:itemId}));
  await operation.commit(statements,{id:row.packaging_batch_id});return Response.json({documentId:row.packaging_batch_id},{status:201});
  }catch(error){if(error instanceof PhysicalPackingError)return Response.json({error:error.message},{status:error.status});throw error;}
 },async r=>Response.json({documentId:r.id,replayed:true},{status:201}));
}
function movement(db,user,warehouse,item,name,unit,qty,lot,date,ref,type,notes,invoiceNo=''){
 return db.prepare(`INSERT INTO inventory_movements(id,movement_type,warehouse_id,item_id,item_name,unit,quantity,lot_number,movement_date,reference_no,notes,created_by_user_id,created_by_name${invoiceNo?',invoice_no':''})
  VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?${invoiceNo?',?':''})`).bind('MOV-'+crypto.randomUUID(),type,warehouse,item,name,unit,qty,lot,date,ref,notes,user.id,user.displayName,...(invoiceNo?[invoiceNo]:[]));
}
