import test from 'node:test';
import assert from 'node:assert/strict';
import {cleanroomProductionReport,cleanroomReportSheets,cleanroomProductionLot} from '../app/lib/cleanroom-production-report.mjs';
import {loadReportData,reportSources} from '../app/lib/management-report-data.mjs';
const rows=[
 {id:'1',workDate:'۱۴۰۵/۰۷/۲۷',productName:'تروکار ۱۰',formType:'production',acceptedCount:90,repairedCount:2,result:'pending_qc',planId:'old-plan'},
 {id:'2',workDate:'1405/07/28',productName:'تروکار ۱۰',formType:'production',acceptedCount:88,repairedCount:0,result:'passed'},
 {id:'3',workDate:'1405/06/28',productName:'تروکار ۱۰',formType:'production',acceptedCount:999},
 {id:'4',workDate:'1405/07/28',productName:'تروکار ۱۰',formType:'production',acceptedCount:496,result:'cancelled'},
 {id:'5',workDate:'1405/07/28',formType:'injection',acceptedCount:500},
 {id:'6',workDate:'1405/07/29',productName:'استپلر',formType:'production',acceptedCount:12,repairedCount:1},
];
test('cleanroom actuals include production by work date regardless of plan, never modules/injection/cancelled',()=>{
 const r=cleanroomProductionReport(rows,{from:'1405/07/01',to:'1405/07/30'});
 assert.equal(r.records.length,3);assert.equal(r.groups.length,2);assert.equal(r.groups.find(r=>r.productName==='تروکار ۱۰').quantity,180);
 assert.equal(r.quantity,193);assert.equal(r.packagingDays,3);assert.equal(r.records[0].id,'6');
 assert.equal(cleanroomProductionReport(rows,{from:'1405/07/28',to:'1405/07/28',product:'تروکار ۱۰'}).quantity,88);
});
test('all report pages load without loading plans and workbook retains numeric quantities and scope',async()=>{
 const calls=[];
 const data=await loadReportData(async url=>{calls.push(url);return Response.json({records:url.includes('cursor=')?[rows[1]]:[rows[0]],nextCursor:url.includes('cursor=')?null:'page2'});},'cleanroom');
 assert.deepEqual(reportSources('cleanroom').map(s=>s.path),['/api/workflow-records']);assert.equal(calls.length,2);
 const r=cleanroomProductionReport(data.workflowRecords,{}),sheets=cleanroomReportSheets(r,{from:'1405/07/01',to:'1405/07/30'});
 assert.equal(sheets[0].rows.length,2);assert.equal(sheets[0].rows[1][1],180);assert.equal(typeof sheets[0].rows[1][1],'number');
 assert.equal(sheets[1].rows.length,3);assert.equal(sheets[2].name,'دامنه گزارش');
 assert.equal(cleanroomProductionLot({operationDetails:'{"lotNumber":"TD-1405"}'}),'TD-1405');
 assert.equal(cleanroomProductionLot({operationDetails:'broken'}),'');
 const many=cleanroomProductionReport(Array.from({length:125},(_,i)=>({...rows[0],id:String(i)})),{});
 assert.equal(cleanroomReportSheets(many,{})[1].rows.length,126);
});
test('packaging days count distinct normalized production dates, not records or sum of product days',()=>{
 const report=cleanroomProductionReport([...rows,{...rows[0],id:'duplicate-day',workDate:'1405/07/27'},{...rows[0],id:'other-product',productName:'استپلر',workDate:'1405/07/27'}],{from:'1405/07/01',to:'1405/07/30'});
 assert.equal(report.records.length,5);assert.equal(report.packagingDays,3);
 assert.equal(report.groups.find(r=>r.productName==='تروکار ۱۰').packagingDays,2);
 assert.equal(report.groups.find(r=>r.productName==='استپلر').packagingDays,2);
 const sheets=cleanroomReportSheets(report,{});
 assert.deepEqual(sheets[0].rows[0],['محصول','تعداد تولید','تعداد روزهای بسته‌بندی']);
 assert.equal(sheets.some(s=>s.rows[0].some(h=>/سالم|اصلاح‌شده|اولین تولید|آخرین تولید|تعداد ثبت/.test(h))),false);
 assert.equal(cleanroomProductionReport(rows,{from:'1405/08/01'}).packagingDays,0);
});

test('missing source quantity is unknown in cleanroom aggregate, rows and export; explicit default zero stays measured',()=>{
 const records=[{id:'X',formType:'production',productName:'محصول',workDate:'1405/08/01',acceptedCount:null,repairedCount:0},{id:'Y',formType:'production',productName:'محصول',workDate:'1405/08/01',acceptedCount:4,repairedCount:0}];
 const r=cleanroomProductionReport(records,{});assert.equal(r.groups[0].quantity,null);assert.equal(r.quantity,null);assert.equal(r.packagingDays,1);
 const sheets=cleanroomReportSheets(r,{});assert.equal(sheets[0].rows[1][1],'نامشخص');assert.equal(sheets[1].rows.find(r=>r[5]==='X')[2],'نامشخص');
 const zero=cleanroomProductionReport([{...records[0],acceptedCount:0}],{});assert.equal(zero.quantity,0);
});

test('mixed-width records for the same production day count once and the tenth sorts after the third',()=>{
 const fixture=['۱۴۰۵/۹/۳','1405/09/03','1405/9/10'].map((workDate,i)=>({...rows[0],id:String(i),workDate,acceptedCount:i+1,repairedCount:0}));
 const summary=cleanroomProductionReport(fixture,{from:'۱۴۰۵/۹/۳',to:'1405/09/10'});
 assert.deepEqual(summary.records.map(row=>row.id),['2','1','0']);
 assert.equal(summary.packagingDays,2);
 assert.equal(summary.quantity,6);
 const third=cleanroomProductionReport(fixture,{from:'1405/09/03',to:'1405/09/03'});
 assert.equal(third.packagingDays,1);
 assert.equal(third.quantity,3);
});
