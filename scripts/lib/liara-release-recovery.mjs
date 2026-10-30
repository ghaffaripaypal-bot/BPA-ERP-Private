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

// Independently reviewed release97 (docs/releases/0.22.97/review.md), never a
// projection of a candidate manifest. Its only additions over95 are103..105.
const knownOld97Migrations=Object.freeze([...knownOld95Migrations,
 ['0103-qc-informational-processing','0103_qc_informational_processing.sql'],
 ['0104-bom-display-labels','0104_bom_display_labels.sql'],
 ['0105-physical-packaging-stages','0105_physical_packaging_stages.sql'],
]);
const knownOld97Paths=Object.freeze([...knownOld95Paths,
 'release-migrations/0103_qc_informational_processing.sql',
 'release-migrations/0104_bom_display_labels.sql',
 'release-migrations/0105_physical_packaging_stages.sql',
]);
const reviewed97Commit='d277f8b13c5621b373d5524b263261b28d8a5513';
// Accepted98 receipt, frozen independently of future candidate manifests.
const knownOld98Migrations=Object.freeze([...knownOld97Migrations,
 ['0106-purchase-cleanroom-custody','0106_purchase_cleanroom_custody.sql'],
 ['0107-password-policy-rollout','0107_password_policy_rollout.sql'],
 ['0108-purchase-stage-reminders','0108_purchase_stage_reminders.sql'],
 ['0109-session-management','0109_session_management.sql'],
 ['0110-finance-counterparties','0110_finance_counterparties.sql'],
 ['0111-bank-reconciliation','0111_bank_reconciliation.sql'],
 ['0112-purchase-shortage-coverage','0112_purchase_shortage_coverage.sql'],
]);
const knownOld98Paths=Object.freeze([...knownOld97Paths,...knownOld98Migrations.slice(knownOld97Migrations.length).map(([,file])=>'release-migrations/'+file)]);
const reviewed98Commit='4b8469ff0787886a89d6ef1eb74f8b44768b67c5';
// Accepted99 is independent of candidate100; keep every older contract frozen.
const knownOld99Migrations=Object.freeze([...knownOld98Migrations,
 ['0113-handle-box-master','0113_handle_box_master.sql'],
]);
const knownOld99Paths=Object.freeze([...knownOld98Paths,'release-migrations/0113_handle_box_master.sql']);
const reviewed99Commit='f80b7bbdf3997203e86560d2405bf290977f5603';
// Accepted100 receipt has the same36 paths and migrations through113 as99.
// Freeze its identity independently of candidate0.23.1 and future migration manifests.
const knownOld100Migrations=Object.freeze([...knownOld99Migrations]);
const knownOld100Paths=Object.freeze([...knownOld99Paths]);
const reviewed100Commit='aba98e0677972db60bec7f5180c4c814bfd2d97e';
// Accepted 0.23.1 is frozen independently of candidate 0.24.0 and its116/117.
const knownOld0231Migrations=Object.freeze([...knownOld100Migrations,
 ['0114-leave-entitlement','0114_leave_entitlement.sql'],
 ['0115-manual-attendance','0115_manual_attendance.sql'],
]);
const knownOld0231Paths=Object.freeze([...knownOld100Paths,
 'release-migrations/0114_leave_entitlement.sql',
 'release-migrations/0115_manual_attendance.sql',
]);
const reviewed0231Commit='ac0569505b15bcde87ffca0a610cbb5a8c0681c2';
export const reviewedCurrentRecoveryBaseline=Object.freeze({version:'0.23.1',commit:reviewed0231Commit});
const recoveryContracts=Object.freeze({
 '0.23.1':Object.freeze({paths:knownOld0231Paths,migrations:knownOld0231Migrations,commit:reviewed0231Commit,maxMigration:115}),
 '0.22.100':Object.freeze({paths:knownOld100Paths,migrations:knownOld100Migrations,commit:reviewed100Commit,maxMigration:113}),
 '0.22.95':Object.freeze({paths:knownOld95Paths,migrations:knownOld95Migrations,commit:null,maxMigration:102}),
 '0.22.97':Object.freeze({paths:knownOld97Paths,migrations:knownOld97Migrations,commit:reviewed97Commit,maxMigration:105}),
 '0.22.98':Object.freeze({paths:knownOld98Paths,migrations:knownOld98Migrations,commit:reviewed98Commit,maxMigration:112}),
 '0.22.99':Object.freeze({paths:knownOld99Paths,migrations:knownOld99Migrations,commit:reviewed99Commit,maxMigration:113}),
});
function knownRecoveryContract(version){if(!Object.hasOwn(recoveryContracts,version))throw Error('RECOVERY_VERSION');return recoveryContracts[version];}

const digest=value=>createHash('sha256').update(value).digest('hex');

// Reads the independently persisted old release receipt, then verifies its claims
// against running files and a read-only SQLite snapshot. No candidate code is run.
export async function captureRecoveryProof({directory='/app',database,environment=process.env,expectedVersion,expectedEnabled='0'}){
 if(environment.BPA_ENVIRONMENT!=='liara-production'||environment.BPA_PRODUCTION_ENABLED!==expectedEnabled||!['0','1'].includes(expectedEnabled))throw Error('RECOVERY_ENVIRONMENT');
 const contract=knownRecoveryContract(expectedVersion);
 const config=JSON.parse(await fs.readFile(path.join(directory,'private-config.json'),'utf8'));
 if(config.version!==expectedVersion)throw Error('RECOVERY_VERSION');
 const receiptFile=path.join(directory,'data/maintenance/release-receipts',expectedVersion+'.json'),stat=await fs.lstat(receiptFile);
 if(!stat.isFile()||stat.isSymbolicLink()||stat.size>65536)throw Error('RECOVERY_RECEIPT');
 const receiptText=await fs.readFile(receiptFile,'utf8'),receipt=JSON.parse(receiptText);
 if(receipt.verified!==true||receipt.backup?.restored!==true||receipt.version!==expectedVersion||!/^[a-f0-9]{40}$/.test(receipt.commit||''))throw Error('RECOVERY_RECEIPT');
 if(contract.commit&&receipt.commit!==contract.commit)throw Error('RECOVERY_RECEIPT_COMMIT');
 if(JSON.stringify(Object.keys(receipt.artifactHashes||{}).sort())!==JSON.stringify([...contract.paths].sort()))throw Error('RECOVERY_RECEIPT_PATHS');
 if(JSON.stringify(receipt.migrations)!==JSON.stringify(contract.migrations.map(([id])=>id)))throw Error('RECOVERY_RECEIPT_MIGRATIONS');
 const artifactHashes={};
 for(const name of [...contract.paths].sort()){
  const file=path.join(directory,name),fileStat=await fs.lstat(file),expected=receipt.artifactHashes[name];
  if(!fileStat.isFile()||fileStat.isSymbolicLink()||!/^[a-f0-9]{64}$/.test(expected||''))throw Error('RECOVERY_RUNTIME_HASH');
  const actual=digest(await fs.readFile(file));if(actual!==expected)throw Error('RECOVERY_RUNTIME_HASH');artifactHashes[name]=actual;
 }
 const sql=database.transaction(()=>{
  if(database.prepare('PRAGMA integrity_check').get()?.integrity_check!=='ok'||database.prepare('PRAGMA foreign_key_check').all().length)throw Error('RECOVERY_SQL_INTEGRITY');
  const schema=database.prepare("SELECT type,name,tbl_name,sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' ORDER BY type,name").all();
  const migrations=database.prepare('SELECT * FROM host_schema_updates ORDER BY id').all();
  for(const [id]of contract.migrations)if(!migrations.some(row=>row.id===id))throw Error('RECOVERY_SQL_MIGRATION_MISSING');
  if(migrations.some(row=>{const m=/^(\d{4})-/.exec(row.id);return m&&+m[1]>contract.maxMigration;}))throw Error('RECOVERY_SQL_MIGRATION_UNEXPECTED');
  return {schemaSha256:digest(JSON.stringify(schema)),migrationsSha256:digest(JSON.stringify(migrations))};
 })();
 return {verified:true,version:config.version,commit:receipt.commit,receiptSha256:digest(receiptText),artifactHashes,...sql,integrity:'ok',foreignKeyViolations:0};
}

function proofIdentity(proof){
 const contract=knownRecoveryContract(proof?.version);
 if(proof?.verified!==true||!/^[a-f0-9]{40}$/.test(proof.commit||'')||contract.commit&&proof.commit!==contract.commit||proof.integrity!=='ok'||proof.foreignKeyViolations!==0)throw Error('RECOVERY_PROOF_INVALID');
 for(const key of ['receiptSha256','schemaSha256','migrationsSha256'])if(!/^[a-f0-9]{64}$/.test(proof[key]||''))throw Error('RECOVERY_PROOF_INVALID');
 if(JSON.stringify(Object.keys(proof.artifactHashes||{}).sort())!==JSON.stringify([...contract.paths].sort())||Object.values(proof.artifactHashes).some(v=>!/^[a-f0-9]{64}$/.test(v)))throw Error('RECOVERY_PROOF_INVALID');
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
 if(!Object.hasOwn(recoveryContracts,expectedVersion)||!['0','1'].includes(enabled))throw Error('RECOVERY_PROBE_ARGUMENTS');
 return `(async()=>{const fs=require('node:fs/promises'),path=require('node:path'),{createHash}=require('node:crypto'),recoveryContracts=${JSON.stringify(recoveryContracts)};const digest=${digest.toString()};${knownRecoveryContract.toString()};${captureRecoveryProof.toString()};if(process.getuid()===0){process.setgroups([]);process.setgid(1000);process.setuid(1000);}const Database=require('better-sqlite3'),database=new Database('/app/data/runtime/erp.sqlite',{readonly:true,fileMustExist:true,timeout:10000});try{const proof=await captureRecoveryProof({database,expectedVersion:${JSON.stringify(expectedVersion)},expectedEnabled:${JSON.stringify(enabled)}});console.log('BPA_RELEASE_RESULT '+JSON.stringify(proof));}finally{database.close();}})().catch(()=>{console.log('BPA_RELEASE_RESULT '+JSON.stringify({verified:false,reason:'old-runtime-unproven'}));process.exitCode=1;});`;
}
