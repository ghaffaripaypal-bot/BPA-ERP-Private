import test from 'node:test';
import assert from 'node:assert/strict';
import {canonicalPurchaseItems} from '../app/lib/purchase-catalog.mjs';
import {purchaseItemsReview} from '../app/lib/purchase-form.mjs';
const legacy={lineId:'OLD',itemName:'کالای قدیمی',quantity:2,unit:'عدد',warehouseId:'W'};
const warehouses=[{id:'W',isActive:1}];
test('new unlinked items fail before master queries, including mixed rows',async()=>{
 for(const items of [[{...legacy}],[{catalogItemId:'C',...legacy},{...legacy,lineId:'NEW'}]]){
  let queries=0;const db={prepare(){queries++;throw Error('must validate identity first')}};
  await assert.rejects(canonicalPurchaseItems(db,items),/کالای پایه/);
  assert.equal(queries,0);
 }
});
test('retained historical text remains editable without matching or assigning a catalog ID',async()=>{
 const old=JSON.stringify(legacy),items=[{...legacy,quantity:3}];
 assert.deepEqual(await canonicalPurchaseItems(null,items,[legacy]),[]);
 assert.equal(JSON.stringify(legacy),old);assert.equal(items[0].catalogItemId,undefined);
 assert.deepEqual(purchaseItemsReview(items,warehouses,[legacy]),[]);
});
test('legacy identity cannot authorize a new text line, name change or duplicate legacy line',async()=>{
 for(const items of [[{...legacy,lineId:'NEW'}],[{...legacy,itemName:'جدید'}],[legacy,{...legacy}]])
  await assert.rejects(canonicalPurchaseItems(null,items,[legacy]),/کالای پایه|تکراری/);
});
test('UI blocks free text and duplicate catalog rows, preserving old text without accepting new text',()=>{
 assert.ok(purchaseItemsReview([legacy],warehouses).some(x=>/کالای پایه/.test(x.message)));
 assert.ok(purchaseItemsReview([legacy,{...legacy,lineId:'NEW'}],warehouses,[legacy]).length);
 const linked={...legacy,catalogItemId:'C'};
 assert.deepEqual(purchaseItemsReview([linked],warehouses),[]);
 assert.ok(purchaseItemsReview([linked,{...linked,lineId:'OTHER'}],warehouses).some(x=>/تکراری/.test(x.message)));
});
