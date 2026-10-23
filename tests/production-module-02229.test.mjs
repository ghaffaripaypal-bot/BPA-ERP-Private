import test from 'node:test';import assert from 'node:assert/strict';
import {validateModuleOperation,supportActivities} from '../app/lib/production-activity.mjs';
import {buildModuleContext} from '../app/lib/module-context.mjs';
import {STAPLER_STAGES} from '../app/lib/stapler-pilot.mjs';

test('deburring records part, quantity and size as activity metadata, not inventory output',()=>{
 const counts={moduleName:'',activityName:'پلیسه‌گیری',totalCount:0,healthyCount:0};
 const supportWork={partName:'آپرکپ',quantity:24,size:'10',productName:'تروکار 10'};
 assert.deepEqual(validateModuleOperation({supportWork},counts).supportWork,supportWork);
 assert.throws(()=>validateModuleOperation({},counts),/قطعه/);
 for(const quantity of [0,-1,1.5,NaN])assert.throws(()=>validateModuleOperation({supportWork:{...supportWork,quantity}},counts),/تعداد/);
 assert.throws(()=>validateModuleOperation({supportWork:{...supportWork,size:''}},counts),/سایز/);
 assert.equal(validateModuleOperation({},counts,{allowLegacySupport:true}).supportWork,undefined);
 assert.throws(()=>validateModuleOperation({supportWork},{moduleName:'ماژول 1',activityName:''}),/جانبی/);
});
test('leak test checks each component denominator and preserves independent counts without stock identity',()=>{
 const counts={moduleName:'تست نشتی',totalCount:15,healthyCount:10,repairPendingCount:5},input={leakTests:[{part:'canula',totalCount:12,leakCount:4},{part:'ultrasonic',totalCount:3,leakCount:1}],defectRows:[{reason:'نشتی کانولا',count:4},{reason:'نشتی اولتراسونیک',count:1}]};
 assert.deepEqual(validateModuleOperation(input,counts).leakTests,input.leakTests);
 assert.throws(()=>validateModuleOperation({...input,leakTests:[input.leakTests[0],{part:'ultrasonic',totalCount:3,leakCount:4}]},counts),/اولتراسونیک/);
 assert.throws(()=>validateModuleOperation({...input,leakTests:[input.leakTests[0],input.leakTests[0]]},counts));
 assert.throws(()=>validateModuleOperation(input,{...counts,totalCount:12}));assert.throws(()=>validateModuleOperation({...input,defectRows:[input.defectRows[0],input.defectRows[0]]},counts));
});
test('approved needle scrap, printing parts and final QC are offered without new WIP outputs',()=>{
 const m=buildModuleContext([{family:'stapler'}],[]);for(const name of ['QC سوزن','رکورد سوزن'])assert.equal(m.find(r=>r.label===name).parts.filter(p=>p.includes('منگنه')).length,3);
 const stage=STAPLER_STAGES.find(r=>r.name==='QC مرحلهٔ نهایی');assert.equal(stage.output,'');assert.equal(stage.qualityOnly,true);assert.equal(m.filter(r=>r.label==='QC مرحلهٔ نهایی').length,1);
 assert.deepEqual(buildModuleContext([{family:'trocar1012',label:'ماژول ۱',parts:[]}],[]).find(r=>r.label==='چاپ قطعات').parts,['آپرکپ','التراسونیک بالا','درب کانولا سایز 5']);
 assert.equal(buildModuleContext([{family:'clip',label:'ماژول ۱',parts:[]}],[]).some(r=>r.label==='چاپ قطعات'),false);
 for(const jawCondition of ['new','disassembled'])assert.equal(validateModuleOperation({jawCondition},{moduleName:'QC مرحلهٔ نهایی'}).jawCondition,jawCondition);
 assert.throws(()=>validateModuleOperation({},{moduleName:'مونتاژ فک فلزی'}),/فک/);
});
test('disassembly records require an explicit factory size and retain no inventory alias',()=>{for(const activityName of ['دمونتاژ کانولا','دمونتاژ ماندرن']){assert.ok(supportActivities.includes(activityName));for(const disassemblySize of ['5','10','12'])assert.equal(validateModuleOperation({disassemblySize},{moduleName:'',activityName}).disassemblySize,disassemblySize);assert.throws(()=>validateModuleOperation({disassemblySize:'7'},{moduleName:'',activityName}));}});
