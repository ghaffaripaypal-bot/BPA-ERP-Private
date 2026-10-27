import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
const path=new URL('../app/lib/warehouse-outbound-availability.mjs',import.meta.url);
const helper=existsSync(path)?(await import(path)).warehouseOutboundAvailability:()=>({status:'missing'});
const stock=(id,q,extra={})=>({id,warehouse_id:'w',item_name:'part',unit:'عدد',current_qty:q,catalog_item_id:'c',...extra});
const reserve=(id,q,f=0,extra={})=>({id,warehouse_id:'w',item_name:'part',quantity:q,fulfilled_qty:f,status:'active',catalog_item_id:'c',...extra});
const fixture=(items=[stock('a',3),stock('b',7)],reservations=[reserve('r',8)])=>({itemId:'a',inventoryItems:items,reservations,catalog:[{id:'c',name:'part',base_unit:'عدد'}],allocations:[],complete:true});
const calculate=x=>helper(x);
test('two lots share pooled reservation and retain each physical bound',()=>{
 const f=fixture();for(const id of ['a','b'])assert.deepEqual(calculate({...f,itemId:id}),{status:'known',reason:'',physicalQty:id==='a'?3:7,pooledOnHandQty:10,pooledReservedQty:8,pooledAvailableQty:2,maxOutboundQty:2});
 const g=fixture([stock('a',1),stock('b',9)]);assert.equal(calculate(g).maxOutboundQty,1);assert.equal(calculate({...g,itemId:'b'}).maxOutboundQty,2);
});
test('only active remaining reservation counts; overfulfilled contributes zero',()=>{
 const r=calculate(fixture(undefined,[reserve('partial',8,3),reserve('full',8,8),reserve('over',1,2),reserve('inactive',99,0,{status:'released'})]));assert.equal(r.pooledReservedQty,5);assert.equal(r.pooledAvailableQty,5);
});
test('exact warehouse and item name pool ignores catalog and lot boundaries',()=>{
 const f=fixture([stock('a',3),stock('b',7,{catalog_item_id:'d'}),stock('c',100,{item_name:'other'}),stock('d',100,{warehouse_id:'else'})]);f.catalog.push({id:'d',name:'part',base_unit:'عدد'});f.reservations.push(reserve('other',99,0,{item_name:'other'}),reserve('else',99,0,{warehouse_id:'else'}));assert.equal(calculate(f).pooledAvailableQty,2);
});
test('unreserved known zero and exhausted pool are genuine zero',()=>{assert.equal(calculate(fixture([stock('a',0)],[])).maxOutboundQty,0);assert.equal(calculate(fixture(undefined,[reserve('r',20)])).pooledAvailableQty,0);});
const unknown=f=>{const r=calculate(f);assert.equal(r.status,'unknown');assert.ok(r.reason.length>0);for(const k of ['pooledOnHandQty','pooledReservedQty','pooledAvailableQty','maxOutboundQty'])assert.equal(r[k],null,k);};
test('mixed empty and catalog-conflicting units remain unknown',()=>{for(const unit of ['','kg'])unknown(fixture([stock('a',3),stock('b',7,{unit})]));const f=fixture();f.catalog[0].base_unit='kg';unknown(f);});
test('invalid quantities and totals remain unknown without coercion',()=>{for(const q of [null,'', '3',NaN,Infinity,-1,Number.MAX_VALUE])unknown(fixture([stock('a',q),stock('b',Number.MAX_VALUE)]));for(const q of [null,'',NaN,Infinity,-1])unknown(fixture(undefined,[reserve('r',q)]));unknown(fixture(undefined,[reserve('r',8,-1)]));});
test('legacy ambiguity, unresolved catalog, duplicate row identity and incomplete snapshot are unknown',()=>{
 const f=fixture([stock('a',3,{catalog_item_id:''}),stock('b',7)]);f.catalog.push({id:'d',name:'part',base_unit:'عدد'});unknown(f);unknown(fixture([stock('a',3,{catalog_item_id:'missing'})]));unknown(fixture([stock('a',3),stock('a',7)]));unknown({...fixture(),complete:false});unknown({...fixture(),itemId:'missing'});
});
test('legacy unique catalog identity and allocation evidence resolve; conflicts do not',()=>{
 const f=fixture([stock('a',10,{catalog_item_id:''})]);assert.equal(calculate(f).status,'known');f.allocations=[{reservation_id:'r',item_id:'a',unit:'عدد'}];assert.equal(calculate(f).status,'known');f.allocations[0].unit='kg';unknown(f);f.allocations[0].unit='عدد';f.allocations[0].item_id='missing';unknown(f);
});
test('pure helper leaves inputs untouched',()=>{const f=fixture();const before=structuredClone(f);calculate(f);assert.deepEqual(f,before);});
import {warehouseFormReview} from '../app/lib/warehouse-form.mjs';
test('outbound review applies known pool bound, unknown and transfers retain physical guard',()=>{
 const f={warehouses:[{id:'w'}],sourceId:'w',items:[{id:'a',warehouseId:'w',currentQty:7,outboundAvailability:{status:'known',maxOutboundQty:2}}],itemId:'a',quantity:3,stock:true,outbound:true};assert.match(warehouseFormReview(f).find(x=>x.target==='quantity')?.message||'',/رزرو/);assert.deepEqual(warehouseFormReview({...f,outbound:false}),[]);f.items[0].outboundAvailability={status:'unknown',maxOutboundQty:null};assert.deepEqual(warehouseFormReview(f),[]);assert.ok(warehouseFormReview({...f,quantity:8}).length);
});
