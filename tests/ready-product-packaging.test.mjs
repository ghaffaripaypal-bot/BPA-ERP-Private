import test from 'node:test';import assert from 'node:assert/strict';
import{readyBomPlan,readyProducts,READY_PACKING_VERSION,READY_BOM_VERSION}from'../app/lib/ready-product-packaging-policy.mjs';
test('ready products retain exact approved identities, legacy23 and no assembly modules',()=>{
 assert.deepEqual(readyProducts.map(p=>p.code),['HPB-L','PA-BF-18','PA-BF-23']);assert.ok(readyProducts.every(p=>p.modules.length===0));assert.equal(readyProducts[2].legacyCatalogId,'CAT-FD96CD1D-2');assert.deepEqual(readyProducts[2].outputCodes,['PA-BF-23','ITM-E72434FC']);assert.equal(readyProducts.some(p=>p.bulkCodes.includes('EFC02')),false);
});
test('new selected-BOM policy has distinct immutable evidence marker from legacy packing',()=>{
 assert.equal(READY_PACKING_VERSION,'owner-ready-packing-14050802-v1');assert.equal(READY_BOM_VERSION,'selected-ready-bom-v2');assert.notEqual(READY_BOM_VERSION,READY_PACKING_VERSION);
});

test('Forceps23 frozen BOM accepts its exact old code after the same linked warehouse identity is renamed',()=>{
 const id='CAT-FD96CD1D-2',legacy='ITM-E72434FC',current='PA-BF-23',itemName='فورسپس سایز 23';
 const source={id:'source',catalogItemId:id,itemName,itemCode:legacy,quantity:'1',unit:'عدد'};
 const material={id:'material',catalogItemId:'BOX',itemName:'جعبه آزمون',itemCode:'EP001',quantity:'1/10',unit:'عدد'};
 const linked={id,code:current,name:itemName,baseUnit:'عدد',isActive:1};
 const box={id:'BOX',code:'EP001',name:material.itemName,baseUnit:'عدد',isActive:1};
 const bom={id:'R',revisionNo:1,productCode:current,productActive:true,status:'active',bulkCatalogItemId:id,lines:[source,material]};
 const plan=readyBomPlan(current,20,bom,[linked,box]);
 assert.equal(plan.sourceLines[0].rawLine.itemCode,legacy);
 assert.equal(plan.sourceLines[0].quantity,20);
 assert.equal(plan.boxes,2);
 for(const catalog of [[{...linked,isActive:0},box],[linked,box,{...linked,id:'OTHER',code:legacy}],[linked,box,{...linked,id:'OTHER',code:'pa-bf-23'}]]){
  assert.throws(()=>readyBomPlan(current,20,bom,catalog),/نگاشت/);
 }
 for(const changed of [{...bom,bulkCatalogItemId:''},{...bom,lines:[{...source,catalogItemId:'OTHER'},material]},
  {...bom,lines:[{...source,itemName:'نام دیگر'},material]},{...bom,lines:[source,{...material,itemCode:legacy}]}]){
  assert.throws(()=>readyBomPlan(current,20,changed,[linked,box]),/نگاشت/);
 }
 assert.throws(()=>readyBomPlan(current,20,{...bom,lines:[{...source,quantity:'2'},material]},[linked,box]),/دقیقاً یک/);
});
