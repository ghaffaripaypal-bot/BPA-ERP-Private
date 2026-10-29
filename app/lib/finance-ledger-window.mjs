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

export function financeLedgerWindow(account,ledger,from='',to=''){
 if(Boolean(from)!==Boolean(to))throw Error('برای خروجی دوره‌ای، تاریخ شروع و پایان را با هم انتخاب کنید.');
 if((from&&!validDate(from))||(to&&!validDate(to))||from>to)throw Error('بازهٔ تاریخ خروجی معتبر نیست.');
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
