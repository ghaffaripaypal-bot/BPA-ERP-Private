// eslint-disable-next-line @typescript-eslint/ban-ts-comment -- synthetic localhost-only harness (window test hooks, partial users); typing it is tracked as follow-up
// @ts-nocheck -- only local synthetic records, no production network.
import{createRoot}from'react-dom/client';import {BomView} from '../../app/components/workspaces/BomView';
import {ProductionOrdersView} from '../../app/components/workspaces/ProductionOrdersView';import'../../app/globals.css';import'../../app/release-theme.css';
if(!['localhost','127.0.0.1'].includes(location.hostname))throw Error('Local fixture only');
const user={
  id:'usr-milad-zamani',displayName:'مدیر آزمایشی',roleTitle:'مدیر تولید',accessResolved:true,
  permissions:[
    ...['bom','work-orders'].map(viewId=>({viewId,canView:1,canRecord:1,canEdit:1,canApprove:1})),
    ...['plan','plan:monthly'].map(viewId=>({viewId,canView:1,canRecord:0,canEdit:0,canApprove:0})),
  ],
};
const product={id:'P',code:'BPD-10',name:'تروکار ۱۰',family:'تروکار',variant:'دوقلو',isActive:1,bomStatus:'ready',canCreateRevision:true,requiresManagementChange:true};
const revisions=[{id:'BR',productId:'P',revisionNo:1,status:'archived',bomName:'نسخه استفاده‌شده',isUsed:true,canEdit:false},{id:'NEXT',productId:'P',revisionNo:2,status:'active',bomName:'نسخه مصوب جدید',isUsed:true,canEdit:false}];
const lines=revisions.map(r=>({id:'L-'+r.id,bomRevisionId:r.id,itemName:'قطعه مصوب',quantity:'1',unit:'عدد'}));
window.fetch=async(input,opts={})=>{if(opts.method==='POST'){window.__payload=JSON.parse(String(opts.body));return Response.json({products:[product],revisions,lines});}return Response.json({definitions:[]});};
const props={currentUser:user,products:[product],revisions,lines,catalogItems:[],onChanged:async()=>{},loading:false,loadError:'',onRetry(){}};
const order={id:'O',orderCode:'DT-TEST',planCode:'AP-TEST',productName:product.name,bomRevisionId:'BR',bomRevisionNo:1,targetCount:10,status:'released',workDate:'1405/08/02',responsibleName:'مجری آزمایشی',canChangeBom:!new URLSearchParams(location.search).has('started')};
createRoot(document.getElementById('root')!).render(<main className="content">{location.search.includes('orders')?<ProductionOrdersView {...props} users={[]} plans={[]} orders={[order]}/>:<BomView {...props}/>}</main>);
