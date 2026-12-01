import {createRoot} from 'react-dom/client';
import {FinanceView} from '../../app/components/workspaces/FinanceView';
import '../../app/globals.css';
import '../../app/release-theme.css';
if(!['127.0.0.1','localhost'].includes(location.hostname))throw Error('Local fixture only');
const params=new URLSearchParams(location.search),readonly=params.get('readonly')==='1',commercial=params.get('commercial')==='1';
const accounts=[{id:'A',accountType:'petty_cash',name:'تنخواه آزمایشی',bankName:'',accountNo:'',cardNo:'',iban:'',openingBalance:100000,isActive:1,balance:99000,revision:'a'}];
let seq=100;
let rows=Array.from({length:55},(_,i)=>({id:`SEED-${i}`,accountId:i===0?'A':'',accountName:i===0?'تنخواه آزمایشی':'پرداخت از تهران',entrySource:i===0?'account':'tehran',transactionDate:i===53?'1405/07/17':i===54?'1405/07/18':'1405/07/15',transactionType:'payment',counterparty:`طرف آزمایشی ${i}`,description:i===0?'فاکتور تنخواه':'فاکتور تهران '+i,category:'',debit:0,credit:1000,referenceNo:`DOC-${i}`,notes:'',createdByName:'کاربر آزمایشی',createdAt:'2026-10-07',runningBalance:99000,isOfficialInvoice:true,revision:`r-${i}`}));
if(commercial)rows[1]={...rows[1],transactionDate:'1405/06/01',description:'پرداخت ماه گذشته'};
function data(){const ordered=[...rows].sort((a,b)=>b.transactionDate.localeCompare(a.transactionDate)||b.createdAt.localeCompare(a.createdAt)||b.id.localeCompare(a.id));const tehranPayments=ordered.filter(r=>r.entrySource==='tehran');return {accounts,transactions:rows.filter(r=>r.entrySource==='account'),tehranPayments,tehranTotal:tehranPayments.reduce((n,r)=>n+r.credit,0),officialInvoices:ordered.filter(r=>r.isOfficialInvoice),categories:[],permissions:{canRecord:!readonly,canManage:!readonly,canExportTehran:!readonly,canExportOfficialInvoices:!readonly}};}
const counterparties=[{id:'PARTY-NEW',name:'فروشنده جدید',kind:'supplier',code:'',isActive:true,canonicalId:'PARTY-NEW',revision:1},{id:'PARTY-MONEY',name:'آزمایشی',kind:'other',code:'',isActive:true,canonicalId:'PARTY-MONEY',revision:1}];
window.fetch=async(input,init)=>{
 const url=new URL(String(input),location.origin);
 if(url.pathname==='/api/access-operation'){
  const scope=url.searchParams.get('scope');
  if(scope==='finance:tehran-payments'||scope==='finance:official-invoices'||scope==='finance'&&commercial)
   return readonly||scope==='finance'?Response.json({error:'مجوز ندارید'},{status:403}):Response.json({allowed:true});
 }
 if(String(input).startsWith('/api/finance-counterparties'))return Response.json({counterparties,permissions:{canRecord:!readonly,canManage:!readonly,canMerge:false}});
 if(init?.method==='POST'){
  if(readonly)return Response.json({error:'مجوز ندارید'},{status:403});
  const p=JSON.parse(String(init.body));if(!String(input).startsWith('/api/finance'))throw Error('Unexpected fixture API');
  const amount=(value:unknown)=>Number(String(value||0).replace(/[۰-۹]/g,d=>String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d))).replace(/[٠-٩]/g,d=>String('٠١٢٣٤٥٦٧٨٩'.indexOf(d))).replace(/[,٬]/g,''));
  const before=rows.find(r=>r.id===p.id),tehran=p.action.includes('tehran'),credit=amount(p.credit),debit=amount(p.debit);
  const next={...(before||rows[0]),id:before?.id||`NEW-${seq++}`,accountId:tehran?'':'A',accountName:tehran?'پرداخت از تهران':'تنخواه آزمایشی',entrySource:tehran?'tehran':'account',transactionDate:p.transactionDate,description:p.description,counterparty:p.counterparty,counterpartyId:p.counterpartyId,debit:tehran?0:debit,credit,isOfficialInvoice:p.isOfficialInvoice,revision:`r-${seq++}`,notes:p.notes||'',referenceNo:p.referenceNo||''};
  rows=before?rows.map(r=>r.id===before.id?next:r):[next,...rows];accounts[0].balance=100000+rows.filter(r=>r.entrySource==='account').reduce((n,r)=>n+r.debit-r.credit,0);return Response.json({...data(),documentId:next.id});
 }
 return Response.json(data());
};
createRoot(document.getElementById('root')!).render(<main className="content" data-access-scope-root={commercial?'finance':undefined} style={{padding:16}}><FinanceView tehranOnly={params.get('standalone')==='1'} initialTab={params.get('tab')||'tehran'}/></main>);
