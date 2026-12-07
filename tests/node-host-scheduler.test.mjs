import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
let DurableScheduler;
try{({DurableScheduler}=await import('../deployment/node-host/scheduler.mjs'));}catch(error){if(error.code!=='ERR_MODULE_NOT_FOUND')throw error;}
test('independent scheduler preserves UTC deadlines, restart receipts, single execution and bounded retry',{skip:!DurableScheduler&&'Install deployment/node-host dependencies'},async t=>{
 const directory=await fs.mkdtemp(path.join(os.tmpdir(),'bpa-jobs-')),file=path.join(directory,'jobs.sqlite');t.after(()=>fs.rm(directory,{recursive:true,force:true}));
 let monitor=0,deadline=0,backup=0;const handlers={monitor:async()=>{monitor++;},'report-deadline':async()=>{deadline++;},'daily-backup':async()=>{backup++;if(backup===1)throw Error('synthetic');}};
 const logger={info(){},error(){}};let jobs=new DurableScheduler(file,handlers,{logger});
 const at=Date.parse('2026-10-15T16:30:00Z');await jobs.tick(at);assert.equal(monitor,1);assert.equal(deadline,0);
 await Promise.all([jobs.tick(at+60000),jobs.tick(at+60000)]);assert.equal(deadline,1);assert.equal(monitor,1);
 await jobs.close();jobs=new DurableScheduler(file,handlers,{logger});await jobs.tick(at+120000);assert.equal(deadline,1);assert.equal(monitor,1);
 const night=Date.parse('2026-10-15T21:00:00Z');await jobs.tick(night);assert.equal(backup,1);await jobs.tick(night+60000);assert.equal(backup,1);
 await jobs.tick(night+300000);assert.equal(backup,2);await jobs.tick(night+360000);assert.equal(backup,2);
 await jobs.close();
});

test('report SMS reminder is scheduled at 18 Tehran with no early or post-deadline catch-up',{skip:!DurableScheduler&&'Install deployment/node-host dependencies'},()=>{
 const scheduler=Object.create(DurableScheduler.prototype),has=at=>scheduler.due(Date.parse(at)).some(x=>x.kind==='report-reminder');
 assert.equal(has('2026-10-19T14:29:59Z'),false);assert.equal(has('2026-10-19T14:30:00Z'),true);assert.equal(has('2026-10-19T16:29:59Z'),true);assert.equal(has('2026-10-19T16:30:00Z'),false);
});
test('push runs on a bounded minute cadence only when a handler is enabled',{skip:!DurableScheduler&&'Install deployment/node-host dependencies'},()=>{
 const s=Object.create(DurableScheduler.prototype);s.handlers={};assert.equal(s.due(Date.now()).some(j=>j.kind==='push'),false);
 s.handlers.push=()=>{};const first=s.due(60001).find(j=>j.kind==='push'),same=s.due(60002).find(j=>j.kind==='push'),next=s.due(120001).find(j=>j.kind==='push');assert.ok(first);assert.equal(first.id,same.id);assert.notEqual(first.id,next.id);
});

test('purchase review reminders use a durable hourly cadence independent of SMS and optional push',{skip:!DurableScheduler&&'Install deployment/node-host dependencies'},()=>{
 const scheduler=Object.create(DurableScheduler.prototype);scheduler.handlers={};assert.equal(scheduler.due(60001).some(job=>job.kind==='purchase-review-reminder'),false);
 scheduler.handlers['purchase-review-reminder']=()=>{};
 const job=at=>scheduler.due(Date.parse(at)).find(job=>job.kind==='purchase-review-reminder');
 assert.equal(job('2026-10-24T12:00:00Z')?.kind,'purchase-review-reminder');assert.equal(job('2026-10-24T12:00:00Z').id,job('2026-10-24T12:59:59Z').id);assert.notEqual(job('2026-10-24T12:59:59Z').id,job('2026-10-24T13:00:00Z').id);
});


test('manager deadline summary becomes due at 20:01 Tehran and precedes optional push', {skip:!DurableScheduler&&'Install host dependencies'},()=>{
 const s=Object.create(DurableScheduler.prototype);s.handlers={push:()=>{}};
 assert.equal(s.due(Date.parse('2026-10-19T16:30:59Z')).some(j=>j.kind==='report-deadline'),false);
 const jobs=s.due(Date.parse('2026-10-19T16:31:00Z'));assert.ok(jobs.some(j=>j.kind==='report-deadline'));
 assert.ok(jobs.findIndex(j=>j.kind==='report-deadline')<jobs.findIndex(j=>j.kind==='push'));
});

test('task escalations run hourly during Tehran working hours only when the bundle provides them',{skip:!DurableScheduler&&'Install deployment/node-host dependencies'},async()=>{
 const scheduler=Object.create(DurableScheduler.prototype);scheduler.handlers={};
 assert.equal(scheduler.due(Date.parse('2026-11-22T08:00:00Z')).some(job=>job.kind==='task-escalation'),false);
 scheduler.handlers['task-escalation']=()=>{};
 const job=at=>scheduler.due(Date.parse(at)).find(job=>job.kind==='task-escalation');
 assert.equal(job('2026-11-22T03:29:00Z'),undefined);
 assert.equal(job('2026-11-22T03:30:00Z')?.id,'task-escalation:2026-11-22T03');
 assert.equal(job('2026-11-22T08:00:00Z').id,job('2026-11-22T08:59:59Z').id);
 assert.equal(job('2026-11-22T17:00:00Z'),undefined);
 const {productionJobHandlers}=await import('../deployment/node-host/jobs.mjs');
 const calls=[],barrier={run:fn=>fn()};
 const base={db:{},bucket:{},barrier,data:'.',store:{},encryptionKey:'k'};
 assert.equal('task-escalation' in productionJobHandlers({...base,applicationJobs:{}}),false);
 const handlers=productionJobHandlers({...base,applicationJobs:{runTaskEscalations:db=>{calls.push(db);return {escalated:0};}}});
 await handlers['task-escalation']();assert.equal(calls.length,1);
 const bundle=(await import('node:fs')).readFileSync(new URL('../scripts/lib/liara-application-bundles.mjs',import.meta.url),'utf8');
 assert.match(bundle,/import \{runTaskEscalations\} from '\.\/db\/task-escalations\.ts'/);
});

test('goods SMS recovery polls registered production jobs each minute', {skip:!DurableScheduler&&'Install deployment/node-host dependencies'},async()=>{
 const scheduler=Object.create(DurableScheduler.prototype);scheduler.handlers={};
 const find=now=>scheduler.due(now).find(j=>j.kind==='goods-approval-sms');
 assert.equal(find(1000),undefined);
 const {productionJobHandlers}=await import('../deployment/node-host/jobs.mjs');let calls=0;
 scheduler.handlers=productionJobHandlers({db:{},store:{},barrier:{run:f=>f()},data:'.',applicationJobs:{runGoodsApprovalSms:()=>{calls++;}}});
 assert.equal(find(1000).id,find(59999).id);assert.notEqual(find(1000).id,find(60000).id);
 await scheduler.handlers['goods-approval-sms']();assert.equal(calls,1);
});

test('leave SMS runs independently of goods SMS on the host minute cadence',{skip:!DurableScheduler&&'Install deployment/node-host dependencies'},async()=>{
 const scheduler=Object.create(DurableScheduler.prototype);
 scheduler.handlers={};
 const find=now=>scheduler.due(now).find(job=>job.kind==='leave-request-sms');
 assert.equal(find(1000),undefined);
 const {productionJobHandlers}=await import('../deployment/node-host/jobs.mjs');
 const db={},calls=[];
 scheduler.handlers=productionJobHandlers({db,store:{},barrier:{run:f=>f()},data:'.',applicationJobs:{
  runLeaveRequestSms:binding=>calls.push(binding),
 }});
 assert.equal(find(1000).id,find(59999).id);
 assert.notEqual(find(1000).id,find(60000).id);
 await scheduler.handlers['leave-request-sms']();
 assert.deepEqual(calls,[db]);
});
