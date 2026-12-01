// eslint-disable-next-line @typescript-eslint/ban-ts-comment -- synthetic localhost-only harness (window test hooks, partial users); typing it is tracked as follow-up
// @ts-nocheck — synthetic localhost-only fixture, no real API or data.
import {createRoot} from 'react-dom/client';import {PurchaseView} from '../../app/components/workspaces/PurchaseView';
import '../../app/globals.css';import '../../app/release-theme.css';import '../../app/appearance.css';
if(!['127.0.0.1','localhost'].includes(location.hostname))throw Error('Local only');
window.__countPosts=[];window.__countServerError=false;
window.__countFocus=[];const nativeFocus=HTMLElement.prototype.focus;
HTMLElement.prototype.focus=function(...args){const label=this.getAttribute('aria-label');if(label?.startsWith('مقدار قلم'))window.__countFocus.push({label,disabled:this.matches(':disabled')});return nativeFocus.apply(this,args)};
window.fetch=async(input,init)=>{
 if(init?.method==='POST'){
  if(String(input)!=='/api/purchase-requests')throw Error('Unexpected write');
  const body=JSON.parse(init.body);window.__countPosts.push(body);
  const headers={'Idempotency-Key':new Headers(init.headers).get('Idempotency-Key'),'Idempotency-Status':window.__countServerError?'rejected':'committed'};
  if(window.__countServerError)return Response.json({error:'مقدار مرجع تغییر کرده است.',fieldErrors:{'items[1].quantity':'پیام خطای سرور برای مقدار ردیف دوم'}},{status:422,headers});
  return Response.json({purchaseRequest:{id:'P',requestNo:'TEST',status:'pending',items:JSON.stringify(body.items)},smsStatus:'not_requested'},{status:201,headers});
 }
 return Response.json({definitions:[],movements:[]});
};
const roleTitle='انباردار کل',user={id:'usr-ghavamzadeh',displayName:'آزمون',roleTitle,isActive:1,permissions:[{viewId:'purchase',roleTitle,canView:1,canRecord:1,canEdit:1}]};
const initialItems=[{catalogItemId:'C',itemCode:'EC1',itemName:'قطعه شمارشی',unit:'عدد',quantity:2.5},{catalogItemId:'D',itemCode:'WG1',itemName:'ماده وزنی',unit:'کیلوگرم',quantity:.1234567}];
createRoot(document.getElementById('root')!).render(<main style={{padding:16}}><PurchaseView currentUser={user} warehouses={[{id:'W',name:'انبار',isActive:1}]} requests={[]} history={[]} initialShowForm initialItems={initialItems} onChanged={async()=>{}}/></main>);
