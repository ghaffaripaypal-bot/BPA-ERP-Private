import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {readFileSync} from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {fork} from 'node:child_process';
import {once} from 'node:events';
import {createHash} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import ts from 'typescript';
import {FileBucket} from '../deployment/node-host/files.mjs';
import {apiTokenUseStub} from './helpers/api-token-last-used.mjs';

async function fixture(t){
 const directory=await fs.mkdtemp(path.join(os.tmpdir(),'bpa-filebucket-cas-'));
 t.after(async()=>{assert.equal(path.dirname(directory),path.resolve(os.tmpdir()));assert.ok(path.basename(directory).startsWith('bpa-filebucket-cas-'));await fs.rm(directory,{recursive:true,force:true,maxRetries:20,retryDelay:50});});
 return {directory,store:new FileBucket(directory)};
}

function modules(storage,runtime,random=crypto){
 const base=new URL('../',import.meta.url),cache=new Map();
 function load(file){
  if(file.href===new URL('db/runtime-schema.ts',base).href)return runtime;
  if(file.href===new URL('db/audit.ts',base).href)return {writeAudit:async()=>assert.fail('GET database audit write')};
  if(cache.has(file.href))return cache.get(file.href).exports;
  const loaded={exports:{}};cache.set(file.href,loaded);
  if(file.pathname.endsWith('.json'))return JSON.parse(readFileSync(file,'utf8'));
  const code=ts.transpileModule(readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022},fileName:file.pathname+'.ts'}).outputText;
  new Function('require','module','exports','crypto','console',code)(name=>{
   if(name==='cloudflare:workers')return {env:{BPA_FILES:storage}};
   assert.ok(name.startsWith('.'),name);
   const target=new URL(name,file);if(!/\.(?:ts|mjs|json)$/.test(target.pathname))target.pathname+='.ts';return load(target);
  },loaded,loaded.exports,random,{info(){}});
  return loaded.exports;
 }
 return {policy:load(new URL('app/api/v1/_phase1-policy.ts',base)),handler:()=>load(new URL('app/api/v1/_phase1.ts',base)).phase1Request};
}

async function httpFixture(t,storage,random=crypto,personalDenied=false){
 const db=new DatabaseSync(':memory:');t.after(()=>db.close());
 const token='bpa_live_'+'a'.repeat(48),tokenHash=createHash('sha256').update(token).digest('hex');
 db.exec(`CREATE TABLE api_access_tokens(id TEXT,user_id TEXT,token_hash TEXT,revoked_at TEXT,scopes TEXT,expires_at TEXT);
 CREATE TABLE factory_users(id TEXT,username TEXT,display_name TEXT,role_title TEXT,is_active INTEGER);
 CREATE TABLE role_permissions(role_title TEXT,view_id TEXT,can_view INTEGER,can_record INTEGER DEFAULT 0,can_edit INTEGER DEFAULT 0,can_approve INTEGER DEFAULT 0);
 CREATE TABLE user_permission_overrides(user_id TEXT,view_id TEXT,can_view INTEGER,can_record INTEGER,can_edit INTEGER,can_approve INTEGER);
 CREATE TABLE warehouses(id TEXT,code TEXT,name TEXT,warehouse_type TEXT,is_active INTEGER,keeper_user_id TEXT);
 CREATE TABLE warehouse_user_access(warehouse_id TEXT,user_id TEXT,can_view INTEGER);
 INSERT INTO factory_users VALUES('u','synthetic','Synthetic','مدیر کل',1);
 INSERT INTO role_permissions(role_title,view_id,can_view) VALUES('مدیر کل','warehouse',1);`);
 db.prepare('INSERT INTO api_access_tokens VALUES(?,?,?,?,?,?)').run('key','u',tokenHash,'','["warehouse:read"]','2099-01-01T00:00:00Z');
 if(personalDenied)db.exec("INSERT INTO user_permission_overrides VALUES('u','warehouse',0,0,0,0)");
 db.exec('PRAGMA query_only=ON');
 const snapshot=()=>JSON.stringify(['api_access_tokens','factory_users','role_permissions','user_permission_overrides','warehouses','warehouse_user_access'].map(name=>db.prepare(`SELECT * FROM ${name}`).all()));
 const before=snapshot(),statements=[];
 const runtime={getRuntimeD1:()=>({prepare(sql){const usage=apiTokenUseStub(sql);if(usage){statements.push(sql);return usage;}assert.match(sql,/^\s*SELECT\b/i);statements.push(sql);const statement=db.prepare(sql);let params=[];return {bind(...values){params=values;return this;},async first(){return statement.get(...params)??null;},async all(){return {results:statement.all(...params)};},run(){assert.fail('GET write');}};},batch(){assert.fail('GET batch');}})};
 const handler=modules(storage,runtime,random).handler();
 return {request:()=>handler(new Request('https://erp.invalid/api/v1/warehouses',{headers:{authorization:'Bearer '+token}})),snapshot,before,statements};
}

test('conditional stale ETags return null without consuming body or replacing bytes',async t=>{
 const {store}=await fixture(t);const first=await store.put('item','first');
 const second=await store.put('item','second',{onlyIf:{etagMatches:first.etag}});assert.ok(second);
 let consumed=false;async function* body(){consumed=true;yield 'invalid';}
 const {Readable}=await import('node:stream');
 assert.equal(await store.put('item',Readable.from(body()),{onlyIf:{etagMatches:first.etag}}),null);
 assert.equal(consumed,false);assert.equal(await (await store.get('item')).text(),'second');
 assert.equal(await store.put('item','invalid',{onlyIf:{etagDoesNotMatch:'*'}}),null);
});

for(const mode of ['create','replace'])test(`independent FileBucket instances have exactly one ${mode} CAS winner`,async t=>{
 const {directory,store}=await fixture(t);const key='one';const initial=mode==='replace'?await store.put(key,'before'):null;
 const condition=initial?{etagMatches:initial.etag}:{etagDoesNotMatch:'*'};
 const results=await Promise.allSettled(Array.from({length:24},(_,i)=>new FileBucket(directory).put(key,'winner-'+i,{onlyIf:condition})));
 assert.equal(results.filter(result=>result.status==='rejected').length,0);assert.equal(results.filter(result=>result.value).length,1);assert.equal((await fs.readdir(path.join(directory,'blobs'))).length,1);
});

for(const mode of ['create','replace'])test(`independent Node processes have exactly one ${mode} CAS winner`,async t=>{
 const {directory,store}=await fixture(t),key='process-key';const initial=mode==='replace'?await store.put(key,'old'):null;
 const condition=JSON.stringify(initial?{etagMatches:initial.etag}:{etagDoesNotMatch:'*'}),children=[];
 t.after(async()=>{for(const child of children)if(child.exitCode===null){child.kill();await once(child,'exit').catch(()=>{});}});
 const ready=await Promise.all(Array.from({length:8},async()=>{
  const child=fork(new URL('./fixtures/filebucket-cas-process.mjs',import.meta.url),[directory,key,condition],{stdio:['ignore','pipe','pipe','ipc']});children.push(child);const [message]=await once(child,'message');assert.equal(message.ready,true);return child;
 }));
 const pending=ready.map(async child=>{const result=once(child,'message');child.send('go');const [message]=await result;assert.equal(message.error,undefined);return message.won;});
 assert.equal((await Promise.all(pending)).filter(Boolean).length,1);
});

test('61st HTTP request is429, every request is privately audited, GET leaves SQLite unchanged',async t=>{
 const {store}=await fixture(t),http=await httpFixture(t,store);
 for(let i=0;i<60;i++)assert.equal((await http.request()).status,200);
 const denied=await http.request();assert.equal(denied.status,429);assert.ok(Number(denied.headers.get('retry-after'))>0);
 assert.equal(denied.headers.get('cache-control'),'private, no-store');assert.equal(http.snapshot(),http.before);
 const logs=await store.list({prefix:'api-v1/audit/'});assert.equal(logs.objects.length,61);
 const events=await Promise.all(logs.objects.map(async item=>(await store.get(item.key)).json()));
 assert.equal(events.filter(event=>event.status===200).length,60);assert.equal(events.filter(event=>event.status===429).length,1);
 assert.ok(events.every(event=>!JSON.stringify(event).includes('bpa_live_')));
});

test('personal denial uses the actual resolver before warehouse reads and keeps SQLite unchanged',async t=>{
 const {store}=await fixture(t),http=await httpFixture(t,store,crypto,true);
 assert.equal((await http.request()).status,403);
 assert.ok(http.statements.some(sql=>sql.includes('FROM user_permission_overrides')));
 assert.ok(!http.statements.some(sql=>/\bFROM warehouses\b/i.test(sql)));
 assert.equal(http.snapshot(),http.before);
 const logs=await store.list({prefix:'api-v1/audit/'});assert.equal(logs.objects.length,1);
 const event=await (await store.get(logs.objects[0].key)).json();assert.equal(event.status,403);
 assert.ok(!JSON.stringify(event).includes('bpa_live_'));
});

for(const fixedStart of [false,true])test(`70 simultaneous stale snapshots share exactly60 leases without contention service errors (fixedStart=${fixedStart})`,async t=>{
 const {store}=await fixture(t),list=store.list.bind(store);let reads=0,release;const barrier=new Promise(resolve=>release=resolve);
 store.list=async options=>{const result=await list(options);if(options.prefix.startsWith('api-v1/rate/')&&reads<70){if(++reads===70)release();await barrier;}return result;};
 const random=fixedStart?{getRandomValues:array=>array.fill(0),randomUUID:crypto.randomUUID.bind(crypto),subtle:crypto.subtle}:crypto;
 const http=await httpFixture(t,store,random);
 const responses=await Promise.all(Array.from({length:70},()=>http.request()));
 assert.equal(responses.filter(response=>response.status===200).length,60);assert.equal(responses.filter(response=>response.status===429).length,10);
 assert.equal((await list({prefix:'api-v1/audit/'})).objects.length,70);assert.equal(http.snapshot(),http.before);
});

test('rolling minute permits reuse exactly at60000ms, not before',async t=>{
 const {store}=await fixture(t),{takeApiLease}=modules(store).policy;
 for(let i=0;i<60;i++)assert.equal((await takeApiLease(store,'clock',1_000_000)).allowed,true);
 assert.equal((await takeApiLease(store,'clock',1_059_999)).allowed,false);
 assert.equal((await takeApiLease(store,'clock',1_060_000)).allowed,true);
});

test('disk write failure grants no lease and leaves existing bytes readable',async t=>{
 const {store,directory}=await fixture(t);await store.put('existing','keep');
 await fs.rename(path.join(directory,'blobs'),path.join(directory,'saved-blobs'));await fs.writeFile(path.join(directory,'blobs'),'disk-failure');
 await assert.rejects(modules(store).policy.takeApiLease(store,'disk',1_000_000));
 await fs.unlink(path.join(directory,'blobs'));await fs.rename(path.join(directory,'saved-blobs'),path.join(directory,'blobs'));
 assert.equal(await (await store.get('existing')).text(),'keep');assert.equal((await store.list({prefix:'api-v1/rate/'})).objects.length,0);
});

test('unconditional upload and delete serialize with conditional writers',async t=>{
 const {store,directory}=await fixture(t),other=new FileBucket(directory),{Readable}=await import('node:stream');
 const original=await store.put('shared','old');let entered,release;
 const started=new Promise(resolve=>entered=resolve),barrier=new Promise(resolve=>release=resolve);
 const upload=store.put('shared',Readable.from((async function*(){entered();await barrier;yield 'new';})()));
 await started;
 const conditional=other.put('shared','must not replace new',{onlyIf:{etagMatches:original.etag}});
 release();await upload;assert.equal(await conditional,null);assert.equal(await (await store.get('shared')).text(),'new');
 let startedDelete,releaseDelete;const enteredDelete=new Promise(resolve=>startedDelete=resolve),deleteBarrier=new Promise(resolve=>releaseDelete=resolve);
 const replacing=store.put('shared',Readable.from((async function*(){startedDelete();await deleteBarrier;yield 'third';})()));
 await enteredDelete;const deleting=other.delete('shared');releaseDelete();await replacing;await deleting;
 assert.equal(await store.get('shared'),null);assert.equal((await fs.readdir(path.join(directory,'blobs'))).length,0);
});

test('a killed lock holder stays failclosed even with an ancient lock timestamp',{timeout:20_000},async t=>{
 const {store,directory}=await fixture(t);await store.put('crashed','original');
 const child=fork(new URL('./fixtures/filebucket-cas-process.mjs',import.meta.url),[directory,'crashed','hold'],{stdio:['ignore','pipe','pipe','ipc']});
 t.after(()=>{if(child.exitCode===null)child.kill();});
 await once(child,'message');const locked=once(child,'message');child.send('go');assert.equal((await locked)[0].locked,true);
 const exit=once(child,'exit');child.kill();await exit;
 const lock=store.ref('crashed')+'.lock';await fs.utimes(lock,new Date('2000-01-01'),new Date('2000-01-01'));
 const started=performance.now();await assert.rejects(new FileBucket(directory).put('crashed','unsafe',{onlyIf:{etagDoesNotMatch:'*'}}),/OBJECT_LOCK_TIMEOUT/);
 assert.ok(performance.now()-started<15_000);assert.equal(await (await store.get('crashed')).text(),'original');
});

test('invalid upload releases its lock so the next valid CAS can proceed',async t=>{
 const {store}=await fixture(t);await assert.rejects(store.put('bad',123),/OBJECT_BODY_INVALID/);
 assert.ok(await store.put('bad','good',{onlyIf:{etagDoesNotMatch:'*'}}));
});

test('70 leases across7 independent Node processes admit60 and privately audit all70',{timeout:20_000},async t=>{
 const {directory,store}=await fixture(t),children=[];
 t.after(async()=>{for(const child of children)if(child.exitCode===null){const exit=once(child,'exit');child.kill();await exit;}});
 await Promise.all(Array.from({length:7},async()=>{
  const child=fork(new URL('./fixtures/filebucket-cas-process.mjs',import.meta.url),[directory,'shared-process-key','rate'],{stdio:['ignore','pipe','pipe','ipc']});children.push(child);assert.equal((await once(child,'message'))[0].ready,true);
 }));
 await Promise.all(children.map(async child=>{const snapshots=once(child,'message');child.send('go');assert.equal((await snapshots)[0].snapshotsReady,true);}));
 const results=(await Promise.all(children.map(async child=>{const result=once(child,'message');child.send('releaseSnapshots');return (await result)[0].results;}))).flat();
 assert.equal(results.filter(status=>status===200).length,60);assert.equal(results.filter(status=>status===429).length,10);
 const logs=await store.list({prefix:'api-v1/audit/'});assert.equal(logs.objects.length,70);
});

test('failed upload preserves old object, cleans partial blob and releases its lock',async t=>{
 const {store,directory}=await fixture(t),{Readable}=await import('node:stream');const old=await store.put('recover','original');
 await assert.rejects(store.put('recover',Readable.from((async function*(){yield 'partial';throw Error('synthetic stream failure');})()),{onlyIf:{etagMatches:old.etag}}),/synthetic stream failure/);
 assert.equal(await (await store.get('recover')).text(),'original');assert.equal((await fs.readdir(path.join(directory,'blobs'))).length,1);
 assert.ok(await store.put('recover','recovered',{onlyIf:{etagMatches:old.etag}}));
});

test('noncanonical private rate state fails closed instead of certifying an exhausted window',async t=>{
 const {store}=await fixture(t);await store.put('api-v1/rate/invalid/60.json','invalid',{customMetadata:{usedAt:'1000000'}});
 await assert.rejects(modules(store).policy.takeApiLease(store,'invalid',1_000_000),/API_RATE_STATE_INVALID/);
});

for(const capability of [undefined,60,99])test(`conditional lease attempt budget stays bounded with capability=${capability}`,async t=>{
 const {store}=await fixture(t),put=store.put.bind(store);let attempts=0;
 const storage={rateLeaseAttemptLimit:capability,list:options=>store.list(options),async put(key,value,options){
  // A real competing filesystem writer wins each candidate just before our CAS.
  attempts++;await put(key,'competing lease',{customMetadata:{usedAt:'1000000'}});return put(key,value,options);
 }};
 const random={getRandomValues:array=>array.fill(0),randomUUID:crypto.randomUUID.bind(crypto),subtle:crypto.subtle};
 const taking=modules(storage,undefined,random).policy.takeApiLease(storage,'budget',1_000_000);
 if(capability===60){assert.equal((await taking).allowed,false);assert.equal(attempts,60);}
 else{await assert.rejects(taking,/API_RATE_CONTENTION/);assert.equal(attempts,40);}
 assert.equal((await store.list({prefix:'api-v1/rate/budget/'})).objects.length,capability===60?60:40);
});

test('unsupported condition objects cannot silently authorize an upload',async t=>{
 const {store}=await fixture(t);await store.put('condition','original');
 for(const condition of [new Headers({'if-none-match':'*'}),{uploadedBefore:new Date('2000-01-01')}])await assert.rejects(store.put('condition','unsafe',{onlyIf:condition}),/OBJECT_CONDITION_UNSUPPORTED/);
 assert.equal(await (await store.get('condition')).text(),'original');
});
