import test from 'node:test';import assert from'node:assert/strict';import fs from'node:fs/promises';import os from'node:os';import path from'node:path';import{createHash}from'node:crypto';import{createRequire}from'node:module';import{pathToFileURL}from'node:url';import{execFileSync}from'node:child_process';import{SqliteBinding}from'../deployment/node-host/sqlite.mjs';import{recordVerifiedBackupArtifact}from'../app/lib/backup-artifact-catalog.mjs';
const require=createRequire(import.meta.url),esbuild=require(require.resolve('esbuild',{paths:[path.dirname(require.resolve('wrangler/package.json'))]}));
test('actual backup GET survives store outage, lists full metadata and authorizes verified download without any database writes',async t=>{const dir=await fs.mkdtemp(path.join(os.tmpdir(),'bpa-catalog-api-'));const db=new SqliteBinding(path.join(dir,'copy.sqlite'));t.after(async()=>{db.close();delete globalThis.__backupCatalog;await fs.rm(dir,{recursive:true,force:true});});await db.exec(await fs.readFile('drizzle/0099_full_backup_runs.sql','utf8'));await db.exec("CREATE TABLE maintenance_backup_history(id TEXT,action TEXT,file_name TEXT,schema_version INTEGER,table_count INTEGER,record_count INTEGER,detail TEXT,created_by_name TEXT,created_at TEXT);INSERT INTO maintenance_backup_history VALUES('JSON','auto_export','backups/daily/copy.json',57,10,100,'copy','system','2026-10-28T10:00:00Z')");const bytes=Buffer.from('copy-encrypted-content'),sha256=createHash('sha256').update(bytes).digest('hex');await recordVerifiedBackupArtifact(db,{id:'FULL1',runId:'R1',kind:'daily',key:'full/copy/daily-2026-10-28.bpaenc',bytes:bytes.length,sha256,createdAt:'2026-10-28T10:00:00Z',tableCount:154,recordCount:34922,objectCount:24});let reads=0,lists=0;const owner={id:'usr-milad-zamani',roleTitle:'ممیز جامع سامانه',displayName:'مدیر',permissions:['plan','plan:monthly'].map(viewId=>({viewId,canView:1,canRecord:1}))};const state=globalThis.__backupCatalog={db,user:owner,allow:true,files:{list:async()=>{lists++;throw Error('STORE_OFFLINE')},get:async()=>{throw Error('UNEXPECTED_READ')}},receipts:{list:async()=>[{id:'RELEASE-0_22_98',kind:'predeployment',fileName:'full/copy/predeploy-copy.bpaenc',bytes:bytes.length,sha256,createdAt:'2026-10-28T10:00:00Z',tableCount:154,recordCount:34922,downloadAvailable:true}]},reader:{read:async()=>{reads++;return bytes}}};const out=path.join(dir,'route.mjs');const old=process.env.BPA_BACKUP_ROUTE_BASELINE==='1';await esbuild.build({entryPoints:['app/api/admin/backups/route.ts'],outfile:out,bundle:true,format:'esm',platform:'node',logLevel:'silent',plugins:[{name:'copy',setup(b){if(old)b.onLoad({filter:/route\.ts$/},()=>({contents:execFileSync('git',['show','8a1945bd:app/api/admin/backups/route.ts'],{encoding:'utf8'}),loader:'ts'}));b.onResolve({filter:/^(cloudflare:workers|\.\.\/\.\.\/\.\.\/\.\.\/db(?:\/auth|\/audit)?)$/},a=>({path:a.path,namespace:'stub'}));b.onLoad({filter:/.*/,namespace:'stub'},a=>({contents:a.path==='cloudflare:workers'?"export const env={get BPA_FILES(){return globalThis.__backupCatalog.files},get BPA_MANUAL_ARCHIVE(){return globalThis.__backupCatalog.manual},get BPA_BACKUP_READER(){return globalThis.__backupCatalog.reader},get BPA_BACKUP_RECEIPTS(){return globalThis.__backupCatalog.receipts}}":a.path.endsWith('/auth')?"export const requireSessionUser=async()=>globalThis.__backupCatalog.user;export const hasRolePermission=async()=>globalThis.__backupCatalog.allow":a.path.endsWith('/audit')?"export const writeAudit=async()=>{}":"export const getD1=()=>globalThis.__backupCatalog.db"}));}}]});const api=await import(pathToFileURL(out));const before=db.database.prepare('SELECT total_changes() n').get().n;let r=await api.GET(new Request('http://copy/api/admin/backups'));let body=await r.json();assert.equal(r.status,200);assert.equal(body.history.length,1,'history must survive store failure');assert.equal(lists,0);assert.equal(reads,0);assert.equal(body.fullHistory[0].bytes,bytes.length);assert.equal(body.fullHistory[0].tableCount,154);assert.equal(body.fullHistory[0].downloadAvailable,true);assert.equal(body.fullHistory.length,2);assert.equal(body.fullHistory[1].kind,'predeployment');assert.equal('sha256'in body.fullHistory[1],false);
const requestId=crypto.randomUUID();
const manualPost=(id=requestId)=>api.POST(new Request('http://copy/api/admin/backups',{method:'POST',body:JSON.stringify({action:'manual-full',requestId:id})}));
let starts=0;
state.manual={start:async(id,user)=>{starts++;assert.equal(user.id,owner.id);return{id,state:'running'};},status:async()=>({id:requestId,state:'verified'})};
assert.equal((await manualPost()).status,403);
owner.permissions.push({viewId:'admin',canView:1},{viewId:'admin:system-owner',canView:1});
state.user={...owner,id:'someone-else'};assert.equal((await manualPost()).status,403);
state.user=owner;state.allow=false;assert.equal((await manualPost()).status,403);
state.allow=true;assert.equal((await manualPost('invalid')).status,400);
assert.equal(starts,0);assert.equal((await manualPost()).status,202);assert.equal(starts,1);
assert.equal((await (await api.GET(new Request('http://copy/api/admin/backups?manual-status=1'))).json()).job.state,'verified');
state.manual=null;assert.equal((await manualPost()).status,503);
const originalReceipts=state.receipts;
await t.test('receipt read failure preserves indexed and JSON backup lists',async()=>{
 state.receipts={list:async()=>{throw Error('RECEIPTS_OFFLINE')}};
 const response=await api.GET(new Request('http://copy/api/admin/backups'));
 const result=await response.json();
 assert.equal(response.status,200);assert.equal(result.history.length,1);assert.equal(result.fullHistory[0].id,'FULL1');assert.ok(result.health);assert.match(result.catalogError,/دوباره/);
});
await t.test('stalled receipt read returns available metadata within the server deadline',async()=>{
 state.receipts={list:()=>new Promise(()=>{})};
 let timer;const started=Date.now();
 try {
 const response=await Promise.race([api.GET(new Request('http://copy/api/admin/backups')),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('BACKUP_CATALOG_STILL_WAITING')),9000)})]);
 const result=await response.json();assert.equal(response.status,200);assert.equal(result.history.length,1);assert.equal(result.fullHistory[0].id,'FULL1');assert.match(result.catalogError,/دوباره/);assert.ok(Date.now()-started<9000);
 }finally{clearTimeout(timer);}
});
state.receipts=originalReceipts;
await t.test('recent Liara catalog uses three Tehran dates and checks storage before offering recovery',async t=>{
 t.mock.timers.enable({apis:['Date'],now:new Date('2026-11-19T21:00:00Z')});
 const row=(id,createdAt,scope='production')=>({id,kind:'predeployment',createdAt,fileName:'full/'+scope+'/predeploy-'+id+'.bpaenc',bytes:bytes.length,sha256,downloadAvailable:true});
 const verified=[
  row('old','2026-11-17T20:29:59Z'),
  row('first','2026-11-18T00:00:00+03:30'),
  row('today','2026-11-19T20:30:00Z'),
  row('future-day','2026-11-20T20:30:00Z'),
  row('malformed','2026-11-18'),
  row('missing','2026-11-18T14:00:00Z'),
  row('uncertain','2026-11-19T10:00:00Z'),
  row('copy-only','2026-11-19T20:31:00Z','copy'),
 ];
 const sizeChecks=[];
 state.receipts={list:async()=>verified};
 state.reader.size=async key=>{
  sizeChecks.push(key);
  if(key.includes('missing'))return null;
  if(key.includes('uncertain'))throw Error('STORAGE_UNAVAILABLE');
  return bytes.length;
 };
 const readCount=reads;
 const url='http://copy/api/admin/backups?catalog=liara-recent';
 let response=await api.GET(new Request(url)),listing=await response.json();
 assert.equal(response.status,200);
 assert.deepEqual(listing.fullHistory.map(row=>[row.id,row.downloadAvailable]),[['today',true],['uncertain',false],['first',true]]);
 assert.ok(listing.fullHistory.every(row=>!Object.hasOwn(row,'sha256')));
 assert.equal(listing.history,undefined);
 assert.match(listing.catalogError,/تأیید نشد/);
 assert.equal(sizeChecks.length,4);
 assert.equal(reads,readCount,'catalog probes size only');
 state.user={id:'usr-azizi'};
 listing=await (await api.GET(new Request(url))).json();
 assert.ok(listing.fullHistory.every(row=>!row.downloadAvailable),'download permission is also enforced in the scoped catalog');
 state.user=owner;
 state.allow=false;
 const checked=sizeChecks.length;
 assert.equal((await api.GET(new Request(url))).status,403);
 assert.equal(sizeChecks.length,checked);
 state.allow=true;
 state.receipts=originalReceipts;
 delete state.reader.size;
});
await t.test('Liara shows the last three available daily archives even across gaps, with ancillary archives separate',async t=>{
 t.mock.timers.enable({apis:['Date'],now:new Date('2026-11-19T21:00:00Z')});
 const receipt=(id,kind,createdAt,prefix=kind==='predeployment'?'predeploy':kind)=>({id,kind,createdAt,
  fileName:`full/production/${prefix}-${id}.bpaenc`,bytes:bytes.length,sha256,downloadAvailable:true});
 state.receipts={list:async()=>[
  receipt('gap-4','daily','2026-11-09T21:00:00Z'),
  receipt('gap-2','daily','2026-11-14T21:00:00Z'),
  receipt('future','daily','2026-11-20T21:00:00Z'),
  receipt('bad-time','daily','2026-11-19'),
  receipt('gap-1','daily','2026-11-15T21:00:00Z'),
  receipt('gap-3','daily','2026-11-11T21:00:00Z'),
  receipt('missing','daily','2026-11-18T21:00:00Z'),
  receipt('wrong-size','daily','2026-11-17T21:00:00Z'),
  receipt('manual-now','manual','2026-11-19T11:00:00Z'),
  receipt('manual-old','manual','2026-11-15T21:00:00Z'),
  receipt('release-now','predeployment','2026-11-18T10:00:00Z'),
  receipt('release-old','predeployment','2026-11-15T21:00:00Z'),
 ]};
 state.reader.size=async key=>key.includes('missing')?null:key.includes('wrong-size')?bytes.length-1:bytes.length;
 const url='http://copy/api/admin/backups?catalog=liara-recent';
 const expected=['manual-now','release-now','gap-1','gap-2','gap-3'];
 const readCount=reads;
 let listing=await (await api.GET(new Request(url))).json();
 assert.deepEqual(listing.fullHistory.map(row=>row.id),expected);
 assert.ok(listing.fullHistory.every(row=>row.downloadAvailable));
 assert.match(listing.catalogError,/تأیید نشد/);
 assert.equal(reads,readCount);
 const checks=state.reader.size;
 state.reader.size=key=>key.includes('wrong-size')?new Promise(()=>{}):checks(key);
 listing=await (await api.GET(new Request(url))).json();
 assert.deepEqual(listing.fullHistory.map(row=>row.id),expected,'a stalled file check cannot hide independently verified backups');
 assert.match(listing.catalogError,/تأیید نشد/);
 state.reader.size=checks;
 state.user={id:'usr-azizi'};
 listing=await (await api.GET(new Request(url))).json();
 assert.deepEqual(listing.fullHistory.map(row=>row.id),expected);
 assert.ok(listing.fullHistory.every(row=>!row.downloadAvailable));
 state.user=owner;
 state.allow=false;
 assert.equal((await api.GET(new Request(url))).status,403);
 state.allow=true;
 state.receipts=originalReceipts;
 delete state.reader.size;
});
await t.test('actual catalog current semantic versions can be downloaded with unchanged access and integrity guards',async()=>{
 const {readBackupReceiptCatalog}=await import('../deployment/node-host/disk-backups.mjs');
 const version='0.40.15',id='RELEASE-0_40_15';
 await fs.writeFile(path.join(dir,version+'.json'),JSON.stringify({version,verified:true,at:'2026-11-09T00:00:00.000Z',backup:{restored:true,key:'full/production/predeploy-synthetic.bpaenc',bytes:bytes.length,sha256}}));
 state.receipts={list:()=>readBackupReceiptCatalog(dir)};
 const listing=await api.GET(new Request('http://copy/api/admin/backups'));
 assert.ok((await listing.json()).fullHistory.some(row=>row.id===id&&row.downloadAvailable));
 const response=await api.GET(new Request('http://copy/api/admin/backups?download='+id));
 assert.equal(response.status,200);assert.deepEqual(Buffer.from(await response.arrayBuffer()),bytes);
 state.user={id:'usr-azizi'};assert.equal((await api.GET(new Request('http://copy/api/admin/backups?download='+id))).status,403);
 state.user=owner;state.allow=false;assert.equal((await api.GET(new Request('http://copy/api/admin/backups?download='+id))).status,403);state.allow=true;
 state.reader={read:async()=>Buffer.from('tampered')};assert.equal((await api.GET(new Request('http://copy/api/admin/backups?download='+id))).status,503);
 state.reader={read:async()=>bytes};
 for(const version of ['1.2.3','10.20.30-rc.1+build.01']){
  await fs.writeFile(path.join(dir,version+'.json'),JSON.stringify({version,verified:true,at:'2026-11-09T00:00:00.000Z',backup:{restored:true,key:'full/production/predeploy-synthetic.bpaenc',bytes:bytes.length,sha256}}));
  assert.equal((await api.GET(new Request('http://copy/api/admin/backups?download='+encodeURIComponent('RELEASE-'+version.replaceAll('.','_'))))).status,200);
 }
 for(const id of ['RELEASE-latest','RELEASE-01_2_3','RELEASE-1_2_3-01','RELEASE-1_2_3+']){
  state.receipts={list:async()=>[{id,fileName:'full/production/predeploy-synthetic.bpaenc',bytes:bytes.length,sha256}]};
  assert.equal((await api.GET(new Request('http://copy/api/admin/backups?download='+encodeURIComponent(id)))).status,404);
 }
 state.receipts=originalReceipts;
});
r=await api.GET(new Request('http://copy/api/admin/backups?download=FULL1'));assert.equal(r.status,200);assert.deepEqual(Buffer.from(await r.arrayBuffer()),bytes);r=await api.GET(new Request('http://copy/api/admin/backups?download=RELEASE-0_22_98'));assert.equal(r.status,200);assert.deepEqual(Buffer.from(await r.arrayBuffer()),bytes);state.user={id:'usr-azizi'};assert.equal((await api.GET(new Request('http://copy/api/admin/backups?download=FULL1'))).status,403);state.allow=false;assert.equal((await api.GET(new Request('http://copy/api/admin/backups'))).status,403);state.allow=true;state.user=owner;state.reader={read:async()=>Buffer.from('tampered')};assert.equal((await api.GET(new Request('http://copy/api/admin/backups?download=FULL1'))).status,503);state.reader=undefined;assert.equal((await api.GET(new Request('http://copy/api/admin/backups?download=FULL1'))).status,503);assert.equal((await api.GET(new Request('http://copy/api/admin/backups?download=..%2Fsecret'))).status,404);assert.equal(db.database.prepare('SELECT total_changes() n').get().n,before);});
