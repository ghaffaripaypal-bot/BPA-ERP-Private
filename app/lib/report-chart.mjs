/** Only raw API quantities enter charts. Missing values never become measured zero. */
export function chartNumber(value){
 if(value===null||value===undefined||typeof value==='boolean'||typeof value==='string'&&!value.trim())return null;
 const n=Number(value);return Number.isFinite(n)&&n>=0?n:null;
}
export function chartGroups(points){
 const groups=new Map();
 for(const point of points){const unit=point.unit||'واحد نامشخص';if(!groups.has(unit))groups.set(unit,{unit,points:[],max:null});const group=groups.get(unit),values=point.values.map(chartNumber);group.points.push({...point,values});const known=values.filter(v=>v!==null);if(known.length)group.max=Math.max(group.max??0,...known);}
 return [...groups.values()];
}
