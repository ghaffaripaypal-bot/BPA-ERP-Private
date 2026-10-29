/** Existing text is retained by document line identity, never matched to master data. */
export function retainedPurchaseText(item,index,previous=[]){
 const prior=item.lineId?previous.find(row=>row.lineId===item.lineId):previous[index];
 return Boolean(prior&&!prior.catalogItemId&&(!item.lineId?!prior.lineId:true)&&prior.itemName===item.itemName&&prior.unit===item.unit);
}
export function purchaseIdentityIssues(items,previous=[]){
 const seen=new Set(),lineIds=new Set(),issues=[];
 items.forEach((item,index)=>{
  if(!item.catalogItemId&&!retainedPurchaseText(item,index,previous))issues.push({index,message:'کالای پایه را از انتخابگر کالاهای تعریف‌شده انتخاب کنید.'});
  if(item.catalogItemId&&seen.has(item.catalogItemId))issues.push({index,message:'این کالای پایه در همین درخواست تکراری است.'});
  if(item.lineId&&lineIds.has(item.lineId))issues.push({index,message:'شناسهٔ ردیف خرید تکراری است.'});
  if(item.catalogItemId)seen.add(item.catalogItemId);
  if(item.lineId)lineIds.add(item.lineId);
 });
 return issues;
}
