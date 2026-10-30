import test from 'node:test';
import assert from 'node:assert/strict';
import {drainInitialRequests} from '../scripts/benchmarks/reports-content-local/drain.mjs';

test('actual benchmark drain includes response bodies whose headers arrive after target completion',async()=>{
 const pending=[];let finishBody,completed=false;
 const body=new Promise(resolve=>{finishBody=resolve;});
 const page={async waitForLoadState(state,options){assert.equal(state,'networkidle');assert.equal(options.timeout,15000);pending.push(body);}};
 const drain=drainInitialRequests(page,pending).then(()=>{completed=true;});
 await new Promise(resolve=>setImmediate(resolve));assert.equal(completed,false);
 finishBody();await drain;assert.equal(completed,true);
});
test('a never-idle connection has a bounded drain deadline',async()=>{
 await assert.rejects(()=>drainInitialRequests({waitForLoadState:()=>new Promise(()=>{})},[],{timeoutMs:10}),/REPORT_API_DRAIN_TIMEOUT/);
});
test('a late body cannot bypass the same deadline after network idle',async()=>{
 await assert.rejects(()=>drainInitialRequests({async waitForLoadState(){}},[new Promise(()=>{})],{timeoutMs:10}),/REPORT_API_DRAIN_TIMEOUT/);
});
