export async function hasRolePermission(user,viewId,action='view'){
 const o=globalThis.__purchaseAccessAuth||{};
 if(viewId!=='purchase')return false;
 if(action==='view')return o.view!==false;
 if(action==='edit')return Boolean(o.edit);
 if(action==='approve')return Boolean(o.approve);
 return false;
}
export function isPurchaser(){return Boolean((globalThis.__purchaseAccessAuth||{}).purchaser);}
export function isPurchaseWarehouseReceiver(){return Boolean((globalThis.__purchaseAccessAuth||{}).receiver);}
