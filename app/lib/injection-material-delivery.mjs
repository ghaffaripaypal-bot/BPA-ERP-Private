import {settledUndeliveredSql} from './injection-material-settlement.mjs';
import {compareExactQuantity,exactQuantityDifference} from './purchase-receipts.mjs';

// Raw-warehouse master codes for Z20PE and ABS softeners, in their catalog unit.
export const softenerCatalogPredicate = "c.is_active=1 AND c.code IN ('EAS110','EM030')";

// A blank opening count records physical stock. Keep it out of delivery without
// treating unrelated legacy or production-return rows with a blank lot as counts.
export const unassignedOpeningLotSql = `CASE WHEN trim(i.lot_number)='' THEN EXISTS (
 SELECT 1 FROM inventory_count_history h JOIN inventory_counts n ON n.id=h.count_id
 JOIN inventory_movements m ON m.reference_no=n.count_no AND m.warehouse_id=n.warehouse_id
 WHERE h.action='manual_adjustment' AND n.status='approved' AND m.movement_type='count_adjustment_in'
  AND m.warehouse_id=i.warehouse_id AND m.item_id=i.id AND m.lot_number=''
  AND CASE WHEN json_valid(h.detail) THEN json_extract(h.detail,'$.firstStock')=1
   AND json_extract(h.detail,'$.itemId')=i.id ELSE 0 END
 ) ELSE 0 END`;

export const rawAssignedCatalog = `FROM warehouse_catalog_assignments a JOIN warehouses w ON w.id=a.warehouse_id
 JOIN inventory_catalog c ON c.id=a.catalog_item_id
 WHERE w.code='WH-RAW' AND w.is_active=1 AND c.is_active=1 AND trim(c.code)<>''
 AND EXISTS(SELECT 1 FROM master_definitions m WHERE m.category='material' AND m.is_active=1 AND m.name=c.name)
 AND lower(replace(replace(c.base_unit,' ',''),'‌','')) IN ('g','gr','gram','grams','گرم','kg','kilogram','kilograms','کیلوگرم','کیلو')`;

const invalid=message=>{throw Error('INJECTION_INPUT:'+message);};
const gramUnits=new Set(['g','gr','gram','grams','گرم']);
const kilogramUnits=new Set(['kg','kilogram','kilograms','کیلوگرم','کیلو']);
const normalizedMassUnit=unit=>String(unit).trim().toLowerCase().replace(/[\s‌]/g,'');
export function isInjectionMassUnit(unit){
 const normalized=normalizedMassUnit(unit);
 return gramUnits.has(normalized)||kilogramUnits.has(normalized);
}
export function shiftMass(value,exponent){const [base,power='0']=String(value).split('e');return Number(`${base}e${Number(power)+exponent}`);}
export function deliveryAmount(value,label){
 if(value===null||value===undefined||typeof value==='boolean'||String(value).trim()==='')invalid(`${label} را صریح وارد کنید.`);
 const text=String(value).trim().replace(/[۰-۹]/g,c=>String(c.charCodeAt(0)-0x6f0)).replace(/[٠-٩]/g,c=>String(c.charCodeAt(0)-0x660)).replace('٫','.');
 if(!/^(?:\d+\.?\d*|\.\d+)$/.test(text))invalid(`${label} معتبر نیست.`);
 const n=Number(text);if(!Number.isFinite(n)||n<0||n>1e9)invalid(`${label} معتبر نیست.`);return n;
}
export function stockQuantity(grams,unit){
 const normalized=normalizedMassUnit(unit);
 if(gramUnits.has(normalized))return grams;
 if(kilogramUnits.has(normalized))return shiftMass(grams,-3);
 invalid('واحد موجودی باید گرم یا کیلوگرم باشد.');
}
export async function deliverInjectionMaterial(d1,current,payload,user,key){
 const kg=deliveryAmount(payload.deliveredKg,'وزن واقعی مواد (کیلوگرم)'),grams=deliveryAmount(payload.deliveredColorGrams,'وزن واقعی رنگ (گرم)');
 const colorId=String(payload.colorItemId??'').trim();
 const requestedCatalogId=String(current.requestedMaterialCatalogId??'');
 const submittedMaterialId=String(payload.materialItemId??'').trim();
 const materialId=current.materialItemId||submittedMaterialId;
 const sameMaterial=requestedCatalogId?submittedMaterialId===materialId:!submittedMaterialId||submittedMaterialId===materialId;
 if(!kg||kg>Number(current.approvedKg))invalid('وزن تحویل مواد باید مثبت و حداکثر مقدار تأییدشده باشد.');
 if(grams>0&&!colorId)invalid('ردیف واقعی موجودی رنگ را انتخاب کنید.');
 if(grams===0&&colorId)invalid('برای تحویل بدون رنگ، انتخاب موجودی رنگ را خالی کنید.');
 if(colorId&&colorId===materialId)invalid('موجودی رنگ و ماده باید ردیف‌های مستقل باشند.');
 const hasSoftener=Object.hasOwn(payload,'deliveredSoftenerGrams');
 const softenerGrams=hasSoftener?deliveryAmount(payload.deliveredSoftenerGrams,'وزن واقعی نرم‌کننده (گرم)'):null;
 const softenerId=String(payload.softenerItemId??'').trim();
 if(Boolean(softenerGrams)!==Boolean(softenerId))invalid('برای وزن مثبت نرم‌کننده یک ردیف انبار و برای تحویل صفر گزینهٔ خالی را انتخاب کنید.');
 if(softenerId && [materialId,colorId].includes(softenerId))invalid('ردیف موجودی ماده، رنگ و نرم‌کننده باید جدا باشد.');
 if(current.status!=='approved'){
  if(sameMaterial&&key&&key===current.deliveryRequestKey&&user.id===current.deliveryUserId&&kg===Number(current.deliveryOriginalKg)&&grams===current.deliveredColorGrams&&colorId===current.deliveredColorItemId
    &&softenerGrams===(current.deliveredSoftenerGrams??null)&&softenerId===(current.deliveredSoftenerItemId??''))return true;
  throw Error('INJECTION_DELIVERY_CONFLICT');
 }
 if(current.undeliveredSettled)throw Error('INJECTION_DELIVERY_CONFLICT');
 if(!materialId||!sameMaterial)invalid('ردیف واقعی موجودی ماده برای همین درخواست را انتخاب کنید.');
 if(Number(current.softenerWeightGrams)>0&&!hasSoftener)invalid('وزن واقعی نرم‌کننده را به گرم وارد کنید؛ برای تحویل بدون نرم‌کننده صفر بزنید.');
 const hasReturnOrigins=Boolean(await d1.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='injection_return_stock_origins'").first());
 const readStock=id=>d1.prepare(`SELECT i.id,i.item_name as itemName,i.lot_number as lotNumber,i.current_qty as currentQty,i.warehouse_id as warehouseId,i.unit,i.catalog_item_id as catalogItemId, EXISTS(SELECT 1 FROM inventory_catalog c WHERE c.id=i.catalog_item_id AND ${softenerCatalogPredicate}) AS isSoftener,
 ${unassignedOpeningLotSql} AS unassignedOpeningLot
 ${hasReturnOrigins?', (SELECT return_audit_id FROM injection_return_stock_origins o WHERE o.item_id=i.id) AS returnOriginId':''}
 FROM inventory_items i JOIN warehouses w ON w.id=i.warehouse_id WHERE i.id=? AND w.code='WH-RAW' AND w.is_active=1`).bind(id).first();
 const material=await readStock(materialId),color=grams>0?await readStock(colorId):null;
 if(!material||(grams>0&&!color))invalid('موجودی فعال مواد یا رنگ در انبار مواد اولیه پیدا نشد.');
 if(requestedCatalogId){
  const catalog=await d1.prepare(`SELECT c.base_unit AS unit ${rawAssignedCatalog} AND c.id=? AND w.id=?`).bind(requestedCatalogId,material.warehouseId).first();
  if(!catalog||material.catalogItemId!==requestedCatalogId||material.unit!==catalog.unit||!String(material.lotNumber||'').trim())
   invalid('Lot واقعی و هم‌واحد همین شناسنامه را در انبار مواد اولیه انتخاب کنید.');
 }
 const rows=[{stock:material,quantity:stockQuantity(shiftMass(kg,3),material.unit),label:'تحویل مواد برای برنامه تزریق'}];
 if(color)rows.push({stock:color,quantity:stockQuantity(grams,color.unit),label:'تحویل رنگ برای برنامه تزریق'});
 const softener=softenerGrams>0?await readStock(softenerId):null;
 if(softenerGrams>0&&!softener?.isSoftener)invalid('ردیف فعال نرم‌کننده در انبار مواد اولیه پیدا نشد.');
 if(softener)rows.push({stock:softener,quantity:stockQuantity(softenerGrams,softener.unit),label:'تحویل نرم‌کننده برای برنامه تزریق'});
 if(rows.some(({stock})=>stock.unassignedOpeningLot))invalid('برای تحویل از ماندهٔ اولیه، ردیف دارای Lot واقعی را انتخاب کنید.');
 const exactBalances=new Map();
 for(const {stock,quantity} of rows){
  if(quantity>Number(stock.currentQty))invalid('موجودی ردیف انتخابی برای تحویل کافی نیست.');
  if(!stock.returnOriginId)continue;
  if(!Number.isFinite(stock.currentQty)||stock.lotNumber!==''||quantity<=0)invalid('هویت یا موجودی برگشتیِ این ردیف معتبر نیست.');
  const exact=exactQuantityDifference(stock.currentQty,quantity),next=Number(exact);
  if(next>=stock.currentQty||compareExactQuantity(next,exact)!==0)invalid('کسر وزن تحویل از موجودی برگشتی با این دقت قابل ثبت نیست.');
  exactBalances.set(stock.id,next);
 }
 const statements=[d1.prepare(`SELECT CASE WHEN EXISTS(SELECT 1 FROM injection_material_requests WHERE id=? AND status='approved' AND material_item_id=?
  AND requested_material_catalog_id IS ? AND approved_kg>=?
  AND NOT ${settledUndeliveredSql('injection_material_requests')}) THEN 1 ELSE json('INJECTION_DELIVERY_CONFLICT') END`).bind(current.id,current.materialItemId,requestedCatalogId||null,kg)];
 if(requestedCatalogId)statements.push(d1.prepare(`SELECT CASE WHEN EXISTS(
  SELECT 1 ${rawAssignedCatalog} AND c.id=? AND EXISTS(
   SELECT 1 FROM inventory_items i WHERE i.id=? AND i.catalog_item_id=c.id AND i.warehouse_id=w.id
    AND i.unit=c.base_unit AND trim(i.lot_number)<>''
  )
 ) THEN 1 ELSE json('INJECTION_DELIVERY_CONFLICT') END`).bind(requestedCatalogId,material.id));

 for(const {stock,quantity} of rows)statements.push(d1.prepare(`SELECT CASE WHEN EXISTS(SELECT 1 FROM inventory_items i JOIN warehouses w ON w.id=i.warehouse_id WHERE i.id=? AND i.current_qty>=? AND i.unit=? AND i.warehouse_id=? AND i.item_name=? AND i.lot_number=? AND w.code='WH-RAW' AND w.is_active=1 AND NOT (${unassignedOpeningLotSql})) THEN 1 ELSE json('INJECTION_DELIVERY_CONFLICT') END`).bind(stock.id,quantity,stock.unit,stock.warehouseId,stock.itemName,stock.lotNumber));
 if(softener)statements.push(d1.prepare(`SELECT CASE WHEN EXISTS(SELECT 1 FROM inventory_items i JOIN inventory_catalog c ON c.id=i.catalog_item_id WHERE i.id=? AND c.id=? AND ${softenerCatalogPredicate}) THEN 1 ELSE json('INJECTION_DELIVERY_CONFLICT') END`).bind(softenerId,softener.catalogItemId));
 if(hasSoftener)statements.push(d1.prepare('INSERT INTO injection_softener_deliveries(request_id,grams,stock_item_id,item_name,lot_number) VALUES(?,?,?,?,?)')
   .bind(current.id,softenerGrams,softener?.id??null,softener?.itemName??'',softener?.lotNumber??''));
 for(const {stock} of rows)if(exactBalances.has(stock.id)){
  statements.push(d1.prepare(`SELECT CASE WHEN EXISTS(SELECT 1 FROM inventory_items i JOIN injection_return_stock_origins o ON o.item_id=i.id
   WHERE i.id=? AND i.current_qty=? AND o.return_audit_id=?) THEN 1 ELSE json('INJECTION_DELIVERY_CONFLICT') END`).bind(stock.id,stock.currentQty,stock.returnOriginId));
 }
 statements.push(d1.prepare(`UPDATE injection_material_requests SET material_item_id=?,material_lot=?,material_name=?,delivered_kg=?,delivery_original_kg=?,delivered_color_grams=?,delivered_color_item_id=?,delivered_color_name=?,delivered_color_lot=?,delivery_request_key=?,delivery_user_id=?,status='delivered',delivered_by_name=?,delivered_at=CURRENT_TIMESTAMP WHERE id=? AND status='approved'`).bind(material.id,requestedCatalogId?material.lotNumber:current.materialLot,requestedCatalogId?material.itemName:current.materialName,kg,kg,grams,colorId,color?.itemName??'',color?.lotNumber??'',key,user.id,user.displayName,current.id));
 for(const {stock,quantity,label} of rows){
  const exact=exactBalances.get(stock.id);
  statements.push(d1.prepare(exact===undefined?'UPDATE inventory_items SET current_qty=current_qty-?,last_movement_at=? WHERE id=?':
   'UPDATE inventory_items SET current_qty=?,last_movement_at=? WHERE id=?').bind(exact??quantity,current.requestDate,stock.id));
  statements.push(d1.prepare(`INSERT INTO inventory_movements(id,movement_type,warehouse_id,item_id,item_name,unit,quantity,lot_number,movement_date,requester_name,deliverer_name,keeper_name,reference_no,notes,created_by_user_id,created_by_name) VALUES(?,'out',?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).bind(`MOV-${crypto.randomUUID()}`,stock.warehouseId,stock.id,stock.itemName,stock.unit,quantity,stock.lotNumber,current.requestDate,current.requestedByName,user.displayName,user.displayName,current.requestNo,label,user.id,user.displayName));
 }
 await d1.batch(statements);return false;
}
