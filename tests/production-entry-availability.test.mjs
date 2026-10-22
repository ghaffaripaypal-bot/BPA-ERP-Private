import test from 'node:test';
import assert from 'node:assert/strict';
import {productionEntryAvailability} from '../app/lib/production-entry-availability.mjs';
test('catalog visibility does not grant production entry without a released allowed order',()=>{
 const products=[{id:'a',code:'A',name:'محصول الف',isActive:1},{id:'b',code:'B',name:'محصول ب',isActive:true},{id:'x',code:'X',name:'قدیمی',isActive:0}];
 const orders=[{id:'r',productName:'محصول الف',status:'released'},{id:'c',productName:'محصول ب',status:'closed'}];
 const result=productionEntryAvailability(products,orders);
 assert.deepEqual(result.availableOrders.map(x=>x.id),['r']);
 assert.deepEqual(result.unavailableProducts.map(x=>x.code),['B']);
 assert.equal(orders.length,2);
});
test('an empty issued-order list preserves all active catalog identities as unavailable',()=>{
 const p=[{id:'p',code:'REAL',name:'محصول',isActive:1}];
 assert.deepEqual(productionEntryAvailability(p,[]),{availableOrders:[],unavailableProducts:p});
});
