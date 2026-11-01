import test from 'node:test';
import assert from 'node:assert/strict';
import {withStaplerPackagingRequirements} from '../app/lib/stapler-packaging-rules.mjs';
import {calculatePackagingConsumption} from '../app/lib/packaging-consumption.mjs';

test('owner-approved stapler alternatives form one box requirement and one 120-product carton',()=>{
 const original=[{id:'LABEL',section:'بسته‌بندی',itemName:'لیبل سایز کارتن مادر',itemCode:'',catalogItemId:'',quantity:'1 عدد',unit:''}];
 const lines=withStaplerPackagingRequirements({productCode:'STP-60P'},original);
 assert.equal(original.length,1);assert.equal(lines.length,3);
 assert.deepEqual(lines[1].allowedCatalogIds,['CAT-CDE0D828-B','CAT-FE5713E0-B']);assert.deepEqual(lines[2].allowedCatalogIds,['CAT-23C332BC-A']);
 for(const [qty,box,carton] of [[1,1,1],[6,1,1],[7,2,1],[120,20,1],[121,21,2]]){const result=calculatePackagingConsumption(lines,qty);assert.equal(result.boxConsumedQty,box);assert.equal(result.cartonConsumedQty,carton);}
});
test('other products gain no guessed packaging and existing container BOM stays authoritative',()=>{
 assert.deepEqual(withStaplerPackagingRequirements({productCode:'BPD-10'},[]),[]);assert.deepEqual(withStaplerPackagingRequirements({},[]),[]);
 const real=[{id:'BOX',section:'بسته‌بندی',itemName:'جعبه استپلر AZ',itemCode:'EP015',catalogItemId:'CAT-FE5713E0-B',quantity:'1/6',unit:'عدد'},{id:'CARTON',section:'بسته‌بندی',itemName:'کارتن مادر استپلر',itemCode:'EP037',catalogItemId:'CAT-23C332BC-A',quantity:'1/120',unit:'عدد'}];
 assert.deepEqual(withStaplerPackagingRequirements({productCode:'STP-60P'},real),real);
});
test('ambiguous existing stapler boxes and conflicting coefficients fail explicitly without rewriting BOM',()=>{const box={id:'C',section:'بسته‌بندی',itemName:'Cجعبه استپلر',itemCode:'EP011',catalogItemId:'CAT-CDE0D828-B',quantity:'1/6',unit:'عدد'},az={...box,id:'AZ',itemName:'جعبه استپلر AZ',itemCode:'EP015',catalogItemId:'CAT-FE5713E0-B'};const real=[box,az];assert.throws(()=>withStaplerPackagingRequirements({productCode:'STP-60P'},real),/بیش از یک|چند/);assert.equal(real.length,2);assert.equal(real[0].quantity,'1/6');assert.throws(()=>withStaplerPackagingRequirements({productCode:'STP-60P'},[{...box,quantity:'1/7'}]),/تأیید|ضریب/);});
