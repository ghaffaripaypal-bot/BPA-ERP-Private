// Read-only completion after an observed rollback activation. Never enables or deploys.
import fs from 'node:fs/promises';
import {execFileSync}from'node:child_process';
import{assertRollbackCompletionCheckpoint,assertObservedRollbackRecord,COMPLETION_HEAD}from'./rollback-completion-policy.mjs';
import assert from 'node:assert/strict';
import {read,here,root,sha,treeHashes,probeScript} from './ops-common.mjs';
import {assertPreserved} from './preservation.mjs';
import {providerTerminalBeforeMaintenance} from './provider-binding.mjs';
if(process.argv.length!==3||process.argv[2]!=='--verify'){throw Error('Explicit --verify required');}
const currentHead=execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8',windowsHide:true}).trim();assert.equal(currentHead,COMPLETION_HEAD);
const lock=await fs.open(here+'/release-operation.lock','wx',0o600);
try{
 await lock.writeFile(JSON.stringify({pid:process.pid,phase:'readonly-rollback-completion',at:new Date().toISOString()}));
 const [old,before,pre,attempt,journal,terminal,expected,candidate]=await Promise.all(['rollback-frozen.json','rollback-drained-baseline.json','rollback-independent-pre-enable.json','rollback-enable-attempt.json','rollback-dispatch.json','rollback-dispatch-terminal.json','expected-preservation.json','candidate-pinned.json'].map(read));
 const binding=assertRollbackCompletionCheckpoint({old,before,pre,attempt,journal,terminal,expected,candidate,currentHead});
 const files=await treeHashes(old.target);assert.deepEqual(files,old.files);assert.equal(sha(JSON.stringify(files)),old.contextSha256);
 const {remote}=await import('./remote.mjs'),{liaraApi,liaraToken,liaraApp}=await import('../../scripts/lib/liara-api.mjs');const api=liaraApi(await liaraToken());
 async function observe(){const [{project:p},h]=await Promise.all([api('/v1/projects/'+liaraApp),api('/v1/projects/'+liaraApp+'/releases')]);assert.equal(p.scale,1);assert.equal(p.envs.find(e=>e.key==='BPA_ENVIRONMENT')?.value,'liara-production');assert.equal(p.envs.find(e=>e.key==='BPA_PRODUCTION_ENABLED')?.value,'1');const observed=providerTerminalBeforeMaintenance({...journal,releases:h.releases},terminal.record._id);assertObservedRollbackRecord(observed,terminal.record);const r=await fetch('https://erp.evotecmed.com/api/auth/me',{signal:AbortSignal.timeout(10000)});assert.equal(r.status,401);}
 await observe();
 const final=await remote(probeScript({version:old.version,enabled:'1',receiptSha256:old.receiptSha256}));assert.equal(final.verified,true);assert.equal(final.version,old.version);assert.equal(final.enabled,'1');assert.equal(final.full.schemaSha256,before.full.schemaSha256);assert.equal(final.full.integrity,'ok');assert.equal(final.full.foreignKeys,0);
 const runtime=Object.fromEntries(Object.entries(old.files).filter(([n])=>n.startsWith('app-code/')).map(([n,h])=>[n.slice(9),h]));const entries=Object.entries(runtime);assert.equal(entries.length,96);
 for(let i=0;i<entries.length;i+=12){const hashes=Object.fromEntries(entries.slice(i,i+12));const r=await remote(`(async()=>{const fs=require('node:fs/promises'),{createHash}=require('node:crypto'),expected=${JSON.stringify(hashes)};for(const[n,h]of Object.entries(expected)){if(n.startsWith('/')||n.split('/').includes('..')||createHash('sha256').update(await fs.readFile('/app/'+n)).digest('hex')!==h)throw Error('RUNTIME_HASH');}console.log('BPA_RELEASE_RESULT '+JSON.stringify({verified:true,count:Object.keys(expected).length}));})()`);assert.equal(r.verified,true);assert.equal(r.count,Object.keys(hashes).length);}
 await observe();assert.deepEqual(await treeHashes(old.target),old.files);
 const proof={binding,at:new Date().toISOString(),verified:true,version:old.version,dataPreservedBeforeEnable:true,databaseRestore:false,readOnlyCompletionAfterTransport:true,terminalReleaseId:terminal.record._id,runtimeFiles:entries.length,actual:pre.actual,postEnableReadOnly:final};
 await fs.writeFile(here+'/rollback-verified.json',JSON.stringify(proof,null,2),{flag:'wx',mode:0o600});console.log(JSON.stringify({rollbackVerified:true,version:old.version,databaseRestore:false,dataPreservedBeforeEnable:true,runtimeFiles:entries.length,integrity:final.full.integrity,foreignKeys:final.full.foreignKeys,at:proof.at}));
}finally{await lock.close();await fs.unlink(here+'/release-operation.lock');}
