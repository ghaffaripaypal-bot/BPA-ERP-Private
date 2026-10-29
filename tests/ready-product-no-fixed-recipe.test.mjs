import test from 'node:test';import assert from 'node:assert/strict';import * as policy from '../app/lib/ready-product-packaging-policy.mjs';
test('ready packing exposes no parallel fixed recipe or product container consumption factors',()=>{
 assert.equal(policy.readyPackingPlan,undefined);assert.ok(policy.readyProducts.every(p=>!('boxSize'in p)&&!('cartonBoxes'in p)));
});
