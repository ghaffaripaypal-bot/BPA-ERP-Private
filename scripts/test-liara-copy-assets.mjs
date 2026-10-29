import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
const root=fileURLToPath(new URL('../',import.meta.url)),output=path.join(root,'output/liara-migration'),directory=path.join(output,'copy-context/public');
const access=JSON.parse(await fs.readFile(path.join(output,'copy-access.private.json'),'utf8'));
assert.equal(access.origin,'https://bpa-erp-copy-20261015.liara.run');
const base=access.origin,requests=[],report={environment:'liara-copy',productionMutated:false,at:new Date().toISOString()};
async function request(target,options={}){const at=performance.now(),response=await fetch(base+target,{redirect:'manual',signal:AbortSignal.timeout(20000),...options});requests.push({path:target.split('?')[0],status:response.status,ms:Math.round(performance.now()-at)});return response;}
try{
 const health=await request('/healthz');assert.equal(health.status,200);assert.equal((await health.json()).environment,'liara-copy');
 assert.equal((await request('/')).status,303);assert.equal((await request('/api/auth/me')).status,401);
 const gate=await request('/migration-access',{method:'POST',body:new URLSearchParams({token:access.token})});assert.equal(gate.status,303);
 const cookie=gate.headers.getSetCookie()[0].split(';')[0],headers={Cookie:cookie,'Cache-Control':'no-cache'};
 assert.equal((await request('/api/auth/me',{headers})).status,401,'Gate must not bypass ERP login');
 assert.equal((await request('/api/auth/pin-recovery',{method:'POST',headers,body:'{}'})).status,403);
 for(const name of ['/private-config.json','/seed/source.sqlite','/server.mjs','/data/runtime/erp.sqlite','/.env'])assert.equal((await request(name,{headers})).status,404);
 const files=[];async function walk(folder){for(const item of await fs.readdir(folder,{withFileTypes:true})){const file=path.join(folder,item.name);if(item.isDirectory())await walk(file);else if(/\.(?:js|css|ttf|png)$/.test(file))files.push(file);}}await walk(directory);
 const batches=[];
 for(let round=0;round<5;round++){
  const at=performance.now();
  for(let i=0;i<files.length;i+=6)await Promise.all(files.slice(i,i+6).map(async file=>{const target='/'+path.relative(directory,file).split(path.sep).join('/');const response=await request(target,{headers});assert.equal(response.status,200);const bytes=Buffer.from(await response.arrayBuffer()),expected=await fs.readFile(file);assert.equal(createHash('sha256').update(bytes).digest('hex'),createHash('sha256').update(expected).digest('hex'));}));
  batches.push(Math.round(performance.now()-at));
 }
 Object.assign(report,{ok:true,files:files.length,rounds:5,completed:files.length*5,batchMs:batches});
}catch(error){report.ok=false;report.error=error.message;process.exitCode=1;}
finally{await fs.writeFile(path.join(output,'live-assets.json'),JSON.stringify({...report,requests},null,2));console.log(JSON.stringify(report));}
