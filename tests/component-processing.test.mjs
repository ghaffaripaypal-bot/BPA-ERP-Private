import test from 'node:test';import assert from 'node:assert/strict';
import {processingRule,requiredProcessing} from '../app/lib/component-processing.mjs';
test('removed washing and identified valves stay exempt; printing and laser remain distinct',()=>{
 for(const code of ['ET053','ET018','EC004','EC007','ET032','ET033','ET034','ET036','ET037','ET038','ET049','ET078'])assert.equal(processingRule(code).wash.mode,'exempt',code);
 assert.deepEqual(requiredProcessing('ET014',{}),['print']);
 assert.deepEqual(requiredProcessing('ES021',{}),['wash','laser']);
 assert.deepEqual(requiredProcessing('ES016',{}),['print']);
 assert.equal(processingRule('ET035').wash.mode,'exempt');
 assert.deepEqual(requiredProcessing('EC018',{}),[]);
});
test('source conditional cases require explicit context, with injected holders exempt',()=>{
 assert.throws(()=>requiredProcessing('ET008',{}),/پلیسه/);
 assert.deepEqual(requiredProcessing('ET008',{deburred:false}),[]);
 assert.deepEqual(requiredProcessing('ET008',{deburred:true}),['wash']);
 assert.throws(()=>requiredProcessing('ET046',{}),/تزریقی/);
 assert.deepEqual(requiredProcessing('ET046',{injected:true}),[]);
 assert.deepEqual(requiredProcessing('ET046',{injected:false}),['wash']);
 assert.equal(processingRule('ET023').wash.steps[0].minutes,5);
 assert.equal(processingRule('ET023').wash.steps[1].minutes,8);
 assert.equal(processingRule('ET023').wash.steps[1].frequency,40);
 assert.deepEqual(requiredProcessing('EO998',{}),[]);
});


test('approved clip washing exemption follows the stable component identity before and after the code change',()=>{
 for(const [id,before,after] of [['CAT-6F8CE2D3-F','HPA-M','EC001'],['CAT-1C49E196-B','HPA-L','EC002'],['CAT-34145F52-F','HPA-XL','EC003']]){
  assert.equal(processingRule(before,id).wash.mode,'exempt');
  assert.equal(processingRule(after,id).wash.mode,'exempt');
  assert.equal(processingRule(before,'FINAL').wash.mode,'not_specified');
  assert.equal(processingRule(after,'IMPOSTOR').wash.mode,'not_specified');
 }
});
