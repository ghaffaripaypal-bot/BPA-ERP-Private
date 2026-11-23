import {compareExactQuantity,exactQuantityDifference} from './purchase-receipts.mjs';

// Raw-warehouse master codes for Z20PE and ABS softeners, in their catalog unit.
export const softenerCatalogPredicate = "c.is_active=1 AND c.code IN ('EAS110','EM030')";

const invalid=message=>{throw Error('INJECTION_INPUT:'+message);};
export function shiftMass(value,exponent){const [base,power='0']=String(value).split('e');return Number(`${base}e${Number(power)+exponent}`);}
export function deliveryAmount(value,label){
 if(value===null||value===undefined||typeof value==='boolean'||String(value).trim()==='')invalid(`${label} را صریح وارد کنید.`);
 const text=String(value).trim().replace(/[۰-۹]/g,c=>String(c.charCodeAt(0)-0x6f0)).replace(/[٠-٩]/g,c=>String(c.charCodeAt(0)-0x660)).replace('٫','.');
 if(!/^(?:\d+\.?\d*|\.\d+)$/.test(text))invalid(`${label} معتبر نیست.`);
 const n=Number(text);if(!Number.isFinite(n)||n<0||n>1e9)invalid(`${label} معتبر نیست.`);return n;
}
export function stockQuantity(grams,unit){
 const u=String(unit).trim().toLowerCase().replace(/[\s‌]/g,'');
 if(['g','gr','gram','grams','گرم'].includes(u))return grams;
 if(['kg','kilogram','kilograms','کیلوگرم','کیلو'].includes(u))return shiftMass(grams,-3);
 invalid('واحد موجودی باید گرم یا کیلوگرم باشد.');
}
export async function deliverInjectionMaterial(d1,current,payload,user,key){
 const kg=deliveryAmount(payload.deliveredKg,'وزن واقعی مواد (کیلوگرم)'),grams=deliveryAmount(payload.deliveredColorGrams,'وزن واقعی رنگ (گرم)');
 const colorId=String(payload.colorItemId??'').trim();
 if(!kg||kg>Number(current.approvedKg))invalid('وزن تحویل مواد باید مثبت و حداکثر مقدار تأییدشده باشد.');
 if(grams>0&&!colorId)invalid('ردیف واقعی موجودی رنگ را انتخاب کنید.');
 if(grams===0&&colorId)invalid('برای تحویل بدون رنگ، انتخاب موجودی رنگ را خالی کنید.');
 if(colorId===current.materialItemId)invalid('موجودی رنگ و ماده باید ردیف‌های مستقل باشند.');
 const hasSoftener=Object.hasOwn(payload,'deliveredSoftenerGrams');
 const softenerGrams=hasSoftener?deliveryAmount(payload.deliveredSoftenerGrams,'وزن واقعی نرم‌کننده (گرم)'):null;
 const softenerId=String(payload.softenerItemId??'').trim();
 if(Boolean(softenerGrams)!==Boolean(softenerId))invalid('برای وزن مثبت نرم‌کننده یک ردیف انبار و برای تحویل صفر گزینهٔ خالی را انتخاب کنید.');
 if(softenerId && [current.materialItemId,colorId].includes(softenerId))invalid('ردیف موجودی ماده، رنگ و نرم‌کننده باید جدا باشد.');
 if(current.status!=='approved'){
  if(key&&key===current.deliveryRequestKey&&user.id===current.deliveryUserId&&kg===Number(current.deliveryOriginalKg)&&grams===current.deliveredColorGrams&&colorId===current.deliveredColorItemId
    &&softenerGrams===(current.deliveredSoftenerGrams??null)&&softenerId===(current.deliveredSoftenerItemId??''))return true;
  throw Error('INJECTION_DELIVERY_CONFLICT');
 }
 if(Number(current.softenerWeightGrams)>0&&!hasSoftener)invalid('وزن واقعی نرم‌کننده را به گرم وارد کنید؛ برای تحویل بدون نرم‌کننده صفر بزنید.');
 const hasReturnOrigins=Boolean(await d1.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='injection_return_stock_origins'").first());
 const readStock=id=>d1.prepare(`SELECT i.id,i.item_name as itemName,i.lot_number as lotNumber,i.current_qty as currentQty,i.warehouse_id as warehouseId,i.unit,i.catalog_item_id as catalogItemId, EXISTS(SELECT 1 FROM inventory_catalog c WHERE c.id=i.catalog_item_id AND ${softenerCatalogPredicate}) AS isSoftener
 ${hasReturnOrigins?', (SELECT return_audit_id FROM injection_return_stock_origins o WHERE o.item_id=i.id) AS returnOriginId':''}
 FROM inventory_items i JOIN warehouses w ON w.id=i.warehouse_id WHERE i.id=? AND w.code='WH-RAW' AND w.is_active=1`).bind(id).first();
 const material=await readStock(current.materialItemId),color=grams>0?await readStock(colorId):null;
 if(!material||(grams>0&&!color))invalid('موجودی فعال مواد یا رنگ در انبار مواد اولیه پیدا نشد.');
 const rows=[{stock:material,quantity:stockQuantity(shiftMass(kg,3),material.unit),label:'تحویل مواد برای برنامه تزریق'}];
 if(color)rows.push({stock:color,quantity:stockQuantity(grams,color.unit),label:'تحویل رنگ برای برنامه تزریق'});
 const softener=softenerGrams>0?await readStock(softenerId):null;
 if(softenerGrams>0&&!softener?.isSoftener)invalid('ردیف فعال نرم‌کننده در انبار مواد اولیه پیدا نشد.');
 if(softener)rows.push({stock:softener,quantity:stockQuantity(softenerGrams,softener.unit),label:'تحویل نرم‌کننده برای برنامه تزریق'});
 const exactBalances=new Map();
 for(const {stock,quantity} of rows){
  if(quantity>Number(stock.currentQty))invalid('موجودی ردیف انتخابی برای تحویل کافی نیست.');
  if(!stock.returnOriginId)continue;
  if(!Number.isFinite(stock.currentQty)||stock.lotNumber!==''||quantity<=0)invalid('هویت یا موجودی برگشتیِ این ردیف معتبر نیست.');
  const exact=exactQuantityDifference(stock.currentQty,quantity),next=Number(exact);
  if(next>=stock.currentQty||compareExactQuantity(next,exact)!==0)invalid('کسر وزن تحویل از موجودی برگشتی با این دقت قابل ثبت نیست.');
  exactBalances.set(stock.id,next);
 }
 const statements=[d1.prepare(`SELECT CASE WHEN EXISTS(SELECT 1 FROM injection_material_requests WHERE id=? AND status='approved' AND material_item_id=? AND approved_kg>=?) THEN 1 ELSE json('INJECTION_DELIVERY_CONFLICT') END`).bind(current.id,current.materialItemId,kg)];
 for(const {stock,quantity} of rows)statements.push(d1.prepare(`SELECT CASE WHEN EXISTS(SELECT 1 FROM inventory_items i JOIN warehouses w ON w.id=i.warehouse_id WHERE i.id=? AND i.current_qty>=? AND i.unit=? AND i.warehouse_id=? AND i.item_name=? AND i.lot_number=? AND w.code='WH-RAW' AND w.is_active=1) THEN 1 ELSE json('INJECTION_DELIVERY_CONFLICT') END`).bind(stock.id,quantity,stock.unit,stock.warehouseId,stock.itemName,stock.lotNumber));
 if(softener)statements.push(d1.prepare(`SELECT CASE WHEN EXISTS(SELECT 1 FROM inventory_items i JOIN inventory_catalog c ON c.id=i.catalog_item_id WHERE i.id=? AND c.id=? AND ${softenerCatalogPredicate}) THEN 1 ELSE json('INJECTION_DELIVERY_CONFLICT') END`).bind(softenerId,softener.catalogItemId));
 if(hasSoftener)statements.push(d1.prepare('INSERT INTO injection_softener_deliveries(request_id,grams,stock_item_id,item_name,lot_number) VALUES(?,?,?,?,?)')
   .bind(current.id,softenerGrams,softener?.id??null,softener?.itemName??'',softener?.lotNumber??''));
 for(const {stock} of rows)if(exactBalances.has(stock.id)){
  statements.push(d1.prepare(`SELECT CASE WHEN EXISTS(SELECT 1 FROM inventory_items i JOIN injection_return_stock_origins o ON o.item_id=i.id
   WHERE i.id=? AND i.current_qty=? AND o.return_audit_id=?) THEN 1 ELSE json('INJECTION_DELIVERY_CONFLICT') END`).bind(stock.id,stock.currentQty,stock.returnOriginId));
 }
 statements.push(d1.prepare(`UPDATE injection_material_requests SET delivered_kg=?,delivery_original_kg=?,delivered_color_grams=?,delivered_color_item_id=?,delivered_color_name=?,delivered_color_lot=?,delivery_request_key=?,delivery_user_id=?,status='delivered',delivered_by_name=?,delivered_at=CURRENT_TIMESTAMP WHERE id=? AND status='approved'`).bind(kg,kg,grams,colorId,color?.itemName??'',color?.lotNumber??'',key,user.id,user.displayName,current.id));
 for(const {stock,quantity,label} of rows){
  const exact=exactBalances.get(stock.id);
  statements.push(d1.prepare(exact===undefined?'UPDATE inventory_items SET current_qty=current_qty-?,last_movement_at=? WHERE id=?':
   'UPDATE inventory_items SET current_qty=?,last_movement_at=? WHERE id=?').bind(exact??quantity,current.requestDate,stock.id));
  statements.push(d1.prepare(`INSERT INTO inventory_movements(id,movement_type,warehouse_id,item_id,item_name,unit,quantity,lot_number,movement_date,requester_name,deliverer_name,keeper_name,reference_no,notes,created_by_user_id,created_by_name) VALUES(?,'out',?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).bind(`MOV-${crypto.randomUUID()}`,stock.warehouseId,stock.id,stock.itemName,stock.unit,quantity,stock.lotNumber,current.requestDate,current.requestedByName,user.displayName,user.displayName,current.requestNo,label,user.id,user.displayName));
 }
 await d1.batch(statements);return false;
}
