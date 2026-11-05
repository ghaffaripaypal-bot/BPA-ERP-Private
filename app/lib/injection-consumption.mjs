import {latinDigits} from './production-period.mjs';
import {ProductionRevisionError} from './production-revision-error.mjs';
const fail=message=>{throw new ProductionRevisionError(message,400);};
function amount(value,label,positive=false,integer=false){
 const raw=latinDigits(String(value??'')).trim().replace('٫','.');
 const n=Number(raw);
 if(!/^\d+(?:\.\d+)?$/.test(raw)||!Number.isFinite(n)||n>1e9||(positive?n<=0:n<0)||(integer&&!Number.isSafeInteger(n)))fail(`${label} باید عدد ${integer?'صحیح ':''}${positive?'مثبت':'نامنفی'} و معتبر باشد.`);
 return n;
}
const round=n=>Math.round(n*1e9)/1e9;
/** Rejected piece mass is already included in shots; it is evidence, never added twice. */
export function injectionConsumption(basis,counts){
 if(basis===undefined)return null;
 if(!basis||typeof basis!=='object'||Array.isArray(basis)||basis.version!==1)fail('مبنای محاسبهٔ مصرف تزریق معتبر نیست.');
 const pieceWeightGrams=amount(basis.pieceWeightGrams,'وزن یک قطعه',true),cavities=amount(basis.cavities,'کویتهٔ فعال',true,true),shots=amount(basis.shots,'تعداد ضرب',true,true);
 const totalCount=cavities*shots,good=amount(counts.acceptedCount,'تعداد سالم',false,true),reject=amount(counts.scrapCount,'تعداد معیوب',false,true);
 if(!Number.isSafeInteger(totalCount)||totalCount>1e9||totalCount!==Number(counts.totalCount)||good+reject!==totalCount)fail('تعداد کویته × تعداد ضرب باید با تعداد کل و جمع سالم و معیوب برابر باشد.');
 const runnerScrapKg=amount(basis.runnerScrapKg??0,'وزن راهگاه'),clumpKg=amount(basis.clumpKg??0,'وزن دورریز اضافه'),partsKg=round(pieceWeightGrams*totalCount/1000),materialKg=round(partsKg+runnerScrapKg+clumpKg);
 if(materialKg<=0||materialKg>1e9)fail('جمع مصرف ماده خارج از محدودهٔ معتبر است.');
 return {version:1,pieceWeightGrams,cavities,shots,totalCount,partsKg,rejectMassKg:round(pieceWeightGrams*reject/1000),runnerScrapKg,clumpKg,materialKg};
}
