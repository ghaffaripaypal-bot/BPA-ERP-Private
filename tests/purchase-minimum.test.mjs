import test from 'node:test';
import assert from 'node:assert/strict';
import {summarizeSupply} from '../app/lib/production-supply-summary.mjs';
const minimum=await import('../app/lib/purchase-minimum.mjs').catch(()=>({}));
const fixture=()=>({warehouses:[{id:'W',is_active:1}],catalog:[{id:'C',code:'EC1',name:'قطعه',base_unit:'عدد',is_active:1}],items:[{id:'A',warehouse_id:'W',catalog_item_id:'C',item_name:'قطعه',unit:'عدد',current_qty:4,min_qty:10},{id:'B',warehouse_id:'W',catalog_item_id:'C',item_name:'قطعه',unit:'عدد',current_qty:3,min_qty:10}],reservations:[{id:'R',warehouse_id:'W',catalog_item_id:'C',item_name:'قطعه',quantity:5,fulfilled_qty:1,status:'active'}],allocations:[],purchases:[],receipts:[],receiptLines:[]});
test('minimum groups Lots by exact catalog+unit+warehouse, uses existing maximum minimum and free stock after reservation',()=>{
 assert.equal(typeof minimum.projectMinimumPurchases,'function');const data=fixture(),before=JSON.stringify(data);
 const [row]=minimum.projectMinimumPurchases(data,['W']);
 assert.equal(row.minimumQuantity,10);assert.equal(row.availableQuantity,3);assert.equal(row.quantity,7);assert.equal(row.catalogItemId,'C');assert.equal(row.warehouseId,'W');
 assert.equal(JSON.stringify(data),before);assert.equal(minimum.projectMinimumPurchases(data,[]).length,0);
});
test('open purchase coverage reduces suggested quantity and unknown text is never silently matched',()=>{
 assert.equal(typeof minimum.projectMinimumPurchases,'function');const data=fixture();
 data.purchases=[{id:'P',status:'pending',receipt_tracking_version:1,items:JSON.stringify([{catalogItemId:'C',lineId:'L',itemName:'قطعه',unit:'عدد',quantity:2,warehouseId:'W'}])}];
 assert.equal(minimum.projectMinimumPurchases(data,['W'])[0].quantity,5);
 assert.equal(minimum.projectMinimumPurchases(data,['W'],'P')[0].quantity,7);
 data.purchases[0].items=JSON.stringify([{itemName:'قطعه',unit:'عدد',quantity:2,warehouseId:'W'}]);
 const row=minimum.projectMinimumPurchases(data,['W'])[0];assert.equal(row.eligible,false);assert.match(row.reason,/قدیمی|شناسه/);
});
test('no unit or catalog guessing, no injection-route direct purchase and no legacy-name reservation matching',()=>{
 assert.equal(typeof minimum.projectMinimumPurchases,'function');
 for(const change of [s=>s.items[1].unit='کیلوگرم',s=>s.reservations[0].catalog_item_id='',s=>s.catalog[0].is_active=0,s=>s.catalog[0].code='ET023']){
  const data=fixture();change(data);const rows=minimum.projectMinimumPurchases(data,['W']);assert.ok(!rows.length||rows.every(row=>!row.eligible));
 }
});
test('completed purchase staged before cleanroom count remains covered, not fake physical stock',()=>{
 const data=fixture(),item={catalogItemId:'C',itemCode:'EC1',lineId:'L',itemName:'قطعه',unit:'عدد',quantity:10,warehouseId:'W'};
 data.purchases=[{id:'P',status:'received',receipt_tracking_version:1,items:JSON.stringify([item])}];
 data.receipts=[{id:'H',request_id:'P'}];
 data.receiptLines=[{id:'RL',receipt_id:'H',request_id:'P',request_line_id:'L',catalog_item_id:'C',item_code:'EC1',item_name:'قطعه',unit:'عدد',warehouse_id:'W',quantity:10,quantity_text:'10',inventory_item_id:'I',movement_id:'M'}];
 data.custody=[{receipt_line_id:'RL',target_warehouse_id:'W'}];data.handoffs=[{transfer_id:'T',receipt_line_id:'RL'}];data.counts=[{transfer_id:'T',quantity_text:'4'}];
 const coverage=minimum.minimumOpenCoverage(data,{catalogItemId:'C',itemName:'قطعه',unit:'عدد',warehouseId:'W'});
 assert.equal(coverage.known,true);assert.equal(coverage.quantity,'6');
});
test('untraceable relocation fences exact catalog and unit, leaving other identities and units eligible',()=>{
 const data=fixture();data.warehouses.push({id:'FP',code:'WH-FP',is_active:1});
 data.receiptLines.push({catalog_item_id:'C',unit:'عدد',warehouse_id:'FP',inventory_item_id:'I'});data.transfers=[{item_id:'I',status:'received',target_warehouse_id:'W'}];
 let row=minimum.projectMinimumPurchases(data,['W'])[0];assert.equal(row.known,false);assert.equal(row.eligible,false);
 data.receiptLines[0].unit='کیلوگرم';row=minimum.projectMinimumPurchases(data,['W'])[0];assert.equal(row.known,true);assert.equal(row.eligible,true);
 data.receiptLines[0].unit='عدد';data.receiptLines[0].catalog_item_id='OTHER';row=minimum.projectMinimumPurchases(data,['W'])[0];assert.equal(row.known,true);assert.equal(row.eligible,true);
});
test('summary preserves uncertainty across orders without spreading it to other items or units',()=>{
 const make=(catalogItemId,unit,uncertain)=>({catalogItemId,unit,itemName:'قطعه',itemCode:catalogItemId,shortage:2,required:2,purchaseUncoveredQuantity:uncertain?null:2,purchaseCoverageUncertain:uncertain,purchaseEligible:!uncertain});
 const orders=[{id:'O1',orderCode:'A',lines:[make('C','عدد',true),make('C','کیلوگرم',false)]},{id:'O2',orderCode:'B',lines:[make('C','عدد',false),make('D','عدد',false)]}];
 const rows=summarizeSupply(orders),blocked=rows.find(r=>r.catalogItemId==='C'&&r.unit==='عدد');
 assert.equal(blocked.shortage,4);assert.equal(blocked.expectedShortage,null);assert.equal(blocked.purchaseUncoveredQuantity,null);assert.equal(blocked.orderCoverage,null);assert.equal(blocked.purchaseEligible,false);
 for(const row of rows.filter(r=>r!==blocked)){assert.equal(row.purchaseUncoveredQuantity,2);assert.equal(row.purchaseEligible,true);}
});


test('minimum purchase leaves the stable clip in production rather than inferring a route from the code',()=>{
 for(const [id,before,after] of [['CAT-6F8CE2D3-F','HPA-M','EC001'],['CAT-1C49E196-B','HPA-L','EC002'],['CAT-34145F52-F','HPA-XL','EC003']]){
  const data=fixture();
  data.catalog[0].id=id;
  for(const row of [...data.items,...data.reservations])row.catalog_item_id=id;
  for(const code of [before,after]){
   data.catalog[0].code=code;
   const [row]=minimum.projectMinimumPurchases(data,['W']);
   assert.equal(row.eligible,false);
   assert.match(row.reason,/مسیر قالب/);
  }
  data.catalog[0].code=before;
  data.catalog[0].id='FINISHED';
  for(const row of [...data.items,...data.reservations])row.catalog_item_id='FINISHED';
  assert.equal(minimum.projectMinimumPurchases(data,['W'])[0].eligible,true);
 }
});
