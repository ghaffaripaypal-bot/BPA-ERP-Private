import test from 'node:test';
import assert from 'node:assert/strict';
import sources from '../app/data/qc-source-templates.json' with {type:'json'};
import review from '../docs/releases/0.21.12/qc-mapping-review.json' with {type:'json'};
import {qcReportOperations,qcReportRemaining} from '../app/lib/qc-product-report.mjs';
import {qcProductionChoices,qcReferences} from '../app/lib/qc-entry.mjs';

test('one stapler product form contains all 11 controlled and 7 separate source operations',()=>{
 const product={id:'PRD-STP-60P',code:'STP-60P',name:'استپلر 60P',family:'استپلر'};
 const approved=review.rows.filter(row=>row.stage==='in_process'&&row.status==='proposed-exact')
  .flatMap(row=>row.targets.map(target=>({stage:'in_process',productId:target.productId,
    modulePattern:target.moduleName,governanceStatus:'Official Controlled Current',ready:1})));
 const required=qcReportOperations(product,sources,approved);
 assert.equal(required.length,18);
 const selectable=new Set(qcProductionChoices([product],[],sources).map(row=>row.moduleName));
 assert.deepEqual(required.filter(name=>!selectable.has(name)),[]);
 assert.equal(qcReportRemaining(required,required.slice(0,3).map(operationName=>({operationName}))).length,15);
});

test('the frozen source operations still appear for each recoded hemoclip and stay separate by size and identity',()=>{
 for(const [size,variant] of [['M','Medium'],['L','Large'],['XL','XLarge']]){
  const product={id:'PRD-HMC-'+size,code:'HMC-'+size,name:'هموکلیپس '+variant,family:'هموکلیپس'};
  const operations=qcReportOperations(product,sources,[]);
  assert.equal(operations.length,2);
  const current={...product,code:'HPA-'+size};
  assert.deepEqual(qcReportOperations(current,sources,[]),operations);
  const choices=new Set(qcProductionChoices([current],[],sources).map(row=>row.moduleName));
  assert.ok(operations.every(name=>choices.has(name)));
  assert.deepEqual(qcReportOperations({...current,id:'UNRELATED'},sources,[]),[]);
  assert.ok(qcReferences(sources,'final',null,current).every(source=>source.entityCode===current.code));
  assert.ok(qcReferences(sources,'final',null,current).length>0);
  assert.deepEqual(qcReferences(sources,'final',null,{...current,id:'UNRELATED'}),[]);
 }
});
