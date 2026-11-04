import {latinDigits} from './production-period.mjs';

function numeric(value,positive=false){
 if(typeof value!=='number'&&typeof value!=='string')return undefined;
 const raw=latinDigits(String(value)).trim().replace('٫','.');
 if(!/^\d+(?:\.\d+)?$/.test(raw))return undefined;
 const n=Number(raw);
 return Number.isFinite(n)&&n<=1e9&&(positive?n>0:n>=0)?n:undefined;
}
function createdTime(value){
 if(typeof value!=='string')return NaN;
 const raw=value.trim(),match=/^(\d{4})-(\d{2})-(\d{2})[ T]\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})?$/.exec(raw);
 if(!match)return NaN;
 const [year,month,day]=match.slice(1).map(Number),date=new Date(Date.UTC(year,month-1,day));
 if(date.getUTCFullYear()!==year||date.getUTCMonth()!==month-1||date.getUTCDate()!==day)return NaN;
 return Date.parse(/(?:Z|[+-]\d{2}:\d{2})$/.test(raw)?raw:raw.replace(' ','T')+'Z');
}
function consumption(record){
 try{
  const details=typeof record.operationDetails==='string'?JSON.parse(record.operationDetails):record.operationDetails;
  const basis=details?.injection?.consumption;
  return basis&&typeof basis==='object'&&!Array.isArray(basis)&&basis.version===1?basis:null;
 }catch{return null;}
}
/** Reuse recorded settings and the existing whole-report runner weight, never production counts.
 * @returns {{pieceWeightGrams?:number,cycleSeconds?:number,runnerScrapKg?:number}}
 */
export function injectionEntryDefaults(records,{partName,moldCode}){
 if(!partName||!moldCode)return {};
 const candidates=records.filter(row=>row.formType==='injection'&&row.result!=='cancelled'&&row.productName===partName&&row.moldCode===moldCode)
  .map(row=>({row,time:createdTime(row.createdAt)})).filter(entry=>Number.isFinite(entry.time))
  .sort((a,b)=>b.time-a.time||String(b.row.id).localeCompare(String(a.row.id)));
 /** @type {{pieceWeightGrams?:number,cycleSeconds?:number,runnerScrapKg?:number}} */
 const result={};
 for(const {row} of candidates){
  const basis=consumption(row),piece=numeric(basis?.pieceWeightGrams,true),cycle=numeric(row.cycleSeconds),runner=numeric(basis?.runnerScrapKg);
  if(result.pieceWeightGrams===undefined&&piece!==undefined)result.pieceWeightGrams=piece;
  if(result.cycleSeconds===undefined&&cycle!==undefined)result.cycleSeconds=cycle;
  if(result.runnerScrapKg===undefined&&runner!==undefined)result.runnerScrapKg=runner;
  if(result.pieceWeightGrams!==undefined&&result.cycleSeconds!==undefined&&result.runnerScrapKg!==undefined)break;
 }
 return result;
}
