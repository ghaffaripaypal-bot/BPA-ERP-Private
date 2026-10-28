import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';

// Frozen 0.22.95 receipt contract, independent of candidate migration additions.
const knownOld95Migrations=Object.freeze([
 ['0086-bom-revision-locks','0086_bom_revision_locks.sql'],['0087-cleanroom-vahedi-custody','0087_cleanroom_vahedi_custody.sql'],
 ['0088-assembly-opening','0088_assembly_opening.sql'],['0089-component-processing','0089_component_processing.sql'],
 ['0090-assembly-flow','0090_assembly_flow.sql'],['0091-production-supply','0091_production_supply.sql'],
 ['0092-injection-supply','0092_injection_supply.sql'],['0093-injection-draft-access','0093_injection_draft_access.sql'],
 ['0094-sterile-case-documents','0094_sterile_case_documents.sql'],['0095-ready-product-packaging','0095_ready_product_packaging.sql'],
 ['0096-ready-product-bom-products','0096_ready_product_bom_products.sql'],['0097-production-record-modes','0097_production_record_modes.sql'],
 ['0098-optional-production-consumption','0098_optional_production_consumption.sql'],['0099-full-backup-runs','0099_full_backup_runs.sql'],
 ['0100-finance-transaction-cancellations','0100_finance_transaction_cancellations.sql'],['0101-purchase-shortage-sources','0101_purchase_shortage_sources.sql'],
 ['0102-purchase-receipts','0102_purchase_receipts.sql'],
]);
const knownOld95Paths=Object.freeze(['server.mjs','jobs.mjs','drive-backups.mjs','routes.mjs','application-jobs.mjs','private-config.json','public/index.html','release-migrations.mjs',...knownOld95Migrations.map(([,file])=>'release-migrations/'+file)]);

const digest=value=>createHash('sha256').update(value).digest('hex');

// Reads the independently persisted old release receipt, then verifies its claims
// against running files and a read-only SQLite snapshot. No candidate code is run.
export async function captureRecoveryProof({directory='/app',database,environment=process.env,expectedVersion,expectedEnabled='0'}){
 if(environment.BPA_ENVIRONMENT!=='liara-production'||environment.BPA_PRODUCTION_ENABLED!==expectedEnabled||!['0','1'].includes(expectedEnabled))throw Error('RECOVERY_ENVIRONMENT');
 if(expectedVersion!=='0.22.95')throw Error('RECOVERY_VERSION');
 const config=JSON.parse(await fs.readFile(path.join(directory,'private-config.json'),'utf8'));
 if(config.version!==expectedVersion)throw Error('RECOVERY_VERSION');
 const receiptFile=path.join(directory,'data/maintenance/release-receipts',expectedVersion+'.json'),stat=await fs.lstat(receiptFile);
 if(!stat.isFile()||stat.isSymbolicLink()||stat.size>65536)throw Error('RECOVERY_RECEIPT');
 const receiptText=await fs.readFile(receiptFile,'utf8'),receipt=JSON.parse(receiptText);
 if(receipt.verified!==true||receipt.backup?.restored!==true||receipt.version!==expectedVersion||!/^[a-f0-9]{40}$/.test(receipt.commit||''))throw Error('RECOVERY_RECEIPT');
 if(JSON.stringify(Object.keys(receipt.artifactHashes||{}).sort())!==JSON.stringify([...knownOld95Paths].sort()))throw Error('RECOVERY_RECEIPT_PATHS');
 if(JSON.stringify(receipt.migrations)!==JSON.stringify(knownOld95Migrations.map(([id])=>id)))throw Error('RECOVERY_RECEIPT_MIGRATIONS');
 const artifactHashes={};
 for(const name of [...knownOld95Paths].sort()){
  const file=path.join(directory,name),fileStat=await fs.lstat(file),expected=receipt.artifactHashes[name];
  if(!fileStat.isFile()||fileStat.isSymbolicLink()||!/^[a-f0-9]{64}$/.test(expected||''))throw Error('RECOVERY_RUNTIME_HASH');
  const actual=digest(await fs.readFile(file));if(actual!==expected)throw Error('RECOVERY_RUNTIME_HASH');artifactHashes[name]=actual;
 }
 const sql=database.transaction(()=>{
  if(database.prepare('PRAGMA integrity_check').get()?.integrity_check!=='ok'||database.prepare('PRAGMA foreign_key_check').all().length)throw Error('RECOVERY_SQL_INTEGRITY');
  const schema=database.prepare("SELECT type,name,tbl_name,sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' ORDER BY type,name").all();
  const migrations=database.prepare('SELECT * FROM host_schema_updates ORDER BY id').all();
  for(const [id]of knownOld95Migrations)if(!migrations.some(row=>row.id===id))throw Error('RECOVERY_SQL_MIGRATION_MISSING');
  return {schemaSha256:digest(JSON.stringify(schema)),migrationsSha256:digest(JSON.stringify(migrations))};
 })();
 return {verified:true,version:config.version,commit:receipt.commit,receiptSha256:digest(receiptText),artifactHashes,...sql,integrity:'ok',foreignKeyViolations:0};
}

function proofIdentity(proof){
 if(proof?.verified!==true||proof.version!=='0.22.95'||!/^[a-f0-9]{40}$/.test(proof.commit||'')||proof.integrity!=='ok'||proof.foreignKeyViolations!==0)throw Error('RECOVERY_PROOF_INVALID');
 for(const key of ['receiptSha256','schemaSha256','migrationsSha256'])if(!/^[a-f0-9]{64}$/.test(proof[key]||''))throw Error('RECOVERY_PROOF_INVALID');
 if(JSON.stringify(Object.keys(proof.artifactHashes||{}).sort())!==JSON.stringify([...knownOld95Paths].sort())||Object.values(proof.artifactHashes).some(v=>!/^[a-f0-9]{64}$/.test(v)))throw Error('RECOVERY_PROOF_INVALID');
 return JSON.stringify({version:proof.version,commit:proof.commit,receiptSha256:proof.receiptSha256,schemaSha256:proof.schemaSha256,migrationsSha256:proof.migrationsSha256,artifactHashes:Object.fromEntries(Object.entries(proof.artifactHashes).sort(([a],[b])=>a.localeCompare(b)))});
}

export async function recoverOldRuntime({before,readCurrent,enable,finalizationStarted=false,deployDispatched=false,log=()=>{}}){
 const refuse=reason=>{const result={recovered:false,reason};log({maintenanceRecovery:result});return result;};
 if(finalizationStarted)return refuse('finalization-started');
 // A CLI error/timeout cannot prove the provider stopped an admitted rollout.
 // The old instance may still serve this proof while a candidate is building.
 if(deployDispatched)return refuse('rollout-outcome-unconfirmed');
 let identity;try{identity=proofIdentity(before);}catch{return refuse('old-proof-invalid');}
 let current;try{current=await readCurrent();if(proofIdentity(current)!==identity)return refuse('old-runtime-changed');}catch{return refuse('old-runtime-unproven');}
 try{await enable();}catch{return refuse('old-runtime-enable-unconfirmed');}
 const result={recovered:true,reason:'unchanged-old-runtime',version:before.version,commit:before.commit};log({maintenanceRecovery:result});return result;
}

export function recoveryProofScript({expectedVersion,enabled}){
 if(expectedVersion!=='0.22.95'||!['0','1'].includes(enabled))throw Error('RECOVERY_PROBE_ARGUMENTS');
 return `(async()=>{const fs=require('node:fs/promises'),path=require('node:path'),{createHash}=require('node:crypto'),knownOld95Paths=${JSON.stringify(knownOld95Paths)},knownOld95Migrations=${JSON.stringify(knownOld95Migrations)};const digest=${digest.toString()};${captureRecoveryProof.toString()};if(process.getuid()===0){process.setgroups([]);process.setgid(1000);process.setuid(1000);}const Database=require('better-sqlite3'),database=new Database('/app/data/runtime/erp.sqlite',{readonly:true,fileMustExist:true,timeout:10000});try{const proof=await captureRecoveryProof({database,expectedVersion:${JSON.stringify(expectedVersion)},expectedEnabled:${JSON.stringify(enabled)}});console.log('BPA_RELEASE_RESULT '+JSON.stringify(proof));}finally{database.close();}})().catch(()=>{console.log('BPA_RELEASE_RESULT '+JSON.stringify({verified:false,reason:'old-runtime-unproven'}));process.exitCode=1;});`;
}
