import {normalizeFinanceSearch} from './money-input.mjs';
const jalaliDate=/^1[34]\d{2}\/(0[1-9]|1[0-2])\/(0[1-9]|[12]\d|3[01])$/;
function validDate(value){
 if(!jalaliDate.test(value))return false;
 const [year,month,day]=value.split('/').map(Number);
 if(day>(month<=6?31:month<=11?30:29)){
  if(month!==12||day!==30)return false;
  const calendar=new Intl.DateTimeFormat('en-US-u-ca-persian',{year:'numeric',month:'numeric',day:'numeric',timeZone:'UTC'});
  return Array.from({length:5},(_,i)=>new Date(Date.UTC(year+622,2,18+i))).some(date=>{
   const parts=Object.fromEntries(calendar.formatToParts(date).map(part=>[part.type,part.value]));
   return Number(parts.year)===year&&Number(parts.month)===12&&Number(parts.day)===30;
  });
 }
 return true;
}

function validateRange(from,to){
 if(Boolean(from)!==Boolean(to))throw Error('تاریخ شروع و پایان دفتر را با هم انتخاب کنید.');
 if((from&&!validDate(from))||(to&&!validDate(to))||from>to)throw Error('بازهٔ تاریخ دفتر معتبر نیست.');
}

export function financeRowsInDateRange(rows,from,to){
 validateRange(from,to);
 return from?rows.filter(row=>row.transactionDate>=from&&row.transactionDate<=to):rows;
}

export function financeLedgerSelection(ledger,{accountId,search='',category='',from='',to=''}={}){
 const rows=financeRowsInDateRange(ledger,from,to);
 const query=normalizeFinanceSearch(search);
 const descending=(left,right)=>left===right?0:left>right?-1:1;
 return rows.filter(row=>(accountId===undefined||row.accountId===accountId)&&row.status!=='cancelled'&&!row.cancelledAt&&(!category||row.category===category)&&normalizeFinanceSearch([row.transactionDate,row.counterparty,row.description,row.category,row.notes,row.referenceNo,row.debit,row.credit].join(' ')).includes(query))
  .sort((a,b)=>descending(a.transactionDate,b.transactionDate)||descending(a.createdAt||'',b.createdAt||'')||descending(a.id||'',b.id||''));
}

export function financeLedgerWindow(account,ledger,from='',to=''){
 validateRange(from,to);
 const rows=[...ledger.filter(row=>row.status!=='cancelled'&&!row.cancelledAt)].reverse();
 const exact=value=>{if(typeof value!=='number'||!Number.isSafeInteger(value))throw Error('مانده دقیق نامشخص است؛ خروجی مالی نیازمند بررسی داده است.');return BigInt(value);};
 const toNumber=value=>{if(value<BigInt(Number.MIN_SAFE_INTEGER)||value>BigInt(Number.MAX_SAFE_INTEGER))throw Error('مانده دقیق نامشخص است؛ خروجی مالی نیازمند بررسی داده است.');return Number(value);};
 const sum=items=>items.reduce((total,row)=>total+exact(row.debit)-exact(row.credit),0n);
 const opening=exact(account.openingBalance)+sum(rows.filter(row=>from&&row.transactionDate<from));
 const openingBalance=toNumber(opening);
 const selected=rows.filter(row=>!from||(row.transactionDate>=from&&row.transactionDate<=to));
 const closingBalance=toNumber(opening+sum(selected));
 return {rows:selected,openingBalance,closingBalance};
}
