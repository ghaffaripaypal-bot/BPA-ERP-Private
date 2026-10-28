import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
import {releasePaths} from '../scripts/lib/liara-release-intent.mjs';
import {liaraMaintenanceCommand} from '../scripts/lib/liara-maintenance-command.mjs';
const recovery=await import('../scripts/lib/liara-release-recovery.mjs').catch(()=>({}));
const hash=value=>createHash('sha256').update(value).digest('hex');
const require=createRequire(new URL('../deployment/node-host/package.json',import.meta.url));
const Database=require('better-sqlite3');
const oldPaths=releasePaths.filter(name=>!/^release-migrations\/010[345]_/.test(name));
const oldMigrations=['0086-bom-revision-locks','0087-cleanroom-vahedi-custody','0088-assembly-opening','0089-component-processing','0090-assembly-flow','0091-production-supply','0092-injection-supply','0093-injection-draft-access','0094-sterile-case-documents','0095-ready-product-packaging','0096-ready-product-bom-products','0097-production-record-modes','0098-optional-production-consumption','0099-full-backup-runs','0100-finance-transaction-cancellations','0101-purchase-shortage-sources','0102-purchase-receipts'];

async function fixture(t){
 const directory=await fs.mkdtemp(path.join(os.tmpdir(),'bpa-old-runtime-'));
 let database;t.after(async()=>{database?.close();await fs.rm(directory,{recursive:true,force:true});});
 const hashes={};
 for(const name of oldPaths){
  const file=path.join(directory,name);await fs.mkdir(path.dirname(file),{recursive:true});
  const body=name==='private-config.json'?JSON.stringify({version:'0.22.95',origin:'https://erp.evotecmed.com'}):'reviewed old runtime '+name;
  await fs.writeFile(file,body);hashes[name]=hash(body);
 }
 const receipts=path.join(directory,'data/maintenance/release-receipts');await fs.mkdir(receipts,{recursive:true});
 await fs.writeFile(path.join(receipts,'0.22.95.json'),JSON.stringify({version:'0.22.95',commit:'a'.repeat(40),verified:true,backup:{restored:true},artifactHashes:hashes,migrations:oldMigrations}));
 const file=path.join(directory,'test.sqlite'),writer=new Database(file);
 writer.exec("CREATE TABLE host_schema_updates(id TEXT PRIMARY KEY,applied_at TEXT); INSERT INTO host_schema_updates VALUES('old-schema','2026-10-27'); CREATE TABLE factory_records(id INTEGER PRIMARY KEY)");
 for(const id of oldMigrations)writer.prepare('INSERT INTO host_schema_updates VALUES(?,?)').run(id,'2026-10-27');writer.close();
 database=new Database(file,{readonly:true,fileMustExist:true});
 return {directory,database,environment:{BPA_ENVIRONMENT:'liara-production',BPA_PRODUCTION_ENABLED:'0'},expectedVersion:'0.22.95',file};
}

test('recovery proof independently verifies old receipt, every running hash and read-only schema integrity',async t=>{
 assert.equal(typeof recovery.captureRecoveryProof,'function','recovery proof must exist');
 const options=await fixture(t),before=await recovery.captureRecoveryProof(options);
 assert.equal(before.version,'0.22.95');assert.equal(before.commit,'a'.repeat(40));assert.equal(before.integrity,'ok');assert.equal(before.foreignKeyViolations,0);
 assert.equal(before.verified,true);assert.match(before.schemaSha256,/^[a-f0-9]{64}$/);
 await fs.writeFile(path.join(options.directory,'server.mjs'),'candidate runtime');
 await assert.rejects(()=>recovery.captureRecoveryProof(options),/RECOVERY_RUNTIME_HASH/);
});

test('pre-code rejection enables only the independently proven unchanged old runtime',async t=>{
 assert.equal(typeof recovery.recoverOldRuntime,'function','bounded recovery must exist');
 const options=await fixture(t),before=await recovery.captureRecoveryProof(options);let enabled=0;
 const result=await recovery.recoverOldRuntime({before,readCurrent:()=>recovery.captureRecoveryProof(options),enable:async()=>{enabled++;}});
 assert.equal(result.recovered,true);assert.equal(enabled,1);
});

test('schema mismatch, unknown current runtime and post-code failure never enable production',async t=>{
 assert.equal(typeof recovery.recoverOldRuntime,'function','bounded recovery must exist');
 const options=await fixture(t),before=await recovery.captureRecoveryProof(options),writer=new Database(options.file);writer.exec('CREATE TABLE candidate_schema(id TEXT)');writer.close();
 let enabled=0;const enable=async()=>{enabled++;};
 const changed=await recovery.recoverOldRuntime({before,readCurrent:()=>recovery.captureRecoveryProof(options),enable});assert.equal(changed.recovered,false);assert.equal(changed.reason,'old-runtime-changed');
 const unknown=await recovery.recoverOldRuntime({before,readCurrent:async()=>{throw Error('unknown');},enable});assert.equal(unknown.recovered,false);
 const post=await recovery.recoverOldRuntime({before,readCurrent:async()=>before,enable,finalizationStarted:true});assert.equal(post.recovered,false);assert.equal(post.reason,'finalization-started');assert.equal(enabled,0);
});

test('recovery rejects incomplete proof and generated read-only probe fits transport budget',async()=>{
 assert.equal(typeof recovery.recoverOldRuntime,'function','bounded recovery must exist');let enabled=0;
 const result=await recovery.recoverOldRuntime({before:{verified:true},readCurrent:async()=>({verified:true}),enable:async()=>{enabled++;}});assert.equal(result.recovered,false);assert.equal(enabled,0);
 assert.doesNotThrow(()=>liaraMaintenanceCommand(recovery.recoveryProofScript({expectedVersion:'0.22.95',enabled:'0'})));
});

test('a dispatched rollout with delayed provider outcome never enables identical old runtime',async t=>{
 const options=await fixture(t),before=await recovery.captureRecoveryProof(options);let enabled=0,probes=0;
 const result=await recovery.recoverOldRuntime({before,deployDispatched:true,readCurrent:async()=>{probes++;return before;},enable:async()=>{enabled++;}});
 assert.equal(result.recovered,false);assert.equal(result.reason,'rollout-outcome-unconfirmed');
 assert.equal(enabled,0);assert.equal(probes,0);
});
