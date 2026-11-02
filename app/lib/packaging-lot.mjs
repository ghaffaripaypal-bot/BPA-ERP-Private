/** The selected physical source owns the Lot; packaging never creates one. */
export function inheritedPackagingLot(sourceLot, enteredLot) {
 const lot=typeof sourceLot==='string'?sourceLot:'';
 if(!lot.trim())return {lot:'',error:'Lot مبدأ ثبت نشده است؛ پیش از بسته‌بندی، Lot مونتاژ یا موجودی ورودی را بررسی کنید.'};
 if(enteredLot!==undefined&&enteredLot!==null&&(typeof enteredLot!=='string'||enteredLot.trim()!==lot.trim()))return {lot:'',error:'Lot بسته‌بندی باید همان Lot مبدأ باشد؛ تغییر Lot مجاز نیست.'};
 return {lot,error:''};
}
