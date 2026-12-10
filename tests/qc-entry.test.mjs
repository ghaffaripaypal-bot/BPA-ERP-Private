import test from 'node:test';
import assert from 'node:assert/strict';
import {qcCount,resizeQcTotal,qcWorkKind,qcProductionChoices,qcReferences,qcPartChoices,qcUnmatchedPartSources,qcSourceOperationName,qcAssemblyCriteria} from '../app/lib/qc-entry.mjs';
import sourceTemplates from '../app/data/qc-source-templates.json' with {type:'json'};
import {resolveQcTemplate} from '../app/lib/qc-workspace.mjs';
test('editable QC totals accept Persian integers and preserve completed visit counts',()=>{
 assert.equal(qcCount('۱۲'),12);assert.equal(qcCount('-1'),null);assert.equal(qcCount('1.5'),null);
 const rows=[{sampleSize:4,inspectionTime:'08:00'},{sampleSize:3,inspectionTime:'09:00'}];
 assert.deepEqual(resizeQcTotal(rows,'۱۰').map(r=>r.sampleSize),[4,6]);
 assert.deepEqual(resizeQcTotal(rows,'2'),rows);
 assert.deepEqual(rows.map(r=>r.sampleSize),[4,3]);
});
test('QC separates known production operations and does not mutate master modules',()=>{
 const original=[{productId:'P',moduleName:'مواد اولیه'},{productId:'P',moduleName:'مونتاژ بدنه'}];
 const choices=qcProductionChoices([{id:'P',code:'STP-60P',name:'استپلر',family:'استپلر'}],original);
 assert.equal(original.length,2);assert.ok(!choices.some(r=>r.moduleName==='مواد اولیه'));
 assert.equal(qcWorkKind('QC فایر'),'operation');assert.equal(qcWorkKind('مونتاژ بدنه'),'module');
 assert.ok(choices.some(r=>r.moduleName==='QC فایر'&&r.workKind==='operation'));
});
test('QC reference preview matches exact parts and never maps module ordinal alone',()=>{
 const sources=[{stage:'imported',entityCode:'C1',moduleLabel:''},{stage:'injection',entityCode:'C1'},
 {stage:'final',entityCode:'HPA-L'},{stage:'in_process',entityCode:'60P',moduleLabel:'ماژول 1 ربات پوشر'}];
 assert.equal(qcReferences(sources,'imported',{code:'C1'}).length,1);
 assert.equal(qcReferences(sources,'imported',{code:'C10'}).length,0);
 assert.equal(qcReferences(sources,'final',null,{code:'HMC-L'}).length,1);
 assert.equal(qcReferences(sources,'in_process',null,{code:'STP-60P'},'ماژول 1').length,0);
 assert.equal(qcReferences(sources,'in_process',null,{code:'STP-60P'},'ربات پوشر').length,1);
});
test('QC part selector works without inventory and isolates inspection stages',()=>{
 const catalog=[{id:'A',code:'C1'},{id:'B',code:'C2'},{id:'C',code:'C3'}];
 const sources=[{stage:'imported',entityCode:'C1'},{stage:'injection',entityCode:'C2'}];
 assert.deepEqual(qcPartChoices(catalog,[],sources,'imported').map(r=>r.id),['A']);
 assert.deepEqual(qcPartChoices(catalog,[{stage:'incoming',sourceType:'imported',catalogItemId:'C'}],sources,'imported').map(r=>r.id),['A','C']);
 const missing={key:'source-missing',stage:'injection',entityCode:'C9',label:'قطعهٔ مرجع'};
 assert.deepEqual(qcPartChoices(catalog,[],[missing],'injection').map(r=>r.id),['source:source-missing']);
});
test('a reviewed catalog part changes QC group only after approval and retains its exact placement across versions',()=>{
 const et035=sourceTemplates.find(s=>s.key==='d607c7446ad96e2ee14d');
 const es008=sourceTemplates.find(s=>s.entityCode==='ES008'&&s.stage==='imported');
 const catalog=[{id:'P',code:'ET035'},{id:'OTHER',code:'ES008'}];
 const existing={id:'old',stage:'incoming',sourceType:'imported',catalogItemId:'P',isActive:1,ready:1,governanceStatus:'Official Controlled Current',items:[{}]};
 const corrected={...existing,id:'corrected',stage:'injection',sourceType:'injection',sourceTemplateId:'old',
   layoutJson:JSON.stringify({partStageChange:true,source:et035.source}),items:et035.parameters};
 const choices=(templates,stage)=>qcPartChoices(catalog,templates,[et035,es008],stage).map(r=>r.id);
 const imported={stage:'imported',catalogItemId:'P'},injection={stage:'injection',catalogItemId:'P'};
 const draft={...corrected,ready:0,governanceStatus:'Candidate'};
 assert.deepEqual(choices([existing,draft],'imported'),['P','OTHER']);
 assert.deepEqual(choices([existing,draft],'injection'),[]);
 assert.equal(resolveQcTemplate([existing,draft],injection).template,null);
 assert.deepEqual(choices([existing,corrected],'imported'),['OTHER']);
 const independent={...et035,key:'independent-reference',importIssues:['کد مشترک']};
 assert.deepEqual(qcPartChoices(catalog,[existing,corrected],[et035,es008,independent],'imported').map(r=>r.id),['OTHER','source:independent-reference']);
 assert.equal(resolveQcTemplate([existing,corrected],imported).template,null);
 assert.equal(resolveQcTemplate([existing,corrected],injection).template.id,'corrected');
 const paused={...corrected,isActive:0};
 assert.deepEqual(choices([existing,paused],'imported'),['OTHER']);
 assert.equal(resolveQcTemplate([existing,paused],injection).template,null);
 const next={...corrected,id:'new',sourceTemplateId:'corrected'};
 assert.equal(resolveQcTemplate([existing,paused,next],injection).template.id,'new');
 assert.deepEqual(choices([existing,paused,next],'imported'),['OTHER']);
});
test('imported QC highlights assembly criteria while retaining all source criteria',()=>{
 const items=[{id:'A',criterion:'شکل ظاهری',specification:'عدم شکستگی'},{id:'B',criterion:'عملکردی',specification:'نحوه صحیح جاگذاری و مونتاژ با قطعات'}];
 assert.deepEqual(qcAssemblyCriteria(items).map(row=>row.id),['B']);
 assert.equal(items.length,2);
});

test('source issues stay visible as parts but cannot populate reference preview or an operational template',()=>{
 const blocked={stage:'injection',entityCode:'C1',importIssues:['conflicting source code']};
 assert.deepEqual(qcReferences([blocked],'injection',{code:'C1'}),[]);
 assert.deepEqual(qcPartChoices([{id:'C',code:'C1'}],[],[blocked],'injection').map(r=>r.id),['C']);
 assert.equal(qcUnmatchedPartSources([{id:'C',code:'C1'}],[blocked,{stage:'injection',entityCode:'MISSING',label:'Missing'}],'injection').length,1);
 const pusher={stage:'in_process',entityCode:'60P',moduleLabel:'ماژول 2 کنترل‌کیفی ربات پوشر'};
 assert.equal(qcReferences([pusher],'in_process',null,{code:'STP-60P'},'QC پوشر').length,1);
 assert.equal(qcReferences([pusher],'in_process',null,{code:'STP-60P'},'ربات پوشر').length,0);
});

test('all 40 unresolved in-process references become independent, product-specific QC operations',()=>{
 const missing=sourceTemplates.filter(source=>source.stage==='in_process'&&qcSourceOperationName(source));
 assert.equal(missing.length,40);
 const products=[
  {id:'S',code:'STP-60P',name:'استپلر 60P',family:'استپلر'},
  {id:'M',code:'HMC-M',name:'هموکلیپس Medium',family:'هموکلیپس'},
  {id:'T',code:'BPS-10',name:'تروکار 10 سینگل',family:'تروکار'},
  {id:'D',code:'BPD-10',name:'تروکار 10 دوقلو',family:'تروکار'},
 ];
 const choices=qcProductionChoices(products,[],sourceTemplates);
 for(const [code,count] of [['STP-60P',7],['HMC-M',2],['BPS-10',10],['BPD-10',10]]){
  const product=products.find(p=>p.code===code);
  const operations=choices.filter(row=>row.productId===product.id&&row.moduleName.startsWith('QC ·'));
  assert.equal(operations.length,count);
  assert.equal(new Set(operations.map(row=>row.moduleName)).size,count);
  assert.ok(operations.every(row=>row.workKind==='operation'));
  assert.ok(operations.every(row=>qcReferences(sourceTemplates,'in_process',null,product,row.moduleName).length===1));
 }
});
