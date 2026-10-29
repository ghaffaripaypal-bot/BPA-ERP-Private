import test from 'node:test';
import assert from 'node:assert/strict';
import {approvedBomUnitConversion} from '../app/lib/bom-unit-approvals.mjs';
import {safeBomAmount} from '../app/lib/bom-amount.mjs';

test('both exact indicator codes use owner-approved thousand-piece rolls without rewriting the source BOM',()=>{
 for(const code of ['EO863','EO864']){
  const line={catalogItemId:'C',quantity:'1000 عدد',unit:'عدد'},before=JSON.stringify(line);
  const amount=safeBomAmount(line,[{id:'C',code,baseUnit:'رول'}]);
  assert.equal(amount.valid,true);assert.equal(amount.amount,1);
  assert.equal(approvedBomUnitConversion(code,'عدد','رول')?.factor,0.001);
  assert.equal(JSON.stringify(line),before);
 }
});

test('a roll approval never guesses package contents or divides already individual stock',()=>{
 assert.equal(approvedBomUnitConversion('EO864','عدد','بسته'),null);
 const line={catalogItemId:'C',quantity:'1000 عدد',unit:'عدد'};
 assert.equal(safeBomAmount(line,[{id:'C',code:'EO864',baseUnit:'بسته'}]).valid,false);
 assert.equal(safeBomAmount(line,[{id:'C',code:'EO863',baseUnit:'عدد'}]).amount,1000);
 for(const code of ['EL023','UNKNOWN'])assert.equal(approvedBomUnitConversion(code,'عدد','رول'),null);
});
