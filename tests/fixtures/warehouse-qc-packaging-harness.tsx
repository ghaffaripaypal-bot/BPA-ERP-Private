// eslint-disable-next-line @typescript-eslint/ban-ts-comment -- synthetic localhost-only harness (window test hooks, partial users); typing it is tracked as follow-up
// @ts-nocheck -- localhost synthetic fixture, no live records.
import{createRoot}from'react-dom/client';import {PackagingView} from '../../app/components/workspaces/PackagingView';import'../../app/globals.css';import'../../app/release-theme.css';
if(!['localhost','127.0.0.1'].includes(location.hostname))throw Error('Local only');
window.fetch=async(input)=>Response.json(String(input).includes('ready-product-packaging')?{products:[],incoming:[],history:[],canRecord:false}:{});
const delegated=location.search.includes('delegate');
const authenticityPolicy=location.search.includes('auth-policy');
const currentUser={id:delegated?'usr-test-delegate':'usr-danesh',displayName:'آزمون بسته‌بندی',roleTitle:'مسئول بسته‌بندی',permissions:['packaging','packaging:batches',...(authenticityPolicy?['packaging:authenticity']:[])].map(viewId=>({viewId,canView:1,canRecord:1,canEdit:0,canApprove:0}))};
window.packagingWrites=[];
const fixtureFetch=window.fetch;window.fetch=async(input,opts)=>{
 const url=new URL(String(input),location.origin);
 if(!opts?.method||opts.method==='GET'){
  if(url.pathname==='/api/physical-packaging')return Response.json({batches:[],items:[],canRecord:false});
  if(url.pathname==='/api/ready-product-packaging')return Response.json({products:[],incoming:[],history:[],canRecord:false});
 }
 if(authenticityPolicy&&url.pathname==='/api/packaging-batches'&&opts?.method==='POST'){
  window.packagingWrites.push(JSON.parse(opts.body));
  return Response.json({},{status:201,headers:{'Idempotency-Key':new Headers(opts.headers).get('Idempotency-Key'),'Idempotency-Status':'committed'}});
 }
 return fixtureFetch(input,opts);
};
const sources=[{id:'Q1',releaseNo:'Q-TEST',productName:'محصول آزمایشی',declaredQty:1000,receivedQty:1000,remainingReleaseQty:1000,currentQty:1000,sourceInventoryItemId:'SOURCE',bomRevisionId:'B1',bomRevisionNo:1,lotNumber:'TEST-LOT'}];
if(location.search.includes('lot-inheritance'))sources.push({...sources[0],id:'Q2',releaseNo:'Q-SECOND',lotNumber:'SECOND-LOT'});
const bomLines=[{id:'BOX',bomRevisionId:'B1',section:'بسته‌بندی',itemName:'جعبه',quantity:'1/10',unit:'عدد'},{id:'CARTON',bomRevisionId:'B1',section:'بسته‌بندی',itemName:'کارتن',quantity:'1/100',unit:'عدد'}];
const inventoryItems=[{id:'IB',warehouseId:'WP',itemName:'جعبه',unit:'عدد',currentQty:100},{id:'IC',warehouseId:'WP',itemName:'کارتن',unit:'عدد',currentQty:100}];
if(authenticityPolicy){
 bomLines.push(
  {id:'AUTH',bomRevisionId:'B1',section:'بسته‌بندی',itemName:'لیبل اصالت کالا',itemCode:'/',quantity:'1 عدد',unit:''},
  {id:'NORMAL-LABEL',bomRevisionId:'B1',section:'بسته‌بندی',itemName:'لیبل عادی محصول',itemCode:'CL-TEST',catalogItemId:'CAT-CL-TEST',quantity:'1',unit:'عدد'},
 );
 inventoryItems.push(
  {id:'IA',warehouseId:'WP',itemName:'لیبل اصالت کالا',catalogItemId:'CAT-AO-EL002',catalogCode:'EL002',lotNumber:'AUTH-LOT',unit:'عدد',currentQty:100},
  {id:'IL',warehouseId:'WP',itemName:'لیبل عادی محصول',catalogItemId:'CAT-CL-TEST',catalogCode:'CL-TEST',lotNumber:'NORMAL-LOT',unit:'عدد',currentQty:100},
 );
}
const authenticityBatches=authenticityPolicy?[{id:'PRINT',batchNo:'PK-OLD',productName:'محصول آزمایشی',finalLot:'OLD-LOT',packedQty:20,packagingDate:'1405/08/01'}]:undefined;
createRoot(document.getElementById('root')!).render(<main className="content"><PackagingView canRecordInWarehouse={!location.search.includes('no-custody')} pendingReceipts={delegated?[{id:'PENDING',releaseNo:'Q-PENDING',productName:'محصول آزمایشی',declaredQty:100,lotNumber:'TEST-LOT',qcStatus:'qc_approved',canReceive:true}]:[]} currentUser={currentUser} sources={sources} batches={[]} authenticityBatches={authenticityBatches} bomLines={bomLines} warehouses={[{id:'WP',code:'WH-PACK'}]} inventoryItems={inventoryItems} packagingStockItems={authenticityPolicy?inventoryItems:undefined} onChanged={async()=>{}}/></main>);
