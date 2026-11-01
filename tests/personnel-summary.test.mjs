import test from 'node:test';
import assert from 'node:assert/strict';
import {sortPersonnel,hoursToMinutes,minutesToHoursInput,leaveBalance,leaveBalanceLabel} from '../app/lib/payroll-leave.mjs';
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


test('personnel numbers use natural numeric order across Persian digits, inactive rows and coded identities',()=>{
 const rows=[{id:'10',personnelNo:'10',fullName:'الف',isActive:1},{id:'2',personnelNo:'۲',fullName:'ب',isActive:0},{id:'1',personnelNo:'001',fullName:'ج'},{id:'s10',personnelNo:'SRC-10'},{id:'s2',personnelNo:'SRC-2'},{id:'none',personnelNo:''}];
 const before=JSON.stringify(rows);assert.deepEqual(sortPersonnel(rows).map(r=>r.id),['1','2','10','s2','s10','none']);assert.equal(JSON.stringify(rows),before);
});
test('baseline hourly entry accepts hours and hour-minute notation without changing existing stored minutes',()=>{
 for(const [hours,minutes] of [['۱٫۵',90],['۱:۳۰',90],['۹',540],['18:30',1110],['0',0],['٠٫٥',30]])assert.equal(hoursToMinutes(hours),minutes);
 for(const value of ['',null,true,-1,'-2','1:60','0.001','Infinity','1,2'])assert.equal(hoursToMinutes(value),null);
 for(const minutes of [0,31,90,540,1110])assert.equal(hoursToMinutes(minutesToHoursInput(minutes)),minutes);
 assert.deepEqual(leaveBalance(3,570),{days:4,hours:0.5,totalMinutes:2190});assert.match(leaveBalanceLabel(0,570),/۱ روز و ۰ ساعت و ۳۰ دقیقه/);
});
test('annual baseline contributes to the report and nine hourly hours carry to a day exactly once',()=>{
 const rows=[leave('annual',['1405/06/01']),leave('annual',['1405/07/01'],{leaveType:'hourly',minutes:300}),leave('annual',['1405/07/02'],{leaveType:'hourly',minutes:240}),leave('sick',['1405/07/03']),leave('incentive',['1405/07/04'])];
 const report=personnelSummary(rows,[],{asOfDate:'1405/06/01',usedDays:5,usedMinutes:60},'1405/07/01','1405/07/30');
 assert.deepEqual(report.annualBreakdown,{opening:{days:5,minutes:60},afterOpening:{days:0,minutes:540}});assert.deepEqual(report.cumulativeAnnual,{days:6,minutes:60});
 assert.deepEqual(report.categories.annual,{days:0,minutes:540});assert.equal(report.categories.sick.days,1);
 const baselineOnly=personnelSummary([],[],{asOfDate:'1405/06/01',usedDays:3,usedMinutes:1080},'1405/07/01','1405/07/30');assert.deepEqual(baselineOnly.cumulativeAnnual,{days:5,minutes:0});
});

test('known daily surplus splits annual and unpaid minutes while the used-opening is counted once',()=>{
 const row=leave('annual',['1405/06/31','1405/07/01','1405/07/02'],{allocationKnownBasis:1,allocationPortions:JSON.stringify([{date:'1405/06/31',annualMinutes:540,unpaidMinutes:0},{date:'1405/07/01',annualMinutes:60,unpaidMinutes:480},{date:'1405/07/02',annualMinutes:0,unpaidMinutes:540}])});
 const report=personnelSummary([row],[],{asOfDate:'1405/06/31',usedDays:4,usedMinutes:30},'1405/07/01','1405/07/02');
 assert.deepEqual(report.categories.annual,{days:0,minutes:60});assert.deepEqual(report.categories.unpaid,{days:1,minutes:480});assert.deepEqual(report.cumulativeAnnual,{days:4,minutes:90});assert.deepEqual(report.annualBreakdown.afterOpening,{days:0,minutes:60});
 assert.equal(report.categories.annual.days*540+report.categories.annual.minutes+report.categories.unpaid.days*540+report.categories.unpaid.minutes,1080);
});
test('hourly allocations and unknown legacy rows preserve physical duration and cancelled rows consume nothing',()=>{
 const known=leave('annual',['1405/07/01'],{leaveType:'hourly',minutes:120,allocationKnownBasis:1,allocationPortions:'[{"date":"1405/07/01","annualMinutes":60,"unpaidMinutes":60}]'});
 const unknown=leave('annual',['1405/07/02'],{leaveType:'hourly',minutes:90,allocationKnownBasis:0,allocationPortions:'[]'}),legacy=leave('annual',['1405/07/03']);
 const report=personnelSummary([known,unknown,legacy,{...known,status:'cancelled'}],[],null,'1405/07/01','1405/07/30');
 assert.deepEqual(report.categories.annual,{days:1,minutes:150});assert.deepEqual(report.categories.unpaid,{days:0,minutes:60});assert.deepEqual(report.cumulativeAnnual,{days:1,minutes:150});
 assert.equal(report.categories.annual.days*540+report.categories.annual.minutes+report.categories.unpaid.minutes,750);
});
test('per-date allocation clips requested range without applying amounts from adjacent dates',()=>{
 const row=leave('annual',['1405/07/01','1405/07/02'],{allocationKnownBasis:1,allocationPortions:'[{"date":"1405/07/01","annualMinutes":540,"unpaidMinutes":0},{"date":"1405/07/02","annualMinutes":0,"unpaidMinutes":540}]'});
 const report=personnelSummary([row],[],null,'1405/07/02','1405/07/02');assert.deepEqual(report.categories.annual,{days:0,minutes:0});assert.deepEqual(report.categories.unpaid,{days:1,minutes:0});assert.deepEqual(report.cumulativeAnnual,{days:1,minutes:0});
});
test('malformed known allocations fail instead of silently fabricating annual or unpaid usage',()=>{
 for(const allocationPortions of ['[]','bad json','[{"date":"1405/07/01","annualMinutes":1,"unpaidMinutes":1}]','[{"date":"1405/07/02","annualMinutes":540,"unpaidMinutes":0}]'])assert.throws(()=>personnelSummary([leave('annual',['1405/07/01'],{allocationKnownBasis:1,allocationPortions})],[],null,'1405/07/01','1405/07/30'),/تخصیص/);
});
