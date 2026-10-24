import test from 'node:test';
import assert from 'node:assert/strict';
import {readyProducts,readyPackingPlan,READY_PACKING_VERSION} from '../app/lib/ready-product-packaging-policy.mjs';

test('ready products retain approved identities without adopting unused EFC02 or assembly modules',()=>{
 assert.deepEqual(readyProducts.map(p=>p.code),['HPB-L','PA-BF-18','PA-BF-23']);
 assert.ok(readyProducts.every(p=>p.modules.length===0));
 assert.equal(readyProducts.find(p=>p.code==='PA-BF-23').outputCode,'PA-BF-23');
 assert.equal(readyProducts.some(p=>p.outputCode==='EFC02'),false);
});
test('Forceps packing uses real whole containers and one product, box and carton label each',()=>{
 const p=readyPackingPlan('PA-BF-23',101,{width15:60,width20:41});
 assert.equal(p.ruleVersion,READY_PACKING_VERSION);assert.equal(p.boxes,11);assert.equal(p.cartons,2);
 assert.equal(p.lines.find(l=>l.code==='EL009').quantity,114);
 assert.deepEqual(p.lines.find(l=>l.code==='EL009').breakdown,{product:101,box:11,carton:2});
 assert.equal(p.lines.find(l=>l.code==='EL012').quantity,101);
 assert.equal(p.lines.find(l=>l.code==='EO863').quantity,101);
 assert.equal(p.lines.find(l=>l.code==='EP002').quantity,.1515);
 assert.equal(p.lines.find(l=>l.code==='EP049').quantity,11);
 assert.equal(p.lines.find(l=>l.code==='EP042').quantity,2);
 assert.equal(p.authenticityLabelCount,101);assert.deepEqual(p.blockers,[]);
});
test('both Forceps sizes share approved factors, and roll consumption never counts both widths per product',()=>{
 for(const code of ['PA-BF-18','PA-BF-23']){
  const p=readyPackingPlan(code,1,{width15:0,width20:1});
  assert.equal(p.lines.find(l=>l.code==='EP002').quantity,.0015);
  assert.equal(p.lines.find(l=>l.code==='EL009').quantity,3);
 }
 for(const widths of [{width15:1,width20:1},{width15:-1,width20:2},{width15:.5,width20:.5},{width15:true,width20:0},{}])assert.throws(()=>readyPackingPlan('PA-BF-18',1,widths));
});
test('Handle keeps distinct missing blister and carton definitions as blockers and never uses Stapler alternatives',()=>{
 const p=readyPackingPlan('HPB-L',11);
 assert.equal(p.boxes,11);assert.equal(p.cartons,2);
 assert.equal(p.lines.find(l=>l.code==='EL009').quantity,24);
 assert.ok(p.blockers.some(s=>s.includes('بلیستر')));assert.ok(p.blockers.some(s=>s.includes('کارتن')));
 assert.equal(p.lines.some(l=>['ES-B031','31','EP037','EP012','EP016'].includes(l.code)),false);
 assert.equal(p.lines.find(l=>l.code==='EHL002').quantity,11);
 assert.equal(p.lines.find(l=>l.code==='EP020').quantity,11);
});
test('ready packing rejects unknown products and invalid quantities and carries no authenticity stock deduction',()=>{
 for(const n of [0,-1,.5,true,'10',NaN,Infinity])assert.throws(()=>readyPackingPlan('HPB-L',n));
 assert.throws(()=>readyPackingPlan('EFC02',1));
 const p=readyPackingPlan('PA-BF-18',100,{width15:100,width20:0});
 assert.equal(p.lines.some(l=>/اصالت/.test(l.name)||l.code==='EO864'),false);
 assert.equal(p.lines.filter(l=>l.code==='EL009').length,1);
});
