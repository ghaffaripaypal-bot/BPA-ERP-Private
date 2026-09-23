import test from 'node:test';
import assert from 'node:assert/strict';
import {qcCount,resizeQcTotal,qcWorkKind,qcProductionChoices,qcReferences,qcPartChoices,qcUnmatchedPartSources} from '../app/lib/qc-entry.mjs';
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
