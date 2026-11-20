// Exercises the actual independent process and a disposable real-data copy.
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {randomBytes} from 'node:crypto';
import assert from 'node:assert/strict';
import {SqliteBinding} from '../deployment/node-host/sqlite.mjs';
const root=fileURLToPath(new URL('../',import.meta.url)),output=path.join(root,'output/liara-migration');
const data=await fs.mkdtemp(path.join(output,'restart-test-')),context=path.join(output,'copy-context');
const access=JSON.parse(await fs.readFile(path.join(output,'copy-access.private.json'),'utf8'));
const base='http://127.0.0.1:63391';let child;
async function start(){
 const wrapper="import './server.mjs';process.on('message',message=>{if(message==='migration-test-metrics')process.send({memory:process.memoryUsage(),resources:process.resourceUsage()});});";
 child=spawn(process.execPath,['--input-type=module','-e',wrapper],{cwd:context,env:{...process.env,PORT:'63391',PUBLIC_ORIGIN:base,BPA_ENVIRONMENT:'liara-copy',BPA_DATA_DIR:data},stdio:['ignore','pipe','pipe','ipc'],windowsHide:true});
 let errors='';child.stderr.on('data',chunk=>{errors+=chunk.toString();});
 for(let i=0;i<40;i++){
  if(child.exitCode!==null)throw Error('Independent process failed to start: '+errors.slice(0,400));
  try{const response=await fetch(base+'/healthz',{signal:AbortSignal.timeout(1000)});if(response.status===200)return;}catch{ /* best-effort: failure is intentionally ignored */ }
  await new Promise(resolve=>setTimeout(resolve,200));
 }
 throw Error('Independent process did not become healthy');
}
async function stop(){if(!child||child.exitCode!==null)return;const exit=once(child,'exit');child.kill('SIGTERM');await exit;}
try{
 await start();
 const gate=await fetch(base+'/migration-access',{method:'POST',body:new URLSearchParams({token:access.token}),redirect:'manual'});assert.equal(gate.status,303);
 const session=randomBytes(32).toString('hex'),db=new SqliteBinding(path.join(data,'runtime/erp.sqlite'));
 await db.prepare("INSERT INTO app_sessions(id,user_id,expires_at) VALUES(?,'usr-milad-zamani',datetime('now','+1 hour'))").bind(session).run();db.close();
 const cookie=gate.headers.getSetCookie()[0].split(';')[0]+'; bpa_session='+session;
 assert.equal((await fetch(base+'/api/auth/me',{headers:{cookie}})).status,200);
 const durations=[],targets=['/api/catalog','/api/purchase-requests','/api/finance','/api/module-records'];
 const loadStart=performance.now();
 await Promise.all(Array.from({length:8},async(_unused,client)=>{for(let index=0;index<10;index++){const at=performance.now(),response=await fetch(base+targets[(index+client)%targets.length],{headers:{cookie}});await response.arrayBuffer();assert.equal(response.status,200);durations.push(performance.now()-at);}}));
 const loadMs=Math.round(performance.now()-loadStart),metricsPromise=once(child,'message');child.send('migration-test-metrics');const [metrics]=await metricsPromise;
 durations.sort((a,b)=>a-b);const load={clients:8,requests:durations.length,failures:0,elapsedMs:loadMs,p95Ms:Math.round(durations[Math.ceil(durations.length*.95)-1]),peakRssMb:Math.round(metrics.resources.maxRSS/1024),scope:'local Windows process; not Liara capacity acceptance'};
 await stop();await start();
 assert.equal((await fetch(base+'/api/auth/me',{headers:{cookie}})).status,200,'Existing session lost on process restart');
 assert.equal((await fetch(base+'/api/purchase-requests',{headers:{cookie}})).status,200);
 const report={actualProcess:true,sameSessionSurvivesRestart:true,copyOnly:true,productionMutated:false,load,at:new Date().toISOString()};
 await fs.writeFile(path.join(output,'local-process-restart.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report));
}finally{await stop();}
