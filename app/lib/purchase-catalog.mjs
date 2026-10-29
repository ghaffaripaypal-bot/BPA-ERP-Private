import {OperationError} from './operation-state.mjs';
import {purchaseIdentityIssues} from './purchase-identity.mjs';
const fail=message=>{throw new OperationError(message,400)};
/** Validate only inside operation.run perform: committed replay uses persisted evidence. */
export async function canonicalPurchaseItems(d1,items,previous=[]){
 const identityIssues=purchaseIdentityIssues(items,previous);
 if(identityIssues.length)fail(identityIssues[0].message);
 const seen=new Set(),lineIds=new Set(),guards=[];
 for(const item of items){
  const prior=item.lineId?previous.find(p=>p.lineId===item.lineId):null;
  if(prior?.catalogItemId&&!item.catalogItemId)fail('برای تغییر کالای پیوندشده، کالای پایه دیگری انتخاب کنید.');
  if(!item.catalogItemId)continue;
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
