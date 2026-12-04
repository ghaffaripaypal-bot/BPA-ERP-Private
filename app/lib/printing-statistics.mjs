import {latinDigits} from './locale-format.mjs';

// Owner decisions 1405/08/13 and 1405/08/17: observation counts only. These codes never
// change processing requirements, batch stages, recipes or inventory.
const trocarPrintCodes={'5':['ET014','ET028'],'10':['ET050','ET043'],'12':['ET015','ET045']};
const staplerPrintCodes=['ES024','ES017'];
const opticalUpperCapCode='EOT003';
const approvedCodes=[...Object.values(trocarPrintCodes).flat(),...staplerPrintCodes,opticalUpperCapCode];
const familyPrefix=product=>/استپلر/.test(String(product))?'ES':/تروکار/.test(String(product))?'ET':'';
const opticalProduct=(product,productCode)=>productCode ? productCode==='BPO-12' : /اپتیک|optic/i.test(String(product));
export function printingStatisticParts(product,catalog=[],productCode=''){
 const prefix=familyPrefix(product),parts=[];
 const size=/^BP[SDO]-(5|10|12)$/.exec(productCode)?.[1]??/(?:^|\D)(5|10|12)(?:\D|$)/.exec(latinDigits(product))?.[1];
 const codes=prefix==='ES'?staplerPrintCodes:prefix==='ET'?[
  ...(trocarPrintCodes[size]||[]), ...(opticalProduct(product,productCode)?[opticalUpperCapCode]:[]),
 ]:[];
 for(const code of codes){
  const active=item=>Boolean(item.is_active??item.isActive??true);
  const matches=catalog.filter(c=>String(c.code).toUpperCase()===code&&active(c));
  if(matches.length===1&&typeof matches[0].name==='string'&&matches[0].name.trim())parts.push({code,name:matches[0].name});
 }
 return parts;
}
const quantities=rows=>{
 const counts=new Map();for(const row of rows||[])counts.set(row.part,(counts.get(row.part)||0)+Number(row.count));
 return JSON.stringify([...counts].sort(([a],[b])=>a.localeCompare(b)));
};
export function printingCountsUnchanged(before,after,oldParts={},nextParts={}){
 return ['product_name','module_name','activity_type','activity_name'].every(k=>before[k]===after[k])
  &&['total_count','healthy_count','repair_pending_count','repaired_count','washing_count','scrap_count','returned_count'].every(k=>Number(before[k]||0)===Number(after[k]||0))
  &&['waste','returns'].every(k=>quantities(oldParts[k])===quantities(nextParts[k]));
}
export function validateLegacyPrintingQuantities(oldParts,nextParts,options){
 const current=new Set(options.map(p=>p.name));
 for(const kind of ['waste','returns'])if(quantities((oldParts[kind]||[]).filter(r=>!current.has(r.part)))!==quantities((nextParts[kind]||[]).filter(r=>!current.has(r.part))))throw Error('مقدار ضایعات یا مرجوعی قطعهٔ قدیمی خارج از فهرست چاپ باید بدون تغییر حفظ شود.');
}
export function resolvePrintingStatisticPart(input,{productName,moduleName,activityType='production',options=[],previous,unchanged=false}){
 if(moduleName!=='چاپ قطعات'||activityType==='support'){
  if(input!==undefined)throw Error('قطعهٔ آمار چاپ فقط برای آمار چاپ قطعات است.');
  return undefined;
 }
 if(input!==undefined&&(!input||typeof input!=='object'||Array.isArray(input)||typeof input.code!=='string'||!input.code.trim()))throw Error('قطعهٔ آمار چاپ را از فهرست انتخاب کنید.');
 const code=String(input?.code??previous?.code??'').toUpperCase(),prefix=familyPrefix(productName);
 if(!input&&!previous&&unchanged)return undefined; // Unchanged legacy observation, no inferred identity.
 const belongs=code===opticalUpperCapCode ? prefix==='ET'&&opticalProduct(productName) : code.startsWith(prefix);
 if(!prefix||!approvedCodes.includes(code)||!belongs)throw Error('قطعهٔ آمار چاپ باید از فهرست مصوب همین خانواده باشد.');
 if(unchanged&&previous?.code===code&&typeof previous.name==='string'&&previous.name)return {code,name:previous.name};
 const current=options.find(p=>p.code===code);
 if(!current)throw Error('قطعهٔ آمار چاپ فعال و یکتا را از فهرست مصوب انتخاب کنید.');
 return {code:current.code,name:current.name};
}
