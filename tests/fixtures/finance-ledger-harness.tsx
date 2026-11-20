import {useEffect,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {useResponsiveTableCards} from '../../app/page';
import {FinanceView} from '../../app/components/workspaces/FinanceView';
import '../../app/globals.css';
import '../../app/release-theme.css';
import '../../app/design-system.css';

if(!['127.0.0.1','localhost'].includes(location.hostname))throw Error('Local fixture only');
const accounts=[
 {id:'A',accountType:'petty_cash',name:'تنخواه آزمایشی',bankName:'',accountNo:'',cardNo:'',iban:'',openingBalance:100000,isActive:1,balance:25000,revision:'a'},
 {id:'B',accountType:'bank',name:'بانک آزمایشی',bankName:'',accountNo:'',cardNo:'',iban:'',openingBalance:50000,isActive:1,balance:50000,revision:'b'},
];
let transactions=Array.from({length:75},(_,index)=>({id:`TX-${index+1}`,accountId:'A',accountName:'تنخواه آزمایشی',transactionDate:'1405/07/03',transactionType:'payment',counterparty:`طرف حساب ${index+1}`,description:index===74?'ردیف قدیمی قابل جست‌وجو':`پرداخت آزمایشی ${index+1}`,category:'آزمایشی',debit:0,credit:1000,referenceNo:`REF-${index+1}`,notes:'',createdByName:'کاربر آزمایشی',createdAt:'2026-09-25',runningBalance:25000+index*1000,invoiceReceived:false,revision:`r-${index+1}`}));
if(new URLSearchParams(location.search).has('draft-error'))accounts[0].accountType='bank';
if(new URLSearchParams(location.search).has('fin04')){
 transactions=Array.from({length:120},(_,i)=>({...transactions[0],id:`F-${String(i+1).padStart(3,'0')}`,transactionDate:`1405/07/0${Math.floor(i/40)+1}`,description:`تراکنش ویژه ${i+1}`,category:i%2===0?'هدف':'دیگر',credit:100,referenceNo:`D-${i+1}`,createdAt:'2026-10-01',runningBalance:100000-(i+1)*100}));
 transactions.push({...transactions[0],id:'FOREIGN',accountId:'B',description:'تراکنش ویژه بانک'}, {...transactions[0],id:'CANCELLED',status:'cancelled'} as typeof transactions[number]);
 accounts[0].balance=88000;
}
let draftFailed=false;
let history:typeof transactions=[];
window.fetch=async(input,init)=>{
 const url=new URL(String(input),location.origin),q=url.searchParams;
 if(url.pathname==='/api/access-operation'&&new URLSearchParams(location.search).has('scoped-export')){
  const ownLedger=q.get('scope')==='finance:petty-cash-ledger'&&q.get('action')==='export'&&q.get('accountId')==='A';
  return Response.json({allowed:ownLedger},{status:ownLedger?200:403});
 }
 if(url.pathname==='/api/finance-counterparties')return Response.json({counterparties:[],permissions:{canRecord:false,canManage:false,canMerge:false}});
 if(url.pathname==='/api/bank-reconciliation'){if(init?.method==='POST')throw Error('Fixture must not mutate reconciliation');const accountId=q.get('accountId');if(!accounts.some(a=>a.id===accountId))return Response.json({error:'حساب آزمایشی معتبر نیست'},{status:400});return Response.json({accountId,settings:{dateToleranceDays:3,amountTolerance:0,revision:1},rows:[],matches:[],total:0,nextCursor:null,permissions:{canEdit:true,canApprove:false}});}
 if(q.has('cancelTransactionId')){const row=transactions.find(r=>r.id===q.get('cancelTransactionId'))!;return Response.json({preview:{revision:row.revision,ledgerRevision:'ledger-'+transactions.length,currentBalance:accounts[0].balance,projectedBalance:accounts[0].balance+row.credit,effect:row.credit,entrySource:'account'}});}
 if(q.get('history')==='cancelled')return Response.json({history,nextCursor:null});
 if(init?.method==='POST'){
  if(new URLSearchParams(location.search).has('draft-error')){draftFailed=true;return Response.json({error:'ذخیره انجام نشد؛ داده‌های فرم حفظ شدند.'},{status:409});}
  const p=JSON.parse(String(init.body));if(p.action==='delete-transaction'){
   if(p.expectedLedgerRevision!=='ledger-'+transactions.length||!p.reason?.trim())return Response.json({error:'پیش‌نمایش تغییر کرده است.'},{status:409});
   const row=transactions.find(r=>r.id===p.id)!;history=[{...row,status:'cancelled',cancellationReason:p.reason,cancelledByName:'کاربر آزمایشی',cancelledAt:'2026-10-27',can_edit:false,can_delete:false} as typeof row,...history];transactions=transactions.filter(r=>r.id!==p.id);accounts[0].balance+=row.credit;
   return Response.json({categories:[],accounts,transactions,documentId:p.id});
  }
  if(p.action!=="set-invoice-received")throw Error('Fixture must not save financial amounts');
  if(new URLSearchParams(location.search).has('readonly'))return Response.json({error:'مجوز ندارید'},{status:403});
  if(new URLSearchParams(location.search).has('fail'))return Response.json({error:'خطای آزمایشی؛ فاکتور تغییر نکرد.'},{status:409});
  transactions=transactions.map(row=>row.id===p.id?{...row,invoiceReceived:p.invoiceReceived,revision:row.revision+'-next'}:row);
 }
 if(draftFailed&&new URLSearchParams(location.search).has('draft-refresh-error'))return Response.json({error:'دریافت دوباره هم ناموفق بود.'},{status:500});
 const accountId=new URL(String(input),location.origin).searchParams.get('accountId');
 return Response.json({categories:[],accounts,transactions:accountId?transactions.filter(row=>row.accountId===accountId):transactions,permissions:{canManage:!new URLSearchParams(location.search).has('readonly'),canRecord:true}});
};
function DelayedTable(){
 const [ready,setReady]=useState(false);
 useResponsiveTableCards('delayed');
 useEffect(()=>{const timer=window.setTimeout(()=>setReady(true),100);return()=>window.clearTimeout(timer)},[]);
 return ready?<main className="content" style={{padding:16}}><div className="responsive-table"><table><thead><tr><th>ردیف</th><th>شرح</th></tr></thead><tbody><tr><td>۱</td><td>جدول پس از ورود ساخته شد</td></tr></tbody></table></div></main>:<p role="status">در حال ورود…</p>;
}
const fixtureParams=new URLSearchParams(location.search);
createRoot(document.getElementById('root')!).render(fixtureParams.get('scenario')==='delayed'?<DelayedTable/>:<main className="content" style={{padding:16}}><FinanceView initialTab={fixtureParams.get('tab')||'ledger'} /></main>);
