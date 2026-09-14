import {createRoot} from 'react-dom/client';
import {FinanceView} from '../../app/page';
import '../../app/globals.css';
import '../../app/release-theme.css';
if(!['127.0.0.1','localhost'].includes(location.hostname))throw Error('Local fixture only');
const permissions=new URLSearchParams(location.search).get('role')==='view'?{canManage:false,canRecord:false}:{canManage:true,canRecord:true};
const amount=(v:unknown)=>Number(String(v||'0').replace(/[۰-۹]/g,d=>String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d))).replace(/[,٬\s]/g,''));
let sequence=0;
const categoryRows=['مصرفی','ارسال','صبحانه','ناهار پرسنل','اداری','تجهیزات','خدمات','متفرقه','ابزارآلات'].map((name,i)=>({id:'CAT-'+i,name,isActive:1,usageCount:0,revision:'cat-'+i}));
const accounts=[{id:'A',name:'تنخواه آزمایشی پاسارگاد',accountType:'petty_cash',bankName:'بانک آزمایشی',cardNo:'0000000000000000',accountNo:'12345',iban:'IR000000',openingBalance:1000000,balance:750000,isActive:1,revision:'a1'},{id:'B',name:'ملت آزمایشی ۲',accountType:'bank',bankName:'بانک آزمایشی',cardNo:'',accountNo:'222',iban:'',openingBalance:500000,balance:500000,isActive:1,revision:'b1'}];
const transactions=[{id:'T1',accountId:'A',accountName:accounts[0].name,transactionDate:'1405/06/20',transactionType:'payment',counterparty:'فروشنده آزمایشی',description:'پرداخت آزمایشی',category:'خدمات',debit:0,credit:250000,referenceNo:'TEST-1',notes:'آزمون محلی؛ بدون ارتباط با اطلاعات واقعی',createdByName:'ثبت‌کننده اولیه',createdAt:'2026-09-14',runningBalance:750000,revision:'t1'}];
function data(id:string){for(const a of accounts){let balance=a.openingBalance;const rows=transactions.filter(t=>t.accountId===a.id).sort((x,y)=>x.transactionDate.localeCompare(y.transactionDate));for(const t of rows){balance+=Number(t.debit)-Number(t.credit);t.runningBalance=balance;t.accountName=a.name;}a.balance=balance;}return {categories:categoryRows,accounts,transactions:transactions.filter(t=>!id||t.accountId===id).sort((x,y)=>y.transactionDate.localeCompare(x.transactionDate)),permissions};}
window.fetch=async(input,init={})=>{
 const url=new URL(String(input),location.origin);
 if(url.pathname!=='/api/finance')return Response.json({});
 if(init.method==='POST'){
  const body=JSON.parse(String(init.body));document.querySelector('#fixture-payload')!.textContent=JSON.stringify(body,null,2);
  if(body.action==='save-category'){
   const old=categoryRows.find(c=>c.id===body.id);
   if(old){for(const t of transactions)if(t.category===old.name)t.category=body.name;Object.assign(old,{name:body.name,isActive:body.isActive===false?0:1,revision:'cat-'+(++sequence)});}
   else categoryRows.push({id:'CAT-'+(++sequence),name:body.name,isActive:1,usageCount:0,revision:'new-'+sequence});
   return Response.json({...data(body.ledgerAccountId),documentId:body.id});
  }
  if(body.action==='delete-transaction'){
   const index=transactions.findIndex(t=>t.id===body.id);if(index>=0)transactions.splice(index,1);
   return Response.json({...data(body.ledgerAccountId),documentId:body.id});
  }
  if(body.action==='delete-account'){
   const index=accounts.findIndex(a=>a.id===body.id);if(index>=0)accounts.splice(index,1);
   for(let i=transactions.length-1;i>=0;i--)if(transactions[i].accountId===body.id)transactions.splice(i,1);
   return Response.json({...data(body.ledgerAccountId),documentId:body.id});
  }
  if(body.action==='save-account'){
   const current=accounts.find(a=>a.id===body.id);const a={...body,id:body.id||'NEW-'+(++sequence),openingBalance:amount(body.openingBalance),revision:'revision-'+(++sequence)};
   if(current)Object.assign(current,a);else accounts.push(a);
   return Response.json({...data(body.ledgerAccountId),documentId:a.id});
  }
  const current=transactions.find(t=>t.id===body.id);const t={...body,id:body.id||'T-'+(++sequence),debit:amount(body.debit),credit:amount(body.credit),createdByName:current?.createdByName||'آزمایشی',revision:'revision-'+(++sequence)};
  if(current)Object.assign(current,t);else transactions.push(t);
  return Response.json({...data(body.ledgerAccountId),documentId:t.id});
 }
 if(url.searchParams.get('report')==='expenses'){
  const from=url.searchParams.get('from')!,to=url.searchParams.get('to')!;
  const selected=accounts.filter(a=>url.searchParams.get('scope')==='all'||url.searchParams.getAll('accountId').includes(a.id));
  const rows=transactions.filter(t=>selected.some(a=>a.id===t.accountId)&&t.transactionDate>=from&&t.transactionDate<=to);
  const groups=new Map<string,number>();for(const t of rows)if(t.credit)groups.set(t.category||'بدون دسته‌بندی',(groups.get(t.category||'بدون دسته‌بندی')||0)+t.credit);
  return Response.json({report:{from,to,accounts:selected,totalExpense:rows.reduce((n,t)=>n+t.credit,0),totalReceipt:rows.reduce((n,t)=>n+t.debit,0),transactionCount:rows.length,categories:[...groups].map(([category,expense])=>({category,expense}))}});
 }
 if(url.searchParams.has('deleteAccountId')){
  const a=accounts.find(a=>a.id===url.searchParams.get('deleteAccountId'))!;
  return Response.json({preview:{id:a.id,name:a.name,revision:'preview-local',balance:a.balance,transactionCount:transactions.filter(t=>t.accountId===a.id).length}});
 }
 return Response.json(data(url.searchParams.get('accountId')||''));
};
createRoot(document.getElementById('root')!).render(<main className="content" style={{margin:0,padding:16}}><p>محیط آزمون محلی؛ همه اعداد و حساب‌ها ساختگی هستند.</p><FinanceView/><pre id="fixture-payload" dir="ltr" style={{whiteSpace:'pre-wrap'}}/></main>);
