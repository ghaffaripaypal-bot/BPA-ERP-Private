import test from 'node:test';
import assert from 'node:assert/strict';
import {allocateMaterialNeeds} from '../app/lib/material-allocation.mjs';
const stock=[{itemId:'real',unit:'عدد',quantity:100}];
test('active reservations reduce free stock; ordered allocations cannot spend stock twice',()=>{
 const result=allocateMaterialNeeds(stock,[{itemId:'real',unit:'عدد',quantity:20,status:'active'},{itemId:'real',unit:'عدد',quantity:50,status:'cancelled'}],[{orderId:'a',itemId:'real',unit:'عدد',quantity:60},{orderId:'b',itemId:'real',unit:'عدد',quantity:40}]);
 assert.deepEqual(result.map(r=>[r.allocated,r.shortage,r.freeAfter]),[[60,0,20],[20,20,0]]);
 assert.equal(stock[0].quantity,100);
});
test('unknown item has no stock and module offsets must be explicit upstream',()=>{
 assert.equal(allocateMaterialNeeds([],[],[{orderId:'a',itemId:'x',unit:'گرم',quantity:5}])[0].shortage,5);
});
test('invalid quantities, duplicated stock identity and unit mismatches fail closed',()=>{
 assert.throws(()=>allocateMaterialNeeds(stock,[],[{orderId:'a',itemId:'real',unit:'کیلوگرم',quantity:1}]),/UNIT/);
 assert.throws(()=>allocateMaterialNeeds([...stock,...stock],[],[]),/DUPLICATE/);
 assert.throws(()=>allocateMaterialNeeds(stock,[],[{orderId:'a',itemId:'real',unit:'عدد',quantity:-1}]),/QUANTITY/);
});
test('over-reservation exposes shortage without negative allocation',()=>{
 const [r]=allocateMaterialNeeds(stock,[{itemId:'real',unit:'عدد',quantity:110,status:'active'}],[{orderId:'a',itemId:'real',unit:'عدد',quantity:2}]);
 assert.equal(r.overReserved,10);assert.equal(r.allocated,0);assert.equal(r.shortage,2);
});
