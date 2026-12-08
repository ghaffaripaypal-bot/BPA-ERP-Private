import {permissionAllows,purchaseStageAssigned,purchaseStageScopes} from './access-policy.mjs';
import {factoryManagerRole} from './jk4-access-names.mjs';
import {isSystemOwner} from './system-access.mjs';

export {purchaseStageAssigned,purchaseStageScopes};
export const hasPurchaseStageGrant=(user,stage)=>Boolean(user?.accessResolved||user?.permissions?.some(row=>row.viewId===purchaseStageScopes[stage]));
export function purchaseStageAllows(user,stage,can=(scope,action)=>permissionAllows(user,scope,action)){
 const scope=purchaseStageScopes[stage];
 if(!scope||!user||!can('purchase','view'))return false;
 if(!hasPurchaseStageGrant(user,stage))
  return purchaseStageAssigned(user,stage)&&can('purchase',stage==='decision'?'approve':'record');
 return can(scope,'view')&&(stage==='decision'||can('purchase','record'));
}
export async function purchaseStageAllowsAsync(user,stage,can){
 if(!purchaseStageAssigned(user,stage)||!await can('purchase','view'))return false;
 const hasGrant=hasPurchaseStageGrant(user,stage);
 if(hasGrant&&!await can(purchaseStageScopes[stage],'view'))return false;
 return stage==='decision'?(hasGrant||await can('purchase','approve')):await can('purchase','record');
}
export const purchaseActionStage=action=>{
 if(['under-review','approve','reject'].includes(action))return 'decision';
 if(['start-purchase','await-confirmation','mark-purchased','receipt-discrepancy-note'].includes(action))return 'buy';
 if(action==='mark-received'||action==='report-receipt-discrepancy')return 'receive';
};
export function purchaseCanEditRequest(user,can=(scope,action)=>permissionAllows(user,scope,action)){
 return !purchaseStageAssigned(user,'buy')&&!purchaseStageAssigned(user,'receive')&&
  (can('purchase','edit')||user?.roleTitle===factoryManagerRole&&purchaseStageAllows(user,'decision',can));
}
export async function purchaseCanEditRequestAsync(user,can){
 return !purchaseStageAssigned(user,'buy')&&!purchaseStageAssigned(user,'receive')&&
  (await can('purchase','edit')||user?.roleTitle===factoryManagerRole&&await purchaseStageAllowsAsync(user,'decision',can));
}
export function purchaseCanSendBuyerNote(user){
 return (isSystemOwner(user)||user?.roleTitle===factoryManagerRole)&&purchaseStageAllows(user,'decision');
}
