import {postedAssemblyInputReversalFence} from './posted-assembly-input.mjs';

export const trocarTyvekFive=Object.freeze({
 productCode:'BPD-5', parentKey:'trocar:بسته بندی سایز 5 دوقلو',
 componentKey:'trocar:تایوک 5', componentName:'تایوک 5', sourceRow:61, sourceQuantity:0.004,
 catalogId:'CAT-F6DA029B-2', catalogName:'تایوک چاپدار تروکار سایز 5', code:'ET058', unit:'عدد', quantity:1,
 source:'تأیید مالک: یک عدد تایوک ET058 برای بسته‌بندی تروکار دوقلوی سایز ۵',
 conflictMessage:'هویت یا سند برداشت تایوک ET058 با ثبت اولیه تطابق ندارد؛ برگشت موجودی انجام نشد.',
});
export const trocarTyvekFiveSteel=Object.freeze({
 ...trocarTyvekFive,
 parentKey:'trocar:بسته بندی سایز 5 دوقلو استیل',
 sourceRow:69,
});

const rollCatalogName='تایوک تروکار عرض ۱۵';
const priorRollCatalogName='تایوک تروکار سایز 10-12';
const rollRoutes=[
 ['BPS-5','بسته بندی سایز 5 سینگل',42],
 ['BPS-10','بسته بندی 10 سینگل - ولو یک تکه',135],
 ['BPS-10','بسته بندی 10 سینگل - ولو 4 تکه',145],
 ['BPS-12','بسته بندی 12 سینگل - ولو یک تکه',257],
 ['BPS-12','بسته بندی 12 سینگل - ولو 4 تکه',267],
 ['BPO-12','بسته بندی تروکار اپتیکال - ولو 4 تکه',346],
 ['BPO-12','بسته بندی تروکار اپتیکال - ولو یک تکه',358],
];
const rollPolicies=rollRoutes.map(([productCode,parent,sourceRow])=>{
 const optical=productCode==='BPO-12';
 const componentName=optical?'تایوک رولی سایز 5':'تایوک رولی';
 return Object.freeze({
  productCode,parentKey:'trocar:'+parent,sourceRow,
  componentKey:'trocar:'+componentName,componentName,sourceQuantity:0.004,
  catalogId:'CAT-CA5D08DE-E',catalogName:rollCatalogName,code:'ET054',unit:'رول',quantity:0.004,
  // The optical wording is part of the original debit evidence.
  source:optical?'تأیید مالک: ۰٫۰۰۴ رول ET054 برای بسته‌بندی هر تروکار اپتیکال':'تأیید مالک: ۰٫۰۰۴ رول ET054 عرض ۱۵ برای بسته‌بندی هر تروکار سینگل',
  conflictMessage:'مشخصات برداشت تایوک ET054 با سند اولیه مطابقت ندارد.',
 });
});
const doubleRoutes=[
 {size:10,code:'ET057',catalogName:'تایوک چاپدار تروکار سایز 10',sourceSize:'۱۰',rows:[
  ['بسته بندی 10 دوقلو - ولو یک تکه',175],['بسته بندی 10 دوقلو - ولو 4 تکه',185],
  ['بسته بندی 10 دوقلو استیل - ولو یک تکه',195],['بسته بندی 10 دوقلو استیل- ولو 4 تکه',205],
 ]},
 {size:12,code:'ET056',catalogId:'CAT-EE20C015-6',catalogName:'تایوک چاپ‌دار تروکار سایز 12',sourceSize:'۱۲',rows:[
  ['بسته بندی 12 دوقلو - ولو یک تکه',297],['بسته بندی 12 دوقلو - ولو 4 تکه',307],
 ]},
];
const doublePolicies=doubleRoutes.flatMap(({size,code,catalogId,catalogName,sourceSize,rows})=>rows.map(([stage,sourceRow])=>Object.freeze({
 productCode:'BPD-'+size,parentKey:'trocar:'+stage,sourceRow,sourceQuantity:0.04,
 componentKey:'trocar:تایوک '+size,componentName:'تایوک '+size,catalogId,catalogName,code,unit:'عدد',quantity:1,
 requiresActiveBom:true,source:'برگهٔ BOM-Trocar-D'+size+'.pdf، ردیف ۳۱؛ یک عدد پاکت چاپ‌دار برای هر تروکار دوقلوی '+sourceSize,
 conflictMessage:'مشخصات برداشت تایوک چاپ‌دار '+code+' با سند اولیه مطابقت ندارد.',
})));
const policies=[trocarTyvekFive,trocarTyvekFiveSteel,...rollPolicies,...doublePolicies];
export const trocarTyvekRoute=parentKey=>policies.find(p=>p.parentKey===parentKey);
// A changed active BOM must never silently use the old paper quantity.
const packingRevision=(pinned=false)=>`SELECT r.id FROM bom_revisions r
 WHERE r.product_id=? ${pinned?'AND r.id=?':`AND r.status='active'
 AND (SELECT COUNT(*) FROM bom_revisions WHERE product_id=r.product_id AND status='active')=1`}
 AND (SELECT COUNT(*) FROM bom_lines l WHERE l.bom_revision_id=r.id AND (l.item_code=? OR l.catalog_item_id=?))=1
 AND EXISTS(SELECT 1 FROM bom_lines l WHERE l.bom_revision_id=r.id AND l.item_code=? AND l.catalog_item_id=? AND l.unit=?
  AND CASE WHEN json_valid(trim(l.quantity)) THEN json_type(trim(l.quantity)) IN ('integer','real') AND CAST(l.quantity AS REAL)=? ELSE 0 END)`;
const bomBindings=(product,item,policy,bomRevisionId)=>[product.id,...(bomRevisionId?[bomRevisionId]:[]),policy.code,item.id,policy.code,item.id,policy.unit,policy.quantity];
export async function planTrocarTyvek(db,productName,policy,{catalog,warehouseId,prior,restored,bomRevisionId}){
 const product=await db.prepare('SELECT id,name FROM products WHERE code=? AND name=? AND is_active=1')
  .bind(policy.productCode,productName).first();
 if(!product)return null;
 const item=trocarTyvekCatalog(catalog,warehouseId,prior,policy);
 if(!policy.requiresActiveBom||restored)return {product,item};
 const revision=await db.prepare(packingRevision(Boolean(bomRevisionId))).bind(...bomBindings(product,item,policy,bomRevisionId)).first();
 if(!revision)throw Object.assign(Error('ردیف '+policy.code+'، تعداد و واحد آن را در BOM فعال بسته‌بندی تروکار دوقلو بررسی کنید.'),{status:422});
 return {product:{...product,packingRevisionId:revision.id},item};
}

function trocarTyvekCatalog(catalog,warehouseId,prior,policy){
 const {catalogId,code,catalogName,unit}=policy;
 const matches=catalog.filter(row=>row.is_active&&String(row.code).toUpperCase()===code);
 const item=matches[0];
 const matchesName=item?.name===catalogName||(code==='ET054'&&item?.name===priorRollCatalogName)
  ||(code==='ET057'&&item?.name==='تایوک چاپ‌دار تروکار سایز 10');
 if(matches.length!==1||(catalogId&&item.id!==catalogId)||item.code!==code||!matchesName||item.base_unit!==unit||
    (prior&&(prior.catalogId!==item.id||prior.warehouseId!==warehouseId||prior.code!==code||prior.unit!==unit))){
  throw Object.assign(Error('هویت یا واحد تایوک، کد '+code+'، برای انبار مونتاژ تأیید نشده است.'),{status:prior?409:422});
 }
 return item;
}

export function trocarTyvekFence(db,product,warehouseId,item,policy){
 const bom=product.packingRevisionId;
 return db.prepare(`SELECT CASE WHEN EXISTS(SELECT 1 FROM products WHERE id=? AND code=? AND name=? AND is_active=1)
   AND EXISTS(SELECT 1 FROM warehouses WHERE id=? AND code='WH-ASSEMBLY' AND is_active=1)
   AND EXISTS(SELECT 1 FROM inventory_catalog WHERE id=? AND code=? AND name=? AND base_unit=? AND is_active=1)
   AND (SELECT COUNT(*) FROM inventory_catalog WHERE upper(code)=upper(?) AND is_active=1)=1
   ${bom?'AND ('+packingRevision()+')=?':''}
   THEN 1 ELSE json('ASSEMBLY_STOCK_CONFLICT') END`)
  .bind(product.id,policy.productCode,product.name,warehouseId,item.id,item.code,item.name,item.base_unit,item.code,...(bom?[...bomBindings(product,item,policy),bom]:[]));
}

export function trocarTyvekEvidence(db,recordId,warehouseId,item){
 const details={catalogId:item.id,warehouseId,code:item.code,unit:item.base_unit};
 return db.prepare("UPDATE record_operation_details SET details_json=json_set(details_json,'$.trocarTyvekApproval',json(?)) WHERE record_id=? AND record_type='module'")
  .bind(JSON.stringify(details),recordId);
}

export function trocarTyvekReversalFence(db,record,approval){
 const policy=trocarTyvekRoute('trocar:'+record.module_name);
 // ET058 receipts predate optical approval and carry only their immutable item identity.
 return postedAssemblyInputReversalFence(db,record,approval,policy||trocarTyvekFive);
}
