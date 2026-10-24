export const READY_PACKING_VERSION='owner-ready-packing-14050802-v1';
export const readyProducts=Object.freeze([
 {code:'HPB-L',name:'هندل کارتریج استپلر سایز لارج',bulkCodes:['EHL001'],outputCode:'HPB-L',boxSize:1,cartonBoxes:10,modules:[]},
 {code:'PA-BF-18',name:'فورسپس سایز ۱۸',bulkCodes:['PA-BF-18'],outputCode:'PA-BF-18',boxSize:10,cartonBoxes:10,modules:[]},
 // Owner supplied this official code; preserve the existing legacy catalog ID
 // instead of creating a duplicate or adopting the unused EFC02 definition.
 {code:'PA-BF-23',name:'فورسپس سایز ۲۳',bulkCodes:['PA-BF-23','ITM-E72434FC'],outputCode:'PA-BF-23',outputCodes:['PA-BF-23','ITM-E72434FC'],legacyCatalogId:'CAT-FD96CD1D-2',boxSize:10,cartonBoxes:10,modules:[]},
].map(p=>Object.freeze(p)));
const integer=n=>typeof n==='number'&&Number.isSafeInteger(n)&&n>=0;
export function readyPackingPlan(code,count,widths={}){
 const product=readyProducts.find(p=>p.code===code);
 if(!product||!integer(count)||count===0)throw Error('محصول و تعداد صحیح بسته‌بندی را انتخاب کنید.');
 const boxes=Math.ceil(count/product.boxSize),cartons=Math.ceil(boxes/product.cartonBoxes);
 if(!Number.isSafeInteger(count+boxes+cartons))throw Error('تعداد بسته‌بندی از محدودهٔ مجاز بیشتر است.');
 const lines=[],blockers=[],line=(code,name,quantity,unit='عدد',extra={})=>lines.push({code,name,quantity,unit,...extra});
 const handle=code==='HPB-L';
 if(handle){
  line('EHL002','تایوک هندل استپلر',count);
  line('EP020','جعبه هندل استپلر',boxes);
  blockers.push('بلیستر اختصاصی هندل در انبار تعریف نشده است.','کارتن مادر هندل در انبار تعریف نشده است.');
 }else{
  if(!integer(widths?.width15)||!integer(widths?.width20)||widths.width15+widths.width20!==count)throw Error('جمع تعداد بسته‌بندی با عرض ۱۵ و ۲۰ باید برابر تعداد محصول باشد؛ هر محصول فقط یک عرض مصرف می‌کند.');
  line('EP002','رول بسته‌بندی؛ ۳۰ سانتی‌متر برای هر محصول',count*1500/1000000,'رول',{width15:widths.width15,width20:widths.width20});
  line('EP049','جعبه فورسپس بیوپسی',boxes);line('EP042','کارتن مادر فورسپس',cartons);
 }
 line('EL009','لیبل هشت در ده؛ محصول، جعبه و کارتن',count+boxes+cartons,'رول',{breakdown:{product:count,box:boxes,carton:cartons}});
 line('EL012','لیبل چهار تکه',count,'رول');
 line('EO863','اندیکاتور چسب‌دار',count);
 return{product,ruleVersion:READY_PACKING_VERSION,count,boxes,cartons,lines,blockers,authenticityLabelCount:count};
}
