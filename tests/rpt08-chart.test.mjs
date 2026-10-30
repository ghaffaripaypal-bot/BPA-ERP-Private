import test from 'node:test';import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
test('RPT08 raw chart quantities keep unknown values and independent unit scales',async()=>{
 assert.equal(existsSync(new URL('../app/lib/report-chart.mjs',import.meta.url)),true,'raw chart model missing');
 const {chartNumber,chartGroups}=await import('../app/lib/report-chart.mjs');
 for(const v of [null,undefined,'',NaN,'unknown'])assert.equal(chartNumber(v),null);
 assert.equal(chartNumber(0),0);assert.equal(chartNumber(1.23456),1.23456);
 const groups=chartGroups([{label:'a',unit:'عدد',values:[3,null]},{label:'b',unit:'kg',values:[100,0]}]);
 assert.deepEqual(groups.map(g=>[g.unit,g.max]),[['عدد',3],['kg',100]]);
});
import {laborSummary} from '../app/lib/module-labor.mjs';
test('labor report unknown source minutes stay unknown rather than measured zero',()=>{assert.equal(laborSummary([{productName:'P',operatorName:'A',actualMinutes:null}])[0].hours,null);assert.equal(laborSummary([{productName:'P',operatorName:'A',actualMinutes:0}])[0].hours,0);});
import {chartGroups} from '../app/lib/report-chart.mjs';
test('all unknown chart values have no numeric scale, while measured zero has zero scale',()=>{assert.equal(chartGroups([{label:'X',unit:'عدد',values:[null]}])[0].max,null);assert.equal(chartGroups([{label:'X',unit:'عدد',values:[0]}])[0].max,0);});
