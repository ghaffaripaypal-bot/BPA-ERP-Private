import {normalizeFinanceSearch} from './money-input.mjs';
export function advanceRevision(row) {
  return JSON.stringify(['id','personnelId','personnelName','requestDate','amount','installmentCount','installmentAmount','firstDeductionPeriod','status','notes','updatedAt'].map(key=>row[key]));
}

// Search displayed history and current personnel identity without modifying snapshots.
function searchText(value) {
 return normalizeFinanceSearch(String(value ?? '').normalize('NFKC'))
  .replace(/[\u064B-\u065F\u0670\u0640\u200E\u200F\u202A-\u202E\u2066-\u2069]/g,'')
  .replace(/[\u200C\u200D]/g,' ')
  .replace(/(\d{4})[-/](\d{1,2})(?:[-/](\d{1,2}))?/g,(_,year,month,day)=>year+month.padStart(2,'0')+(day?day.padStart(2,'0'):''))
  .replace(/[\/\-\u2010-\u2015]/g,'')
  .replace(/\s+/g,' ').trim();
}
export function advanceMatchesSearch(advance,person,query,scope='record') {
 const tokens=searchText(query).split(' ').filter(Boolean);
 if(!tokens.length)return true;
 const status=advance.status==='active'?'فعال':advance.status==='settled'?'تسویه‌شده':'لغوشده';
 // A recorder can enter advances for many recipients. Never mix the two identities.
 const recipient=[advance.personnelName,person?.fullName,person?.personnelNo];
 const values=scope==='recorder'?[advance.createdByName]:scope==='personnel'?recipient:[...recipient,advance.advanceNo,advance.requestDate,advance.amount,advance.installmentCount,advance.installmentAmount,advance.firstDeductionPeriod,advance.notes,status];
 const fields=values.map(value=>searchText(value).replace(/\s/g,''));
 return tokens.every(token=>fields.some(field=>field.includes(token)));
}
