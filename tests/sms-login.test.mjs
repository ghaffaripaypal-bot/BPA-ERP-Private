import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import vm from 'node:vm';
import ts from 'typescript';
import {roleAllowsView} from '../app/lib/role-policy.mjs';
import * as qa from '../app/lib/qa-role.mjs';
import * as injection from '../app/lib/injection-workflow-policy.mjs';
async function load(file,mocks){
 const source=await readFile(new URL('../'+file,import.meta.url),'utf8'),module={exports:{}};
 const code=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}}).outputText;
 vm.runInNewContext(code,{module,exports:module.exports,require:key=>{if(!(key in mocks))throw Error('Unexpected import '+key);return mocks[key];},crypto,TextEncoder,Uint8Array,Request,Response,Headers,URL,Date,Error,console});return module.exports;
}
async function fixture(){
 const sql=new DatabaseSync(':memory:');
 sql.exec(`CREATE TABLE factory_users(id TEXT PRIMARY KEY,username TEXT,display_name TEXT,role_title TEXT,email TEXT DEFAULT '',mobile TEXT,avatar_key TEXT DEFAULT '',must_change_pin INTEGER DEFAULT 0,is_active INTEGER DEFAULT 1,pin_hash TEXT,pin_salt TEXT DEFAULT '',pin_iterations INTEGER DEFAULT 0,failed_login_count INTEGER DEFAULT 0,locked_until TEXT DEFAULT '');
 CREATE TABLE app_sessions(id TEXT PRIMARY KEY,user_id TEXT,expires_at TEXT,created_at TEXT DEFAULT CURRENT_TIMESTAMP);
 CREATE TABLE audit_events(id TEXT PRIMARY KEY,area TEXT,action TEXT,entity_type TEXT,entity_id TEXT,summary TEXT,before_data TEXT,after_data TEXT,created_by_user_id TEXT,created_by_name TEXT);
 CREATE TABLE role_permissions(role_title TEXT,view_id TEXT,can_view INTEGER,can_record INTEGER,can_edit INTEGER,can_approve INTEGER);`);
 sql.exec(await readFile(new URL('../drizzle/0067_sms_login.sql',import.meta.url),'utf8'));
 sql.prepare('INSERT INTO factory_users(id,username,display_name,role_title,mobile,pin_hash) VALUES(?,?,?,?,?,?)').run('test-user','test.user','کاربر آزمایشی','آزمایشی','09120000000',createHash('sha256').update('test-password').digest('hex'));
 const d1={prepare(text){let args=[];const statement={bind(...v){args=v;return statement;},async first(){return sql.prepare(text).get(...args)||null;},async all(){return {results:sql.prepare(text).all(...args)};},async run(){const r=sql.prepare(text).run(...args);return {meta:{changes:Number(r.changes)}};}};return statement;},async batch(queries){sql.exec('BEGIN');try{const result=[];for(const q of queries)result.push(await q.run());sql.exec('COMMIT');return result;}catch(e){sql.exec('ROLLBACK');throw e;}}};
 const auth=await load('db/auth.ts',{'./runtime-schema':{getRuntimeD1:()=>d1},'./audit':{writeAudit:async()=>{}},'../app/lib/role-policy.mjs':{roleAllowsView},'../app/lib/qa-role.mjs':qa,'../app/lib/injection-workflow-policy.mjs':injection});
 const user=await auth.smsLoginUser('test.user'),sent=[],audits=[];
 const profile=await load('app/api/profile/login-methods/route.ts',{'../../../../db/auth':auth,'../../../../db':{getD1:()=>d1},'../../../../db/audit':{writeAudit:async(_u,a)=>audits.push(a)},'../../../../db/login-sms':{sendLoginCodeSms:async(mobile,code)=>sent.push({mobile,code})}});
 const login=await load('app/api/auth/sms-login/route.ts',{'../../../../db/auth':auth,'../../../../db/login-sms':{sendLoginCodeSms:async(mobile,code)=>sent.push({mobile,code})}});
 sql.prepare("INSERT INTO app_sessions VALUES('local-session','test-user',datetime('now','+3 hours'),CURRENT_TIMESTAMP)").run();
 const request=(path,payload,origin='https://erp.invalid')=>new Request('https://erp.invalid'+path,{method:'POST',headers:{cookie:'bpa_session=local-session',origin,'Content-Type':'application/json'},body:JSON.stringify(payload)});
 return {sql,auth,user,profile,login,sent,audits,request};
}
test('SMS opt-in requires own password and mobile verification; login is single-use and password remains usable',async()=>{
 const f=await fixture();try{
  assert.equal((await f.login.POST(f.request('/api/auth/sms-login',{action:'request',identity:'test.user'}))).status,400);
  assert.equal((await f.profile.POST(f.request('/api/profile/login-methods',{action:'request',currentPin:'wrong'}))).status,400);assert.equal(f.sent.length,0);
  const requested=await f.profile.POST(f.request('/api/profile/login-methods',{action:'request',currentPin:'test-password'}));assert.equal(requested.status,200);const challenge=await requested.json();
  const token=f.sql.prepare('SELECT code_hash FROM sms_login_challenges').get();assert.notEqual(token.code_hash,f.sent[0].code);
  const enabled=await f.profile.POST(f.request('/api/profile/login-methods',{action:'enable',challengeId:challenge.challengeId,code:f.sent[0].code}));assert.equal((await enabled.json()).smsEnabled,true);assert.equal(f.sql.prepare('SELECT count(*) AS n FROM audit_events').get().n,1);
  // Reuse is rejected, and the account-wide send cooldown covers enable/login.
  assert.equal((await f.profile.POST(f.request('/api/profile/login-methods',{action:'enable',challengeId:challenge.challengeId,code:f.sent[0].code}))).status,400);
  const cooldown=await f.login.POST(f.request('/api/auth/sms-login',{action:'request',identity:'test.user'}));assert.equal(cooldown.status,429,JSON.stringify(await cooldown.json()));
  f.sql.exec("UPDATE sms_login_challenges SET requested_at=datetime('now','-2 minutes')");
  const loginChallenge=await (await f.login.POST(f.request('/api/auth/sms-login',{action:'request',identity:'test.user'}))).json();
  const entered=await f.login.POST(f.request('/api/auth/sms-login',{action:'verify',challengeId:loginChallenge.challengeId,code:f.sent.at(-1).code}));assert.equal(entered.status,200);assert.match(entered.headers.get('Set-Cookie'),/HttpOnly; SameSite=Strict; Secure; Max-Age=10800/);
  const replay=await f.login.POST(f.request('/api/auth/sms-login',{action:'verify',challengeId:loginChallenge.challengeId,code:f.sent.at(-1).code}));assert.equal(replay.status,400);
  assert.ok((await f.auth.startSession('test.user','test-password')).user);
  const disable=await f.profile.POST(f.request('/api/profile/login-methods',{action:'disable',currentPin:'test-password'}));assert.equal((await disable.json()).smsEnabled,false);
 }finally{f.sql.close();}
});
test('expired, wrong-purpose, five failed attempts, changed mobile and disabled accounts cannot log in',async()=>{
 const f=await fixture();try{
  const c=await f.auth.createSmsLoginChallenge(f.user,'enable');
  await assert.rejects(f.auth.consumeSmsLoginChallenge(c.id,c.code,'login'),/RESET_CODE_INVALID/);
  await assert.rejects(f.auth.consumeSmsLoginChallenge(c.id,c.code,'enable','someone-else'),/RESET_CODE_INVALID/);
  for(let i=0;i<5;i++)await assert.rejects(f.auth.consumeSmsLoginChallenge(c.id,'invalid','enable'),/RESET_CODE_INVALID/);
  await assert.rejects(f.auth.consumeSmsLoginChallenge(c.id,c.code,'enable'),/RESET_CODE_INVALID/);
  f.sql.exec('DELETE FROM sms_login_challenges');const expired=await f.auth.createSmsLoginChallenge(f.user,'enable');f.sql.exec("UPDATE sms_login_challenges SET expires_at=datetime('now','-1 second')");await assert.rejects(f.auth.consumeSmsLoginChallenge(expired.id,expired.code,'enable'),/RESET_CODE_INVALID/);
  f.sql.exec('DELETE FROM sms_login_challenges');const changed=await f.auth.createSmsLoginChallenge(f.user,'enable');f.sql.exec("UPDATE factory_users SET mobile='09121111111'");await assert.rejects(f.auth.consumeSmsLoginChallenge(changed.id,changed.code,'enable'),/RESET_CODE_INVALID/);
  f.sql.exec("UPDATE factory_users SET is_active=0");assert.equal(await f.auth.smsLoginUser('test.user'),null);
  assert.equal((await f.login.POST(f.request('/api/auth/sms-login',{action:'request',identity:'test.user'},'https://evil.invalid'))).status,403);
 }finally{f.sql.close();}
});
test('only activity POST renews a live session; reads never renew and expired sessions cannot be revived',async()=>{
 const f=await fixture();try{
  const request=new Request('https://erp.invalid/api/auth/me',{headers:{cookie:'bpa_session=local-session'}});
  const before=f.sql.prepare("SELECT expires_at FROM app_sessions WHERE id='local-session'").get().expires_at;
  await f.auth.getSessionUser(request);assert.equal(f.sql.prepare("SELECT expires_at FROM app_sessions WHERE id='local-session'").get().expires_at,before);
  f.sql.exec("UPDATE app_sessions SET expires_at=datetime('now','+1 minute')");assert.equal(await f.auth.recordSessionActivity(request),true);
  const seconds=f.sql.prepare("SELECT CAST(strftime('%s',expires_at)-strftime('%s','now') AS INTEGER) AS seconds FROM app_sessions WHERE id='local-session'").get().seconds;assert.equal(seconds,10800);
  f.sql.exec("UPDATE app_sessions SET expires_at=datetime('now','-1 second')");assert.equal(await f.auth.recordSessionActivity(request),false);assert.equal(await f.auth.getSessionUser(request),null);
 }finally{f.sql.close();}
});
test('runtime upgrade preserves business data and never extends existing sessions on restart',async()=>{
 const f=await fixture();try{
  const source=await readFile(new URL('../deployment/node-host/server.mjs',import.meta.url),'utf8');
  const upgrade=source.match(/DB\.database\.exec\(`(BEGIN IMMEDIATE;[\s\S]*?COMMIT;)`\)/)?.[1];assert.ok(upgrade);
  f.sql.exec("CREATE TABLE production_test(id TEXT PRIMARY KEY,qty REAL);INSERT INTO production_test VALUES('preserve',127);UPDATE app_sessions SET expires_at=datetime('now','+12 hours')");
  f.sql.exec(upgrade);assert.equal(f.sql.prepare("SELECT CAST(strftime('%s',expires_at)-strftime('%s','now') AS INTEGER) AS seconds FROM app_sessions").get().seconds,10800);
  f.sql.exec("UPDATE app_sessions SET expires_at=datetime('now','+1 minute')");f.sql.exec(upgrade);
  assert.equal(f.sql.prepare("SELECT CAST(strftime('%s',expires_at)-strftime('%s','now') AS INTEGER) AS seconds FROM app_sessions").get().seconds,60);
  assert.equal(f.sql.prepare('SELECT qty FROM production_test').get().qty,127);
 }finally{f.sql.close();}
});
test('failed audit cannot silently enable SMS login',async()=>{
 const f=await fixture();try{
  const challenge=await f.auth.createSmsLoginChallenge(f.user,'enable');
  f.sql.exec("CREATE TRIGGER reject_audit BEFORE INSERT ON audit_events BEGIN SELECT RAISE(ABORT,'synthetic audit failure'); END");
  const r=await f.profile.POST(f.request('/api/profile/login-methods',{action:'enable',challengeId:challenge.id,code:challenge.code}));
  assert.equal(r.status,400);assert.equal((await f.auth.smsLoginSettings(f.user)).smsEnabled,false);
 }finally{f.sql.close();}
});
