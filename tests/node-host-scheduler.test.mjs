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
