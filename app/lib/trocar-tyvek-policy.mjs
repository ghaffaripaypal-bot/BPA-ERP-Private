import {postedAssemblyInputReversalFence} from './posted-assembly-input.mjs';

export const trocarTyvekFive=Object.freeze({
 productCode:'BPD-5', parentKey:'trocar:بسته بندی سایز 5 دوقلو',
 componentKey:'trocar:تایوک 5', componentName:'تایوک 5', sourceRow:61, sourceQuantity:0.004,
 catalogId:'CAT-F6DA029B-2', catalogName:'تایوک چاپدار تروکار سایز 5', code:'ET058', unit:'عدد', quantity:1,
 source:'تأیید مالک: یک عدد تایوک ET058 برای بسته‌بندی تروکار دوقلوی سایز ۵',
 conflictMessage:'هویت یا سند برداشت تایوک ET058 با ثبت اولیه تطابق ندارد؛ برگشت موجودی انجام نشد.',
});

export async function trocarTyvekProduct(db,productName){
 return db.prepare('SELECT id,name FROM products WHERE code=? AND name=? AND is_active=1')
  .bind(trocarTyvekFive.productCode,productName).first();
}

export function trocarTyvekCatalog(catalog,warehouseId,prior){
 const {catalogId,code,catalogName,unit}=trocarTyvekFive;
 const matches=catalog.filter(row=>row.is_active&&String(row.code).toUpperCase()===code);
 const item=matches[0];
 if(matches.length!==1||item.id!==catalogId||item.code!==code||item.name!==catalogName||item.base_unit!==unit||
    (prior&&(prior.catalogId!==catalogId||prior.warehouseId!==warehouseId||prior.code!==code||prior.unit!==unit))){
  throw Object.assign(Error('هویت یا واحد تایوک سایز ۵، کد ET058، برای انبار مونتاژ تأیید نشده است.'),{status:prior?409:422});
 }
 return item;
}

export function trocarTyvekFence(db,product,warehouseId,item){
 return db.prepare(`SELECT CASE WHEN EXISTS(SELECT 1 FROM products WHERE id=? AND code=? AND name=? AND is_active=1)
   AND EXISTS(SELECT 1 FROM warehouses WHERE id=? AND code='WH-ASSEMBLY' AND is_active=1)
   AND EXISTS(SELECT 1 FROM inventory_catalog WHERE id=? AND code=? AND name=? AND base_unit=? AND is_active=1)
   AND (SELECT COUNT(*) FROM inventory_catalog WHERE upper(code)=upper(?) AND is_active=1)=1
   THEN 1 ELSE json('ASSEMBLY_STOCK_CONFLICT') END`)
  .bind(product.id,trocarTyvekFive.productCode,product.name,warehouseId,item.id,item.code,item.name,item.base_unit,item.code);
}

export function trocarTyvekEvidence(db,recordId,warehouseId,item){
 const details={catalogId:item.id,warehouseId,code:item.code,unit:item.base_unit};
 return db.prepare("UPDATE record_operation_details SET details_json=json_set(details_json,'$.trocarTyvekApproval',json(?)) WHERE record_id=? AND record_type='module'")
  .bind(JSON.stringify(details),recordId);
}

export function trocarTyvekReversalFence(db,record,approval){
 return postedAssemblyInputReversalFence(db,record,approval,trocarTyvekFive);
}
