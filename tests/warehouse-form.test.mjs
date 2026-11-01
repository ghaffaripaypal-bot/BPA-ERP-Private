import test from 'node:test';
import assert from 'node:assert/strict';
import {warehouseQuantity,warehouseFormReview,clearDeliveredDraft} from '../app/lib/warehouse-form.mjs';
import {deliveryReview,validDelivery} from '../app/lib/cleanroom-matching.mjs';
import {refreshCommittedRecord} from '../app/lib/form-review.mjs';

const stock=[{id:'S',warehouseId:'W',itemName:'قطعه',unit:'عدد',lotNumber:'LOT-1',currentQty:10}];
const input={warehouses:[{id:'W'}],targets:[{id:'W'},{id:'T'}],sourceId:'W',targetId:'T',items:stock,itemId:'S',quantity:'۴٫۵',stock:true,transfer:true};
const line={id:'L',itemName:'قطعه',unit:'عدد',requestedQty:0,deliveredQty:0};
test('warehouse quantities normalize Persian decimals and reject zero, negative and ambiguous input',()=>{
  assert.equal(warehouseQuantity('۴٫۵'),4.5);assert.equal(warehouseQuantity('۱٬۲۳۴'),1234);
  for(const raw of ['',0,-1,'Infinity','1,2','2e3'])assert.ok(Number.isNaN(warehouseQuantity(raw)));
  assert.ok(warehouseFormReview({...input,quantity:''}).some(row=>row.target==='quantity'));
});
test('transfer guidance binds quantity to the selected source and Lot without altering stock',()=>{
  const before=JSON.stringify(stock);assert.deepEqual(warehouseFormReview(input),[]);
  assert.ok(warehouseFormReview({...input,quantity:'11'}).some(row=>row.target==='quantity'));
  assert.ok(warehouseFormReview({...input,sourceId:'OTHER'}).some(row=>row.target==='source'));
  assert.ok(warehouseFormReview({...input,sourceId:'T',warehouses:[{id:'T'}]}).some(row=>row.target==='item'));
  assert.ok(warehouseFormReview({...input,targetId:'W'}).some(row=>row.target==='target'));
  assert.ok(warehouseFormReview({...input,targetId:'OFF'}).some(row=>row.target==='target'));
  assert.equal(JSON.stringify(stock),before);
});
test('incoming catalog selection requires a known identity without imposing an outgoing stock cap',()=>{
  assert.deepEqual(warehouseFormReview({...input,transfer:false,stock:false,quantity:100}),[]);
  assert.ok(warehouseFormReview({...input,transfer:false,stock:false,itemId:'MISSING'}).length);
});

test('outbound form rejects decimal text above stock even when Number rounds it to the balance',()=>{
 const items=[{...stock[0],currentQty:2.25}];
 for(const quantity of ['2.2500000000000000001','۲٫۲۵۰۰۰۰۰۰۰۰۰۰۰۰۰۰۰۰۱'])assert.ok(warehouseFormReview({...input,items,quantity,outbound:true}).some(i=>i.target==='quantity'));
 assert.deepEqual(warehouseFormReview({...input,items,quantity:'۲٫۲۵',outbound:true}),[]);
});
test('cleanroom handover supports partial rows, Persian quantities and aggregate cap across identical stock',()=>{
  const request={lines:[line,{...line,id:'L2'}]};
  assert.deepEqual(deliveryReview(request,stock,{L:{inventoryItemId:'S',quantity:'۴٫۵'}}),[]);
  assert.equal(validDelivery(request,stock,{L:{inventoryItemId:'S',quantity:'6'},L2:{inventoryItemId:'S',quantity:'5'}}),false);
  assert.equal(validDelivery(request,stock,{L:{inventoryItemId:'S',quantity:'5'},L2:{inventoryItemId:'S',quantity:'5'}}),true);
  for(const raw of ['-1','0','NaN','1,2'])assert.equal(validDelivery(request,stock,{L:{inventoryItemId:'S',quantity:raw}}),false);
  assert.equal(validDelivery(request,stock,{}),false);
});
test('cleanroom guidance retains authoritative unit and legacy outstanding quantity rules',()=>{
  const draft={L:{inventoryItemId:'S',quantity:'3'}};
  assert.equal(validDelivery({lines:[{...line,unit:'بسته'}]},stock,draft),false);
  assert.equal(validDelivery({lines:[{...line,requestedQty:5,deliveredQty:3}]},stock,draft),false);
  assert.equal(validDelivery({lines:[{...line,requestedQty:0,deliveredQty:3}]},stock,draft),false);
  assert.equal(validDelivery({lines:[{...line,requestedQty:5,deliveredQty:2}]},stock,draft),false);
});
test('confirming one handover preserves drafts for other requests, including their selected Lot',()=>{
  const draft={L:{inventoryItemId:'S',quantity:'2'},OTHER:{inventoryItemId:'ANOTHER-LOT',quantity:'7'}};
  const before=JSON.stringify(draft),next=clearDeliveredDraft(draft,[line]);
  assert.deepEqual(next,{OTHER:draft.OTHER});assert.equal(JSON.stringify(draft),before);
});
test('a committed operation survives a failed refresh without another mutation',async()=>{
  let calls=0;const warning=await refreshCommittedRecord(async()=>{calls++;throw new Error('offline');});
  assert.equal(calls,1);assert.match(warning,/ثبت/);assert.match(warning,/دوباره/);
});
