// A conflicting quantity must never silently contribute to a purchasing total.
import {approvedBomUnitConversion} from './bom-unit-approvals.mjs';
const normalize=value=>String(value||'').replace(/[۰-۹]/g,d=>String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d))).replace(/[٠-٩]/g,d=>String('٠١٢٣٤٥٦٧٨٩'.indexOf(d))).replace(/ي/g,'ی').replace(/ك/g,'ک').replace(/\u200c/g,' ').trim();
const unit=value=>normalize(value).replace(/\s/g,'').toLowerCase();
export function safeBomAmount(line,catalogItems=[]){
 const value=normalize(line.quantity).replace(/٫/g,'.');
 const match=value.match(/^(\d+(?:\.\d+)?)(?:\s*\/\s*([1-9]\d*(?:\.\d+)?))?\s*([\p{L}\s]*)$/u);
 if(!match)return {valid:false,amount:0,reason:'مقدار عددی یا کسر معتبر نیست.'};
 const catalog=catalogItems.find(item=>item.id===line.catalogItemId);
 const declared=unit(line.unit),embedded=unit(match[3]),effective=embedded||declared||unit(catalog?.baseUnit),target=unit(catalog?.baseUnit);
 const conversion=catalog?approvedBomUnitConversion(catalog.code,effective,target):null;
 if(declared&&embedded&&embedded!==declared&&!(conversion&&declared===target))return {valid:false,amount:0,reason:'واحد نوشته‌شده در مقدار با واحد ردیف متفاوت است.'};
 const amount=Number(match[1])/Number(match[2]||1);
 if(conversion){
  const amountApproval=conversion.code==='EL009'&&normalize(line.productName).replace(/\s/g,'')==='استپلر60P'&&amount===1.175?'تأیید مدیر ۱۴۰۵/۰۷/۳۰؛ مصرف لیبل محصول استپلر یک عدد':null;
  return {valid:true,amount:amountApproval?1:amount*conversion.factor,reason:'',conversion,...(amountApproval?{amountApproval}:{})};
 }
 // This is the exact SI mass relationship, not a supplier/packaging factor.
 if(catalog&&effective!==target&&['گرم','کیلوگرم'].includes(effective)&&['گرم','کیلوگرم'].includes(target))return {valid:true,amount:amount*(effective==='گرم'?0.001:1000),reason:'',unitBasis:'SI'};
 if(!effective || (catalog&&unit(catalog.baseUnit)!==effective))return {valid:false,amount:0,reason:'واحد ردیف با واحد پایهٔ انبار تطبیق ندارد؛ تبدیل تأییدشده لازم است.'};
 return {valid:true,amount,reason:'',...(!declared&&!embedded?{unitBasis:'linked_catalog'}:{})};
}
