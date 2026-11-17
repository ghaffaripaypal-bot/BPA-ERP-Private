import test from 'node:test';
import assert from 'node:assert/strict';
import {laborProduct, laborProductMatches, performanceParticipants, laborSummary, laborPeople, formatLaborTime} from '../app/lib/module-labor.mjs';
import {canExposeModulePersonCodes} from '../app/lib/module-labor-report-policy.mjs';

test('product filter uses recorded support product and never guesses an unknown association',()=>{
 const support={activityType:'support',activityName:'cleaning',productName:'',operationDetails:JSON.stringify({supportWork:{productName:'P1'}})};
 assert.equal(laborProduct(support),'P1');
 assert.equal(laborProductMatches(support,'P1'),true);
 assert.equal(laborProductMatches({...support,operationDetails:'{}'},'P1'),false);
 assert.equal(laborProductMatches({activityType:'production',productName:'P2'},'P1'),false);
 assert.equal(laborProductMatches({activityType:'production',productName:'P2'},''),true);
});

test('team labor includes helper hours without duplicating team output or evaluating individual output',()=>{
 const row={id:'R',operatorPersonnelId:'A',operatorName:'main',actualMinutes:600,healthyCount:1250,performanceMinPerHour:10,performanceMaxPerHour:20,helpers:[{verifiedPersonnelId:'B',name:'helper',actualMinutes:450}]};
 const rows=performanceParticipants([row]);
 assert.deepEqual(rows.map(r=>[r.name,r.hours,r.output,r.result]),[['main · شماره پرسنلی نامشخص',10,1250,'گروهی؛ بدون ارزیابی فردی'],['helper · شماره پرسنلی نامشخص',7.5,null,'گروهی؛ بدون ارزیابی فردی']]);
 assert.equal(rows.reduce((sum,r)=>sum+(r.output??0),0),1250);
 assert.equal(performanceParticipants([row],{person:'id:B'})[0].hours,7.5);
 const solo=performanceParticipants([{...row,helpers:[],actualMinutes:60,healthyCount:15}])[0];
 assert.equal(solo.result,'داخل بازه');
});

test('labor totals use exact minutes, not rounded group hours',()=>{
 const groups=laborSummary([{productName:'A',operatorName:'A',actualMinutes:61},{productName:'B',operatorName:'A',actualMinutes:61}]);
 assert.equal(groups.reduce((sum,g)=>sum+g.minutes,0),122);
 assert.equal(groups[0].hours,61/60);
});

test('legacy production without a product remains visible as unknown',()=>{
 const group=laborSummary([{operatorName:'A',actualMinutes:30,productName:''}])[0];
 assert.equal(group.name,'محصول نامشخص');assert.equal(group.hours,0.5);
});

test('support activity includes people and time without presenting its count as production',()=>{
 const row={id:'S',activityType:'support',activityName:'بازکاری',operatorName:'A',actualMinutes:60,healthyCount:50,helpers:[{name:'B',actualMinutes:30}],operationDetails:'{"supportWork":{"productName":"P1"}}'};
 const rows=performanceParticipants([row]);assert.deepEqual(rows.map(r=>r.hours),[1,0.5]);
 assert.ok(rows.every(r=>r.output===null&&r.result==='فعالیت جانبی؛ بدون ارزیابی تولید'));
});

test('support grouping separates the same activity by explicit product and missing product',()=>{
 const rows=[['P1',60],['P2',120],['',180]].map(([productName,actualMinutes])=>({activityType:'support',activityName:'تمیزکاری',operatorName:'A',actualMinutes,operationDetails:JSON.stringify({supportWork:{productName}})}));
 const groups=laborSummary(rows);assert.equal(groups.length,3);
 assert.deepEqual(Object.fromEntries(groups.map(g=>[g.product,g.hours])),{'P1':1,'P2':2,'محصول نامشخص':3});
});

test('identity filters disambiguate same names, retain renamed identity and never infer legacy names',()=>{
 const records=[{id:'1',operatorPersonnelId:'A',operatorName:'همنام',actualMinutes:60,helpers:[{verifiedPersonnelId:'B',name:'همنام',actualMinutes:30}]},{id:'2',operatorPersonnelId:'A',operatorName:'نام قبلی',actualMinutes:120,helpers:[]},{id:'3',operatorUserId:'old-user-id',operatorName:'همنام',actualMinutes:20,helpers:[]}];
 const options=laborPeople(records);assert.equal(options.length,3);assert.ok(options.find(o=>o.value==='id:A'));assert.ok(options.find(o=>o.value==='id:B'));assert.ok(options.find(o=>o.value==='unknown'));
 assert.deepEqual(performanceParticipants(records,{person:'id:A'}).map(p=>p.hours),[1,2]);
 assert.deepEqual(performanceParticipants(records,{person:'id:B'}).map(p=>p.hours),[.5]);
 assert.equal(performanceParticipants(records,{person:'unknown'}).length,1);
 assert.equal(performanceParticipants(records,{person:'همنام'}).length,0);
 assert.equal(laborSummary(records.map(r=>({...r,productName:'P'})))[0].uniquePeople,null,'unknown identities cannot be counted as a specific person');
});

test('personnel code uniquely labels same-name people consistently across filters and output while preserving names',()=>{
 const records=[{id:'1',operatorPersonnelId:'A',operatorPersonnelNumber:'0012',operatorName:'همنام',actualMinutes:60,helpers:[{verifiedPersonnelId:'B',verifiedPersonnelNumber:'0023',name:'همنام',actualMinutes:30}]},{id:'2',operatorPersonnelId:'A',operatorPersonnelNumber:'0012',operatorName:'نام قبلی',actualMinutes:120},{id:'3',operatorPersonnelId:'C',operatorPersonnelNumber:null,operatorName:'همنام',actualMinutes:20}];
 const options=laborPeople(records),a=options.find(o=>o.value==='id:A'),b=options.find(o=>o.value==='id:B'),c=options.find(o=>o.value==='id:C');
 assert.equal(a.name,'همنام · 0012');assert.equal(b.name,'همنام · 0023');assert.equal(c.name,'همنام · شماره پرسنلی نامشخص');
 assert.deepEqual(performanceParticipants(records,{person:'id:A'}).map(r=>r.name),['همنام · 0012','نام قبلی · 0012']);assert.equal(performanceParticipants(records,{person:'id:B'})[0].name,b.name);
});

test('minute-precision time is explicit and never rounds one minute to zero',()=>{
 assert.equal(formatLaborTime(1),'۰:۰۱');assert.equal(formatLaborTime(450),'۷:۳۰');assert.equal(formatLaborTime(600),'۱۰:۰۰');assert.equal(formatLaborTime(null),'نامشخص');
});

test('personnel codes require both report intent and report view access',()=>{
 assert.equal(canExposeModulePersonCodes(false,true),false);assert.equal(canExposeModulePersonCodes(true,false),false);assert.equal(canExposeModulePersonCodes(true,true),true);
});
