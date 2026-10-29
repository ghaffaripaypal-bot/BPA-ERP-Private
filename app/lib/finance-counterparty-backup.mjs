/** Additive pre110 compatibility only. Never infer a master from free text. */
export async function prepareFinanceCounterpartyBackup(d1,target,allowed,invalid){
 const master='finance_counterparties',transactions='finance_transactions',cancellations='finance_transaction_cancellations';
 const selected=allowed.includes(master)||allowed.includes(transactions);
 if(!selected)return target;
 const installed=(await d1.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='finance_counterparties'").all()).results.length>0;
 if(!installed)return target;
 if(![master,transactions,cancellations].every(name=>allowed.includes(name)))invalid('بازیابی مرجع طرف حساب، گردش و سابقه ابطال باید یکپارچه باشد.');
 const data=target?.data;
 if(!data||!Array.isArray(target.tables)||!Array.isArray(data[transactions]))return target; // Main shape validation reports malformed files.
 if(!Object.hasOwn(data,master)){
  if(data[transactions].some(row=>!row||Object.hasOwn(row,'counterparty_id')))invalid('پشتیبان دارای شناسه طرف حساب بدون مرجع همان ساختار معتبر نیست.');
  target={...target,tables:[...target.tables,master],data:{...data,[master]:[],[transactions]:data[transactions].map(row=>({...row,counterparty_id:null}))}};
 }
 if(!Array.isArray(target.data[master]))return target;
 const references=target.data[master],byId=new Map();
 for(const row of references){
  if(!row||typeof row.id!=='string'||!row.id||byId.has(row.id)||typeof row.canonical_id!=='string'||![0,1].includes(row.is_active))invalid('مرجع طرف حساب در پشتیبان معتبر نیست.');
  byId.set(row.id,row);
 }
 for(const row of references){const canonical=byId.get(row.canonical_id);if(!canonical||canonical.id!==canonical.canonical_id||row.id!==row.canonical_id&&row.is_active!==0)invalid('مرجع نهایی یا زنجیره ادغام در پشتیبان معتبر نیست.');}
 for(const row of target.data[transactions])if(!row||!Object.hasOwn(row,'counterparty_id')||row.counterparty_id!==null&&(typeof row.counterparty_id!=='string'||!byId.has(row.counterparty_id)))invalid('گردش به مرجع طرف حساب در همین پشتیبان متصل نیست.');
 return target;
}
