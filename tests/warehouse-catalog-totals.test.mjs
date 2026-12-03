import test from 'node:test';
import assert from 'node:assert/strict';
import {warehouseCatalogTotals} from '../app/lib/warehouse-catalog-totals.mjs';

test('scoped balances keep legacy name and canonical ID semantics, with no double-count when both match',()=>{
 const catalog=[{id:'a',name:'part'},{id:'b',name:'part'}];
 const stock=[
  {warehouseId:'w',itemName:'part',catalogItemId:'a',currentQty:6},
  {warehouseId:'w',itemName:'part',catalogItemId:'',currentQty:7},
  {warehouseId:'w2',itemName:'part',catalogItemId:'b',currentQty:4},
 ];
 const holds=[
  {warehouseId:'w',catalogItemId:'a',itemName:'part',reservedQty:2},
  {warehouseId:'w',catalogItemId:'',itemName:'part',reservedQty:1},
  {warehouseId:'invisible',catalogItemId:'a',itemName:'part',reservedQty:100},
 ];
 const [a,b]=warehouseCatalogTotals(catalog,stock,holds,new Set(['w','w2']));
 assert.deepEqual([a.onHandQty,a.reservedQty,a.availableQty],[13,3,10]);
 assert.deepEqual([b.onHandQty,b.reservedQty,b.availableQty],[11,3,8]);
 assert.deepEqual(a.warehouseBalances,[{warehouseId:'w',reservedQty:3}]);
 assert.deepEqual(b.warehouseBalances,[{warehouseId:'w',reservedQty:1},{warehouseId:'w2',reservedQty:0}]);
});
