import {normalizeFinanceSearch} from './money-input.mjs';
export function advanceRevision(row) {
  return JSON.stringify(['id','personnelId','personnelName','requestDate','amount','installmentCount','installmentAmount','firstDeductionPeriod','status','notes','updatedAt'].map(key=>row[key]));
}

// A payroll row, including a zero-deduction row, satisfies this presence check.
// Counts are advance records, not people, installments, balances or settlements.
export function summarizePayrollAdvances(advances, entries, periodLabel) {
 const isValidPeriod=/^1[34][0-9]{2}\/(0[1-9]|1[0-2])$/.test(periodLabel);
 const active=advances.filter(row=>row.status==='active');
 const payrollPeople=new Set(entries.filter(row=>row.periodLabel===periodLabel).map(row=>row.personnelId));
 const missing=isValidPeriod?active.filter(row=>row.firstDeductionPeriod<=periodLabel&&!payrollPeople.has(row.personnelId)):[];
 return {periodLabel,isValidPeriod,activeIds:active.map(row=>row.id),activeCount:active.length,
  originalAmountAllTime:active.reduce((sum,row)=>sum+Number(row.amount||0),0),
  missingPayrollIds:missing.map(row=>row.id),missingPayrollCount:missing.length,
  missingPayrollPersonnelCount:new Set(missing.map(row=>row.personnelId)).size};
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
