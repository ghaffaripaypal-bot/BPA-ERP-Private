// Explicit maintenance recovery only. The expected digest comes from the original
// predeployment intent/log, never from hashes read from a running image.
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createRequire} from 'node:module';
import {liaraToken,liaraApi,liaraApp} from './lib/liara-api.mjs';
import {createReleaseRemote} from './lib/liara-release-exec.mjs';
import {loadIntent} from './lib/liara-release-intent.mjs';
import {resumePreparedRelease} from './lib/liara-release-resume.mjs';
if(process.argv.length!==4||process.argv[2]!=='--intent'||!/^[a-f0-9]{64}$/.test(process.argv[3]))throw Error('Explicit --intent SHA256 required from the independent prepared release');
const intent=process.argv[3],root=fileURLToPath(new URL('../',import.meta.url)),output=path.join(root,'output/liara-migration');
const prepared=await loadIntent(path.join(output,'prepared-releases'),intent);
const active=JSON.parse(await fs.readFile(path.join(root,'deployment/active-platform.json'),'utf8'));
if(active.platform!=='liara'||active.app!==liaraApp||active.origin!=='https://erp.evotecmed.com'||active.cutoverAccepted!==true)throw Error('Accepted Liara production required');
const require=createRequire(new URL('../deployment/liara-tools/package.json',import.meta.url)),WebSocket=require('ws'),token=await liaraToken(),api=liaraApi(token),log=value=>console.log(JSON.stringify(value));
const remote=createReleaseRemote({WebSocket,token,log});
const checkProject=async()=>{const {project}=await api('/v1/projects/'+liaraApp),vars=new Map(project.envs.map(x=>[x.key,x.value]));if(project.scale!==1||vars.get('BPA_ENVIRONMENT')!=='liara-production'||vars.get('BPA_PRODUCTION_ENABLED')!=='0')throw Error('One maintenance Liara production instance required');return vars;};
const probe=async status=>{const response=await fetch(active.origin+'/api/auth/me',{signal:AbortSignal.timeout(15000)});if(response.status!==status)throw Error('Production API state not confirmed');if(status===503&&(await response.json()).code!=='MIGRATION_MAINTENANCE')throw Error('Unexpected production maintenance response');};
const setEnabled=async value=>{const vars=await checkProject();vars.set('BPA_PRODUCTION_ENABLED',value);await api('/v1/projects/update-envs',{method:'POST',body:{project:liaraApp,variables:[...vars].map(([key,value])=>({key,value}))}});await api('/v1/projects/'+liaraApp+'/actions/restart',{method:'POST'});};
await checkProject();await probe(503);
// Retain the publisher's request drain even for interrupted recovery.
await new Promise(r=>setTimeout(r,90000));
const verifyIndependentBackup=prepared.version==='0.25.0'?async backup=>{const vars=await checkProject(),{downloadAndVerifyPredeployBackup}=await import('./lib/liara-independent-predeploy-backup.mjs');return downloadAndVerifyPredeployBackup({backup,remote,encryptionKey:vars.get('BPA_BACKUP_ENCRYPTION_KEY'),directory:path.join(output,'independent-resume')});}:undefined;
const migrations=await resumePreparedRelease({intent,verifyIndependentBackup,version:prepared.version==='0.25.0'?prepared.version:undefined,remote,log,assertMaintenance:async()=>{await checkProject();await probe(503);},saveProof:async proof=>{await fs.mkdir(output,{recursive:true});await fs.writeFile(path.join(output,'code-resume-backup.json'),JSON.stringify(proof,null,2),{mode:0o600});},enable:async result=>{await fs.writeFile(path.join(output,'code-release-migrations.json'),JSON.stringify({...result,resumed:true,at:new Date().toISOString()},null,2));await setEnabled('1');}});
let activeConfirmed=false;
for(let n=0;n<45;n++){try{await probe(401);activeConfirmed=true;break;}catch{ /* best-effort: failure is intentionally ignored */ }await new Promise(r=>setTimeout(r,2000));}
if(!activeConfirmed)throw Error('Production enable transition unconfirmed; inspect before retrying');
await fs.writeFile(path.join(output,'code-publication-status.json'),JSON.stringify({version:migrations.version,commit:migrations.commit,intent,active:true,codeOnly:true,resumed:true,backup:migrations.backup,at:new Date().toISOString()},null,2));
log({version:migrations.version,commit:migrations.commit,intent,active:true,resumed:true});
