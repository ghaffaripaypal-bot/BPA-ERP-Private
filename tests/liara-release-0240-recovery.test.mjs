import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
import vm from 'node:vm';
import * as production from '../scripts/lib/liara-release-recovery.mjs';
import {liaraMaintenanceCommand} from '../scripts/lib/liara-maintenance-command.mjs';
const require=createRequire(new URL('../deployment/node-host/package.json',import.meta.url)),Database=require('better-sqlite3');
const hash=v=>createHash('sha256').update(v).digest('hex'),commit='0c17b63f7812275386775fdbe6296cc01063e6a5';
const receiptFile='0.24.0-owner-waived-0c17b63f7812.json',attestationSha='76f5fd1bb0f9a2c72bd35bf80b74bfb154189504adc3b75507676e4d2a237a5c',runtimeTreeSha256='59c9e6260ec0d4859bbc3c2882737e3032a628762d78df5b8567bf1d213ce87e';
const migrations=['0086-bom-revision-locks','0087-cleanroom-vahedi-custody','0088-assembly-opening','0089-component-processing','0090-assembly-flow','0091-production-supply','0092-injection-supply','0093-injection-draft-access','0094-sterile-case-documents','0095-ready-product-packaging','0096-ready-product-bom-products','0097-production-record-modes','0098-optional-production-consumption','0099-full-backup-runs','0100-finance-transaction-cancellations','0101-purchase-shortage-sources','0102-purchase-receipts','0103-qc-informational-processing','0104-bom-display-labels','0105-physical-packaging-stages','0106-purchase-cleanroom-custody','0107-password-policy-rollout','0108-purchase-stage-reminders','0109-session-management','0110-finance-counterparties','0111-bank-reconciliation','0112-purchase-shortage-coverage','0113-handle-box-master','0114-leave-entitlement','0115-manual-attendance','0116-audit-report-keyset','0117-monthly-plan-product'];
const paths=['server.mjs','jobs.mjs','drive-backups.mjs','routes.mjs','application-jobs.mjs','private-config.json','public/index.html','release-migrations.mjs',...migrations.map(id=>'release-migrations/'+id.replaceAll('-','_')+'.sql')];
const waiver={ownerDirectRequest:'bedune backup enteshar ru github o liararo anjam bede',scope:'this-exact-artifact-only',commit,at:'2026-10-31T13:35:25.034Z'};
async function fixture(t){
 const prefix=path.join(os.tmpdir(),'bpa-recovery0240-'),directory=await fs.mkdtemp(prefix),hashes={},file=path.join(directory,'db.sqlite');
 for(const name of paths){const body=name==='private-config.json'?JSON.stringify({version:'0.24.0'}):'synthetic frozen024 '+name;await fs.mkdir(path.dirname(path.join(directory,name)),{recursive:true});await fs.writeFile(path.join(directory,name),body);hashes[name]=hash(body);}
 const receipts=path.join(directory,'data/maintenance/release-receipts');await fs.mkdir(receipts,{recursive:true});
 const receipt={version:'0.24.0',commit,verified:true,backup:null,backupWaiver:waiver,runtimeTreeSha256,runtimeFiles:198,artifactHashes:hashes,migrations};
 const text=JSON.stringify(receipt);await fs.writeFile(path.join(receipts,receiptFile),text);
 // The stale standard receipt must never be treated as the named attestation.
 await fs.writeFile(path.join(receipts,'0.24.0.json'),JSON.stringify({...receipt,commit:'8'.repeat(40),backup:{restored:true},backupWaiver:undefined}));
 const writer=new Database(file);writer.exec('CREATE TABLE host_schema_updates(id TEXT PRIMARY KEY,applied_at TEXT)');for(const id of migrations)writer.prepare('INSERT INTO host_schema_updates VALUES(?,?)').run(id,'old');writer.close();
 const database=new Database(file,{readonly:true,fileMustExist:true});t.after(async()=>{database.close();assert.ok(path.resolve(directory).startsWith(path.resolve(prefix)));await fs.rm(directory,{recursive:true,force:true});});
 const source=await fs.readFile(new URL('../scripts/lib/liara-release-recovery.mjs',import.meta.url),'utf8');
 // Test-only digest substitution permits portable synthetic files. Production
 // has no contract injection API and remains pinned to the actual reviewed SHA.
 assert.ok(source.includes(attestationSha),'production must pin the independently verified attestation');
 const recovery=await import('data:text/javascript,'+encodeURIComponent(source.replaceAll(attestationSha,hash(text))));
 const options={directory,database,environment:{BPA_ENVIRONMENT:'liara-production',BPA_PRODUCTION_ENABLED:'0'},expectedVersion:'0.24.0'};
 return {recovery,options,directory,file,receipt,text,receiptPath:path.join(receipts,receiptFile),digest:hash(text)};
}
test('current recovery baseline is the exact reviewed 0.25.0 owner artifact and unknown versions remain closed',()=>{
 assert.deepEqual(production.reviewedCurrentRecoveryBaseline,{version:'0.25.0',commit:'bf15f5700a2f0141462871583f689098a5edbff2'});
 for(const version of ['0.24.1','0.25.1'])assert.throws(()=>production.recoveryProofScript({expectedVersion:version,enabled:'0'}),/RECOVERY_PROBE_ARGUMENTS/);
});
test('named0240 attestation yields explicit historical-waiver provenance without impersonating the stale receipt',async t=>{
 const f=await fixture(t),proof=await f.recovery.captureRecoveryProof(f.options);
 assert.equal(proof.verified,true);assert.equal(proof.commit,commit);assert.equal(proof.attestationSha256,f.digest);assert.equal(proof.attestationFile,receiptFile);
 assert.equal(proof.baselineBackup,'historically-waived');assert.equal(proof.receiptSha256,undefined);assert.equal(proof.runtimeTreeSha256,runtimeTreeSha256);assert.equal(proof.runtimeFiles,198);assert.equal(Object.keys(proof.artifactHashes).length,40);
 let enabled=0;assert.equal((await f.recovery.recoverOldRuntime({before:proof,readCurrent:()=>f.recovery.captureRecoveryProof(f.options),enable:async()=>enabled++})).recovered,true);assert.equal(enabled,1);
 for(const flags of [{deployDispatched:true},{finalizationStarted:true}])assert.equal((await f.recovery.recoverOldRuntime({before:proof,readCurrent:async()=>proof,enable:async()=>enabled++,...flags})).recovered,false);assert.equal(enabled,1);
});
test('0240 named proof rejects changed bytes, missing attestation, changed runtime and candidate markers without writes',async t=>{
 const f=await fixture(t),before=await fs.readFile(f.file);
 await fs.writeFile(f.receiptPath,f.text+' ');await assert.rejects(f.recovery.captureRecoveryProof(f.options),/RECOVERY_ATTESTATION/);
 await fs.rm(f.receiptPath);await assert.rejects(f.recovery.captureRecoveryProof(f.options),/ENOENT|RECOVERY_ATTESTATION/);
 await fs.writeFile(f.receiptPath,f.text);const server=path.join(f.directory,'server.mjs'),body=await fs.readFile(server);await fs.writeFile(server,'changed');await assert.rejects(f.recovery.captureRecoveryProof(f.options),/RECOVERY_RUNTIME_HASH/);await fs.writeFile(server,body);
 const writer=new Database(f.file);writer.prepare('INSERT INTO host_schema_updates VALUES(?,?)').run('0118-bom-revision-source-columns','new');writer.close();await assert.rejects(f.recovery.captureRecoveryProof(f.options),/RECOVERY_SQL_MIGRATION_UNEXPECTED/);
 const after=await fs.readFile(f.file);assert.ok(!after.equals(before));const snapshot=await fs.readFile(f.file);await assert.rejects(f.recovery.captureRecoveryProof(f.options),/RECOVERY_SQL_MIGRATION_UNEXPECTED/);assert.ok((await fs.readFile(f.file)).equals(snapshot),'probe must stay read-only');
});
test('0240 serialized readonly proof executes named provenance within authenticated7000 budget',async t=>{
 const f=await fixture(t),script=f.recovery.recoveryProofScript({expectedVersion:'0.24.0',enabled:'0'});assert.doesNotThrow(()=>liaraMaintenanceCommand(script));
 const translated=p=>typeof p==='string'&&p.replaceAll('\\','/').startsWith('/app/')?path.join(f.directory,p.slice(5)):p;
 const probeRequire=id=>id==='node:fs/promises'?{...fs,open:(p,...rest)=>fs.open(translated(p),...rest),lstat:(p,...rest)=>fs.lstat(translated(p),...rest),readFile:(p,...rest)=>fs.readFile(translated(p),...rest)}:id==='better-sqlite3'?function(p,opts){assert.equal(opts.readonly,true);return new Database(f.file,opts);}:require(id);
 const logs=[],processProbe={env:f.options.environment,getuid:()=>1000,exitCode:0};await vm.runInNewContext(script,{Buffer,require:probeRequire,process:processProbe,console:{log:v=>logs.push(v)}});
 assert.equal(processProbe.exitCode,0);const proof=JSON.parse(logs[0].slice(19));assert.equal(proof.attestationSha256,f.digest);assert.equal(proof.baselineBackup,'historically-waived');
});
for(const attack of ['none','changed bytes','oversize','symlink','changed inode','growth after open','close failure'])test('0240 root-owned mode600 named receipt is read through a bounded preopened descriptor after privilege drop: '+attack,async t=>{
 const f=await fixture(t);await fs.chmod(f.receiptPath,0o600);if(attack==='changed bytes')await fs.appendFile(f.receiptPath,' ');if(attack==='oversize')await fs.writeFile(f.receiptPath,Buffer.alloc(65537));
 let uid=0,opened=0,closed=0,descriptorReads=0;const phases=[];
 const translated=p=>typeof p==='string'&&p.replaceAll('\\','/').startsWith('/app/')?path.join(f.directory,p.slice(5)):p;
 const accessError=()=>Object.assign(Error('permission denied'),{code:'EACCES'});
 const probeFs={...fs,lstat:async(p,...rest)=>{phases.push(['lstat',uid,path.basename(p)]);if(attack==='symlink'&&uid===0)return {isFile:()=>false,isSymbolicLink:()=>true,size:5996};return fs.lstat(translated(p),...rest);},readFile:async(p,...rest)=>{if(uid===0)throw Error('privileged content read');if(path.basename(p)===receiptFile)throw accessError();return fs.readFile(translated(p),...rest);},open:async(p,flags)=>{
  assert.equal(uid,0,'only the root-only descriptor open precedes drop');assert.equal(path.basename(p),receiptFile);assert.equal(flags&3,fs.constants.O_RDONLY);opened++;
  const handle=await fs.open(translated(p),flags);return {stat:async(...rest)=>{const stat=await handle.stat(...rest);return attack==='changed inode'&&uid===0?{...stat,ino:stat.ino===0n?1n:0n,isFile:()=>true}:stat;},read:async(...args)=>{assert.equal(uid,1000,'all receipt contents must be read after drop');assert.ok(args[0].length<=65537,'bounded read allocation');if(attack==='growth after open'&&!descriptorReads)await fs.writeFile(f.receiptPath,Buffer.alloc(65537));descriptorReads++;return handle.read(...args);},close:async()=>{closed++;await handle.close();if(attack==='close failure')throw Error('close failed');}};
 }};
 const probeRequire=id=>id==='node:fs/promises'?probeFs:id==='better-sqlite3'?function(p,opts){assert.equal(uid,1000);assert.equal(opts.readonly,true);return new Database(f.file,opts);}:require(id);
 const logs=[],processProbe={env:f.options.environment,getuid:()=>uid,setgroups:groups=>assert.deepEqual(Array.from(groups),[]),setgid:gid=>assert.equal(gid,1000),setuid:value=>{uid=value;},exitCode:0};
 const script=f.recovery.recoveryProofScript({expectedVersion:'0.24.0',enabled:'0'});assert.doesNotThrow(()=>liaraMaintenanceCommand(script));
 await vm.runInNewContext(script,{Buffer,require:probeRequire,process:processProbe,console:{log:v=>logs.push(v)}});assert.equal(uid,1000);assert.equal(logs.length,1,'cleanup failure must not publish a successful proof first');const proof=JSON.parse(logs[0].slice(19));
 if(attack==='none'){assert.equal(processProbe.exitCode,0);assert.equal(proof.verified,true);assert.equal(proof.attestationSha256,f.digest);assert.equal(opened,1);assert.ok(descriptorReads>0);}
 else{assert.equal(processProbe.exitCode,1);assert.deepEqual(proof,{verified:false,reason:'old-runtime-unproven'});if(['oversize','symlink'].includes(attack))assert.equal(opened,0);}
 assert.equal(closed,opened,'all preopened descriptors close on success or failure');assert.equal(phases.filter(([op,who,name])=>op==='lstat'&&who===0&&name!==receiptFile).length,0,'no unrelated privileged path metadata');
});
