import {safeBomAmount} from './bom-amount.mjs';
// A report may contain activity from both eras. Do not infer one standard from
// the order's old pinned policy when new physical consumption is mixed in.
/** @param {{line:any,catalog:any,policy:unknown,cutover:unknown,activity?:Array<{created_at?:unknown}>}} input */
export function el009VarianceAmount({line,catalog,policy,cutover,activity=[]}){
 const invalid={valid:false,amount:0,reason:'مبنای لیبل برای بخشی از اسناد مصرف پیش/پس از تغییر قابل اثبات نیست.'};
 if(!['legacy-v1','owner-500-v1'].includes(policy)||!/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(String(cutover||''))||!Array.isArray(activity))return invalid;
 for(const a of activity){
  const t=String(a.created_at||'');
  if(!/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(t)||t===cutover||(policy==='legacy-v1'?t>cutover:t<cutover))return invalid;
 }
 return safeBomAmount({...line,el009Policy:policy},[catalog]);
}
