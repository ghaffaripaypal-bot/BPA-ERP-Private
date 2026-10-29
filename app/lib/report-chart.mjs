/** Only raw API quantities enter charts. Missing values never become measured zero. */
export function signedChartNumber(value){
 if(value===null||value===undefined||typeof value==='boolean'||typeof value==='string'&&!value.trim())return null;
 const n=Number(value);return Number.isFinite(n)?n:null;
}
// Counts, samples and durations remain nonnegative unless a series explicitly
// represents a signed domain (the inventory balance, not its order threshold).
export function chartNumber(value){const n=signedChartNumber(value);return n!==null&&n>=0?n:null;}
export function chartGroups(points){
 const groups=new Map();
 for(const point of points){const unit=point.unit||'واحد نامشخص';if(!groups.has(unit))groups.set(unit,{unit,points:[],min:null,max:null});const group=groups.get(unit),values=point.values.map((value,i)=>point.signed?.[i]?signedChartNumber(value):chartNumber(value));group.points.push({...point,values});const known=values.filter(v=>v!==null);if(known.length){group.min=Math.min(group.min??0,...known);group.max=Math.max(group.max??0,...known);}}
 return [...groups.values()];
}
