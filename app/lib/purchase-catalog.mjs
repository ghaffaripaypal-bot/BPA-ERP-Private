import {OperationError} from './operation-state.mjs';
import {purchaseIdentityIssues} from './purchase-identity.mjs';
import {retiredCatalogLabelGuard,retiredInventoryCatalogMessage} from './inventory-catalog-consolidation.mjs';
const fail=message=>{throw new OperationError(message,400)};
/** Validate only inside operation.run perform: committed replay uses persisted evidence. */
export async function canonicalPurchaseItems(d1,items,previous=[]){
 const identityIssues=purchaseIdentityIssues(items,previous);
 if(identityIssues.length)fail(identityIssues[0].message);
 const seen=new Set(),lineIds=new Set(),guards=[];
 for(const [index,item] of items.entries()){
  const prior=item.lineId?previous.find(p=>p.lineId===item.lineId):previous[index];
  if(prior?.catalogItemId&&!item.catalogItemId)fail('برای تغییر کالای پیوندشده، کالای پایه دیگری انتخاب کنید.');
  if(!item.catalogItemId){
   if(!prior||prior.freeTextVersion===1)item.freeTextVersion=1;else delete item.freeTextVersion;
   item.lineId=prior?.lineId||crypto.randomUUID();lineIds.add(item.lineId);continue;
  }
  delete item.freeTextVersion;
  if(seen.has(item.catalogItemId))fail('این کالای پایه در همین درخواست تکرار شده است.');seen.add(item.catalogItemId);
  if(item.lineId&&lineIds.has(item.lineId))fail('شناسه ردیف تکراری است.');
  if(prior?.catalogItemId===item.catalogItemId){
   item.itemName=prior.itemName;item.itemCode=prior.itemCode;item.unit=prior.unit;item.snapshotVersion=prior.snapshotVersion;
  }else{
   const master=await d1.prepare('SELECT id,code,name,base_unit AS baseUnit FROM inventory_catalog WHERE id=? AND is_active=1').bind(item.catalogItemId).first();
   if(!master||!master.code?.trim()||!master.name?.trim()||!master.baseUnit?.trim())fail('کالای پایه معتبر و فعال با کد و واحد مرجع انتخاب کنید.');
   if(item.unit!==master.baseUnit)fail('واحد قلم خرید با واحد مرجع کالا یکسان نیست؛ کالا را دوباره انتخاب کنید.');
   item.itemName=master.name;item.itemCode=master.code;item.unit=master.baseUnit;item.snapshotVersion=1;
   guards.push(d1.prepare("SELECT CASE WHEN EXISTS(SELECT 1 FROM inventory_catalog WHERE id=? AND is_active=1 AND code=? AND name=? AND base_unit=?) THEN 1 ELSE json('STOCK_TRANSACTION_CONFLICT') END").bind(master.id,master.code,master.name,master.baseUnit));
  }
  item.lineId=prior?.lineId||crypto.randomUUID();lineIds.add(item.lineId);
 }
 return guards;
}
/** Receipt identity never follows a name into a different or unlinked catalog row. */
export function purchaseStockIdentity(item,warehouseId,lot,supplier){return JSON.stringify([warehouseId,item.catalogItemId||'',item.catalogItemId?'':item.itemName,lot,supplier]);}

/** Only explicitly new free-text purchase lines become master data on a real receipt.
 * Return a stock identity while keeping the original request/receipt snapshot immutable.
 * All returned statements join the same receipt transaction; no preflight writes.
 */
export async function purchaseReceiptCatalog(d1,item,user,planned,requestId){
 if(item.catalogItemId||item.freeTextVersion!==1)return {item,statements:[]};
 let master=planned.get(item.itemName),statements=[];
 const retiredLabel=await retiredCatalogLabelGuard(d1,item.itemName,item.unit);
 if(retiredLabel.retired)throw new OperationError(`${retiredInventoryCatalogMessage} کد مرجع ${retiredLabel.targetCode} است.`,409);
 if(retiredLabel.guard)statements.push(retiredLabel.guard);
 const received=await d1.prepare('SELECT i.id AS itemId,i.catalog_item_id AS catalogId FROM purchase_receipt_lines l LEFT JOIN inventory_items i ON i.id=l.inventory_item_id WHERE l.request_id=? AND l.request_line_id=?').bind(requestId,item.lineId).all();
 const ids=new Set(received.results.map(row=>row.catalogId));
 if(received.results.length&&(ids.size!==1||!received.results[0].catalogId))throw new OperationError('پیوند کالای رسید قبلی معتبر نیست؛ پیش از دریافت مانده بررسی کنید.',409);
 const priorId=received.results[0]?.catalogId;
 if(master&&priorId&&master.id!==priorId)throw new OperationError('پیوند کالای رسیدهای این قلم یکسان نیست.',409);
 for(const row of received.results)statements.push(d1.prepare("SELECT CASE WHEN EXISTS(SELECT 1 FROM inventory_items WHERE id=? AND catalog_item_id=?) THEN 1 ELSE json('STOCK_TRANSACTION_CONFLICT') END").bind(row.itemId,row.catalogId));
 if(!master){
  master=await d1.prepare(`SELECT id,code,name,base_unit AS baseUnit,is_active AS isActive FROM inventory_catalog WHERE ${priorId?'id':'name'}=?`).bind(priorId||item.itemName).first();
  if(priorId&&!master)throw new OperationError('تعریف کالای رسید قبلی تغییر کرده است؛ پیش از دریافت مانده بررسی کنید.',409);
  if(master){
   if(master.isActive!==1||master.baseUnit!==item.unit||!master.code)throw new OperationError('کالای هم‌نام در تعاریف پایه غیرفعال است یا واحد متفاوت دارد؛ پیش از رسید بررسی کنید.',409);
   statements.push(d1.prepare("SELECT CASE WHEN EXISTS(SELECT 1 FROM inventory_catalog WHERE id=? AND code=? AND name=? AND base_unit=? AND is_active=1) THEN 1 ELSE json('STOCK_TRANSACTION_CONFLICT') END").bind(master.id,master.code,master.name,master.baseUnit));
  }else{
   // Same internal identifiers already used for uncoded inventory definitions.
   master={id:`CAT-${crypto.randomUUID().slice(0,10).toUpperCase()}`,code:`ITM-${crypto.randomUUID().slice(0,8).toUpperCase()}`,name:item.itemName,baseUnit:item.unit};
   statements.push(d1.prepare("SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM inventory_catalog WHERE name=?) THEN 1 ELSE json('STOCK_TRANSACTION_CONFLICT') END").bind(item.itemName),d1.prepare("INSERT INTO inventory_catalog(id,code,name,category,base_unit,description,created_by_user_id,created_by_name) VALUES(?,?,?,'purchase',?,?,?,?)").bind(master.id,master.code,master.name,master.baseUnit,'تعریف خودکار هنگام رسید خرید',user.id,user.displayName));
  }
  planned.set(item.itemName,master);
 }
 if(master.baseUnit!==item.unit)throw new OperationError('واحد کالای هم‌نام در اقلام رسید یکسان نیست.',409);
 return {item:{...item,catalogItemId:master.id,itemCode:master.code},statements};
}
