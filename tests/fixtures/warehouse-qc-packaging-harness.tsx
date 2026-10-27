// @ts-nocheck -- localhost synthetic fixture, no live records.
import{createRoot}from'react-dom/client';import{PackagingView}from'../../app/page';import'../../app/globals.css';import'../../app/release-theme.css';
if(!['localhost','127.0.0.1'].includes(location.hostname))throw Error('Local only');
window.fetch=async(input)=>Response.json(String(input).includes('ready-product-packaging')?{products:[],incoming:[],history:[],canRecord:false}:{});
const currentUser={id:'usr-danesh',displayName:'آزمون بسته‌بندی',roleTitle:'مسئول بسته‌بندی',permissions:['packaging','packaging:batches'].map(viewId=>({viewId,canView:1,canRecord:1,canEdit:0,canApprove:0}))};
const sources=[{id:'Q1',releaseNo:'Q-TEST',productName:'محصول آزمایشی',remainingReleaseQty:1000,currentQty:1000,sourceInventoryItemId:'SOURCE',bomRevisionId:'B1',bomRevisionNo:1,lotNumber:'TEST-LOT'}];
const bomLines=[{id:'BOX',bomRevisionId:'B1',section:'بسته‌بندی',itemName:'جعبه',quantity:'1/10',unit:'عدد'},{id:'CARTON',bomRevisionId:'B1',section:'بسته‌بندی',itemName:'کارتن',quantity:'1/100',unit:'عدد'}];
createRoot(document.getElementById('root')!).render(<main className="content"><PackagingView currentUser={currentUser} sources={sources} batches={[]} bomLines={bomLines} warehouses={[{id:'WP',code:'WH-PACK'}]} inventoryItems={[{id:'IB',warehouseId:'WP',itemName:'جعبه',unit:'عدد',currentQty:100},{id:'IC',warehouseId:'WP',itemName:'کارتن',unit:'عدد',currentQty:100}]} onChanged={async()=>{}}/></main>);
