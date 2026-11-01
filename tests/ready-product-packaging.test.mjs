import test from 'node:test';import assert from 'node:assert/strict';
import{readyProducts,READY_PACKING_VERSION,READY_BOM_VERSION}from'../app/lib/ready-product-packaging-policy.mjs';
test('ready products retain exact approved identities, legacy23 and no assembly modules',()=>{
 assert.deepEqual(readyProducts.map(p=>p.code),['HPB-L','PA-BF-18','PA-BF-23']);assert.ok(readyProducts.every(p=>p.modules.length===0));assert.equal(readyProducts[2].legacyCatalogId,'CAT-FD96CD1D-2');assert.deepEqual(readyProducts[2].outputCodes,['PA-BF-23','ITM-E72434FC']);assert.equal(readyProducts.some(p=>p.bulkCodes.includes('EFC02')),false);
});
test('new selected-BOM policy has distinct immutable evidence marker from legacy packing',()=>{
 assert.equal(READY_PACKING_VERSION,'owner-ready-packing-14050802-v1');assert.equal(READY_BOM_VERSION,'selected-ready-bom-v2');assert.notEqual(READY_BOM_VERSION,READY_PACKING_VERSION);
});
