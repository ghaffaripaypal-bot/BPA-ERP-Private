// A narrow publisher for the isolated copy only. It cannot target production.
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawn} from 'node:child_process';
import {createHash} from 'node:crypto';
const root=fileURLToPath(new URL('../',import.meta.url)),output=path.join(root,'output/liara-migration');
const backupTest=process.argv[3]==='--with-backup-test-disk';
if(process.argv.length!==(backupTest?4:3)||!/^bpa-erp-copy-20261015(?:-[a-zA-Z0-9]+)?\.zip$/.test(process.argv[2]||''))throw Error('Provide one reviewed, private copy archive filename');
const archive=path.join(output,process.argv[2]),stage=path.join(output,'deploy-'+Date.now());
const run=(binary,args,options={})=>new Promise((resolve,reject)=>{const child=spawn(binary,args,{cwd:root,stdio:'inherit',windowsHide:true,...options});child.on('error',reject);child.on('exit',code=>code===0?resolve():reject(Error('Deployment step failed with exit '+code)));});
const hash=createHash('sha256').update(await fs.readFile(archive)).digest('hex');
console.log(JSON.stringify({target:'bpa-erp-copy-20261015',archiveSha256:hash,production:false}));
await run('python',['-X','utf8',path.join(root,'scripts/stage-liara-copy.py'),archive,stage]);
const config=JSON.parse(await fs.readFile(path.join(stage,'private-config.json'),'utf8'));
if(config.origin!=='https://bpa-erp-copy-20261015.liara.run')throw Error('Copy origin mismatch');
await run(process.execPath,[path.join(root,'deployment/liara-tools/node_modules/@liara/cli/bin/run.js'),'deploy','--account','bpa-erp-migration','--app','bpa-erp-copy-20261015','--platform','docker','--path',stage,'--port','3000','--disks','erp-data:/app/data',...(backupTest?['--disks','erp-production:/app/secondary']:[]),'--build-location','germany','--no-app-logs','--message','Protected real-data copy; no production cutover']);
// CLI release creation and /healthz can precede the container switch. The old
// container has the same environment (and sometimes version); verify its bytes.
const expected={};
for(const name of (await fs.readdir(stage)).filter(name=>name.endsWith('.mjs')))expected[name]=createHash('sha256').update(await fs.readFile(path.join(stage,name))).digest('hex');
expected['public/index.html']=createHash('sha256').update(await fs.readFile(path.join(stage,'public/index.html'))).digest('hex');
const probe=path.join(output,'remote-deploy-verify.private.cjs');
await fs.writeFile(probe,`(async()=>{const fs=require('node:fs/promises'),{createHash}=require('node:crypto'),expected=${JSON.stringify(expected)};let matches=true;for(const [name,hash]of Object.entries(expected)){try{if(createHash('sha256').update(await fs.readFile('/app/'+name)).digest('hex')!==hash)matches=false;}catch{matches=false;}}console.log('BPA_COPY_RESULT '+JSON.stringify({matches}));})()`,{mode:0o600});
let artifactMatches=false;
for(let attempt=0;attempt<6;attempt++){
 await run(process.execPath,[path.join(root,'scripts/liara-copy-exec.mjs'),probe]);
 const result=await fs.readFile(probe.replace(/\.cjs$/,'.result.txt'),'utf8');
 if(/BPA_COPY_RESULT \{"matches":true\}/.test(result)){artifactMatches=true;break;}
 if(attempt<5)await new Promise(resolve=>setTimeout(resolve,5000));
}
if(!artifactMatches)throw Error('Release was created but the running copy artifact does not match');
// Liara can return before routing has finished switching to the new container.
let healthy=false;
for(let attempt=0;attempt<12;attempt++){
 try{
  const response=await fetch(config.origin+'/healthz',{signal:AbortSignal.timeout(10000)});
  if(response.status===200&&(await response.json()).environment==='liara-copy'){healthy=true;break;}
 }catch{/* A brief startup/route transition is retried, never reported as success. */}
 if(attempt<11)await new Promise(resolve=>setTimeout(resolve,2000));
}
if(!healthy)throw Error('Deployment returned but live copy is not healthy');
await fs.writeFile(path.join(output,'api-publication.json'),JSON.stringify({app:'bpa-erp-copy-20261015',archiveSha256:hash,production:false,runningArtifactHashesMatched:true,verifiedAt:new Date().toISOString()},null,2));
console.log('Copy deployment and public health verified. Authenticated acceptance remains separate.');
