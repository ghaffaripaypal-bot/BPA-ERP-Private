export async function loadWarehouseLedgerExport(params,fetchPage){
 const result=[],seen=new Set();let total,revision;
 for(let page=0;page<10000;page++){
  const next=new URLSearchParams(params);next.set('action','movement-history');next.set('page',String(page));next.set('pageSize','100');
  const data=await fetchPage(next);
  if(!Array.isArray(data.movements)||!Number.isSafeInteger(data.total)||data.total<0||!Number.isSafeInteger(data.snapshotRevision))throw Error('پاسخ دفتر گردش برای خروجی معتبر نیست.');
  if(page===0){total=data.total;revision=data.snapshotRevision;}
  if(data.total!==total||data.snapshotRevision!==revision)throw Error('گردش انبار هم‌زمان تغییر کرد؛ برای خروجی کامل دوباره تلاش کنید.');
  for(const row of data.movements){if(!row.id||seen.has(row.id))throw Error('گردش انبار هم‌زمان تغییر کرد؛ ردیف تکراری در خروجی ثبت نشد.');seen.add(row.id);result.push(row);}
  if(result.length===total)return result;
  if(!data.movements.length||result.length>total)throw Error('پاسخ دفتر گردش ناقص است؛ خروجی ساخته نشد.');
 }
 throw Error('تعداد گردش‌ها بیش از سقف خروجی یک‌باره است؛ بازه را محدود کنید.');
}
