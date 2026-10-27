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
