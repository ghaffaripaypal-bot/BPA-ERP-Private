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
 const rows=[...ledger].reverse();
 const openingBalance=Number(account.openingBalance)+rows.filter(row=>from&&row.transactionDate<from).reduce((sum,row)=>sum+Number(row.debit)-Number(row.credit),0);
 const selected=rows.filter(row=>!from||(row.transactionDate>=from&&row.transactionDate<=to));
 const closingBalance=openingBalance+selected.reduce((sum,row)=>sum+Number(row.debit)-Number(row.credit),0);
 return {rows:selected,openingBalance,closingBalance};
}
