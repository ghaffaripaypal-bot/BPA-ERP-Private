import fs from 'node:fs/promises';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {createRequire} from 'node:module';
import {identity,sha256,assertProvider} from './publish-manager-overview-contract.mjs';
import {readBoundLock,releaseBoundLock} from './publish-manager-overview-execution.mjs';

const remoteLock='/app/data/maintenance/code-only-publication.lock';
const localLock='C:/Users/milad/Documents/BPA ERP/output/production-publication.lock';
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const wrap=body=>`(async()=>{${body}})().catch(()=>{console.log('BPA_RELEASE_RESULT '+JSON.stringify({failed:true}));process.exitCode=1;});`;
const remoteLockReader=`const fs=require('node:fs/promises'),C=require('node:fs').constants,h=v=>require('node:crypto').createHash('sha256').update(v).digest('hex');async function bound(file,expected){const first=await fs.lstat(file);if(!first.isFile()||first.isSymbolicLink()||await fs.realpath(file)!==file)throw Error('TYPE');const handle=await fs.open(file,C.O_RDONLY|C.O_NOFOLLOW);try{const s=await handle.stat(),bytes=await handle.readFile(),last=await fs.lstat(file),r=JSON.parse(bytes);if(!s.isFile()||last.isSymbolicLink()||s.uid!==1000||s.gid!==1000||(s.mode&511)!==384||s.nlink!==1||first.dev!==s.dev||first.ino!==s.ino||first.size!==s.size||s.dev!==last.dev||s.ino!==last.ino||s.size!==last.size||s.mtimeMs!==last.mtimeMs||s.ctimeMs!==last.ctimeMs||await fs.realpath(file)!==file)throw Error('STABILITY');for(const key of ['id','commit','version'])if(r[key]!==expected[key])throw Error('OWNER');return {dev:s.dev,ino:s.ino,uid:s.uid,gid:s.gid,size:s.size,sha256:h(bytes),record:r};}finally{await handle.close();}}`;

/** Adapter performs no I/O until an operation is called by the tested engine. */
export function createManagerPublicationOps({directory,intent,id,helpers,frozen,baselineProof}){
 const expected={id,version:intent.version,commit:intent.source.commit};
 let context;
 const current=async()=>{context=await helpers.context({publicationCapacity:true});return context;};
 const remote=async body=>{const c=context??await current(),r=await c.remote(wrap(body));if(r?.failed===true)throw Error('MANAGER_REMOTE_OPERATION_FAILED');return r;};
 const once=(name,value)=>fs.writeFile(path.join(directory,name+'.json'),JSON.stringify({...value,at:new Date().toISOString()},null,2)+'\n',{flag:'wx',mode:0o600});
 const read=async name=>JSON.parse(await fs.readFile(path.join(directory,name+'.json'),'utf8'));
 async function maintenance(){const r=await remote(`const fs=require('node:fs/promises');let exists=false;try{await fs.lstat('/app/data/maintenance.json');exists=true;}catch(e){if(e.code!=='ENOENT')throw e;}console.log('BPA_RELEASE_RESULT '+JSON.stringify({exists}));`);if(r.exists!==false)throw Error('MANAGER_MAINTENANCE_ACTIVE');}
 async function ownedLocks(binding){const local=await readBoundLock(localLock,expected),other=await remote(remoteLockReader+`const b=await bound(${JSON.stringify(remoteLock)},${JSON.stringify(expected)});console.log('BPA_RELEASE_RESULT '+JSON.stringify(b));`);if(!same(local,binding.local)||!same(other,binding.remote))throw Error('MANAGER_BOUND_LOCK_CHANGED');return {local,remote:other};}
 async function preflight({ownedLock,binding}){
  const c=await current();
  if(ownedLock){await ownedLocks(binding);await maintenance();assertProvider(c.provider,intent.baseline.provider,{localLock:false,remoteLock:false,maintenance:false});}
  else await baselineProof(c);
  if(c.history.releases.some(r=>r.message==='BPA04150 '+intent.source.commit))throw Error('MANAGER_EXISTING_RELEASE_NO_DISPATCH_RETRY');
 }
 async function acquireLocks(){
  const lock={...expected,createdAt:new Date().toISOString()};await fs.mkdir(path.dirname(localLock),{recursive:true});await fs.writeFile(localLock,JSON.stringify(lock),{flag:'wx',mode:0o600});const local=await readBoundLock(localLock,expected);
  const other=await remote(remoteLockReader+`if(process.getuid()===0){process.setgroups([]);process.setgid(1000);process.setuid(1000);}if(process.getuid()!==1000||process.getgid()!==1000)throw Error('SERVICE_UID');const pid=await fs.readFile('/proc/1/status','utf8'),uid=pid.match(/^Uid:\\s+(\\d+)/m),gid=pid.match(/^Gid:\\s+(\\d+)/m);if(!uid||!gid||+uid[1]!==1000||+gid[1]!==1000)throw Error('OBSERVED_SERVICE_UID');await fs.mkdir('/app/data/maintenance',{recursive:true,mode:0o700});await fs.writeFile(${JSON.stringify(remoteLock)},${JSON.stringify(JSON.stringify(lock))},{flag:'wx',mode:0o600});console.log('BPA_RELEASE_RESULT '+JSON.stringify(await bound(${JSON.stringify(remoteLock)},${JSON.stringify(expected)})));`);
  return {local,remote:other};
 }
 async function upload(){
  const c=context??await current(),requireCli=createRequire(pathToFileURL(helpers.repo+'/deployment/liara-tools/package.json')),{default:got}=await import(pathToFileURL(requireCli.resolve('got'))),{default:upload}=await import(pathToFileURL(helpers.repo+'/deployment/liara-tools/node_modules/@liara/cli/lib/services/upload.js'));
  const http=got.extend({prefixUrl:'https://api.liara.ir',headers:{Authorization:'Bearer '+c.token},retry:{limit:0},timeout:{request:120000}});const result=await upload(identity.app,http,intent.archive).json();return {sourceID:result.sourceID};
 }
 async function dispatch(sourceID){const c=context??await current(),response=await c.api('/v2/projects/'+identity.app+'/releases',{method:'POST',body:{build:{cache:true,location:'germany'},port:c.provider.config.port,type:c.provider.config.type,message:'BPA04150 '+intent.source.commit,disks:c.provider.config.disks,platformConfig:{},sourceID}}),r=response.release??response;return {releaseId:r._id??r.id??response.releaseID,state:r.state??'SUBMITTED'};}
 async function exactRelease(releaseId){
  context=await helpers.context({publicationCapacity:false});const response=await context.api('/v1/releases/'+releaseId),state=response.release??response;
  if(state.state!=='READY')return {releaseId,state:state.state};
  const records=context.history.releases.filter(r=>r._id===releaseId),message='BPA04150 '+intent.source.commit;
  if(records.length!==1||records[0].state!=='READY'||records[0].message!==message||!/^v\d+$/.test(records[0].tag)||context.history.currentRelease!==releaseId||context.provider.currentRelease!==releaseId||context.history.releases[0]?._id!==releaseId||context.provider.latest.id!==releaseId||context.provider.latest.tag!==records[0].tag||context.provider.latest.message!==message||context.provider.latest.state!=='READY')throw Error('MANAGER_EXACT_RELEASE_IDENTITY');
  for(const key of ['id','_id'])if(state[key]!==undefined&&state[key]!==releaseId)throw Error('MANAGER_RELEASE_STATE_ID');
  if(state.message!==undefined&&state.message!==message||state.tag!==undefined&&state.tag!==records[0].tag)throw Error('MANAGER_RELEASE_STATE_METADATA');
  if(context.provider.configFingerprint!==intent.baseline.provider.configFingerprint||context.provider.envFingerprint!==intent.baseline.provider.envFingerprint)throw Error('MANAGER_POST_CONFIG_ENV_DRIFT');await maintenance();
  return {releaseId,state:'READY',version:intent.version,commit:intent.source.commit,tag:records[0].tag,message};
 }
 async function assets(){
  const privateNames=['public/.assetsignore','public/.vite/manifest.json'],stored=await remote(`const fs=require('node:fs/promises'),C=require('node:fs').constants,h=v=>require('node:crypto').createHash('sha256').update(v).digest('hex'),expected=${JSON.stringify(Object.fromEntries(privateNames.map(n=>[n,intent.files[n]])))},rows=[];for(const[n,d]of Object.entries(expected)){const f='/app/'+n,a=await fs.lstat(f);if(!a.isFile()||a.isSymbolicLink()||await fs.realpath(f)!==f)throw Error('TYPE');const handle=await fs.open(f,C.O_RDONLY|C.O_NOFOLLOW);try{const b=await handle.stat(),bytes=await handle.readFile(),c=await fs.lstat(f);rows.push({path:n,matches:a.dev===b.dev&&a.ino===b.ino&&a.size===b.size&&b.dev===c.dev&&b.ino===c.ino&&b.size===c.size&&b.mtimeMs===c.mtimeMs&&b.ctimeMs===c.ctimeMs&&!c.isSymbolicLink()&&await fs.realpath(f)===f&&h(bytes)===d});}finally{await handle.close();}}console.log('BPA_RELEASE_RESULT '+JSON.stringify({rows}));`);if(!Array.isArray(stored.rows)||stored.rows.length!==2||new Set(stored.rows.map(r=>r.path)).size!==2||stored.rows.some(r=>!privateNames.includes(r.path)||r.matches!==true))throw Error('MANAGER_STORED_METADATA_MISMATCH');const rows=[],names=Object.keys(intent.files).filter(n=>n.startsWith('public/'));let next=0;
  async function worker(){for(;;){const n=names[next++];if(!n)return;try{const r=await fetch(intent.origin+'/'+n.slice(7),{redirect:'manual',headers:{'cache-control':'no-cache'},signal:AbortSignal.timeout(20000)}),body=Buffer.from(await r.arrayBuffer()),hash=sha256(body),privateFile=['public/.assetsignore','public/.vite/manifest.json'].includes(n);rows.push({path:n,status:r.status,sha256:hash,privateMetadata:privateFile,matches:privateFile?r.status===404&&body.length===0&&hash===sha256(Buffer.alloc(0)):r.status===200&&hash===intent.files[n]});}catch{rows.push({path:n,matches:false,error:'ASSET_GET_FAILED'});}}}
  await Promise.all([worker(),worker(),worker(),worker()]);const health=await fetch(intent.origin+'/healthz',{redirect:'manual',signal:AbortSignal.timeout(20000)}),auth=await fetch(intent.origin+'/api/auth/me',{redirect:'manual',signal:AbortSignal.timeout(20000)}),newRoute=await fetch(intent.origin+'/api/manager-overview',{redirect:'manual',signal:AbortSignal.timeout(20000)});
  return {verified:rows.length===names.length&&rows.every(r=>r.matches)&&health.status===200&&auth.status===401&&newRoute.status===401,files:rows,storedMetadata:stored.rows,health:health.status,anonymous:auth.status,anonymousManagerOverview:newRoute.status};
 }
 async function receipt({state,after}){
  const receipt={version:intent.version,commit:intent.source.commit,app:intent.app,intent:id,id,verified:true,codeOnly:true,artifactHashes:intent.files,archiveSha256:intent.archiveSha256,manifestSha256:intent.manifestSha256,backup:intent.backup,backupWaiver:intent.backupWaiver??null,releaseId:state.releaseId,at:new Date().toISOString(),schemaSha256:after.schemaSha256,migrations:after.migrations,sqlMigrationsInvoked:false,productionDatabaseRestored:false},text=JSON.stringify(receipt),digest=sha256(text),file='/app/data/maintenance/release-receipts/'+intent.version+'.json';
  const r=await remote(remoteLockReader+`if(process.getuid()===0){process.setgroups([]);process.setgid(1000);process.setuid(1000);}if(process.getuid()!==1000||process.getgid()!==1000)throw Error('UID');await fs.mkdir('/app/data/maintenance/release-receipts',{recursive:true,mode:0o700});await fs.writeFile(${JSON.stringify(file)},${JSON.stringify(text)},{flag:'wx',mode:0o600});const b=await bound(${JSON.stringify(file)},${JSON.stringify(expected)});console.log('BPA_RELEASE_RESULT '+JSON.stringify({verified:b.sha256===${JSON.stringify(digest)},sha256:b.sha256,id:b.record.id,readAsServiceUid:process.getuid()}));`);
  if(r.readAsServiceUid!==1000||r.sha256!==digest)throw Error('MANAGER_RECEIPT_SERVICE_READBACK');return r;
 }
 async function releaseLocks(binding){
  await ownedLocks(binding);const other=await remote(remoteLockReader+`const file=${JSON.stringify(remoteLock)},b=await bound(file,${JSON.stringify(expected)});if(JSON.stringify(b)!==${JSON.stringify(JSON.stringify(binding.remote))})throw Error('BOUND');await fs.unlink(file);let absent=false;try{await fs.lstat(file);}catch(e){if(e.code!=='ENOENT')throw e;absent=true;}console.log('BPA_RELEASE_RESULT '+JSON.stringify({absent}));`);if(other.absent!==true)throw Error('MANAGER_REMOTE_UNLOCK_READBACK');const local=await releaseBoundLock(localLock,expected,binding.local);return {remoteAbsent:true,localAbsent:local.absent===true};
 }
 return {once,read,frozen,preflight,acquireLocks,upload,dispatch,exactRelease,assets,receipt,ownedLocks,releaseLocks,runtime:async mode=>{const c=context??await current();return helpers.runtime(c.remote,mode==='baseline'?identity.baselineVersion:intent.version,mode==='baseline'?intent.baseline.stage:intent.stage);}};
}
