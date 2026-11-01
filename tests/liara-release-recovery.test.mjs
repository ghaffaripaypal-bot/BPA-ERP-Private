import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
import vm from 'node:vm';
import {liaraMaintenanceCommand} from '../scripts/lib/liara-maintenance-command.mjs';
const recovery=await import('../scripts/lib/liara-release-recovery.mjs').catch(()=>({}));
const hash=value=>createHash('sha256').update(value).digest('hex');
const require=createRequire(new URL('../deployment/node-host/package.json',import.meta.url));
const Database=require('better-sqlite3');
const oldMigrations=['0086-bom-revision-locks','0087-cleanroom-vahedi-custody','0088-assembly-opening','0089-component-processing','0090-assembly-flow','0091-production-supply','0092-injection-supply','0093-injection-draft-access','0094-sterile-case-documents','0095-ready-product-packaging','0096-ready-product-bom-products','0097-production-record-modes','0098-optional-production-consumption','0099-full-backup-runs','0100-finance-transaction-cancellations','0101-purchase-shortage-sources','0102-purchase-receipts'];
// This is the historical95 fixture, independent of the candidate's later migrations.
const oldPaths=Object.freeze(['server.mjs','jobs.mjs','drive-backups.mjs','routes.mjs','application-jobs.mjs','private-config.json','public/index.html','release-migrations.mjs',...oldMigrations.map(id=>'release-migrations/'+id.replaceAll('-','_')+'.sql')]);

const reviewed98Commit='4b8469ff0787886a89d6ef1eb74f8b44768b67c5';
const reviewed100Commit='aba98e0677972db60bec7f5180c4c814bfd2d97e';
const reviewed0231Commit='ac0569505b15bcde87ffca0a610cbb5a8c0681c2';
const reviewed99Commit='f80b7bbdf3997203e86560d2405bf290977f5603';
const reviewed97Commit='d277f8b13c5621b373d5524b263261b28d8a5513';
const old97Migrations=Object.freeze([...oldMigrations,'0103-qc-informational-processing','0104-bom-display-labels','0105-physical-packaging-stages']);
const old97Paths=Object.freeze([...oldPaths,'release-migrations/0103_qc_informational_processing.sql','release-migrations/0104_bom_display_labels.sql','release-migrations/0105_physical_packaging_stages.sql']);

const new98Migrations=Object.freeze([...old97Migrations,'0106-purchase-cleanroom-custody','0107-password-policy-rollout','0108-purchase-stage-reminders','0109-session-management','0110-finance-counterparties','0111-bank-reconciliation','0112-purchase-shortage-coverage']);
const new98Paths=Object.freeze([...old97Paths,...new98Migrations.slice(old97Migrations.length).map(x=>'release-migrations/'+x.replaceAll('-','_')+'.sql')]);
const old99Migrations=Object.freeze([...new98Migrations,'0113-handle-box-master']);
const old99Paths=Object.freeze([...new98Paths,'release-migrations/0113_handle_box_master.sql']);
// Literal accepted 0.23.1 additions, never read from the candidate manifest.
const old0231Migrations=Object.freeze([...old99Migrations,'0114-leave-entitlement','0115-manual-attendance']);
const old0231Paths=Object.freeze([...old99Paths,'release-migrations/0114_leave_entitlement.sql','release-migrations/0115_manual_attendance.sql']);
async function fixture(t,{version='0.22.95'}={}){
 const is100=version==='0.22.100';
 const is0231=version==='0.23.1';
 const migrations=is0231?old0231Migrations:(is100||version==='0.22.99')?old99Migrations:version==='0.22.98'?new98Migrations:version==='0.22.97'?old97Migrations:oldMigrations,paths=is0231?old0231Paths:(is100||version==='0.22.99')?old99Paths:version==='0.22.98'?new98Paths:version==='0.22.97'?old97Paths:oldPaths,commit=is0231?reviewed0231Commit:is100?reviewed100Commit:version==='0.22.99'?reviewed99Commit:version==='0.22.98'?reviewed98Commit:version==='0.22.97'?reviewed97Commit:'a'.repeat(40);
 const directory=await fs.mkdtemp(path.join(os.tmpdir(),'bpa-old-runtime-'));
 let database;t.after(async()=>{database?.close();await fs.rm(directory,{recursive:true,force:true});});
 const hashes={};
 for(const name of paths){
  const file=path.join(directory,name);await fs.mkdir(path.dirname(file),{recursive:true});
  const body=name==='private-config.json'?JSON.stringify({version,origin:'https://erp.evotecmed.com'}):'reviewed old runtime '+name;
  await fs.writeFile(file,body);hashes[name]=hash(body);
 }
 const receipts=path.join(directory,'data/maintenance/release-receipts');await fs.mkdir(receipts,{recursive:true});
 await fs.writeFile(path.join(receipts,version+'.json'),JSON.stringify({version,commit,verified:true,backup:{restored:true},artifactHashes:hashes,migrations}));
 const file=path.join(directory,'test.sqlite'),writer=new Database(file);
 writer.exec("CREATE TABLE host_schema_updates(id TEXT PRIMARY KEY,applied_at TEXT); INSERT INTO host_schema_updates VALUES('old-schema','2026-10-27'); CREATE TABLE factory_records(id INTEGER PRIMARY KEY)");
 for(const id of migrations)writer.prepare('INSERT INTO host_schema_updates VALUES(?,?)').run(id,'2026-10-27');writer.close();
 database=new Database(file,{readonly:true,fileMustExist:true});
 return {directory,database,environment:{BPA_ENVIRONMENT:'liara-production',BPA_PRODUCTION_ENABLED:'0'},expectedVersion:version,file,receiptFile:path.join(receipts,version+'.json')};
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

test('reviewed97 uses its independently frozen28-path contract and accepted commit without candidate manifests',async t=>{
 assert.deepEqual(recovery.reviewedCurrentRecoveryBaseline,{version:'0.24.0',commit:'0c17b63f7812275386775fdbe6296cc01063e6a5'});
 const options=await fixture(t,{version:'0.22.97'}),before=await recovery.captureRecoveryProof(options);assert.equal(before.version,'0.22.97');assert.equal(before.commit,reviewed97Commit);assert.equal(Object.keys(before.artifactHashes).length,28);assert.deepEqual(Object.keys(before.artifactHashes).sort(),old97Paths.slice().sort());let enabled=0;const result=await recovery.recoverOldRuntime({before,readCurrent:()=>recovery.captureRecoveryProof(options),enable:async()=>{enabled++;}});assert.equal(result.recovered,true);assert.equal(enabled,1);assert.equal(options.database.readonly,true);
 await fs.writeFile(path.join(options.directory,'release-migrations/0105_physical_packaging_stages.sql'),'unreviewed candidate');await assert.rejects(()=>recovery.captureRecoveryProof(options),/RECOVERY_RUNTIME_HASH/);
});

test('reviewed97 rejects missing105, candidate106-112 receipt artifacts/migrations, wrong commit and arbitrary versions',async t=>{
 const options=await fixture(t,{version:'0.22.97'}),original=JSON.parse(await fs.readFile(options.receiptFile,'utf8'));
 const candidates=[['0106-purchase-cleanroom-custody','0106_purchase_cleanroom_custody.sql'],['0107-password-policy-rollout','0107_password_policy_rollout.sql'],['0108-purchase-stage-reminders','0108_purchase_stage_reminders.sql'],['0109-session-management','0109_session_management.sql'],['0110-finance-counterparties','0110_finance_counterparties.sql'],['0111-bank-reconciliation','0111_bank_reconciliation.sql'],['0112-purchase-shortage-coverage','0112_purchase_shortage_coverage.sql']];
 for(const [id,file]of candidates){const withPath=structuredClone(original);withPath.artifactHashes['release-migrations/'+file]=hash(file);await fs.writeFile(options.receiptFile,JSON.stringify(withPath));await assert.rejects(()=>recovery.captureRecoveryProof(options),/RECOVERY_RECEIPT_PATHS/);const withMigration=structuredClone(original);withMigration.migrations.push(id);await fs.writeFile(options.receiptFile,JSON.stringify(withMigration));await assert.rejects(()=>recovery.captureRecoveryProof(options),/RECOVERY_RECEIPT_MIGRATIONS/);}
 for(const change of [r=>delete r.artifactHashes['release-migrations/0105_physical_packaging_stages.sql'],r=>r.migrations.pop(),r=>r.commit='a'.repeat(40),r=>r.version='0.22.98']){const r=structuredClone(original);change(r);await fs.writeFile(options.receiptFile,JSON.stringify(r));await assert.rejects(()=>recovery.captureRecoveryProof(options),/RECOVERY_RECEIPT/);}
 await fs.writeFile(options.receiptFile,JSON.stringify(original));for(const version of ['0.22.96','0.22.101','0.24.1']){await assert.rejects(()=>recovery.captureRecoveryProof({...options,expectedVersion:version}),/RECOVERY_VERSION/);assert.throws(()=>recovery.recoveryProofScript({expectedVersion:version,enabled:'0'}),/RECOVERY_PROBE_ARGUMENTS/);}
});

test('reviewed97 requires105 database markers and rejects candidate migration markers before offering an old-runtime proof',async t=>{
 const options=await fixture(t,{version:'0.22.97'}),writer=new Database(options.file);try{
 writer.prepare('DELETE FROM host_schema_updates WHERE id=?').run('0105-physical-packaging-stages');await assert.rejects(()=>recovery.captureRecoveryProof(options),/RECOVERY_SQL_MIGRATION_MISSING/);writer.prepare('INSERT INTO host_schema_updates VALUES(?,?)').run('0105-physical-packaging-stages','2026-10-28');
 for(const id of ['0106-purchase-cleanroom-custody','0107-password-policy-rollout','0108-purchase-stage-reminders','0109-session-management','0110-finance-counterparties','0111-bank-reconciliation','0112-purchase-shortage-coverage']){writer.prepare('INSERT INTO host_schema_updates VALUES(?,?)').run(id,'2026-10-28');await assert.rejects(()=>recovery.captureRecoveryProof(options),/RECOVERY_SQL_MIGRATION_UNEXPECTED/);writer.prepare('DELETE FROM host_schema_updates WHERE id=?').run(id);}assert.equal((await recovery.captureRecoveryProof(options)).verified,true);}finally{writer.close();}
});

test('reviewed97 cannot recover after dispatch/finalization, changed schema or a different claimed runtime',async t=>{
 const options=await fixture(t,{version:'0.22.97'}),before=await recovery.captureRecoveryProof(options);let enabled=0,probes=0;const readCurrent=async()=>{probes++;return recovery.captureRecoveryProof(options);},enable=async()=>{enabled++;};
 for(const flags of [{deployDispatched:true},{finalizationStarted:true}])assert.equal((await recovery.recoverOldRuntime({before,readCurrent,enable,...flags})).recovered,false);assert.equal(probes,0);
 const arbitrary={...before,version:'0.22.98'};assert.equal((await recovery.recoverOldRuntime({before:arbitrary,readCurrent,enable})).reason,'old-proof-invalid');assert.equal(probes,0);
 const writer=new Database(options.file);writer.exec('CREATE TABLE candidate_schema(id TEXT)');writer.close();assert.equal((await recovery.recoverOldRuntime({before,readCurrent,enable})).reason,'old-runtime-changed');assert.equal(enabled,0);
});

test('serialized reviewed97 read-only proof executes the same frozen contract and fits unchanged transport budget',async t=>{
 const options=await fixture(t,{version:'0.22.97'}),script=recovery.recoveryProofScript({expectedVersion:'0.22.97',enabled:'0'});assert.doesNotThrow(()=>liaraMaintenanceCommand(script));const logs=[];
 const translated=file=>{const normalized=typeof file==='string'?file.replaceAll('\\','/'):file;return typeof normalized==='string'&&normalized.startsWith('/app/')?path.join(options.directory,normalized.slice(5)):file;};
 const requireProbe=id=>id==='node:fs/promises'?{...fs,readFile:(file,...args)=>fs.readFile(translated(file),...args),lstat:file=>fs.lstat(translated(file))}:id==='better-sqlite3'?function(file,settings){assert.equal(file,'/app/data/runtime/erp.sqlite');assert.equal(settings.readonly,true);return new Database(options.file,settings);}:require(id);
 const processProbe={env:options.environment,getuid:()=>1000,exitCode:0};await vm.runInNewContext(script,{require:requireProbe,process:processProbe,console:{log:value=>logs.push(value)}});assert.equal(processProbe.exitCode,0);const proof=JSON.parse(logs[0].replace('BPA_RELEASE_RESULT ',''));assert.equal(proof.version,'0.22.97');assert.equal(proof.commit,reviewed97Commit);assert.equal(proof.verified,true);assert.equal(Object.keys(proof.artifactHashes).length,28);
});

test('reviewed98 uses an independent frozen35-file112-migration contract and recovers only unchanged pre-send state',async t=>{const options=await fixture(t,{version:'0.22.98'});const before=await recovery.captureRecoveryProof(options);assert.equal(before.commit,reviewed98Commit);assert.equal(Object.keys(before.artifactHashes).length,35);let enabled=0;assert.equal((await recovery.recoverOldRuntime({before,readCurrent:()=>recovery.captureRecoveryProof(options),enable:async()=>{enabled++;}})).recovered,true);assert.equal(enabled,1);const writer=new Database(options.file);try{writer.prepare('INSERT INTO host_schema_updates VALUES(?,?)').run('0113-handle-box-master','2026-10-28');await assert.rejects(()=>recovery.captureRecoveryProof(options),/RECOVERY_SQL_MIGRATION_UNEXPECTED/);}finally{writer.close();}});

test('reviewed99 independently verifies36 paths and migration113 while preserving the98 contract',async t=>{
 const options=await fixture(t,{version:'0.22.99'}),before=await recovery.captureRecoveryProof(options);
 assert.equal(before.commit,reviewed99Commit);assert.equal(options.database.readonly,true);
 assert.deepEqual(Object.keys(before.artifactHashes).sort(),old99Paths.slice().sort());assert.equal(Object.keys(before.artifactHashes).length,36);
 let enabled=0;assert.equal((await recovery.recoverOldRuntime({before,readCurrent:()=>recovery.captureRecoveryProof(options),enable:async()=>{enabled++;}})).recovered,true);assert.equal(enabled,1);
 const older=await fixture(t,{version:'0.22.98'});assert.equal((await recovery.captureRecoveryProof(older)).commit,reviewed98Commit);
});

test('reviewed99 rejects missing113, changed runtime, a foreign receipt and future schema',async t=>{
 const options=await fixture(t,{version:'0.22.99'}),original=JSON.parse(await fs.readFile(options.receiptFile,'utf8'));
 for(const change of [r=>delete r.artifactHashes['release-migrations/0113_handle_box_master.sql'],r=>r.migrations.pop(),r=>r.commit=reviewed98Commit]){
  const receipt=structuredClone(original);change(receipt);await fs.writeFile(options.receiptFile,JSON.stringify(receipt));await assert.rejects(()=>recovery.captureRecoveryProof(options),/RECOVERY_RECEIPT/);
 }
 await fs.writeFile(options.receiptFile,JSON.stringify(original));const server=path.join(options.directory,'server.mjs'),body=await fs.readFile(server);await fs.writeFile(server,'candidate100');await assert.rejects(()=>recovery.captureRecoveryProof(options),/RECOVERY_RUNTIME_HASH/);await fs.writeFile(server,body);
 const writer=new Database(options.file);try{writer.prepare('INSERT INTO host_schema_updates VALUES(?,?)').run('0114-unreviewed','2026-10-29');await assert.rejects(()=>recovery.captureRecoveryProof(options),/RECOVERY_SQL_MIGRATION_UNEXPECTED/);}finally{writer.close();}
});

test('serialized reviewed99 proof fits the authenticated command budget and rejects unresolved dispatch',async t=>{
 const options=await fixture(t,{version:'0.22.99'}),script=recovery.recoveryProofScript({expectedVersion:'0.22.99',enabled:'0'});assert.doesNotThrow(()=>liaraMaintenanceCommand(script));
 const translated=file=>{const normalized=typeof file==='string'?file.replaceAll('\\','/'):file;return typeof normalized==='string'&&normalized.startsWith('/app/')?path.join(options.directory,normalized.slice(5)):file;};
 const requireProbe=id=>id==='node:fs/promises'?{...fs,readFile:(file,...args)=>fs.readFile(translated(file),...args),lstat:file=>fs.lstat(translated(file))}:id==='better-sqlite3'?function(file,settings){assert.equal(settings.readonly,true);return new Database(options.file,settings);}:require(id);
 const logs=[],processProbe={env:options.environment,getuid:()=>1000,exitCode:0};await vm.runInNewContext(script,{require:requireProbe,process:processProbe,console:{log:value=>logs.push(value)}});
 assert.equal(processProbe.exitCode,0);const before=JSON.parse(logs[0].replace('BPA_RELEASE_RESULT ',''));assert.equal(before.commit,reviewed99Commit);assert.equal(before.verified,true);assert.equal(Object.keys(before.artifactHashes).length,36);
 let enabled=0;assert.equal((await recovery.recoverOldRuntime({before,deployDispatched:true,readCurrent:async()=>before,enable:async()=>{enabled++;}})).reason,'rollout-outcome-unconfirmed');assert.equal(enabled,0);
});


test('accepted100 retains its immutable historical36-file113-migration recovery contract',async t=>{
 const options=await fixture(t,{version:'0.22.100'}),before=await recovery.captureRecoveryProof(options);
 assert.deepEqual(recovery.reviewedCurrentRecoveryBaseline,{version:'0.24.0',commit:'0c17b63f7812275386775fdbe6296cc01063e6a5'});
 assert.equal(before.commit,reviewed100Commit);assert.equal(Object.keys(before.artifactHashes).length,36);assert.deepEqual(Object.keys(before.artifactHashes).sort(),[...old99Paths].sort());
 assert.doesNotThrow(()=>liaraMaintenanceCommand(recovery.recoveryProofScript({expectedVersion:'0.22.100',enabled:'0'})));
 let enabled=0;assert.equal((await recovery.recoverOldRuntime({before,readCurrent:()=>recovery.captureRecoveryProof(options),enable:async()=>{enabled++;}})).recovered,true);assert.equal(enabled,1);
 assert.equal((await recovery.recoverOldRuntime({before,deployDispatched:true,readCurrent:async()=>before,enable:async()=>{enabled++;}})).reason,'rollout-outcome-unconfirmed');assert.equal(enabled,1);
 const original=JSON.parse(await fs.readFile(options.receiptFile,'utf8'));for(const change of [r=>r.commit=reviewed99Commit,r=>r.migrations.push('0114-finance'),r=>r.artifactHashes['release-migrations/0114_finance.sql']=hash('candidate')]){const changed=structuredClone(original);change(changed);await fs.writeFile(options.receiptFile,JSON.stringify(changed));await assert.rejects(()=>recovery.captureRecoveryProof(options),/RECOVERY_RECEIPT/);}
 await fs.writeFile(options.receiptFile,JSON.stringify(original));const writer=new Database(options.file);try{writer.prepare('INSERT INTO host_schema_updates VALUES(?,?)').run('0114-finance','2026-10-29');await assert.rejects(()=>recovery.captureRecoveryProof(options),/RECOVERY_SQL_MIGRATION_UNEXPECTED/);}finally{writer.close();}
});

test('accepted0231 retains its independent38-path115-migration historical recovery contract',async t=>{
 const options=await fixture(t,{version:'0.23.1'}),before=await recovery.captureRecoveryProof(options);
 assert.deepEqual(recovery.reviewedCurrentRecoveryBaseline,{version:'0.24.0',commit:'0c17b63f7812275386775fdbe6296cc01063e6a5'});
 assert.equal(before.commit,reviewed0231Commit);assert.equal(before.verified,true);assert.equal(options.database.readonly,true);
 assert.equal(Object.keys(before.artifactHashes).length,38);assert.deepEqual(Object.keys(before.artifactHashes).sort(),[...old0231Paths].sort());
 let enabled=0,probes=0;const enable=async()=>{enabled++;},readCurrent=async()=>{probes++;return recovery.captureRecoveryProof(options);};
 assert.equal((await recovery.recoverOldRuntime({before,readCurrent,enable})).recovered,true);assert.equal(enabled,1);
 for(const flags of [{deployDispatched:true},{finalizationStarted:true}])assert.equal((await recovery.recoverOldRuntime({before,readCurrent,enable,...flags})).recovered,false);
 assert.equal(enabled,1);assert.equal(probes,1);
});

test('accepted0231 refuses forged receipt identity, hashes, missing115 and candidate116/117 claims',async t=>{
 const options=await fixture(t,{version:'0.23.1'}),original=JSON.parse(await fs.readFile(options.receiptFile,'utf8'));
 const cases=[
  [r=>r.commit=reviewed100Commit,/RECOVERY_RECEIPT_COMMIT/],
  [r=>r.artifactHashes['server.mjs']='f'.repeat(64),/RECOVERY_RUNTIME_HASH/],
  [r=>r.backup.restored=false,/RECOVERY_RECEIPT/],
  [r=>delete r.artifactHashes['release-migrations/0115_manual_attendance.sql'],/RECOVERY_RECEIPT_PATHS/],
  [r=>r.migrations.pop(),/RECOVERY_RECEIPT_MIGRATIONS/],
 ];
 for(const [id,file]of [['0116-audit-report-keyset','0116_audit_report_keyset.sql'],['0117-monthly-plan-product','0117_monthly_plan_product.sql']]){
  cases.push([r=>r.artifactHashes['release-migrations/'+file]=hash(file),/RECOVERY_RECEIPT_PATHS/],[r=>r.migrations.push(id),/RECOVERY_RECEIPT_MIGRATIONS/]);
 }
 for(const [change,error]of cases){const receipt=structuredClone(original);change(receipt);await fs.writeFile(options.receiptFile,JSON.stringify(receipt));await assert.rejects(()=>recovery.captureRecoveryProof(options),error);}
 await fs.writeFile(options.receiptFile,JSON.stringify(original));
 await assert.rejects(()=>recovery.captureRecoveryProof({...options,environment:{...options.environment,BPA_PRODUCTION_ENABLED:'1'}}),/RECOVERY_ENVIRONMENT/);
 const server=path.join(options.directory,'server.mjs');await fs.writeFile(server,'candidate0240');await assert.rejects(()=>recovery.captureRecoveryProof(options),/RECOVERY_RUNTIME_HASH/);
});

test('accepted0231 database proof strictly requires115 and rejects each116/117 marker',async t=>{
 const options=await fixture(t,{version:'0.23.1'}),writer=new Database(options.file);
 try{
  writer.prepare('DELETE FROM host_schema_updates WHERE id=?').run('0115-manual-attendance');await assert.rejects(()=>recovery.captureRecoveryProof(options),/RECOVERY_SQL_MIGRATION_MISSING/);
  writer.prepare('INSERT INTO host_schema_updates VALUES(?,?)').run('0115-manual-attendance','2026-10-30');
  for(const id of ['0116-audit-report-keyset','0117-monthly-plan-product']){
   writer.prepare('INSERT INTO host_schema_updates VALUES(?,?)').run(id,'2026-10-30');await assert.rejects(()=>recovery.captureRecoveryProof(options),/RECOVERY_SQL_MIGRATION_UNEXPECTED/);writer.prepare('DELETE FROM host_schema_updates WHERE id=?').run(id);
  }
  assert.equal((await recovery.captureRecoveryProof(options)).verified,true);
 }finally{writer.close();}
});

test('accepted0231 recovery never enables forged proofs or a changed runtime/schema',async t=>{
 const options=await fixture(t,{version:'0.23.1'}),before=await recovery.captureRecoveryProof(options);let enabled=0,probes=0;
 const enable=async()=>{enabled++;},readCurrent=async()=>{probes++;return recovery.captureRecoveryProof(options);};
 for(const change of [p=>p.commit=reviewed100Commit,p=>p.artifactHashes['server.mjs']='invalid',p=>delete p.artifactHashes['release-migrations/0115_manual_attendance.sql'],p=>p.artifactHashes['release-migrations/0116_audit_report_keyset.sql']=hash('candidate'),p=>p.integrity='failed',p=>p.foreignKeyViolations=1]){
  const forged=structuredClone(before);change(forged);assert.equal((await recovery.recoverOldRuntime({before:forged,readCurrent,enable})).reason,'old-proof-invalid');
 }
 assert.equal(probes,0);
 const changed=structuredClone(before);changed.artifactHashes['server.mjs']='f'.repeat(64);assert.equal((await recovery.recoverOldRuntime({before,readCurrent:async()=>changed,enable})).reason,'old-runtime-changed');
 const writer=new Database(options.file);writer.exec('CREATE TABLE candidate_schema(id TEXT)');writer.close();assert.equal((await recovery.recoverOldRuntime({before,readCurrent,enable})).reason,'old-runtime-changed');assert.equal(enabled,0);
});

test('serialized accepted0231 proof executes38-path contract with authenticated7000-byte budget and strict115 ceiling',async t=>{
 const options=await fixture(t,{version:'0.23.1'});
 const translated=file=>{const normalized=typeof file==='string'?file.replaceAll('\\','/'):file;return typeof normalized==='string'&&normalized.startsWith('/app/')?path.join(options.directory,normalized.slice(5)):file;};
 const requireProbe=id=>id==='node:fs/promises'?{...fs,readFile:(file,...args)=>fs.readFile(translated(file),...args),lstat:file=>fs.lstat(translated(file))}:id==='better-sqlite3'?function(file,settings){assert.equal(file,'/app/data/runtime/erp.sqlite');assert.equal(settings.readonly,true);assert.equal(settings.fileMustExist,true);return new Database(options.file,settings);}:require(id);
 const run=async enabled=>{
  const script=recovery.recoveryProofScript({expectedVersion:'0.23.1',enabled}),command=liaraMaintenanceCommand(script);
  assert.ok(Buffer.byteLength('/v1/exec?'+new URLSearchParams({token:'x'.repeat(1024),cmd:command,project_id:'bpa-erp-copy-20261015',teamID:''}))<=7000);
  const logs=[],processProbe={env:{...options.environment,BPA_PRODUCTION_ENABLED:enabled},getuid:()=>1000,exitCode:0};
  await vm.runInNewContext(script,{require:requireProbe,process:processProbe,console:{log:value=>logs.push(value)}});
  assert.equal(logs.length,1);return {code:processProbe.exitCode,proof:JSON.parse(logs[0].replace('BPA_RELEASE_RESULT ',''))};
 };
 for(const enabled of ['0','1']){const result=await run(enabled);assert.equal(result.code,0);assert.equal(result.proof.commit,reviewed0231Commit);assert.equal(result.proof.verified,true);assert.equal(Object.keys(result.proof.artifactHashes).length,38);}
 const writer=new Database(options.file);try{for(const id of ['0116-audit-report-keyset','0117-monthly-plan-product']){
  writer.prepare('INSERT INTO host_schema_updates VALUES(?,?)').run(id,'2026-10-30');const result=await run('0');assert.equal(result.code,1);assert.deepEqual(result.proof,{verified:false,reason:'old-runtime-unproven'});writer.prepare('DELETE FROM host_schema_updates WHERE id=?').run(id);
 }}finally{writer.close();}
});

for(const version of ['0.23.1','0.22.95'])test('legacy '+version+' root probe drops privileges before every file read without opening the024 attestation',async t=>{
 const options=await fixture(t,{version});let uid=0;const before=await fs.readFile(options.file),logs=[];
 const translated=p=>typeof p==='string'&&p.replaceAll('\\','/').startsWith('/app/')?path.join(options.directory,p.slice(5)):p;
 const probeRequire=id=>id==='node:fs/promises'?{...fs,open:()=>assert.fail('legacy probe must not preopen any attestation'),lstat:(p,...rest)=>{assert.equal(uid,1000);return fs.lstat(translated(p),...rest);},readFile:(p,...rest)=>{assert.equal(uid,1000);return fs.readFile(translated(p),...rest);}}:id==='better-sqlite3'?function(p,opts){assert.equal(uid,1000);assert.equal(opts.readonly,true);return new Database(options.file,opts);}:require(id);
 const processProbe={env:options.environment,getuid:()=>uid,setgroups:groups=>assert.deepEqual(Array.from(groups),[]),setgid:gid=>assert.equal(gid,1000),setuid:value=>{uid=value;},exitCode:0},script=recovery.recoveryProofScript({expectedVersion:version,enabled:'0'});
 assert.doesNotThrow(()=>liaraMaintenanceCommand(script));await vm.runInNewContext(script,{require:probeRequire,process:processProbe,console:{log:v=>logs.push(v)}});
 assert.equal(uid,1000);assert.equal(processProbe.exitCode,0);assert.equal(JSON.parse(logs[0].slice(19)).verified,true);assert.ok((await fs.readFile(options.file)).equals(before));
});
