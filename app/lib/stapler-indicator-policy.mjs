import {STAPLER_PRODUCT} from './stapler-pilot.mjs';
import {postedAssemblyInputReversalFence} from './posted-assembly-input.mjs';

export const staplerIndicatorInput=Object.freeze({
 parentKey:'stapler:بسته بندی',componentKey:'stapler:اندیکاتور',componentName:'اندیکاتور',legacyCode:'EO864',code:'EO863',unit:'عدد',quantity:1,
 conflictMessage:'هویت یا سند برداشت اندیکاتور EO863 با ثبت اولیه تطابق ندارد؛ برگشت موجودی انجام نشد.',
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

export function staplerIndicatorReversalFence(db,record,approval){
 return postedAssemblyInputReversalFence(db,record,approval,staplerIndicatorInput);
}
