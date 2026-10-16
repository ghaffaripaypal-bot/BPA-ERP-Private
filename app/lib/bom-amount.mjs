// A conflicting quantity must never silently contribute to a purchasing total.
const normalize=value=>String(value||'').replace(/[۰-۹]/g,d=>String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d))).replace(/[٠-٩]/g,d=>String('٠١٢٣٤٥٦٧٨٩'.indexOf(d))).replace(/ي/g,'ی').replace(/ك/g,'ک').replace(/\u200c/g,' ').trim();
const unit=value=>normalize(value).replace(/\s/g,'').toLowerCase();
export function safeBomAmount(line,catalogItems=[]){
 const value=normalize(line.quantity).replace(/٫/g,'.');
 const match=value.match(/^(\d+(?:\.\d+)?)(?:\s*\/\s*([1-9]\d*(?:\.\d+)?))?\s*([^\d]*)$/);
 if(!match)return {valid:false,amount:0,reason:'مقدار عددی یا کسر معتبر نیست.'};
 const declared=unit(line.unit),embedded=unit(match[3]);
 if(embedded&&embedded!==declared)return {valid:false,amount:0,reason:'واحد نوشته‌شده در مقدار با واحد ردیف متفاوت است.'};
 const catalog=catalogItems.find(item=>item.id===line.catalogItemId);
 if(!declared || (catalog&&unit(catalog.baseUnit)!==declared))return {valid:false,amount:0,reason:'واحد ردیف با واحد پایهٔ انبار تطبیق ندارد؛ تبدیل تأییدشده لازم است.'};
 return {valid:true,amount:Number(match[1])/Number(match[2]||1),reason:''};
}
