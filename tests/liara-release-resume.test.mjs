import test from 'node:test';
import assert from 'node:assert/strict';
const load=()=>import('../scripts/lib/liara-release-resume.mjs');
test('resume flow has a shared testable implementation',async()=>{const fs=await import('node:fs/promises');assert.equal(await fs.access(new URL('../scripts/lib/liara-release-resume.mjs',import.meta.url)).then(()=>true,()=>false),true);});
test('resume refuses to migrate or enable when fresh encrypted backup verification fails',async()=>{
 const {resumePreparedRelease}=await load(),events=[];
 await assert.rejects(resumePreparedRelease({intent:'a'.repeat(64),remote:async script=>{events.push('remote');return script.includes('full.bpaenc')?{restored:false}:{matched:true,reason:'matched'};},assertMaintenance:async()=>events.push('guard'),pause:async()=>{},enable:async()=>events.push('enable')}),/Fresh verified resume backup required/);
 assert.equal(events.filter(e=>e==='remote').length,2);assert.ok(!events.includes('enable'));
});
test('resume matches independent intent then fresh backup, receipt and final maintenance guard before enable',async()=>{
 const {resumePreparedRelease}=await load(),events=[],intent='a'.repeat(64),backup={restored:true,key:'full/production/predeploy-new.bpaenc',sha256:'b'.repeat(64)};
 const result=await resumePreparedRelease({intent,remote:async script=>{
  if(script.includes('full.bpaenc')){events.push('backup');return backup;}
  if(script.includes('const result=await finalizeRelease')){events.push('migrate');assert.ok(script.includes(backup.key));return {verified:true,intent,version:'0.22.89',commit:'c'.repeat(40),backup:backup.key};}
  events.push('verify');return {matched:true,reason:'matched'};
 },assertMaintenance:async()=>events.push('guard'),pause:async()=>{},enable:async()=>events.push('enable'),saveProof:async()=>events.push('proof')});
 assert.equal(result.backup,backup.key);assert.deepEqual(events,['guard','verify','guard','backup','proof','guard','migrate','guard','enable']);
});
test('wrong intent, failed receipt or enable failure cannot produce a successful resume',async()=>{
 const {resumePreparedRelease}=await load(),intent='a'.repeat(64),backup={restored:true,key:'full/production/predeploy-new.bpaenc',sha256:'b'.repeat(64)};
 for(const failure of ['hash','receipt','enable']){
  let enabled=false;
  await assert.rejects(resumePreparedRelease({intent,remote:async script=>script.includes('full.bpaenc')?backup:script.includes('const result=await finalizeRelease')?{verified:failure==='enable',intent,backup:backup.key}:{matched:failure!=='hash',reason:failure==='hash'?'hash-mismatch':'matched'},assertMaintenance:async()=>{},pause:async()=>{},enable:async()=>{enabled=true;throw Error('enable failed');}}));
  assert.equal(enabled,failure==='enable');
 }
});
test('resume rejects malformed intent arguments before connected operations',async()=>{
 const {resumePreparedRelease}=await load();let operations=0;
 for(const intent of ['../latest','a'.repeat(63),'A'.repeat(64),'a'.repeat(64)+'.json'])await assert.rejects(resumePreparedRelease({intent,remote:async()=>operations++,assertMaintenance:async()=>operations++,enable:async()=>operations++}),/INTENT_DIGEST/);
 assert.equal(operations,0);
});
test('production maintenance guard failure prevents all private operations',async()=>{
 const {resumePreparedRelease}=await load();let operations=0;
 await assert.rejects(resumePreparedRelease({intent:'a'.repeat(64),remote:async()=>operations++,assertMaintenance:async()=>{throw Error('scale/environment/public503 gate');},enable:async()=>operations++}),/gate/);assert.equal(operations,0);
});

test('explicit unknown resume version stops before private operations',async()=>{const{resumePreparedRelease}=await load();let calls=0;await assert.rejects(resumePreparedRelease({intent:'a'.repeat(64),version:'0.99.0',remote:async()=>{calls++;return{matched:true,reason:'matched'}},assertMaintenance:async()=>{calls++},enable:async()=>{calls++}}),/FINALIZER_VERSION/);assert.equal(calls,0)});

test('025 resume requires independent local verification before connected operations',async()=>{const{resumePreparedRelease}=await load();let calls=0;await assert.rejects(resumePreparedRelease({intent:'a'.repeat(64),version:'0.25.0',remote:async()=>{calls++},assertMaintenance:async()=>{calls++},enable:async()=>{calls++}}),/Independent.*required/);assert.equal(calls,0)});
test('025 resume never migrates or enables before a matching independent restored backup',async()=>{const{resumePreparedRelease}=await load(),intent='a'.repeat(64),backup={restored:true,key:'full/production/predeploy-new.bpaenc',sha256:'b'.repeat(64),tables:2,rows:3,objects:1};for(const mode of ['throw','wrong','valid']){const events=[];let saved;const call=()=>resumePreparedRelease({intent,version:'0.25.0',remote:async script=>{if(script.includes('full.bpaenc')){events.push('backup');return backup;}if(script.includes('const result=await finalizeRelease')){events.push('migrate');return{verified:true,intent,version:'0.25.0',backup:backup.key};}events.push('verify');return{matched:true,reason:'matched'};},verifyIndependentBackup:async b=>{events.push('independent');assert.equal(b,backup);if(mode==='throw')throw Error('LOCAL_RESTORE');return{proof:{independent:true,restored:true,backupKey:backup.key,sha256:mode==='wrong'?'c'.repeat(64):backup.sha256,tables:2,rows:3,objects:1}};},assertMaintenance:async()=>events.push('guard'),pause:async()=>{},saveProof:async p=>{saved=p},enable:async()=>events.push('enable')});if(mode==='valid'){await call();assert.ok(saved.independent.proof.restored);assert.ok(events.indexOf('independent')<events.indexOf('migrate'));assert.equal(events.at(-1),'enable');}else{await assert.rejects(call(),/LOCAL_RESTORE|Independent/);assert.ok(!events.includes('migrate'));assert.ok(!events.includes('enable'));}}});
