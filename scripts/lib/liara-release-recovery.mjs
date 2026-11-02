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
const knownOld0240Migrations=Object.freeze([...knownOld0231Migrations,['0116-audit-report-keyset','0116_audit_report_keyset.sql'],['0117-monthly-plan-product','0117_monthly_plan_product.sql']]);
const knownOld0240Paths=Object.freeze([...knownOld0231Paths,'release-migrations/0116_audit_report_keyset.sql','release-migrations/0117_monthly_plan_product.sql']);
const reviewed0240Commit='0c17b63f7812275386775fdbe6296cc01063e6a5';
// The standard024 receipt belongs to an older artifact. Only this independently
// verified, named historical publication is accepted; no candidate inherits it.
const reviewed0240Attestation=Object.freeze({file:'0.24.0-owner-waived-0c17b63f7812.json',sha256:'76f5fd1bb0f9a2c72bd35bf80b74bfb154189504adc3b75507676e4d2a237a5c',runtimeTreeSha256:'59c9e6260ec0d4859bbc3c2882737e3032a628762d78df5b8567bf1d213ce87e',runtimeFiles:198,waiver:{ownerDirectRequest:'bedune backup enteshar ru github o liararo anjam bede',scope:'this-exact-artifact-only',commit:reviewed0240Commit,at:'2026-10-31T13:35:25.034Z'}});
const knownOld0250Migrations=Object.freeze([...knownOld0240Migrations,
 ['0118-bom-revision-source-columns','0118_bom_revision_source_columns.sql'],
 ['0119-bom-pdf-replacement','0119_bom_pdf_replacement.sql'],
 ['0120-injection-output-stock','0120_injection_output_stock.sql'],
]);
const knownOld0250Paths=Object.freeze([...knownOld0240Paths,
 'release-migrations/0118_bom_revision_source_columns.sql',
 'release-migrations/0119_bom_pdf_replacement.sql',
 'release-migrations/0120_injection_output_stock.sql',
 'release-0250-finalizer.mjs',
]);
export const reviewed0250RuntimeReceipt=Object.freeze({
 version:'0.25.0',commit:'bf15f5700a2f0141462871583f689098a5edbff2',
 receipt:Object.freeze({file:'0.25.0.json',sha256:'ca78f92b7bb96b32d3fdf663a8e0107a8d35aa83d2441b91dce43832e00abbd8',files:44}),
 extraRuntimeHashes:Object.freeze({'files.mjs':'d4abcd2def82d30f7827d4c41656d842ea1100ef29a76ad297d17eecca6cf7e4','http.mjs':'9cc47e033eae4a0caa494403623bb3c41fc646ac2d52ba9aea74501a5e372782'}),
});
export const reviewedCurrentRecoveryBaseline=Object.freeze({version:reviewed0250RuntimeReceipt.version,commit:reviewed0250RuntimeReceipt.commit});
const recoveryContracts=Object.freeze({
 '0.25.0':Object.freeze({paths:knownOld0250Paths,migrations:knownOld0250Migrations,commit:reviewed0250RuntimeReceipt.commit,maxMigration:120,receiptSha256:reviewed0250RuntimeReceipt.receipt.sha256,extraRuntimeHashes:reviewed0250RuntimeReceipt.extraRuntimeHashes}),
 '0.24.0':Object.freeze({paths:knownOld0240Paths,migrations:knownOld0240Migrations,commit:reviewed0240Commit,maxMigration:117,attestation:reviewed0240Attestation}),
 '0.23.1':Object.freeze({paths:knownOld0231Paths,migrations:knownOld0231Migrations,commit:reviewed0231Commit,maxMigration:115}),
 '0.22.100':Object.freeze({paths:knownOld100Paths,migrations:knownOld100Migrations,commit:reviewed100Commit,maxMigration:113}),
 '0.22.95':Object.freeze({paths:knownOld95Paths,migrations:knownOld95Migrations,commit:null,maxMigration:102}),
 '0.22.97':Object.freeze({paths:knownOld97Paths,migrations:knownOld97Migrations,commit:reviewed97Commit,maxMigration:105}),
 '0.22.98':Object.freeze({paths:knownOld98Paths,migrations:knownOld98Migrations,commit:reviewed98Commit,maxMigration:112}),
 '0.22.99':Object.freeze({paths:knownOld99Paths,migrations:knownOld99Migrations,commit:reviewed99Commit,maxMigration:113}),
});
function knownRecoveryContract(version){if(!Object.hasOwn(recoveryContracts,version))throw Error('RECOVERY_VERSION');return recoveryContracts[version];}
// Public software reuse may attest only this independently reviewed artifact.
// Expose immutable metadata, without exposing or changing recovery operations.
export const reviewed024RuntimeAttestation=Object.freeze({version:'0.24.0',commit:recoveryContracts['0.24.0'].commit,attestation:Object.freeze({file:recoveryContracts['0.24.0'].attestation.file,sha256:recoveryContracts['0.24.0'].attestation.sha256})});

const digest=value=>createHash('sha256').update(value).digest('hex');
// The historical named receipt is root-owned0600. Open only this fixed reviewed
// file before dropping privileges; contents are read and SHA-checked afterwards.
async function openRecoveryAttestation(expectedVersion,directory='/app'){
 const a=knownRecoveryContract(expectedVersion).attestation;if(!a)throw Error('RECOVERY_ATTESTATION');
 const file=path.join(directory,'data/maintenance/release-receipts',a.file),before=await fs.lstat(file,{bigint:true});
 if(!before.isFile()||before.isSymbolicLink()||before.size>65536)throw Error('RECOVERY_ATTESTATION');
 let handle;try{handle=await fs.open(file,fs.constants.O_RDONLY|(fs.constants.O_NOFOLLOW||0));const after=await handle.stat({bigint:true});
  if(!after.isFile()||after.size>65536||after.dev!==before.dev||after.ino!==before.ino)throw Error('RECOVERY_ATTESTATION');return handle;
 }catch(error){await handle?.close();throw error;}
}
async function readRecoveryAttestation(handle){
 const initial=await handle.stat();if(!initial.isFile()||initial.size>65536)throw Error('RECOVERY_ATTESTATION');
 const bytes=Buffer.alloc(65537);let total=0;while(total<bytes.length){const {bytesRead}=await handle.read(bytes,total,bytes.length-total,total);if(!bytesRead)break;total+=bytesRead;}
 const final=await handle.stat();if(total>65536||!final.isFile()||final.size!==total)throw Error('RECOVERY_ATTESTATION');return bytes.subarray(0,total).toString('utf8');
}

// Reads the independently persisted old release receipt, then verifies its claims
// against running files and a read-only SQLite snapshot. No candidate code is run.
export async function captureRecoveryProof({directory='/app',database,environment=process.env,expectedVersion,expectedEnabled='0',attestationHandle}){
 if(environment.BPA_ENVIRONMENT!=='liara-production'||environment.BPA_PRODUCTION_ENABLED!==expectedEnabled||!['0','1'].includes(expectedEnabled))throw Error('RECOVERY_ENVIRONMENT');
 const contract=knownRecoveryContract(expectedVersion);
 const config=JSON.parse(await fs.readFile(path.join(directory,'private-config.json'),'utf8'));
 if(config.version!==expectedVersion)throw Error('RECOVERY_VERSION');
 let receiptText;
 if(contract.attestation){const handle=attestationHandle||await openRecoveryAttestation(expectedVersion,directory);try{receiptText=await readRecoveryAttestation(handle);}finally{if(!attestationHandle)await handle.close();}}
 else{if(attestationHandle)throw Error('RECOVERY_ATTESTATION');const receiptFile=path.join(directory,'data/maintenance/release-receipts',expectedVersion+'.json'),stat=await fs.lstat(receiptFile);if(!stat.isFile()||stat.isSymbolicLink()||stat.size>65536)throw Error('RECOVERY_RECEIPT');receiptText=await fs.readFile(receiptFile,'utf8');}
 const receipt=JSON.parse(receiptText);
 if(contract.receiptSha256&&digest(receiptText)!==contract.receiptSha256)throw Error('RECOVERY_RECEIPT_HASH');
 if(contract.attestation){const a=contract.attestation;if(digest(receiptText)!==a.sha256||receipt.backup!==null||receipt.runtimeTreeSha256!==a.runtimeTreeSha256||receipt.runtimeFiles!==a.runtimeFiles||JSON.stringify(receipt.backupWaiver)!==JSON.stringify(a.waiver))throw Error('RECOVERY_ATTESTATION');}
 else if(receipt.backup?.restored!==true)throw Error('RECOVERY_RECEIPT');
 if(receipt.verified!==true||receipt.version!==expectedVersion||!/^[a-f0-9]{40}$/.test(receipt.commit||''))throw Error('RECOVERY_RECEIPT');
 if(contract.commit&&receipt.commit!==contract.commit)throw Error('RECOVERY_RECEIPT_COMMIT');
 if(JSON.stringify(Object.keys(receipt.artifactHashes||{}).sort())!==JSON.stringify([...contract.paths].sort()))throw Error('RECOVERY_RECEIPT_PATHS');
 if(JSON.stringify(receipt.migrations)!==JSON.stringify(contract.migrations.map(([id])=>id)))throw Error('RECOVERY_RECEIPT_MIGRATIONS');
 const artifactHashes={};
 for(const name of [...contract.paths].sort()){
  const file=path.join(directory,name),fileStat=await fs.lstat(file),expected=receipt.artifactHashes[name];
  if(!fileStat.isFile()||fileStat.isSymbolicLink()||!/^[a-f0-9]{64}$/.test(expected||''))throw Error('RECOVERY_RUNTIME_HASH');
  const actual=digest(await fs.readFile(file));if(actual!==expected)throw Error('RECOVERY_RUNTIME_HASH');artifactHashes[name]=actual;
 }
 for(const [name,expected]of Object.entries(contract.extraRuntimeHashes||{})){
  const file=path.join(directory,name),stat=await fs.lstat(file);
  if(!stat.isFile()||stat.isSymbolicLink()||digest(await fs.readFile(file))!==expected)throw Error('RECOVERY_RUNTIME_HASH');
  artifactHashes[name]=expected;
 }
 const sql=database.transaction(()=>{
  if(database.prepare('PRAGMA integrity_check').get()?.integrity_check!=='ok'||database.prepare('PRAGMA foreign_key_check').all().length)throw Error('RECOVERY_SQL_INTEGRITY');
  const schema=database.prepare("SELECT type,name,tbl_name,sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' ORDER BY type,name").all();
  const migrations=database.prepare('SELECT * FROM host_schema_updates ORDER BY id').all();
  for(const [id]of contract.migrations)if(!migrations.some(row=>row.id===id))throw Error('RECOVERY_SQL_MIGRATION_MISSING');
  if(migrations.some(row=>{const m=/^(\d{4})-/.exec(row.id);return m&&+m[1]>contract.maxMigration;}))throw Error('RECOVERY_SQL_MIGRATION_UNEXPECTED');
  return {schemaSha256:digest(JSON.stringify(schema)),migrationsSha256:digest(JSON.stringify(migrations))};
 })();
 const provenance=contract.attestation?{provenance:'reviewed-owner-waived-attestation',attestationFile:contract.attestation.file,attestationSha256:contract.attestation.sha256,baselineBackup:'historically-waived',runtimeTreeSha256:contract.attestation.runtimeTreeSha256,runtimeFiles:contract.attestation.runtimeFiles}:{receiptSha256:digest(receiptText)};
 return {verified:true,version:config.version,commit:receipt.commit,...provenance,artifactHashes,...sql,integrity:'ok',foreignKeyViolations:0};
}

function proofIdentity(proof){
 const contract=knownRecoveryContract(proof?.version);
 if(proof?.verified!==true||!/^[a-f0-9]{40}$/.test(proof.commit||'')||contract.commit&&proof.commit!==contract.commit||proof.integrity!=='ok'||proof.foreignKeyViolations!==0)throw Error('RECOVERY_PROOF_INVALID');
 const provenance=contract.attestation?{provenance:'reviewed-owner-waived-attestation',attestationFile:contract.attestation.file,attestationSha256:contract.attestation.sha256,baselineBackup:'historically-waived',runtimeTreeSha256:contract.attestation.runtimeTreeSha256,runtimeFiles:contract.attestation.runtimeFiles}:{receiptSha256:proof.receiptSha256};
 if(contract.attestation){if(proof.receiptSha256!==undefined||Object.entries(provenance).some(([key,value])=>proof[key]!==value))throw Error('RECOVERY_PROOF_INVALID');}
 else if(!/^[a-f0-9]{64}$/.test(proof.receiptSha256||''))throw Error('RECOVERY_PROOF_INVALID');
 for(const key of ['schemaSha256','migrationsSha256'])if(!/^[a-f0-9]{64}$/.test(proof[key]||''))throw Error('RECOVERY_PROOF_INVALID');
 if(JSON.stringify(Object.keys(proof.artifactHashes||{}).sort())!==JSON.stringify([...contract.paths,...Object.keys(contract.extraRuntimeHashes||{})].sort())||Object.values(proof.artifactHashes).some(v=>!/^[a-f0-9]{64}$/.test(v)))throw Error('RECOVERY_PROOF_INVALID');
 return JSON.stringify({version:proof.version,commit:proof.commit,...provenance,schemaSha256:proof.schemaSha256,migrationsSha256:proof.migrationsSha256,artifactHashes:Object.fromEntries(Object.entries(proof.artifactHashes).sort(([a],[b])=>a.localeCompare(b)))});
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
 return `(async()=>{const fs=require('node:fs/promises'),path=require('node:path'),{createHash}=require('node:crypto'),recoveryContracts=${JSON.stringify({[expectedVersion]:recoveryContracts[expectedVersion]})},expectedVersion=${JSON.stringify(expectedVersion)};const digest=${digest.toString()};${knownRecoveryContract.toString()};${openRecoveryAttestation.toString()};${readRecoveryAttestation.toString()};${captureRecoveryProof.toString()};let attestationHandle,database,proof;try{if(process.getuid()===0){try{if(knownRecoveryContract(expectedVersion).attestation)attestationHandle=await openRecoveryAttestation(expectedVersion);}finally{process.setgroups([]);process.setgid(1000);process.setuid(1000);}}const Database=require('better-sqlite3');database=new Database('/app/data/runtime/erp.sqlite',{readonly:true,fileMustExist:true,timeout:10000});proof=await captureRecoveryProof({database,expectedVersion,expectedEnabled:${JSON.stringify(enabled)},attestationHandle});}finally{try{database?.close();}finally{await attestationHandle?.close();}}console.log('BPA_RELEASE_RESULT '+JSON.stringify(proof));})().catch(()=>{console.log('BPA_RELEASE_RESULT '+JSON.stringify({verified:false,reason:'old-runtime-unproven'}));process.exitCode=1;});`;
}
