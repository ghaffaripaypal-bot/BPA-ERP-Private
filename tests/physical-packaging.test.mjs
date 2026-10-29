import test from 'node:test';
import assert from 'node:assert/strict';
import {splitPhysicalPackaging} from '../app/lib/physical-packaging-policy.mjs';
import {operationDefinition} from '../app/lib/operation-scopes.mjs';
test('carton labels and cartons are deferred; explicit stage wins without guessed codes',()=>{
 const lines=[{id:'box',itemName:'جعبه فورسپس',quantity:'0.1'},{id:'carton',itemName:'کارتن فورسپس',quantity:'0.01'},{id:'label',itemName:'لیبل کارتن'},{id:'custom',itemName:'قلم سفارشی',notes:'packingStage=carton'},{id:'label2',itemName:'لیبل محصول'}];
 const split=splitPhysicalPackaging(lines);assert.deepEqual(split.product.map(l=>l.id),['box','label2']);assert.deepEqual(split.carton.map(l=>l.id),['carton','label','custom']);assert.equal(split.product[0].quantity,'0.1');
});
test('carton counted receipt and completion recover through the same actor-scoped operation receipt',()=>{
 for(const action of ['receive-carton','complete-carton'])assert.deepEqual(operationDefinition('/api/physical-packaging',action),{scope:'packaging:carton:'+action,view:'packaging',permission:'record'});
});
