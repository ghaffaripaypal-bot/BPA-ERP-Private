// eslint-disable-next-line @typescript-eslint/ban-ts-comment -- synthetic localhost-only harness (window test hooks, partial users); typing it is tracked as follow-up
// @ts-nocheck -- isolated fixture, no production data or SMS.
import {createRoot} from 'react-dom/client';import {PurchaseView} from '../../app/components/workspaces/PurchaseView';
import '../../app/theme-tokens.css';
import '../../app/globals.css';
import '../../app/release-theme.css';
import '../../app/appearance.css';
import '../../app/form-review.css';
import '../../app/design-system.css';
if(!['localhost','127.0.0.1'].includes(location.hostname))throw Error('Local fixture only');
if(new URLSearchParams(location.search).has('dark'))document.documentElement.dataset.bpaTheme='dark';
const user={id:'usr-saghian',displayName:'خریدار آزمایشی',roleTitle:'مسئول خرید',permissions:[{viewId:'purchase',canView:1,canRecord:1,canEdit:0,canApprove:0}]};
const items=Array.from({length:63},(_,i)=>({itemName:'قطعه آزمایشی ITEM-'+String(i+1).padStart(3,'0'),quantity:i+1,unit:'عدد',warehouseId:'W',supplierName:'تأمین‌کننده آزمایشی',description:'مشخصات قطعه برای بررسی چاپ کامل ردیف و تعداد و انبار مقصد'}));
const request={id:'LOCAL',requestNo:'DRK-PRINT-123456',status:'approved',subject:'درخواست چندقلمی آزمایشی',warehouseId:'W',items:JSON.stringify(items),priority:'normal',notes:'PRINT-NOTES توضیحات کامل درخواست آزمایشی',requestedByName:'همکار آزمایشی',approvedByName:'مدیر آزمایشی',createdAt:'2026-10-14'};
window.fetch=async(input,init={})=>{if(init.method==='POST')throw Error('No real write allowed');return Response.json({definitions:[]});};
createRoot(document.getElementById('root')!).render(<main className="content"><div className="purchase-workspace"><nav className="workspace-subnav">فهرست درخواست‌ها</nav><PurchaseView currentUser={user} warehouses={[{id:'W',name:'انبار آزمایشی',isActive:1}]} requests={[request]} history={[]} onChanged={async()=>{}}/></div></main>);
