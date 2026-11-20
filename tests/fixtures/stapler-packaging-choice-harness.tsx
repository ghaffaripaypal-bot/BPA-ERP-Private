// eslint-disable-next-line @typescript-eslint/ban-ts-comment -- synthetic localhost-only harness (window test hooks, partial users); typing it is tracked as follow-up
// @ts-nocheck -- canonical selected-recipe identities in a localhost-only scenario.
import {createRoot} from 'react-dom/client';
import {PackagingView} from '../../app/components/workspaces/PackagingView';
import '../../app/globals.css';
import '../../app/release-theme.css';

if(!['localhost','127.0.0.1'].includes(location.hostname))throw Error('Local only');
const params=new URLSearchParams(location.search),cartonStage=params.has('carton');
// Same selected BOM shapes, codes and factors as packaging-returns.test.mjs:92-99.
const recipes={
 C:{inventoryItemId:'BOX-C',itemName:'Cجعبه استپلر',itemCode:'EP011',catalogItemId:'CAT-CDE0D828-B',lotNumber:'C-LOT'},
 AZ:{inventoryItemId:'BOX',itemName:'جعبه استپلر AZ',itemCode:'EP015',catalogItemId:'CAT-FE5713E0-B',lotNumber:'BOX-LOT'},
};
const recipeKey=params.get('recipe')||'missing';
if(!['C','AZ','missing'].includes(recipeKey))throw Error('Unknown local selected recipe');
const recipe=recipes[recipeKey];
const currentUser={id:cartonStage?'usr-ghavamzadeh':'usr-danesh',displayName:'آزمون بسته‌بندی',roleTitle:'مسئول بسته‌بندی',permissions:['packaging','packaging:batches'].map(viewId=>({viewId,canView:1,canRecord:1,canEdit:0,canApprove:0}))};
const cartonLine={id:'C',bomRevisionId:'BR',section:'بسته‌بندی',itemName:'کارتن مادر استپلر',itemCode:'EP037',catalogItemId:'',quantity:'1/120',unit:'عدد'};
const bomLines=recipe?[{id:'B',bomRevisionId:'BR',section:'بسته‌بندی',itemName:recipe.itemName,itemCode:recipe.itemCode,catalogItemId:'',quantity:'1/6',unit:'عدد'},cartonLine]:[];
const packagingStockItems=[...Object.values(recipes).map(row=>({id:row.inventoryItemId,warehouseId:'P',catalogItemId:row.catalogItemId,catalogCode:row.itemCode,itemName:row.itemName,unit:'عدد',currentQty:100,lotNumber:row.lotNumber})),{id:'CARTON',warehouseId:'P',catalogItemId:'CAT-23C332BC-A',catalogCode:'EP037',itemName:'کارتن مادر استپلر',unit:'عدد',currentQty:100,lotNumber:'CARTON-LOT'}];
const sources=cartonStage?[]:[{id:'Q',releaseNo:'Q-TEST',productName:'استپلر آزمایشی',productCode:'STP-60P',quantity:1000,declaredQty:1000,receivedQty:1000,receivedByName:'دانش آزمایشی',remainingReleaseQty:1000,currentQty:1000,sourceInventoryItemId:'SRC',bomRevisionId:'BR',bomRevisionNo:1,lotNumber:'SOURCE-LOT'}];
window.fetch=async(input,options={})=>{
 const url=new URL(String(input),location.origin);
 if(options.method==='POST'&&url.pathname==='/api/packaging-batches'){
  window.__packingPayload=JSON.parse(String(options.body));
  return Response.json({batch:{id:'TEST-PACK'}},{status:201,headers:{'Idempotency-Key':new Headers(options.headers).get('Idempotency-Key')||'','Idempotency-Status':'committed'}});
 }
 if(url.pathname==='/api/physical-packaging')return Response.json(cartonStage?{
  canRecord:true,
  batches:[{packaging_batch_id:'PACK-1',batchNo:'PACK-TEST',productName:'استپلر آزمایشی',finalLot:'FINAL-LOT',declared_qty:121,received_qty:121,received_at:'2026-10-29',completed_at:'',received_by_name:'قوام‌زاده آزمایشی',discrepancy_reason:'',recipe:{lines:[{...cartonLine,catalogItemId:'CAT-23C332BC-A'}]}}],
  items:[{id:'CARTON',warehouseId:'F',warehouseName:'انبار نهایی آزمایشی',catalogItemId:'CAT-23C332BC-A',catalogCode:'EP037',itemName:'کارتن مادر استپلر',lotNumber:'CARTON-LOT',unit:'عدد',currentQty:100}],
 }:{batches:[],items:[],canRecord:false});
 if(url.pathname==='/api/ready-product-packaging')return Response.json({products:[],incoming:[],history:[],canRecord:false});
 return Response.json({error:'Unknown isolated packaging fixture API'},{status:404});
};
createRoot(document.getElementById('root')!).render(<main className="content"><PackagingView canRecordInWarehouse currentUser={currentUser} sources={sources} batches={[]} bomLines={bomLines} warehouses={[]} inventoryItems={[]} packagingStockItems={packagingStockItems} onChanged={async()=>{}}/></main>);
