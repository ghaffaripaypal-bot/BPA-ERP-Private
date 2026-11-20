// Initial production cutover only. Normal code-only releases use a separate receipt.
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {fileURLToPath} from 'node:url';
import {spawn} from 'node:child_process';
import {createHash} from 'node:crypto';
import {requireCutoverAcceptance} from './lib/liara-cutover-gates.mjs';
const root=fileURLToPath(new URL('../',import.meta.url)),output=path.join(root,'output/liara-migration');
if(process.argv.length!==3||!/^bpa-erp-production-[a-zA-Z0-9]+\.zip$/.test(process.argv[2]||''))throw Error('One reviewed production cutover archive required');
const proof=JSON.parse(await fs.readFile(path.join(output,'cutover-acceptance.json'),'utf8'));
const frozen=requireCutoverAcceptance(proof);
const source=JSON.parse(await fs.readFile(path.join(output,'production-package-source.json'),'utf8'));
if(Date.parse(source.sourceFrozenAt)!==frozen)throw Error('Artifact and accepted source freeze do not match');
const archive=path.join(output,process.argv[2]),manifest=JSON.parse(await fs.readFile(path.join(output,'production-artifact.json'),'utf8'));
const sha256=createHash('sha256').update(await fs.readFile(archive)).digest('hex');
if(manifest.archive!==path.basename(archive)||manifest.sha256!==sha256||manifest.containsSeed!==true)throw Error('Reviewed first-cutover artifact mismatch');
for(const origin of ['https://erp.evotecmed.com','https://kavkanabadi.site']){
 const response=await fetch(origin+'/api/auth/me',{signal:AbortSignal.timeout(15000)});
 if(response.status!==503||(await response.json()).code!=='MIGRATION_READ_ONLY')throw Error('Source still accepts API requests; stop cutover');
}
const auth=JSON.parse(await fs.readFile(path.join(os.homedir(),'.liara-auth.json'),'utf8')).accounts['bpa-erp-migration'];
const response=await fetch('https://api.liara.ir/v1/projects/bpa-erp-copy-20261015',{headers:{Authorization:'Bearer '+auth.api_token},signal:AbortSignal.timeout(20000)});if(!response.ok)throw Error('Cannot verify destination settings');
const {project}=await response.json(),variables=new Map(project.envs.map(row=>[row.key,row.value]));
if(project.scale!==1||variables.get('BPA_ENVIRONMENT')!=='liara-production'||variables.get('BPA_PRODUCTION_ENABLED')!=='0')throw Error('Single writer production maintenance settings required');
const stage=path.join(output,'deploy-production-'+Date.now());
const run=(binary,args)=>new Promise((resolve,reject)=>{const child=spawn(binary,args,{cwd:root,stdio:'inherit',windowsHide:true});child.on('error',()=>reject(Error('Deployment process failed')));child.on('exit',code=>code===0?resolve():reject(Error('Deployment step failed')));});
await run('python',['-X','utf8',path.join(root,'scripts/stage-liara-copy.py'),archive,stage]);
if(JSON.parse(await fs.readFile(path.join(stage,'private-config.json'),'utf8')).origin!=='https://erp.evotecmed.com')throw Error('Production origin mismatch');
await run(process.execPath,[path.join(root,'deployment/liara-tools/node_modules/@liara/cli/bin/run.js'),'deploy','--account','bpa-erp-migration','--app','bpa-erp-copy-20261015','--platform','docker','--path',stage,'--port','3000','--disks','erp-production:/app/data','--disks','erp-data:/app/backup-volume','--build-location','germany','--no-app-logs','--message','Fresh frozen production snapshot; maintenance until DNS and TLS acceptance']);
const probe='https://bpa-erp-copy-20261015.liara.run';let healthy=false;
for(let attempt=0;attempt<20;attempt++){
 try{const r=await fetch(probe+'/healthz',{signal:AbortSignal.timeout(10000)});if(r.status===200&&(await r.json()).environment==='liara-production'){healthy=true;break;}}catch{ /* best-effort: failure is intentionally ignored */ }
 await new Promise(resolve=>setTimeout(resolve,2000));
}
if(!healthy)throw Error('Production maintenance container not healthy');
const maintenance=await fetch(probe+'/api/auth/me',{signal:AbortSignal.timeout(15000)});
if(maintenance.status!==503||(await maintenance.json()).code!=='MIGRATION_MAINTENANCE')throw Error('Destination API is not in maintenance');
await fs.writeFile(path.join(output,'production-maintenance-deployed.json'),JSON.stringify({sha256,version:manifest.version,productionEnabled:false,dnsChanged:false,at:new Date().toISOString()},null,2));
console.log('Fresh production data deployed in maintenance. DNS, TLS and activation are separate acceptance steps.');
