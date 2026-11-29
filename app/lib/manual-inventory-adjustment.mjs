import {canonicalNumericText} from './locale-format.mjs';
import {payloadHash} from './operation-payload.mjs';
import {exactTransferBalance,exactTransferAvailability} from './warehouse-transfer-exact.mjs';
import {exactQuantitySum} from './purchase-receipts.mjs';
import {injectionOutputGenericStockGuard} from './injection-output-stock.mjs';
import {prepareOutboundLotGuard} from './outbound-lot-metadata.mjs';
import {todayInTehran} from './factory-integrity.mjs';

export class InventoryAdjustmentError extends Error {
 constructor(message,status=422){super(message);this.status=status;}
}
const fail=(message,status)=>{throw new InventoryAdjustmentError(message,status)};
const integerUnits=new Set(['عدد','کارتن','بسته','ست']);
export function inventoryAdjustmentRequiresInteger(unit){return integerUnits.has(String(unit||'').trim());}
const identitySql=`SELECT json_object('id',i.id,'warehouseId',i.warehouse_id,'catalogItemId',i.catalog_item_id,
 'itemName',i.item_name,'barcode',i.barcode,'lotNumber',i.lot_number,'unit',i.unit,'quantity',i.current_qty,
 'code',c.code,'catalogName',c.name,'catalogUnit',c.base_unit,'catalogActive',c.is_active,
 'warehouseName',w.name,'warehouseType',w.warehouse_type,'warehouseActive',w.is_active,'keeper',w.keeper_user_id) snapshot
 FROM inventory_items i JOIN inventory_catalog c ON c.id=i.catalog_item_id JOIN warehouses w ON w.id=i.warehouse_id
 WHERE i.id=? AND i.warehouse_id=? AND i.catalog_item_id=?`;
const firstStockIdentitySql=`SELECT json_object('warehouseId',w.id,'warehouseName',w.name,'catalogItemId',c.id,
 'code',c.code,'itemName',c.name,'itemCategory',c.category,'unit',c.base_unit) snapshot
 FROM warehouse_catalog_assignments a JOIN warehouses w ON w.id=a.warehouse_id JOIN inventory_catalog c ON c.id=a.catalog_item_id
 WHERE w.id=? AND c.id=? AND w.code='WH-RAW' AND w.warehouse_type='raw' AND w.is_active=1
  AND c.is_active=1 AND trim(c.code)<>'' AND trim(c.base_unit)<>''
  AND NOT EXISTS (SELECT 1 FROM inventory_items i WHERE i.warehouse_id=w.id AND i.catalog_item_id=c.id)`;
const reservationsSql=`SELECT json_group_array(json_object('id',r.id,'sourceType',r.source_type,'sourceId',r.source_id,
 'sourceLineId',r.source_line_id,'catalogItemId',r.catalog_item_id,'itemName',r.item_name,'quantity',r.quantity,
 'fulfilled',r.fulfilled_qty,'status',r.status,'allocatedItemId',a.item_id,'unit',a.unit)) snapshot
 FROM (SELECT * FROM stock_reservations WHERE warehouse_id=? ORDER BY id) r
 LEFT JOIN production_stock_allocations a ON a.reservation_id=r.id`;
function normalize(payload){
 if(!payload||typeof payload!=='object')fail('اطلاعات اصلاح معتبر نیست.');
 const request=Object.fromEntries(['warehouseId','catalogItemId','itemId','direction','reason'].map(k=>[k,typeof payload[k]==='string'?payload[k].trim():'']));
 const numeric=canonicalNumericText(payload.quantity),quantity=numeric?Number(numeric):NaN;
 if(payload.firstStock!==undefined&&typeof payload.firstStock!=='boolean')fail('نوع اصلاح موجودی معتبر نیست.');
 const firstStock=payload.firstStock===true;
 if(!request.warehouseId||!request.catalogItemId||!firstStock&&!request.itemId)fail('انبار، کالای کددار و ردیف موجودی را انتخاب کنید.');
 if(!['increase','decrease'].includes(request.direction)||!Number.isFinite(quantity)||quantity<=0||quantity>Number.MAX_SAFE_INTEGER)fail('مقدار افزایش یا کاهش باید عدد مثبت و معتبر باشد.');
 if(!request.reason||request.reason.length>2000)fail('دلیل اصلاح الزامی است و باید حداکثر ۲۰۰۰ حرف باشد.');
 if(firstStock){
  if(request.itemId||request.direction!=='increase')fail('برای ثبت اولین مانده، مقدار افزایشی وارد کنید.');
  if(payload.lotNumber!==undefined&&typeof payload.lotNumber!=='string')fail('شمارهٔ Lot معتبر نیست.');
  const lotNumber=payload.lotNumber?.trim()??'';
  return {...request,quantity,firstStock,lotNumber};
 }
 return {...request,quantity};
}
async function inspectFirstStock(db,user,request){
 const args=[request.warehouseId,request.catalogItemId];
 const raw=await db.prepare(firstStockIdentitySql).bind(...args).first();
 if(!raw)fail('اولین مانده فقط برای کالای فعال و تخصیص‌یافته به انبار مواد اولیه که هنوز ردیف موجودی ندارد قابل ثبت است؛ فهرست را تازه کنید.',409);
 const identity=JSON.parse(raw.snapshot);
 if(inventoryAdjustmentRequiresInteger(identity.unit)&&!Number.isSafeInteger(request.quantity))fail('برای کالای شمارشی مقدار اصلاح باید عدد صحیح باشد.');
 const item={...identity,id:'',barcode:'',lotNumber:request.lotNumber,quantity:0};
 const previewToken=await payloadHash({actor:user.id,request,identity:raw.snapshot});
 const receipt={...request,code:item.code,itemName:item.itemName,warehouseName:item.warehouseName,unit:item.unit,beforeQuantity:0,afterQuantity:request.quantity,reservedQuantity:0,previewToken};
 const guard=db.prepare(`SELECT CASE WHEN (${firstStockIdentitySql})=? THEN 1 ELSE json('STOCK_TRANSACTION_CONFLICT') END`).bind(...args,raw.snapshot);
 return {request,item,delta:request.quantity,receipt,guards:[guard]};
}
async function inspect(db,user,payload){
 const request=normalize(payload);
 if(request.firstStock)return inspectFirstStock(db,user,request);
 const args=[request.itemId,request.warehouseId,request.catalogItemId];
 const raw=await db.prepare(identitySql).bind(...args).first();
 if(!raw)fail('ردیف موجودی با انبار و کالای انتخابی مطابقت ندارد.',404);
 const item=JSON.parse(raw.snapshot);
 if(!item.catalogActive||!item.warehouseActive||!String(item.code||'').trim()||item.unit!==item.catalogUnit)fail('کالا یا انبار فعال و کددار نیست، یا واحد ردیف با کاتالوگ مطابقت ندارد.');
 if(!Number.isFinite(item.quantity)||item.quantity<0)fail('مانده ردیف قابل اصلاح نیست.');
 if(inventoryAdjustmentRequiresInteger(item.unit)&&!Number.isSafeInteger(request.quantity))fail('برای کالای شمارشی مقدار اصلاح باید عدد صحیح باشد.');
 if(item.warehouseType==='finished'&&request.direction==='increase')fail('ورود محصول نهایی باید از مسیر دریافت بچ تأییدشده انجام شود.');
 const protectedGuard=await injectionOutputGenericStockGuard(db,item.id);
 const reservations=await db.prepare(reservationsSql).bind(item.warehouseId).first();
 const holds=JSON.parse(reservations.snapshot);let reserved=[];
 for(const hold of holds){
  if(hold.status!=='active')continue;
  const related=hold.allocatedItemId===item.id||hold.sourceType==='purchase_cleanroom'&&hold.sourceLineId===item.id;
  const sameCatalog=hold.catalogItemId===item.catalogItemId||!hold.catalogItemId&&hold.itemName===item.itemName;
  if(!related&&!sameCatalog)continue;
  if(!Number.isFinite(hold.quantity)||!Number.isFinite(hold.fulfilled)||hold.fulfilled<0||hold.quantity<hold.fulfilled)fail('وضعیت رزرو موجودی معتبر نیست.',409);
  const remaining=Number(exactQuantitySum([hold.quantity,-hold.fulfilled]));
  if(related){if(hold.unit&&hold.unit!==item.unit)fail('واحد رزرو با ردیف موجودی سازگار نیست.',409);reserved.push(remaining);}
  else if(!hold.allocatedItemId&&remaining>0&&request.direction==='decrease')fail('رزرو این کالا به ردیف مشخص متصل نیست؛ ابتدا رزرو را تعیین تکلیف کنید.',409);
 }
 const reservedQuantity=Number(exactQuantitySum(reserved));
 const delta=request.direction==='increase'?request.quantity:-request.quantity;
 const balance=exactTransferBalance(db,item.id,item.warehouseId,item.quantity,delta);
 if(balance.nextQuantity<0||balance.nextQuantity<reservedQuantity)fail('کاهش از موجودی آزاد بیشتر است؛ موجودی رزروشده قابل کاهش نیست.',409);
 const guards=[protectedGuard,balance.guard];
 if(delta<0){const available=await exactTransferAvailability(db,item.id,item.warehouseId,request.quantity);guards.push(...available.guards);const lot=await prepareOutboundLotGuard(db,item.id);guards.push(lot.guard);}
 const previewToken=await payloadHash({actor:user.id,request,identity:raw.snapshot,reservations:reservations.snapshot});
 const receipt={...request,code:item.code,itemName:item.itemName,warehouseName:item.warehouseName,lotNumber:item.lotNumber,unit:item.unit,beforeQuantity:item.quantity,afterQuantity:balance.nextQuantity,reservedQuantity,previewToken};
 guards.unshift(db.prepare(`SELECT CASE WHEN (${identitySql})=? AND (${reservationsSql})=? THEN 1 ELSE json('STOCK_TRANSACTION_CONFLICT') END`).bind(...args,raw.snapshot,item.warehouseId,reservations.snapshot));
 return {request,item,delta,receipt,guards};
}
export async function previewInventoryAdjustment(db,user,payload){return (await inspect(db,user,payload)).receipt;}
export async function prepareInventoryAdjustment(db,user,payload){
 const state=await inspect(db,user,payload),{request,item,delta,receipt,guards}=state;
 if(typeof payload.previewToken!=='string'||payload.previewToken!==receipt.previewToken)fail('پیش‌نمایش معتبر نیست یا موجودی و رزرو تغییر کرده است؛ دوباره پیش‌نمایش بگیرید.',409);
 const id='IC-'+crypto.randomUUID(),countNo='IC-'+Date.now()+'-'+id.slice(-6).toUpperCase(),date=todayInTehran();
 const itemId=request.firstStock?'ITEM-'+crypto.randomUUID():item.id;
 const result={...receipt,itemId,id,countNo,createdByName:user.displayName,date};delete result.previewToken;
 const stockChange=request.firstStock
  ?db.prepare(`INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,item_category,unit,lot_number,current_qty,last_movement_at) VALUES(?,?,?,?,?,?,?,?,?)`)
    .bind(itemId,item.warehouseId,item.catalogItemId,item.itemName,item.itemCategory,item.unit,item.lotNumber,receipt.afterQuantity,date)
  :db.prepare('UPDATE inventory_items SET current_qty=?,last_movement_at=? WHERE id=?').bind(receipt.afterQuantity,date,itemId);
 const statements=[...guards,
 stockChange,
 db.prepare(`INSERT INTO inventory_counts(id,count_no,warehouse_id,warehouse_name,count_date,status,notes,approval_comment,created_by_user_id,created_by_name,approved_by_name,approved_at) VALUES(?,?,?,?,?,'approved','اصلاح دستی موجودی',?,?,?, ?,CURRENT_TIMESTAMP)`).bind(id,countNo,item.warehouseId,item.warehouseName,date,request.reason,user.id,user.displayName,user.displayName),
 db.prepare(`INSERT INTO inventory_count_lines(id,count_id,inventory_item_id,item_name,barcode,lot_number,unit,system_qty,actual_qty,variance_qty,notes,counted_by_user_id,counted_by_name,counted_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,CURRENT_TIMESTAMP)`).bind('ICL-'+crypto.randomUUID(),id,itemId,item.itemName,item.barcode||'',item.lotNumber||'',item.unit,item.quantity,receipt.afterQuantity,delta,request.reason,user.id,user.displayName),
 db.prepare(`INSERT INTO inventory_movements(id,item_id,warehouse_id,movement_type,quantity,unit,reference_no,notes,created_by_user_id,created_by_name,item_name,lot_number,movement_date) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`).bind('MOV-'+crypto.randomUUID(),itemId,item.warehouseId,delta>0?'count_adjustment_in':'count_adjustment_out',request.quantity,item.unit,countNo,request.reason,user.id,user.displayName,item.itemName,item.lotNumber||'',date),
 db.prepare(`INSERT INTO inventory_count_history(id,count_id,action,detail,created_by_user_id,created_by_name) VALUES(?,?,'manual_adjustment',?,?,?)`).bind('ICH-'+crypto.randomUUID(),id,JSON.stringify(result),user.id,user.displayName),
 db.prepare(`INSERT INTO audit_events(id,area,action,entity_type,entity_id,summary,before_data,after_data,created_by_user_id,created_by_name) VALUES(?,'inventory','manual_adjustment','inventory_count',?,'اصلاح دستی موجودی',?,?,?,?)`).bind('AUD-'+crypto.randomUUID(),id,JSON.stringify({...result,quantity:item.quantity}),JSON.stringify({...result,quantity:receipt.afterQuantity}),user.id,user.displayName)
 ];
 return {id,receipt:result,statements};
}
export async function readInventoryAdjustment(db,id){const row=await db.prepare("SELECT detail FROM inventory_count_history WHERE count_id=? AND action='manual_adjustment'").bind(id).first();if(!row)fail('رسید اصلاح پیدا نشد.',409);return JSON.parse(row.detail);}
