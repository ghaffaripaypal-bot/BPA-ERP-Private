import {OperationError} from './operation-state.mjs';
import {compareExactQuantity,exactQuantitySum,exactQuantityDifference,purchaseReceiptOriginalLines} from './purchase-receipts.mjs';
const fail=(message='مقدار واقعی خرید یا تفکیک آن معتبر نیست.',status=400)=>{throw new OperationError(message,status)};
const counts=new Set(['عدد','کارتن','بسته','ست']);
const valid=(n,unit)=>typeof n==='number'&&Number.isFinite(n)&&n>=0&&(!counts.has(unit)||Number.isInteger(n));
const originalAllocations=item=>item.orderQuantities?.length?item.orderQuantities:item.workOrderIds?.length===1?[{orderId:item.workOrderIds[0],quantity:item.quantity}]:[];
export function purchasedQuantity(item){
 const has=['actualPurchaseVersion','purchasedQuantity','purchasedOrderQuantities','purchasedUnallocatedQuantity'].some(k=>Object.hasOwn(item,k));
 if(!has)return item.quantity;
 if(item.actualPurchaseVersion!==1||!valid(item.purchasedQuantity,item.unit)||!valid(item.purchasedUnallocatedQuantity,item.unit)||!Array.isArray(item.purchasedOrderQuantities))fail(undefined,409);
 const original=originalAllocations(item),actual=item.purchasedOrderQuantities;
 if(actual.length!==original.length||new Set(actual.map(a=>a?.orderId)).size!==actual.length)fail(undefined,409);
 for(const allocation of actual){const source=original.find(a=>a.orderId===allocation?.orderId);if(!source||!valid(allocation.quantity,item.unit)||compareExactQuantity(allocation.quantity,source.quantity)>0)fail(undefined,409);}
 if(original.length){if(compareExactQuantity(exactQuantitySum([...actual.map(a=>a.quantity),item.purchasedUnallocatedQuantity]),item.purchasedQuantity)!==0)fail(undefined,409);}
 else if(item.purchasedUnallocatedQuantity!==0)fail(undefined,409);
 return item.purchasedQuantity;
}
export function purchasedOrderQuantity(item,orderId,fallback){purchasedQuantity(item);return item.actualPurchaseVersion===1?item.purchasedOrderQuantities.find(a=>a.orderId===orderId)?.quantity??fail(undefined,409):fallback;}
export function purchaseActualItems(request,payload){
 const originals=purchaseReceiptOriginalLines(request.items),rows=payload.purchasedItems;
 if(rows===undefined)return originals;
 if(!Array.isArray(rows)||rows.length!==originals.length||new Set(rows.map(r=>r?.lineId)).size!==rows.length)fail('مقدار واقعی همهٔ ردیف‌ها را با شناسهٔ یکتا ثبت کنید.');
 const updated=originals.map(item=>{
  const row=rows.find(r=>r?.lineId===item.lineId);if(!row||!valid(row.quantity,item.unit))fail();
  if(row.unit!==undefined&&row.unit!==item.unit)fail('واحد خرید با واحد ردیف درخواست یکسان نیست. مقدار را با واحد درخواست وارد کنید.',409);
  const source=originalAllocations(item);let allocations=row.orderQuantities;
  if(item.workOrderIds?.length>1&&!source.length)fail('تفکیک اصل درخواست قدیمی چنددستوری مشخص نیست؛ پیش از ثبت مقدار واقعی بررسی کنید.',409);
  if(source.length===1&&allocations===undefined)allocations=[{orderId:source[0].orderId,quantity:compareExactQuantity(row.quantity,source[0].quantity)<0?row.quantity:source[0].quantity}];
  if(!source.length){if(allocations?.length||row.unallocatedQuantity!==undefined&&row.unallocatedQuantity!==0)fail();allocations=[];}
  if(!Array.isArray(allocations)||allocations.length!==source.length||new Set(allocations.map(a=>a?.orderId)).size!==allocations.length)fail('مقدار واقعی هر دستور را جداگانه مشخص کنید.');
  for(const allocation of allocations){const original=source.find(a=>a.orderId===allocation?.orderId);if(!original||!valid(allocation.quantity,item.unit)||compareExactQuantity(allocation.quantity,original.quantity)>0)fail();}
  const unallocated=source.length?Number(exactQuantityDifference(row.quantity,exactQuantitySum(allocations.map(a=>a.quantity)))):0;
  if(!valid(unallocated,item.unit)||row.unallocatedQuantity!==undefined&&(!valid(row.unallocatedQuantity,item.unit)||compareExactQuantity(row.unallocatedQuantity,unallocated)!==0))fail();
  if(source.length>1&&unallocated>0&&row.unallocatedQuantity===undefined)fail('مقدار مازاد بدون دستور را صریح ثبت کنید.');
  const next={...item,actualPurchaseVersion:1,purchasedQuantity:row.quantity,purchasedOrderQuantities:allocations.map(a=>({orderId:a.orderId,quantity:a.quantity})),purchasedUnallocatedQuantity:unallocated};purchasedQuantity(next);return next;
 });
 if(!updated.some(item=>item.purchasedQuantity>0))fail('جمع مقدار واقعی خرید باید مثبت باشد.');
 return updated;
}
