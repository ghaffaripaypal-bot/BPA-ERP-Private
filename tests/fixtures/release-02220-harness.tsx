import {useState} from 'react';import {createRoot} from 'react-dom/client';
import {CleanroomRequestsView} from '../../app/components/workspaces/CleanroomRequestsView';
import {MonthlyClosingView} from '../../app/components/workspaces/MonthlyClosingView';
import {CatalogIdentityPanel} from '../../app/sections/CatalogIdentityPanel';
import {QA_ROLE_TITLE} from '../../app/lib/qa-role.mjs';
import '../../app/globals.css';import '../../app/release-theme.css';
if(!['localhost','127.0.0.1'].includes(location.hostname))throw Error('Local fixture only');
const mode=new URLSearchParams(location.search).get('mode')||'monthly';
const user:any={id:'usr-milad-zamani',roleTitle:'مدیر تولید',displayName:'آزمون محلی',accessResolved:true,permissions:[{viewId:'cleanroom-requests',canView:1,canRecord:1,canEdit:1,canApprove:1}]};
let request:any={id:'R',requestNo:'CR-LOCAL',productionOrderId:'O',orderCode:'DT-LOCAL',productionOrderStatus:'closed',productName:'محصول محلی',status:'partially_delivered',neededDate:'1405/07/01',requestedByName:'درخواست‌دهنده محلی',lines:[{id:'L',itemName:'قطعه محلی',unit:'عدد',requestedQty:10,deliveredQty:4,consumedQty:2}]};
const report={evidenceVersion:1,planMonth:'مهر 1405',period:{year:1405,month:7,start:'1405/07/01',end:'1405/07/30'},rows:[{productName:'محصول محلی',target:20,production:10,productionScrap:0,injectionAccepted:0,injectionScrap:0,packed:0,packagingScrap:0,finalReceived:0,remaining:10,achievement:50,recordCounts:{plans:1,production:1,injection:0,packaging:0,packagingScrap:0,finalReceived:0,materialEntries:0}}],recordCounts:{production:1,injection:0,packaging:0,finalReceived:0},totals:{target:20,production:10,packed:0,finalReceived:0,scrap:0},materials:[],blockers:{pendingQc:1,openNcr:0,openCleanroom:1,openInjection:0,unresolvedSources:0,pendingOutput:0},warnings:{lowStock:0,openPurchases:0},readyToClose:false};
const catalog=[{id:'C',code:'ec010',name:'نام اصلی کالا',category:''}];let links:any[]=[];
window.fetch=async(input,init={})=>{const url=new URL(String(input),location.origin);if(init.method==='POST'){
 const body=JSON.parse(String(init.body));document.body.dataset.post=JSON.stringify(body);
 if(url.pathname==='/api/catalog-identities'){if(location.search.includes('conflict'))return Response.json({error:'اطلاعات هم‌زمان تغییر کرده است؛ نگاشت ثبت نشد.'},{status:409});links=[{...body,revision:1,productCode:'LOCAL-P',productName:'محصول محلی',createdByName:'آزمون محلی'}];catalog[0].category=body.category;return Response.json(links[0],{status:201});}
 if(url.pathname==='/api/cleanroom-material-requests'&&body.action==='cancel'){request={...request,status:'cancelled'};return Response.json({documentId:'R',requests:[request],history:[]},{headers:{'Idempotency-Key':new Headers(init.headers).get('Idempotency-Key')||'','Idempotency-Status':'committed'}});}
 throw Error('Unexpected local write '+url.pathname);
 }
 if(url.pathname==='/api/catalog-identities')return Response.json(url.search?{history:links}:{catalog,products:[{id:'P',code:'LOCAL-P',name:'محصول محلی'}],links,canEdit:!location.search.includes('readonly')});
 if(url.pathname==='/api/monthly-closing')return Response.json({months:['مهر 1405'],selectedMonth:'مهر 1405',report,closings:[],history:[],permissions:{canClose:false}});
 throw Error('Unexpected local read '+url.pathname);
};
function Harness(){const [requests,setRequests]=useState([request]);return <main dir="rtl" style={{maxWidth:1200,margin:'auto',padding:16}}><p>فقط آزمون محلی — بدون دادهٔ واقعی</p>{mode==='identity'?<CatalogIdentityPanel onClassified={()=>{}}/>:mode==='cleanroom'?<CleanroomRequestsView currentUser={user} products={[]} revisions={[]} bomLines={[]} orders={[]} cleanroomStock={[]} requests={requests} history={[]} onChanged={async()=>setRequests([request])}/>:<MonthlyClosingView onChanged={async()=>{}}/>}</main>;}
createRoot(document.getElementById('root')!).render(<Harness/>);
