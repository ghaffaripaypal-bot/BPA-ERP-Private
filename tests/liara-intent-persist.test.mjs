import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import vm from 'node:vm';
import * as crypto from 'node:crypto';
import {createIntent,releasePaths} from '../scripts/lib/liara-release-intent.mjs';
const load=()=>import('../scripts/lib/liara-release-exec.mjs');
const fixture=(version='0.22.89')=>createIntent({version,commit:'c'.repeat(40),hashes:Object.fromEntries(releasePaths.map(n=>[n,'a'.repeat(64)])),backup:{restored:true,key:'full/production/predeploy-fixture.bpaenc',sha256:'b'.repeat(64)}});
test('publisher logs independent intent identity before the actual remote persistence boundary',async()=>{
 const source=await fs.readFile(new URL('../scripts/publish-liara-release.mjs',import.meta.url),'utf8'),start=source.indexOf('const prepared=createIntent('),end=source.indexOf('const run=',start),boundary=source.slice(start,end),events=[],prepared=fixture();
 const {persistPreparedIntent}=await load();
 const context={createIntent:()=>prepared,persistIntent:async()=>events.push('local'),path,output:'synthetic',artifact:{version:prepared.intent.version,commit:prepared.intent.commit},snapshot:{hashes:prepared.intent.artifactHashes},backup:prepared.intent.backup,log:value=>events.push(value.preparedIntent?'intent-log':'attempt-log'),persistIntentScript:()=>'',persistPreparedIntent,remote:async()=>{events.push('remote');return {persisted:true,id:prepared.id};}};
 await vm.runInNewContext('(async()=>{'+boundary+'})()',context);
 assert.ok(events.indexOf('intent-log')>=0&&events.indexOf('intent-log')<events.indexOf('remote'),JSON.stringify(events));
});
test('persistence-only retry recovers explicitly transient first failure',async()=>{
 const {persistPreparedIntent}=await load();assert.equal(typeof persistPreparedIntent,'function');
 for(const reason of ['transport','timeout','missing-result']){
  const prepared=fixture(),logs=[],scripts=[];let calls=0;
  const result=await persistPreparedIntent({prepared,remote:async script=>{scripts.push(script);if(++calls===1)throw Object.assign(Error('SECRET URL'),{reason});return {persisted:true,id:prepared.id};},log:v=>logs.push(v),pause:async()=>{}});
  assert.equal(result.id,prepared.id);assert.equal(calls,2);assert.equal(new Set(scripts).size,1);for(const name of ['validateBackup','validateIntent','persistIntent'])assert.ok(scripts[0].includes(name+':'),'wire retains public '+name+' export');assert.doesNotMatch(scripts[0],/full\.bpaenc|applyPublisherReleaseMigrations/);assert.equal(logs[0].reason,reason);assert.ok(!JSON.stringify(logs).includes('SECRET'));
 }
});
test('persist-executed but response lost safely replays the same immutable identity',async()=>{
 const {persistPreparedIntent}=await load(),prepared=fixture('0.25.0'),directory=await fs.mkdtemp(path.join(os.tmpdir(),'bpa-persist-replay-')),scripts=[];let calls=0;
 try{
  const prefix='/app/data/maintenance/prepared-releases',redirect=n=>typeof n==='string'&&n.replaceAll('\\','/').startsWith(prefix)?path.join(directory,n.replaceAll('\\','/').slice(prefix.length).replace(/^\//,'')):n;
  const fakeFs=new Proxy(fs,{get:(target,key)=>typeof target[key]==='function'?((...args)=>target[key](redirect(args[0]),...args.slice(1))):target[key]});
  const result=await persistPreparedIntent({prepared,remote:async script=>{scripts.push(script);const outputs=[],processProbe={env:{BPA_ENVIRONMENT:'liara-production',BPA_PRODUCTION_ENABLED:'0'},getuid:()=>1000,exitCode:0};await vm.runInNewContext(script,{Buffer,require:name=>({'node:fs/promises':fakeFs,'node:path':path,'node:crypto':crypto}[name]),process:processProbe,console:{log:v=>outputs.push(v)}});assert.equal(processProbe.exitCode,0);const result=JSON.parse(outputs.pop().slice(19));if(++calls===1)throw Object.assign(Error('response cut'),{reason:'missing-result'});return result;},pause:async()=>{}});
  assert.equal(calls,2);assert.equal(new Set(scripts).size,1);assert.equal(result.id,prepared.id);assert.deepEqual(await fs.readdir(directory),[prepared.id+'.json']);assert.equal(await fs.readFile(path.join(directory,prepared.id+'.json'),'utf8'),prepared.text);
 }finally{await fs.rm(directory,{recursive:true,force:true});}
});
test('persistent transient failure is bounded and keeps sanitized attempt evidence',async()=>{
 const {persistPreparedIntent}=await load(),logs=[];let calls=0,pauses=0;
 await assert.rejects(persistPreparedIntent({prepared:fixture(),remote:async()=>{calls++;throw Object.assign(Error('SECRET'),{reason:'transport'});},log:v=>logs.push(v),pause:async()=>{pauses++;}}),/maintenance retained/);
 assert.equal(calls,3);assert.equal(pauses,2);assert.equal(logs.length,3);assert.deepEqual(logs.map(v=>v.attempt),[1,2,3]);assert.ok(logs.every(v=>v.reason==='transport'));assert.ok(!JSON.stringify(logs).includes('SECRET'));
});
test('semantic failures, unknown errors and wrong persistence identity fail immediately',async()=>{
 const {persistPreparedIntent}=await load(),prepared=fixture();
 for(const outcome of [{persisted:false,reason:'maintenance-environment'},{persisted:false,reason:'intent-or-operation-failed'},{persisted:true,id:'d'.repeat(64)},{persisted:false,reason:'transport'},Object.assign(Error('SECRET'),{reason:'invalid-result'}),Object.assign(Error('SECRET'),{reason:'output-limit'}),Error('SECRET')]){
  let calls=0,pauses=0;
  await assert.rejects(persistPreparedIntent({prepared,remote:async()=>{calls++;if(outcome instanceof Error)throw outcome;return outcome;},pause:async()=>{pauses++;}}),/maintenance retained/);
  assert.equal(calls,1);assert.equal(pauses,0);
 }
});
