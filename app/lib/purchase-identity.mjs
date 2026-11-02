/** Existing text is retained by document line identity, never matched to master data. */
export function retainedPurchaseText(item,index,previous=[]){
 const prior=item.lineId?previous.find(row=>row.lineId===item.lineId):previous[index];
 return Boolean(prior&&!prior.catalogItemId&&(!item.lineId?!prior.lineId:true)&&prior.itemName===item.itemName&&prior.unit===item.unit);
}
export function purchaseIdentityIssues(items,previous=[]){
 const seen=new Set(),names=new Map(),lineIds=new Set(),issues=[];
 items.forEach((item,index)=>{
  if(!item.catalogItemId){
   const prior=item.lineId?previous.find(row=>row.lineId===item.lineId):previous[index];
   if(!String(item.itemName||'').trim()||!String(item.unit||'').trim())issues.push({index,message:'نام و واحد کالا را وارد کنید یا کالای پایه را انتخاب کنید.'});
   if(prior&&!prior.catalogItemId&&prior.freeTextVersion!==1&&!retainedPurchaseText(item,index,previous))issues.push({index,message:'نام و واحد ردیف قدیمی را تغییر ندهید؛ یک قلم جدید اضافه کنید.'});
   const name=String(item.itemName||'').trim(),retained=Boolean(prior&&!prior.catalogItemId&&prior.freeTextVersion!==1&&retainedPurchaseText(item,index,previous));if(names.has(name)&&!(retained&&names.get(name)))issues.push({index,message:'این نام کالا در همین درخواست تکراری است.'});names.set(name,retained&&(!names.has(name)||names.get(name)));
  }
  if(item.catalogItemId&&seen.has(item.catalogItemId))issues.push({index,message:'این کالای پایه در همین درخواست تکراری است.'});
  if(item.lineId&&lineIds.has(item.lineId))issues.push({index,message:'شناسهٔ ردیف خرید تکراری است.'});
  if(item.catalogItemId)seen.add(item.catalogItemId);
  if(item.lineId)lineIds.add(item.lineId);
 });
 return issues;
}
