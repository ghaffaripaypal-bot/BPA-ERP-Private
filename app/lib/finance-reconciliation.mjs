export function normalizeFinanceDate(value) {
  const text = String(value ?? '').replace(/[۰-۹]/g, d => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d))).replace(/[٠-٩]/g, d => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d))).trim();
  const match = text.match(/^(\d{4})[\/-](\d{1,2})[\/-](\d{1,2})(?:[ T]\d{1,2}:\d{2}(?::\d{2})?)?$/);
  if (!match || +match[2] < 1 || +match[2] > 12 || +match[3] < 1 || +match[3] > 31) throw new Error('تاریخ صورت‌حساب باید به شکل سال/ماه/روز و هم‌تقویم با ثبت سیستم باشد.');
  return `${match[1]}/${match[2].padStart(2,'0')}/${match[3].padStart(2,'0')}`;
}

export function reconcileFinanceRows(bankRows, transactions) {
  if (!bankRows.length) throw new Error('صورت‌حساب ردیف قابل مقایسه ندارد.');
  const bank = bankRows.map(row => ({...row,date:normalizeFinanceDate(row.date)}));
  const dates = bank.map(row=>row.date).sort();
  const from=dates[0], to=dates.at(-1);
  const systemRows=transactions.filter(row=>row.status!=='cancelled'&&!row.cancelledAt).filter(row=>{const date=normalizeFinanceDate(row.transactionDate);return date>=from && date<=to;});
  const used = new Set();
  const unmatchedBank=bank.filter(row=>{
    const index=systemRows.findIndex((item,i)=>!used.has(i) && normalizeFinanceDate(item.transactionDate)===row.date && Number(item.debit)-Number(item.credit)===row.amount);
    if(index<0)return true;
    used.add(index);return false;
  });
  return {bankCount:bank.length,systemCount:systemRows.length,bankTotal:bank.reduce((n,r)=>n+r.amount,0),systemTotal:systemRows.reduce((n,r)=>n+Number(r.debit)-Number(r.credit),0),unmatchedBank,unmatchedSystem:systemRows.filter((_,i)=>!used.has(i)),from,to};
}
