export const FINANCE_MONEY_ERROR='مبلغ باید عدد صحیح از ۱ تا ۱۰٬۰۰۰٬۰۰۰٬۰۰۰٬۰۰۰ ریال با جداکننده هزارگان معتبر باشد.';
export function financeMoney(raw){
 const value=String(raw??'').trim().replace(/[۰-۹]/g,d=>String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d))).replace(/[٠-٩]/g,d=>String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
 if(!/^(?:\d+|\d{1,3}(?:[,٬]\d{3})+)$/.test(value))return {valid:false,text:String(raw??''),value:0};
 const amount=Number(value.replace(/[,٬]/g,''));
 if(!Number.isSafeInteger(amount)||amount<1||amount>10000000000000)return {valid:false,text:String(raw??''),value:0};
 return {valid:true,text:String(amount).replace(/\B(?=(\d{3})+(?!\d))/g,','),value:amount};
}
export function financeMoneyWords(value){
 const ones=['','یک','دو','سه','چهار','پنج','شش','هفت','هشت','نه','ده','یازده','دوازده','سیزده','چهارده','پانزده','شانزده','هفده','هجده','نوزده'];
 const tens=['','','بیست','سی','چهل','پنجاه','شصت','هفتاد','هشتاد','نود'],hundreds=['','صد','دویست','سیصد','چهارصد','پانصد','ششصد','هفتصد','هشتصد','نهصد'];
 const group=n=>{const parts=[];if(n>=100){parts.push(hundreds[Math.floor(n/100)]);n%=100;}if(n>=20){parts.push(tens[Math.floor(n/10)]);n%=10;}if(n)parts.push(ones[n]);return parts.join(' و ');};
 const parts=[],scales=['','هزار','میلیون','میلیارد','تریلیون'];let i=0;
 while(value>0){const n=value%1000;if(n)parts.unshift([group(n),scales[i]].filter(Boolean).join(' '));value=Math.floor(value/1000);i++;}
 return parts.join(' و ')+' ریال';
}
