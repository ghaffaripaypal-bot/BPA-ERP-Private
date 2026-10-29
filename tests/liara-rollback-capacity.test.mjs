import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {assertMaintenanceQuota,assertRollbackCapacity} from '../scripts/lib/liara-publication-safety.mjs';
import {safePublicationPreflight} from '../scripts/lib/liara-safe-preflight.mjs';

test('candidate plus rollback need two observed deployment slots, never an admission guarantee',()=>{
 const quota=assertMaintenanceQuota({project:{status:'ACTIVE',scale:1},maxDaily:20,releases:[{createdAt:'2026-10-28T10:00:00Z'}],now:new Date('2026-10-29T10:00:00Z')});
 assert.deepEqual(assertRollbackCapacity(quota),{safe:true,used:0,limit:20,available:20,requiredDeployments:2,admissionGuaranteed:false});
 assert.equal(assertRollbackCapacity({safe:true,used:18,limit:20}).available,2);
});

test('one remaining slot halts before dependency preparation or any production transition',async t=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'bpa-two-slot-test-'));t.after(()=>fs.rm(dir,{recursive:true,force:true}));
 const checkpoint=path.join(dir,'halt.json'),before={verified:true,version:'0.22.99',commit:'f80b7bbdf3997203e86560d2405bf290977f5603'};let preparations=0,reads=0;
 await assert.rejects(()=>safePublicationPreflight({checkpoint,inspectHealthy:async()=>{reads++;return before;},checkQuota:async()=>assertRollbackCapacity({safe:true,used:19,limit:20}),prepare:async()=>{preparations++;}}),/ROLLBACK_CAPACITY_UNAVAILABLE: PUBLICATION_HALTED/);
 assert.equal(preparations,0);assert.equal(reads,2);const state=JSON.parse(await fs.readFile(checkpoint,'utf8'));assert.equal(state.previousRetained,true);assert.equal(state.siteInterrupted,false);assert.equal(state.code,'ROLLBACK_CAPACITY_UNAVAILABLE');
});

test('unknown or malformed quota cannot promise rollback capacity',()=>{
 for(const quota of [undefined,{}, {safe:false,used:0,limit:20},{safe:true,used:-1,limit:20},{safe:true,used:1.5,limit:20},{safe:true,used:21,limit:20}])assert.throws(()=>assertRollbackCapacity(quota),/QUOTA_UNKNOWN/);
 for(const used of [19,20])assert.throws(()=>assertRollbackCapacity({safe:true,used,limit:20}),/ROLLBACK_CAPACITY_UNAVAILABLE/);
});
