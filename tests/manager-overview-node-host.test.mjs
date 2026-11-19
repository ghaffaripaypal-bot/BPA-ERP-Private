import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {DatabaseSync} from 'node:sqlite';
import {buildLiaraApplicationBundles} from '../scripts/lib/liara-application-bundles.mjs';
import {createHost} from '../deployment/node-host/http.mjs';

// Canonical application bundles + real session/role resolution + real HTTP host.
// Only the D1 transport is adapted to a physically read-only synthetic SQLite DB.
// No route, auth, policy or query implementation is replaced in this test.
test('bundled manager GET uses actual session policy and read-only SQL on the independent Node host',async t=>{
 const directory=await fs.mkdtemp(path.join(os.tmpdir(),'bpa-manager-host-'));
 let reader,server;
 const databaseFile=path.join(directory,'synthetic.sqlite'),writer=new DatabaseSync(databaseFile);
 t.after(async()=>{
  if(server)await new Promise(resolve=>{server.close(resolve);server.closeAllConnections();});
  reader?.close();writer.close();
  assert.equal(path.dirname(directory),path.resolve(os.tmpdir()));assert.ok(path.basename(directory).startsWith('bpa-manager-host-'));
  await fs.rm(directory,{recursive:true,force:true,maxRetries:10,retryDelay:50});
 });
 writer.exec(`PRAGMA journal_mode=WAL;
 CREATE TABLE factory_users(id TEXT PRIMARY KEY,username TEXT,display_name TEXT,role_title TEXT,email TEXT,mobile TEXT,avatar_key TEXT,is_active INTEGER);
 CREATE TABLE app_sessions(id TEXT PRIMARY KEY,user_id TEXT,expires_at TEXT,revoked_at TEXT);
 CREATE TABLE role_permissions(role_title TEXT,view_id TEXT,can_view INTEGER,can_record INTEGER DEFAULT 0,can_edit INTEGER DEFAULT 0,can_approve INTEGER DEFAULT 0);
 CREATE TABLE user_permission_overrides(user_id TEXT,view_id TEXT,can_view INTEGER,can_record INTEGER,can_edit INTEGER,can_approve INTEGER);
 CREATE TABLE production_plans(id TEXT PRIMARY KEY,plan_code TEXT,plan_month TEXT,status TEXT,target_count REAL,bom_revision_id TEXT,product_name TEXT,product_id TEXT);
 CREATE TABLE products(id TEXT PRIMARY KEY);CREATE TABLE bom_revisions(id TEXT PRIMARY KEY,product_id TEXT);
 CREATE TABLE production_orders(id TEXT PRIMARY KEY,plan_id TEXT,bom_revision_id TEXT,status TEXT);
 CREATE TABLE workflow_records(id TEXT PRIMARY KEY,plan_id TEXT,form_type TEXT,result TEXT,work_date TEXT,accepted_count,repaired_count,scrap_count);
 CREATE TABLE operation_revision(id INTEGER PRIMARY KEY,revision INTEGER);INSERT INTO operation_revision VALUES(1,0);
 INSERT INTO factory_users VALUES('sample-planner','sample.planner','برنامه‌ریز نمونه','مسئول برنامه‌ریزی','','','',1),('sample-limited','sample.limited','نقش محدود نمونه','سرپرست تولید','','','',1);
 INSERT INTO app_sessions VALUES('sample-planner-session','sample-planner','2099-01-01',''),('sample-limited-session','sample-limited','2099-01-01',''),('sample-revoked-session','sample-planner','2099-01-01','2026-01-01');
 INSERT INTO products VALUES('sample-product');INSERT INTO bom_revisions VALUES('sample-bom','sample-product');
 INSERT INTO production_plans VALUES('sample-plan','SAMPLE-PLAN','آبان 1405','active',500,'sample-bom','محصول نمونه','sample-product');`);
 for(const role of ['مسئول برنامه‌ریزی','سرپرست تولید'])for(const view of ['plan','plan:monthly','reports'])writer.prepare('INSERT INTO role_permissions(role_title,view_id,can_view) VALUES(?,?,1)').run(role,view);
 for(let index=1;index<=201;index++)writer.prepare('INSERT INTO workflow_records VALUES(?,?,?,?,?,?,?,?)').run('sample-record-'+index,'sample-plan','production','pending_qc',index===201?'1405/07/10':'1405/08/10',1,0,0);
 writer.prepare('INSERT INTO workflow_records VALUES(?,?,?,?,?,?,?,?)').run('sample-cancelled','sample-plan','production','cancelled','1405/08/10',999,0,0);
 reader=new DatabaseSync(databaseFile,{readOnly:true});
 assert.throws(()=>reader.exec('UPDATE operation_revision SET revision=999'),/readonly/i);
 const tables=writer.prepare("SELECT name FROM sqlite_schema WHERE type='table' ORDER BY name").all().map(row=>row.name);
 const snapshot=()=>JSON.stringify(tables.map(table=>writer.prepare(`SELECT * FROM ${table} ORDER BY rowid`).all()));
 const statements=[];let race;
 const binding={prepare(sql){
  assert.match(sql,/^\s*(SELECT|WITH)\b/i,'GET attempted non-read SQL');statements.push(sql);
  let parameters=[];
  return {bind(...values){parameters=values;return this;},async first(){return reader.prepare(sql).get(...parameters)??null;},async all(){const results=reader.prepare(sql).all(...parameters);if(race&&/SELECT id,work_date AS workDate/.test(sql)){const simulateConcurrentWriter=race;race=null;simulateConcurrentWriter();}return {results};},run(){assert.fail('GET attempted run');}};
 },batch(){assert.fail('GET attempted batch');}};
 const stage=path.join(directory,'stage');await fs.mkdir(stage);
 await fs.copyFile('deployment/node-host/environment.mjs',path.join(stage,'environment.mjs'));
 const generated=await buildLiaraApplicationBundles({root:process.cwd(),stage});
 assert.ok(generated.routes>0);
 const {env}=await import(pathToFileURL(path.join(stage,'environment.mjs')).href);env.DB=binding;
 const {routes}=await import(pathToFileURL(path.join(stage,'routes.mjs')).href);
 assert.equal(typeof routes['/api/manager-overview'].GET,'function');
 assert.deepEqual(Object.keys(routes['/api/manager-overview']),['GET']);
 const publicDirectory=path.join(directory,'public');await fs.mkdir(publicDirectory);await fs.writeFile(path.join(publicDirectory,'index.html'),'synthetic local fixture');
 server=createHost({routes,publicDirectory,origin:'http://localhost',environment:'liara-production',logger:{error(...args){assert.fail('Unexpected host error: '+JSON.stringify(args));}}});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const base='http://127.0.0.1:'+server.address().port;
 const request=async({session='sample-planner-session',query='',method='GET'}={})=>{
  const response=await fetch(base+'/api/manager-overview?period=1405%2F08&plan_id=sample-plan'+query,{method,headers:session?{cookie:'bpa_session='+session}:{}});
  assert.match(response.headers.get('cache-control'),/no-store/);
  return response;
 };
 await t.test('anonymous, revoked and limited sessions fail closed without querying production',async()=>{
  const before=snapshot();
  for(const [session,status] of [['',401],['sample-revoked-session',401],['sample-limited-session',403]]){
   const first=statements.length;
   assert.equal((await request({session})).status,status);
   assert.ok(statements.slice(first).every(sql=>!sql.includes('FROM production_plans')));
  }
  assert.equal(snapshot(),before);
 });
 await t.test('selected cohort returns every declaration and keeps monthly and lifetime bases distinct',async()=>{
  const before=snapshot(),response=await request();assert.equal(response.status,200,await response.clone().text());
  const body=await response.json();
  assert.equal(body.complete,true);assert.equal(body.records.length,201);assert.equal(body.rowSnapshot.declarationIds.length,201);
  assert.equal(body.rowSnapshot.produced,201);assert.equal(body.rowSnapshot.producedInPeriod,200);
  assert.equal(body.records.reduce((sum,row)=>sum+row.produced,0),201);
  assert.equal(body.records.filter(row=>row.workDate>='1405/08/01').reduce((sum,row)=>sum+row.produced,0),200);
  assert.equal(body.records.some(row=>row.id==='sample-cancelled'),false);
  assert.equal(snapshot(),before);
 });
 await t.test('outside product or month is404, invalid repeated identifiers400 and unsupported write405',async()=>{
  const before=snapshot();
  assert.equal((await request({query:'&product_id=other-product'})).status,404);
  assert.equal((await request({query:'&plan_id=duplicate'})).status,400);
  const outside=await fetch(base+'/api/manager-overview?period=1405%2F07&plan_id=sample-plan',{headers:{cookie:'bpa_session=sample-planner-session'}});assert.equal(outside.status,404);
  assert.equal((await request({method:'POST'})).status,405);
  assert.equal(snapshot(),before);
 });
 await t.test('malformed source becomes unknown and incomplete, never zero',async()=>{
  writer.exec("UPDATE workflow_records SET accepted_count=' ' WHERE id='sample-record-1'");
  const before=snapshot(),response=await request();assert.equal(response.status,200,await response.clone().text());
  const body=await response.json();assert.equal(body.complete,false);assert.equal(body.rowSnapshot.produced,null);
  const unknown=body.records.find(row=>row.id==='sample-record-1');assert.equal(unknown.accepted,null);assert.equal(unknown.produced,null);
  assert.equal(snapshot(),before);writer.exec("UPDATE workflow_records SET accepted_count=1 WHERE id='sample-record-1'");
 });
 await t.test('a real concurrent SQLite revision change returns409',async()=>{
  race=()=>writer.exec('UPDATE operation_revision SET revision=revision+1 WHERE id=1');
  assert.equal((await request()).status,409);assert.equal(race,null);
  assert.equal(writer.prepare('SELECT revision FROM operation_revision').get().revision,1);
  // The only mutation was the deliberately separate concurrent-writer fixture.
  writer.exec('UPDATE operation_revision SET revision=0 WHERE id=1');
 });
 assert.ok(statements.length>0);
});
