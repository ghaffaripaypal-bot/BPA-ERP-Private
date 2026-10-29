import test from 'node:test';
import assert from 'node:assert/strict';
import {loadReportData,reportSources} from '../app/lib/management-report-data.mjs';

test('direct production report loads every workflow page before returning totals input',async()=>{
 const calls=[];
 const data=await loadReportData(async url=>{calls.push(url);const u=new URL(url,'http://local');return Response.json(u.pathname==='/api/production-plans'?{plans:[{id:'P',targetCount:50}]}:u.searchParams.has('cursor')?{records:[{id:'W2',acceptedCount:8}],nextCursor:null}:{records:[{id:'W1',acceptedCount:12}],nextCursor:'next-page'});},'production');
 assert.equal(data.workflowRecords.reduce((s,r)=>s+r.acceptedCount,0),20);
 assert.equal(data.plans[0].targetCount,50);assert.equal(calls.length,3);
 assert.equal(calls.some(u=>/qc-inspections|warehouses/.test(u)),false);
});
test('failed, malformed or repeated pages cannot become a successful empty report',async()=>{
 await assert.rejects(loadReportData(async()=>Response.json({error:'مجوز مشاهده ندارید'},{status:403}),'production'),/مجوز/);
 await assert.rejects(loadReportData(async()=>Response.json({plans:[],records:[],nextCursor:'same'}),'production'),/کامل/);
 await assert.rejects(loadReportData(async()=>Response.json({}),'production'),/پاسخ/);
});
test('inventory report reads purchases independently of whether purchase page was visited',async()=>{
 const data=await loadReportData(async url=>Response.json(url.startsWith('/api/warehouses')?{items:[],warehouses:[],movements:[],total:0}:{requests:[{id:'PR1',status:'approved'},{id:'PR2',status:'purchased'}],nextCursor:null}),'inventory');
 assert.equal(data.purchaseRequests.length,2);
 assert.deepEqual(reportSources('audit').map(s=>s.path),['/api/audit-log']);
});

test('offset reports reject missing totals and empty intermediate pages',async()=>{
 const fetcher=total=>async url=>Response.json(url.startsWith('/api/warehouses')?{items:[],warehouses:[],movements:[],total}:{requests:[],nextCursor:null});
 await assert.rejects(loadReportData(fetcher(undefined),'inventory'),/کامل/);
 await assert.rejects(loadReportData(fetcher(300),'inventory'),/کامل/);
});
