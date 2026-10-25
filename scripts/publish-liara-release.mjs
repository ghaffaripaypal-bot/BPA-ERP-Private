// Normal releases only. Bounded migrations run after backup in maintenance.
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {spawn} from 'node:child_process';
import {createRequire} from 'node:module';
import {liaraToken,liaraApi,liaraApp} from './lib/liara-api.mjs';
import {liaraMaintenanceCommand} from './lib/liara-maintenance-command.mjs';
import {releaseMigrations} from '../deployment/node-host/release-migrations.mjs';
const root=fileURLToPath(new URL('../',import.meta.url)),output=path.join(root,'output/liara-migration');
const active=JSON.parse(await fs.readFile(path.join(root,'deployment/active-platform.json'),'utf8'));
if(active.platform!=='liara'||active.app!==liaraApp||active.origin!=='https://erp.evotecmed.com'||active.cutoverAccepted!==true)throw Error('Accepted Liara production required; initial migration is a separate operation');
const artifact=JSON.parse(await fs.readFile(path.join(output,'code-release.json'),'utf8'));
if(artifact.containsSeed!==false||artifact.app!==liaraApp||!/^deploy-release-\d+$/.test(artifact.stage))throw Error('Reviewed code-only artifact required');
const stage=path.join(output,artifact.stage);try{await fs.access(path.join(stage,'seed'));throw Error('Code releases must never contain factory seed');}catch(e){if(e.code!=='ENOENT')throw e;}
const require=createRequire(new URL('../deployment/liara-tools/package.json',import.meta.url)),WebSocket=require('ws');
const token=await liaraToken(),api=liaraApi(token),{project}=await api('/v1/projects/'+liaraApp),vars=new Map(project.envs.map(x=>[x.key,x.value]));
if(project.scale!==1||vars.get('BPA_ENVIRONMENT')!=='liara-production'||vars.get('BPA_PRODUCTION_ENABLED')!=='1')throw Error('One active Liara production instance required');
const probe=async(status)=>{const r=await fetch(active.origin+'/api/auth/me',{signal:AbortSignal.timeout(15000)});if(r.status!==status)throw Error('Production API state not confirmed');if(status===503&&(await r.json()).code!=='MIGRATION_MAINTENANCE')throw Error('Unexpected production maintenance response');};
await probe(401);
// Verify and transfer unchanged public software dependencies while users can
// still work. Backup, request drain and migration gates remain below.
const {prepareOfflineDependencies}=await import('./lib/liara-offline-dependencies.mjs');
await prepareOfflineDependencies({stage,remote,log:value=>console.log(JSON.stringify(value))});
const setEnabled=async value=>{vars.set('BPA_PRODUCTION_ENABLED',value);await api('/v1/projects/update-envs',{method:'POST',body:{project:liaraApp,variables:[...vars].map(([key,value])=>({key,value}))}});await api('/v1/projects/'+liaraApp+'/actions/restart',{method:'POST'});};
const wait=async status=>{for(let n=0;n<45;n++){try{await probe(status);return;}catch{}await new Promise(r=>setTimeout(r,2000));}throw Error('Production state transition timed out; inspect before retrying');};
const receipt=path.join(output,'code-publication-status.json');
await fs.writeFile(receipt,JSON.stringify({version:artifact.version,maintenanceRequested:true,active:false,at:new Date().toISOString()}));
await setEnabled('0');await wait(503);
// Drain requests from the former instance; avoid overlapping SQLite writers.
await new Promise(r=>setTimeout(r,90000));
async function remote(script){
 const url=new URL('wss://api.iran.liara.ir/v1/exec');url.search=new URLSearchParams({token,cmd:liaraMaintenanceCommand(script),project_id:liaraApp,teamID:''}).toString();
 const chunks=[];let bytes=0;
 await new Promise((resolve,reject)=>{
  const ws=new WebSocket(url,{handshakeTimeout:15000,family:4}),timer=setTimeout(()=>{ws.terminate();reject(Error('Deployment verification timed out'));},120000);
  // Match the official CLI: the exec bridge needs one second before start.
 ws.on('open',async()=>{await new Promise(r=>setTimeout(r,1000));if(ws.readyState===WebSocket.OPEN)ws.send(JSON.stringify({action:'start',cols:120,rows:30}));});
  ws.on('message',data=>{
   bytes+=data.length;if(bytes>1024*1024){ws.terminate();reject(Error('Private deployment verification output exceeded limit'));return;}
   chunks.push(data.toString());const result=chunks.join('').match(/BPA_RELEASE_RESULT (\{[^\r\n]+\})[\r\n]/);
   if(result){try{JSON.parse(result[1]);ws.close();}catch{}}
  });
  ws.on('error',()=>{clearTimeout(timer);reject(Error('Private deployment verification failed'));});
  ws.on('close',()=>{clearTimeout(timer);resolve();});
 });
 const match=chunks.join('').match(/BPA_RELEASE_RESULT (\{[^\r\n]+\})/);if(!match)throw Error('Private deployment check did not return a result');return JSON.parse(match[1]);
}

const backupScript=`(async()=>{if(process.getuid()===0){process.setgroups([]);process.setgid(1000);process.setuid(1000);}if(process.env.BPA_ENVIRONMENT!=='liara-production'||process.env.BPA_PRODUCTION_ENABLED!=='0')throw Error('Maintenance required');const fs=require('node:fs/promises'),path=require('node:path');const {SqliteBinding}=await import('/app/sqlite.mjs'),{FileBucket}=await import('/app/files.mjs'),{OperationBarrier}=await import('/app/barrier.mjs'),{createFullBackup}=await import('/app/backup.mjs'),{packEncryptedBackup,restoreEncryptedBackup}=await import('/app/cloud-backups.mjs'),{SeparateDiskBackupStore,requireSeparateMount}=await import('/app/disk-backups.mjs');await requireSeparateMount('/app/data','/app/backup-volume');const db=new SqliteBinding('/app/data/runtime/erp.sqlite'),bucket=new FileBucket('/app/data/runtime/objects');await bucket.init();const dir='/app/data/backup-work/job-'+require('node:crypto').randomUUID();await fs.mkdir(dir,{recursive:true,mode:0o700});try{const summary=await createFullBackup({db,bucket,barrier:new OperationBarrier(),directory:path.join(dir,'snapshot')});const archive=path.join(dir,'full.bpaenc');await packEncryptedBackup(path.join(dir,'snapshot'),archive,process.env.BPA_BACKUP_ENCRYPTION_KEY);const store=new SeparateDiskBackupStore('/app/backup-volume/production-backups'),key='full/production/predeploy-'+new Date().toISOString().replaceAll(':','-')+'.bpaenc',saved=await store.upload(archive,key);await store.download(key,path.join(dir,'download.bpaenc'));const restored=await restoreEncryptedBackup(path.join(dir,'download.bpaenc'),path.join(dir,'restored'),process.env.BPA_BACKUP_ENCRYPTION_KEY,saved.sha256);if(!restored.ok)throw Error('Predeployment restore failed');await store.retainPredeployment(3);console.log('BPA_RELEASE_RESULT '+JSON.stringify({...summary,...saved,restored:true}));}finally{db.close();}})().catch(()=>{process.exitCode=1;});`;
const backup=await remote(backupScript);if(backup.restored!==true)throw Error('Verified predeployment backup required');
await fs.writeFile(path.join(output,'code-predeployment-backup.json'),JSON.stringify(backup,null,2));
const run=(cmd,args)=>new Promise((resolve,reject)=>{const child=spawn(cmd,args,{cwd:root,stdio:'inherit',windowsHide:true});child.on('error',()=>reject(Error('Liara deployment process failed')));child.on('exit',code=>code===0?resolve():reject(Error('Liara deployment process failed')));});
// Isolate the named account in CI; do not replace any existing local account.
let account='bpa-erp-migration';
if(process.env.CI==='true'){
 const authFile=path.join(os.homedir(),'.liara-auth.json');try{await fs.access(authFile);throw Error('Unexpected existing CI Liara authentication file');}catch(e){if(e.code!=='ENOENT')throw e;}
 await fs.writeFile(authFile,JSON.stringify({accounts:{[account]:{api_token:token}}}),{mode:0o600});
}
await run(process.execPath,[path.join(root,'deployment/liara-tools/node_modules/@liara/cli/bin/run.js'),'deploy','--account',account,'--app',liaraApp,'--platform','docker','--path',stage,'--port','3000','--disks','erp-production:/app/data','--disks','erp-data:/app/backup-volume','--build-location','iran','--no-app-logs','--message','Verified code-only ERP release '+artifact.version]);
const hashes={};for(const name of ['server.mjs','jobs.mjs','drive-backups.mjs','routes.mjs','application-jobs.mjs','private-config.json','public/index.html','release-migrations.mjs',...releaseMigrations.map(m=>'release-migrations/'+m.file)])hashes[name]=createHash('sha256').update(await fs.readFile(path.join(stage,name))).digest('hex');
let matched=false;
for(let n=0;n<30;n++){
 try{const result=await remote(`(async()=>{const fs=require('node:fs/promises'),c=require('node:crypto');if(process.env.BPA_PRODUCTION_ENABLED!=='0')throw Error('Maintenance required');const expected=${JSON.stringify(hashes)};for(const [name,hash]of Object.entries(expected))if(c.createHash('sha256').update(await fs.readFile('/app/'+name)).digest('hex')!==hash)throw Error('Artifact mismatch');console.log('BPA_RELEASE_RESULT '+JSON.stringify({matched:true}));})().catch(()=>{process.exitCode=1;});`);if(result.matched){matched=true;break;}}catch{}
 await new Promise(r=>setTimeout(r,2000));
}
if(!matched)throw Error('Actual running container did not match artifact; maintenance retained');
await wait(503);
// The new host is verified and requests are drained. Apply custody only here,
// never on ordinary startup. A failed migration retains maintenance.
const migrations=await remote(`(async()=>{if(process.getuid()===0){process.setgroups([]);process.setgid(1000);process.setuid(1000);}const {SqliteBinding}=await import('/app/sqlite.mjs'),{applyPublisherReleaseMigrations}=await import('/app/release-migrations.mjs');const db=new SqliteBinding('/app/data/runtime/erp.sqlite');try{const result=await applyPublisherReleaseMigrations(db.database,{environment:process.env.BPA_ENVIRONMENT,productionEnabled:process.env.BPA_PRODUCTION_ENABLED,backupVerified:${backup.restored===true}});const required=${JSON.stringify(releaseMigrations.map(m=>m.id))};for(const id of required)if(!db.database.prepare('SELECT 1 FROM host_schema_updates WHERE id=?').get(id))throw Error('Release migration missing');const fs=await import('node:fs/promises');await fs.mkdir('/app/data/maintenance/release-receipts',{recursive:true,mode:0o700});await fs.writeFile('/app/data/maintenance/release-receipts/'+${JSON.stringify(artifact.version)}+'.json',JSON.stringify({version:${JSON.stringify(artifact.version)},commit:${JSON.stringify(artifact.commit||'')},backup:${JSON.stringify(backup)},migrations:required,artifactHashes:${JSON.stringify(hashes)},verified:true,at:new Date().toISOString()}),{mode:0o600});console.log('BPA_RELEASE_RESULT '+JSON.stringify({...result,verified:true}));}finally{db.close();}})().catch(()=>{process.exitCode=1;});`);
if(migrations.verified!==true)throw Error('Release migrations not confirmed; maintenance retained');
await fs.writeFile(path.join(output,'code-release-migrations.json'),JSON.stringify({version:artifact.version,...migrations,backup:backup.key,at:new Date().toISOString()},null,2));
await setEnabled('1');await wait(401);
await fs.writeFile(receipt,JSON.stringify({version:artifact.version,active:true,codeOnly:true,backup:backup.key,at:new Date().toISOString()},null,2));
console.log(JSON.stringify({version:artifact.version,active:true,codeOnly:true,backupVerified:true}));
