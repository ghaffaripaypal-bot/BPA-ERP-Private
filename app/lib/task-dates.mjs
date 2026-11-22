// Jalali display/input helpers for tasks. Storage stays ISO (Tehran day).
const persianParts=new Intl.DateTimeFormat('en-US-u-ca-persian-nu-latn',{timeZone:'UTC',year:'numeric',month:'numeric',day:'numeric'});
const toLatin=value=>String(value??'').replace(/[۰-۹]/g,d=>String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d))).replace(/[٠-٩]/g,d=>String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
const faDigits=value=>String(value).replace(/\d/g,d=>'۰۱۲۳۴۵۶۷۸۹'[Number(d)]);
function parts(date){
 const out=Object.fromEntries(persianParts.formatToParts(date).filter(p=>p.type!=='literal').map(p=>[p.type,Number(String(p.value).replace(/\D/g,''))]));
 return {year:out.year,month:out.month,day:out.day};
}
export function isoToJalali(iso){
 if(!/^\d{4}-\d{2}-\d{2}$/.test(String(iso||'')))return '';
 const {year,month,day}=parts(new Date(iso+'T12:00:00Z'));
 return `${year}/${String(month).padStart(2,'0')}/${String(day).padStart(2,'0')}`;
}
export function jalaliToIso(value){
 const match=/^(\d{4})[/-](\d{1,2})[/-](\d{1,2})$/.exec(toLatin(value).trim());
 if(!match)return '';
 const [year,month,day]=match.slice(1).map(Number);
 if(month<1||month>12||day<1||day>31)return '';
 const start=Date.UTC(year+621,2,1,12);
 for(let offset=0;offset<400;offset++){
  const candidate=new Date(start+offset*86400000),p=parts(candidate);
  if(p.year===year&&p.month===month&&p.day===day)return candidate.toISOString().slice(0,10);
  if(p.year>year)break;
 }
 return '';
}
const longFormat=new Intl.DateTimeFormat('fa-IR-u-ca-persian',{timeZone:'UTC',day:'numeric',month:'long'});
const fullFormat=new Intl.DateTimeFormat('fa-IR-u-ca-persian',{timeZone:'UTC',weekday:'long',day:'numeric',month:'long',year:'numeric'});
export function displayTaskDate(iso,{full=false}={}){
 if(!/^\d{4}-\d{2}-\d{2}$/.test(String(iso||'')))return '';
 return (full?fullFormat:longFormat).format(new Date(iso+'T12:00:00Z'));
}
export function dayDiff(fromIso,toIso){return Math.round((Date.parse(toIso+'T12:00:00Z')-Date.parse(fromIso+'T12:00:00Z'))/86400000);}
export function addIsoDays(iso,count){return new Date(Date.parse(iso+'T12:00:00Z')+count*86400000).toISOString().slice(0,10);}
export function dueLabel(dueIso,todayIso){
 if(!dueIso)return 'بدون مهلت';
 const diff=dayDiff(todayIso,dueIso);
 if(diff===0)return 'مهلت امروز';
 if(diff===1)return 'مهلت فردا';
 if(diff<0)return `${faDigits(-diff)} روز از مهلت گذشته`;
 return `مهلت ${displayTaskDate(dueIso)}`;
}
export function timestampToTehran(value){
 const raw=String(value||'');if(!raw)return '';
 const date=new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(raw)?raw:raw.replace(' ','T')+'Z');
 if(Number.isNaN(date.getTime()))return '';
 return new Intl.DateTimeFormat('fa-IR-u-ca-persian',{timeZone:'Asia/Tehran',day:'numeric',month:'long',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(date);
}
// Mizito-style stamp for report log entries: «دوشنبه ۲۶ آبان · ۰۹:۵۲» plus a relative age.
const stampFormat=new Intl.DateTimeFormat('fa-IR-u-ca-persian',{timeZone:'Asia/Tehran',weekday:'long',day:'numeric',month:'long'});
const clockFormat=new Intl.DateTimeFormat('fa-IR',{timeZone:'Asia/Tehran',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
const tehranIso=date=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Tehran',year:'numeric',month:'2-digit',day:'2-digit'}).format(date);
export function reportStamp(value,now=Date.now()){
 const raw=String(value||'');if(!raw)return {when:'',ago:''};
 const date=new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(raw)?raw:raw.replace(' ','T')+'Z');
 if(Number.isNaN(date.getTime()))return {when:'',ago:''};
 const minutes=Math.max(0,Math.floor((now-date.getTime())/60000));
 const days=dayDiff(tehranIso(date),tehranIso(new Date(now)));
 const ago=minutes<1?'همین حالا':minutes<60?`${faDigits(minutes)} دقیقه قبل`:days===0?`${faDigits(Math.floor(minutes/60))} ساعت قبل`:days===1?'دیروز':days<30?`${faDigits(days)} روز قبل`:days<365?`${faDigits(Math.floor(days/30))} ماه قبل`:`${faDigits(Math.floor(days/365))} سال قبل`;
 return {when:`${stampFormat.format(date)} · ${clockFormat.format(date)}`,ago};
}
export {faDigits,toLatin};
