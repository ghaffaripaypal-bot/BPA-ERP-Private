import test from 'node:test';
import assert from 'node:assert/strict';
import {personnelSummary,validSummaryDate} from '../app/lib/personnel-summary.mjs';
import {moneyEdit,normalizeFinanceSearch} from '../app/lib/money-input.mjs';
const leave=(category,dates,extra={})=>({leaveCategory:category,leaveType:'daily',leaveDate:dates[0],coveredDates:JSON.stringify(dates),status:'registered',minutes:0,...extra});
test('personnel report clips multi-month leave and only annual leave consumes the baseline',()=>{
 const rows=[leave('annual',['1405/06/30','1405/06/31','1405/07/01']),leave('annual',['1405/07/02'],{leaveType:'hourly',minutes:90}),leave('sick',['1405/07/03']),leave('incentive',['1405/07/04']),leave('absence',['1405/07/05']),leave('annual',['1405/07/06'],{status:'cancelled'})];
 const r=personnelSummary(rows,[],{asOfDate:'1405/06/31',usedDays:8,usedMinutes:60},'1405/07/01','1405/07/31');
 assert.deepEqual(r.categories.annual,{days:1,minutes:90});assert.deepEqual(r.cumulativeAnnual,{days:9,minutes:150});
 for(const k of ['sick','incentive','absence'])assert.equal(r.categories[k].days,1);
 assert.equal(personnelSummary(rows,[],{asOfDate:'1405/07/31',usedDays:10,usedMinutes:0},'1405/06/01','1405/06/31').cumulativeAnnual,null);
});
test('baseline boundary is inclusive and advances use the requested dates and status',()=>{
 const rows=[leave('annual',['1405/07/01','1405/07/02'])];
 const r=personnelSummary(rows,[{requestDate:'1405/07/01',amount:100,status:'active'},{requestDate:'1405/06/31',amount:1000,status:'active'},{requestDate:'1405/07/02',amount:50,status:'settled'}],{asOfDate:'1405/07/01',usedDays:4,usedMinutes:0},'1405/07/01','1405/07/02');
 assert.equal(r.cumulativeAnnual.days,5);assert.equal(r.categories.annual.days,2);assert.deepEqual(r.advances,{active:100,settled:50});
});
test('Jalali report dates reject impossible days and support leap years',()=>{
 assert.equal(validSummaryDate('1405/07/31'),false);assert.equal(validSummaryDate('1405/12/30'),false);assert.equal(validSummaryDate('1403/12/30'),true);assert.equal(validSummaryDate('1405/06/31'),true);
});
test('money grouping permits continued typing, deletion, Persian digits and caret edits without turning decimals into integers',()=>{
 assert.equal(moneyEdit('1,0000').text,'10,000');assert.equal(moneyEdit('1,00').text,'100');assert.equal(moneyEdit('۱۲۳۴۵۶۷').text,'1,234,567');assert.equal(moneyEdit('1.5').valid,false);assert.equal(moneyEdit('-10').valid,false);assert.equal(moneyEdit('').text,'');
 const edit=moneyEdit('12,934',4);assert.equal(edit.text,'12,934');assert.equal(edit.caret,4);assert.equal(normalizeFinanceSearch('۱٬۲۳۴ كالا'),'1234 کالا');
});
