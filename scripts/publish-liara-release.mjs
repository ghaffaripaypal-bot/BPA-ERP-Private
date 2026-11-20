import {assertNoPublicationHalt,safePublicationPreflight} from './lib/liara-safe-preflight.mjs';
// Normal releases only. Bounded migrations run after backup in maintenance.
import fs from 'node:fs/promises';
import {assertMaintenancePublisherAllowed,maintenanceAuthorization,assertMaintenanceQuota,assertRollbackCapacity} from './lib/liara-publication-safety.mjs';
import path from 'node:path';
import os from 'node:os';
import {fileURLToPath} from 'node:url';
import {spawn} from 'node:child_process';
import {createRequire} from 'node:module';
import {liaraToken,liaraApi,liaraApp} from './lib/liara-api.mjs';
import {validateApiV1Backup} from './lib/liara-api-v1-release.mjs';
import {liaraMaintenanceCommand} from './lib/liara-maintenance-command.mjs';
import {selectBackupScript,assertScratchBound} from './lib/liara-release-backup.mjs';
import {createReleaseRemote,verifyWithRetries,persistPreparedIntent} from './lib/liara-release-exec.mjs';
import {reviewedReleaseVersion,snapshotStage,assertStageFrozen,createIntent,persistIntent,persistIntentScript,verifyIntentScript,finalizeIntentScript} from './lib/liara-release-intent.mjs';
import {recoveryProofScript,recoverOldRuntime,reviewedCurrentRecoveryBaseline} from './lib/liara-release-recovery.mjs';
const root=fileURLToPath(new URL('../',import.meta.url)),output=path.join(root,'output/liara-migration');
const active=JSON.parse(await fs.readFile(path.join(root,'deployment/active-platform.json'),'utf8'));
if(active.platform!=='liara'||active.app!==liaraApp||active.origin!=='https://erp.evotecmed.com'||active.cutoverAccepted!==true)throw Error('Accepted Liara production required; initial migration is a separate operation');
const authorizedMaintenanceVersion=maintenanceAuthorization(process.argv.slice(2));
if(!authorizedMaintenanceVersion)assertMaintenancePublisherAllowed(active);
const artifact=JSON.parse(await fs.readFile(path.join(output,'code-release.json'),'utf8'));
// Explicit, version-scoped preservation mode; ordinary releases keep the
// existing backup and retention behavior unchanged.
const preserveSetting=process.env.BPA_PRESERVE_PREDEPLOY_04123;
if(preserveSetting!==undefined&&preserveSetting!=='1')throw Error('BACKUP_PRESERVE_OPTION_INVALID');
const reserveSetting=process.env.BPA_PREDEPLOY_RESERVE_BYTES;
if(reserveSetting!==undefined&&(!preserveSetting||!/^[1-9]\d*$/.test(reserveSetting)))throw Error('BACKUP_RESERVE_INVALID');
const selectedBackupScript=selectBackupScript({version:artifact.version,preserve:preserveSetting==='1',...(reserveSetting!==undefined?{reserveBytes:Number(reserveSetting)}:{})});
if(preserveSetting==='1')await assertScratchBound();
// Validate the remote command size before touching the production environment.
liaraMaintenanceCommand(selectedBackupScript);
assertMaintenancePublisherAllowed(active,authorizedMaintenanceVersion?{authorizedMaintenanceVersion,artifactVersion:artifact.version}:{});
if(artifact.containsSeed!==false||artifact.app!==liaraApp||!/^deploy-release-\d+$/.test(artifact.stage))throw Error('Reviewed code-only artifact required');
// Owner-approved database-only backup is scoped to this exact 0.25.1 release.
const acceptedBackup=artifact.version==='0.25.1'?validateApiV1Backup(JSON.parse(await fs.readFile(path.join(root,'output/api-v1-live-release-20261102/backup-summary.json'),'utf8'))):null;
const haltCheckpoint=path.join(output,'publication-halt.json');
await assertNoPublicationHalt(haltCheckpoint);
const stage=path.join(output,artifact.stage);try{await fs.access(path.join(stage,'seed'));throw Error('Code releases must never contain factory seed');}catch(e){if(e.code!=='ENOENT')throw e;}
const require=createRequire(new URL('../deployment/liara-tools/package.json',import.meta.url)),WebSocket=require('ws');
const log=value=>console.log(JSON.stringify(value));
const token=await liaraToken(),remote=createReleaseRemote({WebSocket,token,log}),api=liaraApi(token),{project}=await api('/v1/projects/'+liaraApp),vars=new Map(project.envs.map(x=>[x.key,x.value]));
if(project.scale!==1||vars.get('BPA_ENVIRONMENT')!=='liara-production'||vars.get('BPA_PRODUCTION_ENABLED')!=='1')throw Error('One active Liara production instance required');
const probe=async(status)=>{const r=await fetch(active.origin+'/api/auth/me',{signal:AbortSignal.timeout(15000)});if(r.status!==status)throw Error('Production API state not confirmed');if(status===503&&(await r.json()).code!=='MIGRATION_MAINTENANCE')throw Error('Unexpected production maintenance response');};
await probe(401);
if(acceptedBackup){
 const archiveProof=await remote(`(async()=>{const fs=require('node:fs/promises'),{createHash}=require('node:crypto');const file='/app/backup-volume/production-backups/database-only/${acceptedBackup.fileName}',bytes=await fs.readFile(file);const matched=bytes.length===${acceptedBackup.bytes}&&createHash('sha256').update(bytes).digest('hex')==='${acceptedBackup.sha256}';if(!matched)throw Error('ACCEPTED_BACKUP_CHANGED');console.log('BPA_RELEASE_RESULT '+JSON.stringify({matched,scope:'database-only',sha256:'${acceptedBackup.sha256}'}));})().catch(()=>{console.log('BPA_RELEASE_RESULT '+JSON.stringify({matched:false}));process.exitCode=1;});`);
 if(archiveProof.matched!==true)throw Error('Accepted database backup archive not confirmed');
 log({acceptedDatabaseBackup:true,sha256:acceptedBackup.sha256,independent:true,objectsIncluded:false});
}
// Verify and transfer unchanged public software dependencies while users can
// still work. Backup, request drain and migration gates remain below.
const {prepareOfflineDependencies}=await import('./lib/liara-offline-dependencies.mjs');
// Dependency preparation is gated below before any maintenance mutation.

if(!reviewedReleaseVersion(artifact.version)||!/^[a-f0-9]{40}$/.test(artifact.commit||''))throw Error('Reviewed release identity required');
if(JSON.parse(await fs.readFile(path.join(stage,'private-config.json'),'utf8')).version!==artifact.version)throw Error('Reviewed release version differs from prepared code');
const setEnabled=async value=>{vars.set('BPA_PRODUCTION_ENABLED',value);await api('/v1/projects/update-envs',{method:'POST',body:{project:liaraApp,variables:[...vars].map(([key,value])=>({key,value}))}});await api('/v1/projects/'+liaraApp+'/actions/restart',{method:'POST'});};
const wait=async status=>{for(let n=0;n<45;n++){try{await probe(status);return;}catch{ /* best-effort: failure is intentionally ignored */ }await new Promise(r=>setTimeout(r,2000));}throw Error('Production state transition timed out; inspect before retrying');};
const receipt=path.join(output,'code-publication-status.json');
// Current provider metadata supplies the cap. A newest-first release page must
// reach yesterday; otherwise today's count is incomplete and maintenance is refused.
const oldVersion=reviewedCurrentRecoveryBaseline.version;
// The already-paid bundle includes this supported builder; runtime stays in Iran.
const buildLocation=artifact.version==='0.25.1'?'germany':'iran';
const preflight=await safePublicationPreflight({checkpoint:haltCheckpoint,
 inspectHealthy:async()=>{await probe(401);return remote(recoveryProofScript({expectedVersion:oldVersion,enabled:'1'}));},
 checkQuota:async()=>{const me=await api('/v1/me'),{project:quotaProject}=await api('/v1/projects/'+liaraApp),history=await api('/v1/projects/'+liaraApp+'/releases');const bundle=me?.plans?.projectBundlePlans?.[quotaProject.planID]?.[quotaProject.bundlePlanID];if(buildLocation==='germany'&&bundle?.germanyBuilder!==true)throw Error('INCLUDED_GERMANY_BUILDER_REQUIRED');return assertRollbackCapacity(assertMaintenanceQuota({project:quotaProject,maxDaily:bundle?.maxDeploymentCountInDay,releases:history?.releases}));},
 prepare:()=>prepareOfflineDependencies({stage,remote,log})
});
log({maintenanceQuotaPreflight:preflight.quota,siteInterrupted:false});
const snapshot=await snapshotStage(stage);
// Refuse oversized immutable-intent operations while the old site is still live.
if(acceptedBackup){const preview=createIntent({version:artifact.version,commit:artifact.commit,hashes:snapshot.hashes,backup:acceptedBackup});for(const script of [persistIntentScript(preview),verifyIntentScript(preview.id),finalizeIntentScript(preview.id,{version:artifact.version})])liaraMaintenanceCommand(script);}
const oldProof=preflight.before;
if(oldProof.verified!==true||oldProof.version!==oldVersion||oldProof.commit!==reviewedCurrentRecoveryBaseline.commit)throw Error('Independent old-runtime proof required before maintenance');
await fs.writeFile(path.join(output,'code-premaintenance-proof.json'),JSON.stringify(oldProof,null,2));
await fs.writeFile(receipt,JSON.stringify({version:artifact.version,maintenanceRequested:true,active:false,at:new Date().toISOString()}));
let finalizationStarted=false,deployDispatched=false;
try{
await setEnabled('0');await wait(503);
// Drain requests from the former instance; avoid overlapping SQLite writers.
await new Promise(r=>setTimeout(r,90000));
const backup=acceptedBackup||await remote(selectedBackupScript);if(backup.restored!==true)throw Error('Verified predeployment backup required');
await fs.writeFile(path.join(output,'code-predeployment-backup.json'),JSON.stringify(backup,null,2));
if(artifact.version==='0.25.0'){
 const {downloadAndVerifyPredeployBackup}=await import('./lib/liara-independent-predeploy-backup.mjs');
 const independent=await downloadAndVerifyPredeployBackup({backup,remote,encryptionKey:vars.get('BPA_BACKUP_ENCRYPTION_KEY'),directory:path.join(output,'independent-predeploy')});
 if(independent.proof?.independent!==true||independent.proof.restored!==true||independent.proof.sha256!==backup.sha256)throw Error('Independent predeployment restore required; production was not deployed');
 await fs.writeFile(path.join(output,'code-predeployment-independent-backup.json'),JSON.stringify(independent,null,2),{mode:0o600});
 log({independentBackupVerified:true,sha256:backup.sha256,tables:independent.proof.tables,objects:independent.proof.objects});
}
const backupIdentity=acceptedBackup?backup.fileName:backup.key;
const prepared=createIntent({version:artifact.version,commit:artifact.commit,hashes:snapshot.hashes,backup});
await persistIntent(path.join(output,'prepared-releases'),prepared);
log({preparedIntent:prepared.id,version:artifact.version,commit:artifact.commit});
await persistPreparedIntent({remote,prepared,log});
const run=(cmd,args)=>new Promise((resolve,reject)=>{const child=spawn(cmd,args,{cwd:root,stdio:'inherit',windowsHide:true});child.on('error',()=>reject(Error('Liara deployment process failed')));child.on('exit',code=>code===0?resolve():reject(Error('Liara deployment process failed')));});
// Isolate the named account in CI; do not replace any existing local account.
let account='bpa-erp-migration';
if(process.env.CI==='true'){
 const authFile=path.join(os.homedir(),'.liara-auth.json');try{await fs.access(authFile);throw Error('Unexpected existing CI Liara authentication file');}catch(e){if(e.code!=='ENOENT')throw e;}
 await fs.writeFile(authFile,JSON.stringify({accounts:{[account]:{api_token:token}}}),{mode:0o600});
}
await assertStageFrozen(stage,snapshot);
deployDispatched=true;
await run(process.execPath,[path.join(root,'deployment/liara-tools/node_modules/@liara/cli/bin/run.js'),'deploy','--account',account,'--app',liaraApp,'--platform','docker','--path',stage,'--port','3000','--disks','erp-production:/app/data','--disks','erp-data:/app/backup-volume','--build-location',buildLocation,'--no-app-logs','--message','Verified code-only ERP release '+artifact.version]);
await assertStageFrozen(stage,snapshot);
await verifyWithRetries({remote,script:verifyIntentScript(prepared.id),log});
await wait(503);
// Reverify intended hashes, apply guarded migrations, check SQL and persist receipt.
finalizationStarted=true;
const migrations=await remote(finalizeIntentScript(prepared.id,['0.25.0','0.25.1'].includes(artifact.version)?{version:artifact.version}:undefined));
if(migrations.verified!==true||migrations.intent!==prepared.id||migrations.backup!==backupIdentity)throw Error('Release migrations not confirmed; maintenance retained');
await fs.writeFile(path.join(output,'code-release-migrations.json'),JSON.stringify({version:artifact.version,...migrations,backup:backupIdentity,at:new Date().toISOString()},null,2));
await setEnabled('1');await wait(401);
await fs.writeFile(receipt,JSON.stringify({version:artifact.version,active:true,codeOnly:true,backup:backupIdentity,at:new Date().toISOString()},null,2));
console.log(JSON.stringify({version:artifact.version,active:true,codeOnly:true,backupVerified:true}));
}catch(error){
 // Only failures before CLI dispatch can recover automatically. A failed CLI
 // response cannot prove a provider rollout is terminal; inspection is required.
 const recovery=await recoverOldRuntime({before:oldProof,finalizationStarted,deployDispatched,log,readCurrent:async()=>{
  const proof=await remote(recoveryProofScript({expectedVersion:oldVersion,enabled:'0'}));
  await fs.writeFile(path.join(output,'code-recovery-proof.json'),JSON.stringify(proof,null,2));return proof;
 },enable:async()=>{await setEnabled('1');await wait(401);}});
 await fs.writeFile(receipt,JSON.stringify({version:artifact.version,active:false,failed:true,recovery,at:new Date().toISOString()},null,2));
 throw error;
}
