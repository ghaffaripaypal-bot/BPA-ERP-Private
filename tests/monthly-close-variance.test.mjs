import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {monthlyCloseHasVariance,monthlyReportExportName,monthlyReportExportReady} from '../app/lib/monthly-close-variance.mjs';

const row=(over={}) => ({target:100,production:100,packed:100,finalReceived:100,remaining:0,...over});

test('over-production versus the plan requires variance notes even when packing and receipt match',()=>{
 assert.equal(monthlyCloseHasVariance(row()),false);
 assert.equal(monthlyCloseHasVariance(row({production:90,remaining:10})),true);
 assert.equal(monthlyCloseHasVariance(row({production:110,remaining:0,packed:110,finalReceived:110})),true);
 assert.equal(monthlyCloseHasVariance(row({packed:90})),true);
});

test('month export stays disabled until the loaded report belongs to the selected month',()=>{
 const report={planMonth:'مهر 1405',rows:[{productName:'A',target:1,production:1}]};
 assert.equal(monthlyReportExportReady(report,'مهر 1405'),true);
 assert.equal(monthlyReportExportReady(report,'آبان 1405'),false);
 assert.equal(monthlyReportExportReady(report,'مهر 1405',true),false);
 assert.equal(monthlyReportExportReady(null,'مهر 1405'),false);
 assert.equal(monthlyReportExportName(report),'BPA-Month-مهر 1405.xlsx');
 const view=readFileSync(new URL('../app/components/workspaces/MonthlyClosingView.tsx',import.meta.url),'utf8');
 assert.match(view,/setReport\(null\)/);
 assert.match(view,/requestId!==loadSeq\.current/);
 assert.match(view,/monthlyReportExportReady\(report,selectedMonth,loading\)/);
 assert.match(view,/monthlyReportExportName\(report\)/);
});
