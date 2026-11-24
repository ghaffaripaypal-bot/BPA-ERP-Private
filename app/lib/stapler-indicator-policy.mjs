import {STAPLER_PRODUCT} from './stapler-pilot.mjs';
import {decodeModuleDetails,normalizeModuleText} from './module-context.mjs';
import {ProductionRevisionError} from './production-revision-error.mjs';

export const staplerIndicatorInput=Object.freeze({
 parentKey:'stapler:بسته بندی',componentKey:'stapler:اندیکاتور',legacyCode:'EO864',code:'EO863',unit:'عدد',quantity:1,
 source:'تأیید میلاد ۱۴۰۵/۰۹/۰۳: بسته‌بندی استپلر ۶۰P برای هر عدد یک اندیکاتور چسب‌دار EO863 از انبار مونتاژ مصرف می‌کند',
});

export async function staplerIndicatorProduct(db,productName){
 return db.prepare('SELECT id,name FROM products WHERE code=? AND name=? AND is_active=1').bind(STAPLER_PRODUCT.code,productName).first();
}

export function staplerIndicatorCatalog(catalog,warehouseId,prior){
 const exact=catalog.filter(row=>row.is_active&&String(row.code).toUpperCase()===staplerIndicatorInput.code);
 const item=exact[0];
 if(exact.length!==1||item.base_unit!==staplerIndicatorInput.unit||
    (prior&&(prior.catalogId!==item.id||prior.warehouseId!==warehouseId||prior.code!==item.code||prior.unit!==item.base_unit)))
   throw Object.assign(Error('هویت یا واحد اندیکاتور چسب‌دار EO863 در انبار مونتاژ تأیید نشده است.'),{status:prior?409:422});
 return item;
}

export function staplerIndicatorFence(db,product,warehouseId,item){
 return db.prepare(`SELECT CASE WHEN EXISTS(SELECT 1 FROM products WHERE id=? AND code=? AND name=? AND is_active=1)
  AND EXISTS(SELECT 1 FROM warehouses WHERE id=? AND code='WH-ASSEMBLY' AND is_active=1)
  AND EXISTS(SELECT 1 FROM inventory_catalog WHERE id=? AND code=? AND base_unit=? AND is_active=1)
  AND (SELECT COUNT(*) FROM inventory_catalog WHERE upper(code)=upper(?) AND is_active=1)=1
  THEN 1 ELSE json('ASSEMBLY_STOCK_CONFLICT') END`)
  .bind(product.id,STAPLER_PRODUCT.code,product.name,warehouseId,item.id,item.code,item.base_unit,staplerIndicatorInput.code);
}

export function staplerIndicatorEvidence(db,recordId,warehouseId,item){
 const details={catalogId:item.id,warehouseId,code:item.code,unit:item.base_unit};
 return db.prepare("UPDATE record_operation_details SET details_json=json_set(details_json,'$.staplerIndicatorApproval',json(?)) WHERE record_id=? AND record_type='module'")
  .bind(JSON.stringify(details),recordId);
}

// The persisted pin names the catalog identity. Original debit notes identify
// its physical lots across create and quantity-correction movements.
export async function staplerIndicatorReversalFence(db,record,approval){
 const reject=()=>{throw new ProductionRevisionError('هویت یا سند برداشت اندیکاتور EO863 با ثبت اولیه تطابق ندارد؛ برگشت موجودی انجام نشد.',409);};
 if(!approval||typeof approval.catalogId!=='string'||!approval.catalogId||
   typeof approval.warehouseId!=='string'||!approval.warehouseId||
   String(approval.code).toUpperCase()!==staplerIndicatorInput.code||approval.unit!==staplerIndicatorInput.unit)reject();

 const catalogCheck='SELECT 1 FROM inventory_catalog WHERE id=? AND code=? AND base_unit=?';
 const identity=[approval.catalogId,approval.code,approval.unit];
 if(!await db.prepare(catalogCheck).bind(...identity).first())reject();

 const {results:movements}=await db.prepare(`SELECT m.id,m.item_id,m.quantity,m.warehouse_id,m.unit,m.lot_number,m.notes,
  i.catalog_item_id AS currentCatalogId,i.warehouse_id AS currentWarehouseId,i.unit AS currentUnit,i.lot_number AS currentLot
  FROM inventory_movements m LEFT JOIN inventory_items i ON i.id=m.item_id
  WHERE m.reference_no=? AND m.movement_type='production_consume'`).bind(record.id).all();
 const inputs=new Map();
 for(const movement of movements){
  const input=inputs.get(movement.item_id)||{quantity:0,debits:[]};
  input.quantity+=movement.quantity;
  if(movement.quantity<0&&movement.notes?.includes(staplerIndicatorInput.source))input.debits.push(movement);
  inputs.set(movement.item_id,input);
 }
 let returnedQuantity=0;
 const lots=[];
 for(const [itemId,{quantity,debits}] of inputs){
  if(!debits.length||quantity===0)continue;
  if(!Number.isSafeInteger(quantity)||quantity>0||debits.some(m=>
   m.currentCatalogId!==approval.catalogId||m.currentWarehouseId!==approval.warehouseId||m.currentUnit!==approval.unit||
   m.warehouse_id!==approval.warehouseId||m.unit!==approval.unit||m.lot_number!==m.currentLot))reject();
  returnedQuantity-=quantity;
  lots.push([itemId,debits[0].currentLot]);
 }
 const indicatorName=staplerIndicatorInput.componentKey.slice('stapler:'.length);
 const waste=decodeModuleDetails(record.scrap_details).waste
   .filter(row=>normalizeModuleText(row.part)===indicatorName).reduce((sum,row)=>sum+row.count,0);
 const expectedQuantity=record.total_count*staplerIndicatorInput.quantity+waste;
 if(!Number.isSafeInteger(expectedQuantity)||expectedQuantity<=0||returnedQuantity!==expectedQuantity)reject();

 const snapshot=movements.map(m=>[m.id,m.item_id,m.quantity,m.warehouse_id,m.unit,m.lot_number,m.notes]);
 return db.prepare(`SELECT CASE WHEN EXISTS(${catalogCheck})
  AND (SELECT COUNT(*) FROM inventory_movements WHERE reference_no=? AND movement_type='production_consume')=?
  AND NOT EXISTS(SELECT 1 FROM json_each(?) saved WHERE NOT EXISTS(
   SELECT 1 FROM inventory_movements m WHERE m.id=json_extract(saved.value,'$[0]') AND m.reference_no=?
    AND m.movement_type='production_consume' AND m.item_id=json_extract(saved.value,'$[1]') AND m.quantity=json_extract(saved.value,'$[2]')
    AND m.warehouse_id=json_extract(saved.value,'$[3]') AND m.unit=json_extract(saved.value,'$[4]')
    AND m.lot_number=json_extract(saved.value,'$[5]') AND m.notes IS json_extract(saved.value,'$[6]')))
  AND NOT EXISTS(SELECT 1 FROM json_each(?) lot WHERE NOT EXISTS(SELECT 1 FROM inventory_items i
   WHERE i.id=json_extract(lot.value,'$[0]') AND i.lot_number=json_extract(lot.value,'$[1]')
    AND i.catalog_item_id=? AND i.warehouse_id=? AND i.unit=?))
  THEN 1 ELSE json('ASSEMBLY_STOCK_CONFLICT') END`)
  .bind(...identity,record.id,movements.length,JSON.stringify(snapshot),record.id,JSON.stringify(lots),
    approval.catalogId,approval.warehouseId,approval.unit);
}
