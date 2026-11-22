import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {readFileSync} from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {createHash} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import ts from 'typescript';
import {createHost} from '../deployment/node-host/http.mjs';
import {FileBucket} from '../deployment/node-host/files.mjs';
import {apiTokenUseStub} from './helpers/api-token-last-used.mjs';

async function hostFixture(t,routesFactory){
 const directory=await fs.mkdtemp(path.join(os.tmpdir(),'bpa-api-routing-'));
 t.after(async()=>{assert.equal(path.dirname(directory),path.resolve(os.tmpdir()));assert.ok(path.basename(directory).startsWith('bpa-api-routing-'));await fs.rm(directory,{recursive:true,force:true,maxRetries:20,retryDelay:50});});
 const publicDirectory=path.join(directory,'public');await fs.mkdir(publicDirectory);await fs.writeFile(path.join(publicDirectory,'index.html'),'synthetic shell');
 const routes=await routesFactory(directory),server=createHost({routes,publicDirectory,origin:'http://localhost',environment:'liara-production',logger:{error(...args){assert.fail(JSON.stringify(args));}}});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 t.after(()=>new Promise(resolve=>{server.close(resolve);server.closeAllConnections();}));
 return {request:(pathname,options={})=>fetch('http://127.0.0.1:'+server.address().port+pathname,options)};
}

function loadCatchAll(storage,runtime){
 const base=new URL('../',import.meta.url),cache=new Map();
 function load(file){
  assert.ok(file.href.startsWith(base.href));
  if(file.href===new URL('db/runtime-schema.ts',base).href)return runtime;
  if(file.href===new URL('db/audit.ts',base).href)return {writeAudit:async()=>assert.fail('HTTP API attempted a database audit write')};
  if(file.pathname.endsWith('.json'))return JSON.parse(readFileSync(file,'utf8'));
  if(cache.has(file.href))return cache.get(file.href).exports;
  const loaded={exports:{}};cache.set(file.href,loaded);
  const code=ts.transpileModule(readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022},fileName:file.pathname+'.ts'}).outputText;
  new Function('require','module','exports','console',code)(name=>{
   if(name==='cloudflare:workers')return {env:{BPA_FILES:storage}};
   assert.ok(name.startsWith('.'),name);const target=new URL(name,file);if(!/\.(?:ts|mjs|json)$/.test(target.pathname))target.pathname+='.ts';return load(target);
  },loaded,loaded.exports,{info(){}});
  return loaded.exports;
 }
 return load(new URL('app/api/v1/[...resource]/route.ts',base));
}

async function realApi(t){
 const db=new DatabaseSync(':memory:');t.after(()=>db.close());
 db.exec(`CREATE TABLE api_access_tokens(id TEXT,user_id TEXT,token_hash TEXT,revoked_at TEXT,scopes TEXT,expires_at TEXT);
 CREATE TABLE factory_users(id TEXT,username TEXT,display_name TEXT,role_title TEXT,is_active INTEGER);
 CREATE TABLE role_permissions(role_title TEXT,view_id TEXT,can_view INTEGER,can_record INTEGER DEFAULT 0,can_edit INTEGER DEFAULT 0,can_approve INTEGER DEFAULT 0);
 CREATE TABLE user_permission_overrides(user_id TEXT,view_id TEXT,can_view INTEGER,can_record INTEGER,can_edit INTEGER,can_approve INTEGER);
 CREATE TABLE warehouses(id TEXT,code TEXT,name TEXT,warehouse_type TEXT,is_active INTEGER,keeper_user_id TEXT);
 CREATE TABLE inventory_items(id TEXT,warehouse_id TEXT,catalog_item_id TEXT,item_name TEXT,unit TEXT,lot_number TEXT,current_qty REAL);
 CREATE TABLE products(id TEXT,code TEXT,name TEXT,variant TEXT,bom_status TEXT,is_active INTEGER,created_at TEXT);
 CREATE TABLE bom_revisions(id TEXT,product_id TEXT,revision_no INTEGER,status TEXT,bom_name TEXT,created_at TEXT);
 CREATE TABLE bom_lines(id TEXT,bom_revision_id TEXT,section TEXT,item_name TEXT,item_code TEXT,catalog_item_id TEXT,quantity TEXT,unit TEXT);
 INSERT INTO factory_users VALUES('u','synthetic','Synthetic','مدیر کل',1);
 INSERT INTO warehouses VALUES('w','SYNTHETIC','Synthetic warehouse','raw',1,'u');
 INSERT INTO inventory_items VALUES('i','w','c','Synthetic item','عدد','SYNTHETIC',12);
 INSERT INTO bom_revisions VALUES('b','p',1,'active','Synthetic BOM','2026-11-02');
 INSERT INTO bom_lines VALUES('line','b','packing','Synthetic item','SYNTHETIC','c','2','عدد');`);
 for(const view of ['warehouse','bom','reports','admin'])db.prepare('INSERT INTO role_permissions(role_title,view_id,can_view) VALUES(?,?,1)').run('مدیر کل',view);
 const token='bpa_live_'+'a'.repeat(48),restricted='bpa_live_'+'b'.repeat(48);
 for(const [id,value,scopes] of [['key',token,['warehouse:read','bom:read','reports:read','settings:read']],['restricted',restricted,['warehouse:read']]]){
  db.prepare('INSERT INTO api_access_tokens VALUES(?,?,?,?,?,?)').run(id,'u',createHash('sha256').update(value).digest('hex'),'',JSON.stringify(scopes),'2099-01-01T00:00:00Z');
 }
 const tables=db.prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name").all().map(row=>row.name);
 const snapshot=()=>JSON.stringify(tables.map(name=>db.prepare(`SELECT * FROM ${name}`).all())),before=snapshot(),statements=[];
 db.exec('PRAGMA query_only=ON');
 const runtime={getRuntimeD1:()=>({prepare(sql){const usage=apiTokenUseStub(sql);if(usage){statements.push(sql);return usage;}assert.match(sql,/^\s*SELECT\b/i,'HTTP GET attempted a database mutation');statements.push(sql);const statement=db.prepare(sql);let bindings=[];return {bind(...values){bindings=values;return this;},async first(){return statement.get(...bindings)??null;},async all(){return {results:statement.all(...bindings)};},run(){assert.fail('HTTP API attempted run');}};},batch(){assert.fail('HTTP API attempted batch');}})};
 let store;
 const host=await hostFixture(t,async directory=>{store=new FileBucket(path.join(directory,'private'));return {'/api/v1/[...resource]':loadCatchAll(store,runtime)};});
 async function request(pathname,{auth=token,method='GET'}={}){return host.request(pathname,{method,headers:auth?{authorization:'Bearer '+auth}:{}});}
 async function logs(){const list=await store.list({prefix:'api-v1/audit/'});return Promise.all(list.objects.map(async object=>(await store.get(object.key)).json()));}
 return {request,logs,snapshot,before,statements,restricted};
}

// This first test isolates dispatch contracts using a named adapter-only handler.
// The remaining tests execute the actual catch-all, auth, policy and FileBucket.
test('HTTP adapter applies exact routes before APIv1 fallback and confines fallback to the slash prefix',async t=>{
 const captured=[];
 const host=await hostFixture(t,()=>({
  '/api/v1/[...resource]':{GET:async request=>{captured.push(new URL(request.url).pathname);return Response.json({adapterOnly:true});}},
  '/api/v1/exact':{GET:async()=>Response.json({exact:true})},
  '/api/v1/exact-without-get':{POST:async()=>new Response('exact post')},
  '/healthz':{GET:async()=>new Response('must not replace built-in health')},
 }));
 assert.deepEqual(await (await host.request('/api/v1/exact')).json(),{exact:true});
 assert.equal((await host.request('/api/v1/exact-without-get')).status,405);
 assert.equal((await (await host.request('/healthz')).json()).ok,true);
 assert.equal(await (await host.request('/')).text(),'synthetic shell');
 for(const outside of ['/api/v10/warehouses','/api/v1x/warehouses','/api/v1','/api/v1%2Fwarehouses','/api/warehouses'])assert.equal((await host.request(outside)).status,404,outside);
 assert.deepEqual(captured,[]);
 const fallback=await host.request('/api/v1/warehouses?limit=1');assert.equal(fallback.status,200);assert.deepEqual(await fallback.json(),{adapterOnly:true});assert.deepEqual(captured,['/api/v1/warehouses']);
});

test('actual HTTP catch-all serves warehouse, BOM detail, report and settings with read-only SQL',async t=>{
 const api=await realApi(t);
 for(const pathname of ['/api/v1/warehouses','/api/v1/warehouses/w','/api/v1/bom-revisions/b/lines','/api/v1/reports/inventory','/api/v1/settings/general']){
  const response=await api.request(pathname);assert.equal(response.status,200,pathname+': '+await response.clone().text());
  assert.equal(response.headers.get('cache-control'),'private, no-store');assert.equal(response.headers.get('vary'),'Authorization');assert.ok(response.headers.get('x-request-id'));
  const body=await response.json();assert.ok(body.data);assert.equal(JSON.stringify(body).includes('bpa_live_'),false);
 }
 assert.equal((await api.logs()).length,5);assert.equal(api.snapshot(),api.before);assert.ok(api.statements.length>0);
});

test('actual HTTP catch-all preserves anonymous401, scope403, unknown404 and unsupported-method405 guards with audit',async t=>{
 const api=await realApi(t);
 for(const pathname of ['/api/v1/warehouses','/api/v1/bom-revisions/b/lines','/api/v1/reports/inventory','/api/v1/settings/general']){
  const response=await api.request(pathname,{auth:''});assert.equal(response.status,401,pathname);assert.equal((await response.json()).error,'INVALID_API_KEY');
 }
 const denied=await api.request('/api/v1/bom-revisions/b/lines',{auth:api.restricted});assert.equal(denied.status,403);assert.equal((await denied.json()).error,'SCOPE_DENIED');
 assert.equal((await api.request('/api/v1/does-not-exist')).status,404);
 for(const method of ['POST','PUT','PATCH','DELETE','OPTIONS','HEAD']){
  const response=await api.request('/api/v1/warehouses',{method});assert.equal(response.status,405,method);assert.equal(response.headers.get('allow'),'GET');assert.equal(response.headers.get('cache-control'),'private, no-store');if(method==='HEAD')assert.equal(await response.text(),'');
 }
 const logs=await api.logs();assert.equal(logs.length,12);assert.equal(logs.filter(log=>log.status===401).length,4);assert.ok(logs.every(log=>!JSON.stringify(log).includes('bpa_live_')));assert.equal(api.snapshot(),api.before);
});

test('actual HTTP adapter reaches real FileBucket limiter: sixty200 then429 and sixty-one private audits',async t=>{
 const api=await realApi(t);
 for(let index=0;index<60;index++)assert.equal((await api.request('/api/v1/warehouses')).status,200);
 const response=await api.request('/api/v1/warehouses');assert.equal(response.status,429);assert.equal((await response.json()).error,'RATE_LIMITED');assert.ok(Number(response.headers.get('retry-after'))>0);assert.equal(response.headers.get('cache-control'),'private, no-store');
 const logs=await api.logs();assert.equal(logs.length,61);assert.equal(logs.filter(log=>log.status===200).length,60);assert.equal(logs.filter(log=>log.status===429).length,1);assert.equal(api.snapshot(),api.before);
});
