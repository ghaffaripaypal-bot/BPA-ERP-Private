// @ts-nocheck -- localhost synthetic fixture, no live records.
import{createRoot}from'react-dom/client';import{PackagingView}from'../../app/page';import'../../app/globals.css';import'../../app/release-theme.css';
if(!['localhost','127.0.0.1'].includes(location.hostname))throw Error('Local only');
window.fetch=async()=>Response.json({});
const currentUser={id:'usr-danesh',displayName:'آزمون بسته‌بندی',roleTitle:'مسئول بسته‌بندی',permissions:['packaging','packaging:batches'].map(viewId=>({viewId,canView:1,canRecord:1,canEdit:0,canApprove:0}))};
window.fetch=async(input,options)=>{if(options?.method==='POST'){window.__packingPayload=JSON.parse(String(options.body));return Response.json({batch:{id:'TEST-PACK'}});}return Response.json({});};
const sources=[{id:'Q1',releaseNo:'Q-TEST',productName:'استپلر آزمایشی',productCode:'STP-60P',remainingReleaseQty:1000,currentQty:1000,sourceInventoryItemId:'SOURCE',bomRevisionId:'B1',bomRevisionNo:1,lotNumber:'TEST-LOT'}];
const bomLines=[];
createRoot(document.getElementById('root')!).render(<main className="content"><PackagingView currentUser={currentUser} sources={sources} batches={[]} bomLines={bomLines} warehouses={[]} inventoryItems={[]} packagingStockItems={[{id:'C',warehouseId:'WP',catalogItemId:'CAT-CDE0D828-B',itemName:'جعبه C',unit:'عدد',currentQty:10},{id:'AZ',warehouseId:'WP',catalogItemId:'CAT-FE5713E0-B',itemName:'جعبه AZ',unit:'عدد',currentQty:100},{id:'CT',warehouseId:'WP',catalogItemId:'CAT-23C332BC-A',itemName:'کارتن استپلر',unit:'عدد',currentQty:100},{id:'IB',warehouseId:'WP',itemName:'جعبه',unit:'عدد',currentQty:100},{id:'IC',warehouseId:'WP',itemName:'کارتن',unit:'عدد',currentQty:100}]} onChanged={async()=>{}}/></main>);
