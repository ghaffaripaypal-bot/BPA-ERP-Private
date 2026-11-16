export class CatalogIdentityError extends Error{constructor(message,status=400){super(message);this.status=status;}}
export function resolveTraceIdentity(documentNames,catalogIds,links){
 const names=[...new Set(documentNames.map(value=>String(value||'').trim()).filter(Boolean))];
 const relevant=links.filter(link=>catalogIds.includes(link.catalogItemId)&&link.productId);
 const products=[...new Map(relevant.map(link=>[link.productId,link])).values()];
 if(names.length>1||products.length>1)return {productName:'نامشخص',source:'conflict',issues:['چند هویت محصول برای همین Lot دیده شد؛ اسناد و نگاشت مصوب باید بررسی شوند.']};
 if(names.length===1)return {productName:names[0],source:'production_document',issues:products.length&&products[0].productName!==names[0]?['نام محصول سند با نگاشت مصوب کالا متفاوت است؛ نام تاریخی سند تغییر نکرده است.']:[]};
 if(products.length===1)return {productName:products[0].productName,source:'approved_catalog_mapping',issues:[]};
 return {productName:'نامشخص',source:'unresolved',issues:[]};
}
export async function readCatalogIdentities(d1){return (await d1.prepare(`SELECT e.id,e.catalog_item_id as catalogItemId,e.revision,e.product_id as productId,e.product_code as productCode,e.product_name as productName,e.category,e.reason,e.source_reference as sourceReference,e.created_by_name as createdByName,e.created_at as createdAt
 FROM catalog_identity_events e WHERE e.revision=(SELECT MAX(p.revision) FROM catalog_identity_events p WHERE p.catalog_item_id=e.catalog_item_id)`).all()).results;}
export async function saveCatalogIdentity(d1,user,input,scopeFence=undefined){
 const id=String(input.catalogItemId||''),productId=String(input.productId||''),category=String(input.category||'').trim(),reason=String(input.reason||'').trim(),sourceReference=String(input.sourceReference||'').trim();
 if(category.length>100||reason.length<5||reason.length>1000||sourceReference.length<3||sourceReference.length>500||!Number.isSafeInteger(input.expectedRevision)||input.expectedRevision<0)throw new CatalogIdentityError('دسته‌بندی، مرجع تصمیم، دلیل و نسخه جاری را بررسی کنید.');
 const item=await d1.prepare('SELECT id,code,name,category FROM inventory_catalog WHERE id=? AND is_active=1').bind(id).first();
 if(!item)throw new CatalogIdentityError('کالای فعال را انتخاب کنید.');
 const product=productId?await d1.prepare('SELECT id,code,name FROM products WHERE id=? AND is_active=1').bind(productId).first():null;
 if(productId&&!product)throw new CatalogIdentityError('محصول فعال انتخاب‌شده معتبر نیست.');
 const previous=await d1.prepare('SELECT MAX(revision) as revision FROM catalog_identity_events WHERE catalog_item_id=?').bind(id).first();
 if(Number(previous?.revision||0)!==input.expectedRevision||item.category!==input.expectedCategory)throw new CatalogIdentityError('دسته‌بندی یا نگاشت هم‌زمان تغییر کرده است؛ اطلاعات را تازه کنید.',409);
 const revision=input.expectedRevision+1;
 try{await d1.batch([
  ...(scopeFence?[scopeFence]:[]),
  d1.prepare(`SELECT CASE WHEN EXISTS(SELECT 1 FROM inventory_catalog WHERE id=? AND is_active=1 AND category=?) THEN 1 ELSE json('CATALOG_IDENTITY_CONFLICT') END`).bind(id,input.expectedCategory),
  d1.prepare(`SELECT CASE WHEN ?='' OR EXISTS(SELECT 1 FROM products WHERE id=? AND is_active=1 AND code=? AND name=?) THEN 1 ELSE json('CATALOG_IDENTITY_CONFLICT') END`).bind(productId,productId,product?.code||'',product?.name||''),
  d1.prepare(`INSERT INTO catalog_identity_events(id,catalog_item_id,revision,product_id,product_code,product_name,category,reason,source_reference,created_by_user_id,created_by_name) VALUES(?,?,?,?,?,?,?,?,?,?,?)`).bind(crypto.randomUUID(),id,revision,productId,product?.code||'',product?.name||'',category,reason,sourceReference,user.id,user.displayName),
  d1.prepare('UPDATE inventory_catalog SET category=?,updated_at=CURRENT_TIMESTAMP WHERE id=?').bind(category,id),
  d1.prepare('UPDATE inventory_items SET item_category=? WHERE catalog_item_id=?').bind(category,id),
  d1.prepare(`INSERT INTO audit_events(id,area,action,entity_type,entity_id,summary,before_data,after_data,created_by_user_id,created_by_name) VALUES(?,'inventory','map_catalog_identity','inventory_catalog',?,?,?,?,?,?)`).bind(crypto.randomUUID(),id,'ثبت دسته‌بندی و پیوند محصول؛ کد، نام، واحد و مقادیر حفظ شدند',JSON.stringify({category:item.category,revision:input.expectedRevision}),JSON.stringify({category,productId,revision,reason,sourceReference}),user.id,user.displayName),
 ]);}catch(error){if(/UNIQUE constraint|CATALOG_IDENTITY_CONFLICT|malformed JSON/.test(String(error)))throw new CatalogIdentityError('اطلاعات هم‌زمان تغییر کرده است؛ نگاشت ثبت نشد.',409);throw error;}
 return {catalogItemId:id,category,productId,productCode:product?.code||'',productName:product?.name||'',revision,reason,sourceReference,createdByName:user.displayName};
}
