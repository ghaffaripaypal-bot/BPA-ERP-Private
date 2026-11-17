import test from 'node:test';
import assert from 'node:assert/strict';
import {laborProduct, laborProductMatches, performanceParticipants, laborSummary} from '../app/lib/module-labor.mjs';

test('product filter uses recorded support product and never guesses an unknown association',()=>{
 const support={activityType:'support',activityName:'cleaning',productName:'',operationDetails:JSON.stringify({supportWork:{productName:'P1'}})};
 assert.equal(laborProduct(support),'P1');
 assert.equal(laborProductMatches(support,'P1'),true);
 assert.equal(laborProductMatches({...support,operationDetails:'{}'},'P1'),false);
 assert.equal(laborProductMatches({activityType:'production',productName:'P2'},'P1'),false);
 assert.equal(laborProductMatches({activityType:'production',productName:'P2'},''),true);
});

test('team labor includes helper hours without duplicating team output or evaluating individual output',()=>{
 const row={id:'R',operatorUserId:'A',operatorName:'main',actualMinutes:600,healthyCount:1250,performanceMinPerHour:10,performanceMaxPerHour:20,helpers:[{personnelId:'B',name:'helper',actualMinutes:450}]};
 const rows=performanceParticipants([row]);
 assert.deepEqual(rows.map(r=>[r.name,r.hours,r.output,r.result]),[['main',10,1250,'گروهی؛ بدون ارزیابی فردی'],['helper',7.5,null,'گروهی؛ بدون ارزیابی فردی']]);
 assert.equal(rows.reduce((sum,r)=>sum+(r.output??0),0),1250);
 assert.equal(performanceParticipants([row],{person:'helper'})[0].hours,7.5);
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
