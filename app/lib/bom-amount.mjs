// A conflicting quantity must never silently contribute to a purchasing total.
import {approvedBomUnitConversion} from './bom-unit-approvals.mjs';
import {isKnownEl009Source,verifiedEl009Source} from './el009-provenance.mjs';
const normalize=value=>String(value||'').replace(/[۰-۹]/g,d=>String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d))).replace(/[٠-٩]/g,d=>String('٠١٢٣٤٥٦٧٨٩'.indexOf(d))).replace(/ي/g,'ی').replace(/ك/g,'ک').replace(/\u200c/g,' ').trim();
const unit=value=>normalize(value).replace(/\s/g,'').toLowerCase();
export function safeBomAmount(line,catalogItems=[]){
 const value=normalize(line.quantity).replace(/٫/g,'.');
 const match=value.match(/^(\d+(?:\.\d+)?)(?:\s*\/\s*([1-9]\d*(?:\.\d+)?))?\s*([\p{L}\s]*)$/u);
 if(!match)return {valid:false,amount:0,reason:'مقدار عددی یا کسر معتبر نیست.'};
 const catalog=catalogItems.find(item=>item.id===line.catalogItemId);
 const declaredCode=String(line.itemCode||'').trim().toUpperCase();
 if(!line.bomAuthoring&&((declaredCode==='EL009'&&!catalog)||(catalog?.code?.toUpperCase()==='EL009'&&declaredCode&&!['EL009','/','—','-'].includes(declaredCode))))return {valid:false,amount:0,reason:'هویت کاتالوگ لیبل با ردیف BOM تطبیق ندارد.'};
 const declared=unit(line.unit),embedded=unit(match[3]),effective=embedded||declared||unit(catalog?.baseUnit),target=unit(catalog?.baseUnit);
 const legacyEl009=line.el009Policy==='legacy-v1'&&catalog?.code?.toUpperCase()==='EL009';
 const trackedEl009=catalog?.code?.toUpperCase()==='EL009';
 if(trackedEl009&&!legacyEl009&&!line.bomAuthoring&&!['legacy-v1','owner-500-v1'].includes(line.el009LinePolicy))return {valid:false,amount:0,reason:'مبنای زمان ثبت ردیف لیبل مشخص نیست؛ محاسبه متوقف شد.'};
 if(trackedEl009&&!line.bomAuthoring&&isKnownEl009Source(line.id)){
  let origin;try{origin=typeof line.notes==='string'?JSON.parse(line.notes):line.notes;}catch{origin=undefined;}
  if(declared!=='رول'||effective!=='رول'||!verifiedEl009Source(line,origin)||normalize(line.quantity).replace(/٫/g,'.')!==normalize(origin?.sourceQuantity).replace(/٫/g,'.'))return {valid:false,amount:0,reason:'مقدار، واحد یا منشأ ردیف لیبل با مرجع تأییدشده تطبیق ندارد.'};
 }
 let conversion=catalog?approvedBomUnitConversion(catalog.code,effective,target):null;
 if(legacyEl009&&conversion)conversion={...conversion,factor:1,source:'مبنای پیش از سیاست ۵۰۰تایی'};
 if(declared&&embedded&&embedded!==declared&&!(conversion&&declared===target))return {valid:false,amount:0,reason:'واحد نوشته‌شده در مقدار با واحد ردیف متفاوت است.'};
 const amount=Number(match[1])/Number(match[2]||1);
 // Some imported records were tagged as rolls even though their original
 // source records a piece count. Apply the conversion only when the stored
 // numeric value still exactly matches that documented source; a genuine
 // roll or a later edited quantity keeps its own explicit unit.
 if(!line.bomAuthoring&&!legacyEl009&&!conversion&&catalog?.code?.toUpperCase()==='EL009'&&effective==='رول'&&target==='رول'){
  let source;try{source=typeof line.notes==='string'?JSON.parse(line.notes):line.notes;}catch{source=undefined;}
  const original=normalize(source?.sourceQuantity).replace(/٫/g,'.');
  const verified=verifiedEl009Source(line,source);
  if(source?.quantityBasis==='pieceCount'&&unit(source?.sourceUnit)==='عدد'&&verified!=='pieceCount')return {valid:false,amount:0,reason:'منشأ و هویت ردیف لیبل برای تبدیل عدد به رول تأیید نشده است.'};
  if(!embedded&&source?.quantityBasis==='pieceCount'&&unit(source?.sourceUnit)==='عدد'&&/^\d+(?:\.\d+)?$/.test(original)&&Number(original)===amount){
   if(verified!=='pieceCount')return {valid:false,amount:0,reason:'منشأ و هویت ردیف لیبل برای تبدیل عدد به رول تأیید نشده است.'};
   conversion=approvedBomUnitConversion(catalog.code,'عدد','رول');
  }
  if(source?.sourceFile==='BOM-Stapler60P.pdf'&&Number(source?.sourceRow)===26&&source?.sourceQuantity==='1/1000'&&unit(source?.sourceUnit)==='رول'&&amount===1/1000){
   if(verified!=='consumption')return {valid:false,amount:0,reason:'منشأ و هویت ردیف لیبل استپلر تأیید نشده است.'};
   const approval=approvedBomUnitConversion(catalog.code,'عدد','رول');
   return {valid:true,amount:approval.factor,reason:'',conversion:approval,amountApproval:'تصمیم مدیر ۱۴۰۵/۰۸/۲۶؛ مصرف لیبل محصول ۸×۱۰ برای هر استپلر یک عدد'};
  }
  if(line.el009LinePolicy==='legacy-v1'&&!conversion)return {valid:false,amount:0,reason:'منشأ واحد رولِ ردیف قدیمی لیبل مشخص نیست؛ باید بررسی شود.'};
 }
 if(conversion){
  const amountApproval=conversion.code==='EL009'&&normalize(line.productName).replace(/\s/g,'')==='استپلر60P'&&amount===1.175?'تأیید مدیر ۱۴۰۵/۰۷/۳۰؛ مصرف لیبل محصول استپلر یک عدد':null;
  return {valid:true,amount:(amountApproval?1:amount)*conversion.factor,reason:'',conversion,...(amountApproval?{amountApproval}:{})};
 }
 // This is the exact SI mass relationship, not a supplier/packaging factor.
 if(catalog&&effective!==target&&['گرم','کیلوگرم'].includes(effective)&&['گرم','کیلوگرم'].includes(target))return {valid:true,amount:amount*(effective==='گرم'?0.001:1000),reason:'',unitBasis:'SI'};
 if(!effective || (catalog&&unit(catalog.baseUnit)!==effective))return {valid:false,amount:0,reason:'واحد ردیف با واحد پایهٔ انبار تطبیق ندارد؛ تبدیل تأییدشده لازم است.'};
 return {valid:true,amount,reason:'',...(!declared&&!embedded?{unitBasis:'linked_catalog'}:{})};
}
