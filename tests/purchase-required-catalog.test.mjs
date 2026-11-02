import test from 'node:test';
import assert from 'node:assert/strict';
import {canonicalPurchaseItems} from '../app/lib/purchase-catalog.mjs';
import {purchaseItemsReview} from '../app/lib/purchase-form.mjs';
const legacy={lineId:'OLD',itemName:'کالای قدیمی',quantity:2,unit:'عدد',warehouseId:'W'};
const warehouses=[{id:'W',isActive:1}];

test('new named and unit-bearing free items need no master query and carry a stable receipt policy',async()=>{
 const items=[{...legacy,lineId:''}];
 assert.deepEqual(await canonicalPurchaseItems(null,items),[]);
 assert.ok(items[0].lineId);assert.equal(items[0].freeTextVersion,1);
 assert.deepEqual(purchaseItemsReview(items,warehouses),[]);
 for(const field of ['itemName','unit'])await assert.rejects(canonicalPurchaseItems(null,[{...legacy,[field]:''}]),/نام|واحد/);
});
test('retained historical text remains editable without matching or assigning a catalog ID or new policy',async()=>{
 const old=JSON.stringify(legacy),items=[{...legacy,quantity:3}];
 assert.deepEqual(await canonicalPurchaseItems(null,items,[legacy]),[]);
 assert.equal(JSON.stringify(legacy),old);assert.equal(items[0].catalogItemId,undefined);assert.equal(items[0].freeTextVersion,undefined);
 assert.deepEqual(purchaseItemsReview(items,warehouses,[legacy]),[]);
});
test('legacy identity and duplicate line or name cannot silently become a different free item',async()=>{
 for(const items of [[{...legacy,itemName:'جدید'}],[legacy,{...legacy}],[{...legacy,lineId:'A'},{...legacy,lineId:'B'}]])
  await assert.rejects(canonicalPurchaseItems(null,items,[legacy]),/قدیمی|تکراری/);
});
test('UI allows new name plus unit and still blocks missing name/unit and duplicate catalog rows',()=>{
 assert.deepEqual(purchaseItemsReview([legacy],warehouses),[]);
 for(const field of ['itemName','unit'])assert.ok(purchaseItemsReview([{...legacy,[field]:''}],warehouses).length);
 const linked={...legacy,catalogItemId:'C'};
 assert.deepEqual(purchaseItemsReview([linked],warehouses),[]);
 assert.ok(purchaseItemsReview([linked,{...linked,lineId:'OTHER'}],warehouses).some(x=>/تکراری/.test(x.message)));
});

test('unchanged historical same-name lines remain editable across distinct destinations without a new receipt policy',async()=>{
 const originals=[legacy,{...legacy,lineId:'OLD2',warehouseId:'W2'}],items=originals.map(row=>({...row}));
 assert.deepEqual(await canonicalPurchaseItems(null,items,originals),[]);
 assert.ok(items.every(row=>row.freeTextVersion===undefined));
 assert.deepEqual(purchaseItemsReview(items,[...warehouses,{id:'W2',isActive:1}],originals),[]);
 await assert.rejects(canonicalPurchaseItems(null,[...items,{...legacy,lineId:'NEW'}],originals),/تکراری/);
});
