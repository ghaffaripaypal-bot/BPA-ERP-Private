import * as base14OperationStore from '../db/access-operations.mjs';
import * as base14OperationHttp from '../app/lib/access-operations.mjs';
import {loadApiV1Auth} from './helpers/api-v1-modules.mjs';
import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';import {createHash} from 'node:crypto';import ts from 'typescript';import {SqliteBinding} from '../deployment/node-host/sqlite.mjs';
import * as password from '../app/lib/password-policy.mjs';import * as monthly from '../app/lib/monthly-plan-policy.mjs';import * as access from '../app/lib/access-policy.mjs';import * as systemAccess from '../app/lib/system-access.mjs';import * as jk4Names from '../app/lib/jk4-access-names.mjs';import * as role from '../app/lib/role-policy.mjs';import * as qa from '../app/lib/qa-role.mjs';import * as injection from '../app/lib/injection-workflow-policy.mjs';import * as sessions from '../db/session-management.mjs';import * as mfaService from '../app/lib/mfa-service.mjs';import {totpAt} from '../app/lib/totp.mjs';
function load(file,imports){const exports={};const compiled=ts.transpileModule(readFileSync(new URL('../'+file,import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;new Function('require','exports',compiled)(name=>{if(name==='./access-operations.mjs')return base14OperationStore;if(name==='../app/lib/access-operations.mjs')return base14OperationHttp;if(name==='./api-v1-auth')return loadApiV1Auth(imports['./runtime-schema']);if(!(name in imports))throw Error('Unbound '+name);return imports[name];},exports);return exports;}
function fixture(){
 const d1=new SqliteBinding(':memory:'),sql=d1.database,key='local-session-integration-key-'.repeat(3),sent=[];
 sql.exec(`CREATE TABLE factory_users(id TEXT PRIMARY KEY,username TEXT,display_name TEXT,role_title TEXT,email TEXT DEFAULT '',mobile TEXT DEFAULT '',avatar_key TEXT DEFAULT '',must_change_pin INTEGER DEFAULT 0,is_active INTEGER DEFAULT 1,pin_hash TEXT,pin_salt TEXT DEFAULT '',pin_iterations INTEGER DEFAULT 0,failed_login_count INTEGER DEFAULT 0,locked_until TEXT DEFAULT '');
 CREATE TABLE app_sessions(id TEXT PRIMARY KEY,user_id TEXT,expires_at TEXT,created_at TEXT DEFAULT CURRENT_TIMESTAMP);
 CREATE TABLE role_permissions(role_title TEXT,view_id TEXT,can_view INTEGER,can_record INTEGER,can_edit INTEGER,can_approve INTEGER);
 CREATE TABLE audit_events(id TEXT PRIMARY KEY,area TEXT,action TEXT,entity_type TEXT,entity_id TEXT,summary TEXT,before_data TEXT,after_data TEXT,created_by_user_id TEXT,created_by_name TEXT);`);
 for(const file of ['0067_sms_login.sql','0070_optional_mfa.sql','0072_detailed_access.sql','0078_web_push.sql','0107_password_policy_rollout.sql','0109_session_management.sql'])sql.exec(readFileSync(new URL('../drizzle/'+file,import.meta.url),'utf8'));
 sql.prepare('INSERT INTO factory_users(id,username,display_name,role_title,mobile,pin_hash) VALUES(?,?,?,?,?,?)').run('A','synthetic.user','Synthetic','ordinary','09120000000',createHash('sha256').update('legacy').digest('hex'));
 const auth=load('db/auth.ts',{'../app/lib/password-policy.mjs':password,'../app/lib/monthly-plan-policy.mjs':monthly,'../app/lib/access-policy.mjs':access,'../app/lib/system-access.mjs':systemAccess,'../app/lib/jk4-access-names.mjs':jk4Names,'../app/lib/role-policy.mjs':role,'../app/lib/qa-role.mjs':qa,'../app/lib/injection-workflow-policy.mjs':injection,'./runtime-schema':{getRuntimeD1:()=>d1},'./audit':{writeAudit:async()=>{}},'./session-management.mjs':sessions});
 const sms={sendLoginCodeSms:async(mobile,code)=>sent.push({mobile,code})};
 const mfa=load('db/mfa.ts',{'cloudflare:workers':{env:{BPA_MFA_KEY:key}},'./runtime-schema':{getRuntimeD1:()=>d1},'./auth':auth,'../app/lib/mfa-service.mjs':mfaService,'./login-sms':sms});
 const imports={'../../../../db/auth':auth,'../../../../db/mfa':mfa,'../../../../db/login-sms':sms,'../../../../db/session-management.mjs':sessions,'../../../../db/runtime-schema':{getRuntimeD1:()=>d1}};
 const login=load('app/api/auth/login/route.ts',imports),smsLogin=load('app/api/auth/sms-login/route.ts',imports),mfaLogin=load('app/api/auth/mfa/route.ts',imports),management=load('app/api/profile/sessions/route.ts',imports);
 const request=(path,payload,{cookie='',ua='Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/130.0 Safari/537.36'}={})=>new Request('https://erp.test'+path,{method:payload?'POST':'GET',headers:{origin:'https://erp.test',cookie,'user-agent':ua,'Content-Type':'application/json'},...(payload?{body:JSON.stringify(payload)}:{})});
 return {sql,d1,key,auth,login,smsLogin,mfaLogin,management,request,sent,close:()=>d1.close()};
}
test('actual PIN handler captures sanitized request device/browser and preserves next-login gate; GET cannot renew and revoked auth/activity fail',async()=>{
 const f=fixture();try{
  const response=await f.login.POST(f.request('/api/auth/login',{identity:'synthetic.user',pin:'legacy'}));assert.equal(response.status,200,await response.clone().text());const cookie=response.headers.get('set-cookie').split(';')[0],user=(await response.json()).user;assert.equal(user.mustChangePin,0);
  const row=f.sql.prepare('SELECT * FROM app_sessions').get();assert.equal(row.device_label,'رایانه ویندوز');assert.equal(row.browser_label,'Chrome');assert.ok(row.last_active_at);assert.equal(row.password_policy_version,1);
  const req=f.request('/api/profile/sessions',undefined,{cookie}),before=JSON.stringify(f.sql.prepare('SELECT * FROM app_sessions').all());const listed=await(await f.management.GET(req)).json();assert.equal(listed.sessions.length,1);assert.equal(JSON.stringify(f.sql.prepare('SELECT * FROM app_sessions').all()),before);
  assert.equal((await f.management.POST(f.request('/api/profile/sessions',{action:'revoke',id:listed.sessions[0].id,confirmed:true},{cookie}))).status,200);
  assert.equal(await f.auth.getSessionUser(req),null);assert.equal(await f.auth.recordSessionActivity(req),false);
 }finally{f.close();}
});
test('existing debounced activity updates last-seen at most every five minutes and cannot revive revoked/expired sessions',async()=>{
 const f=fixture();try{
  f.sql.exec("INSERT INTO app_sessions(id,user_id,expires_at) VALUES('old','A',datetime('now','+1 minute'))");const req=f.request('/api/auth/activity',undefined,{cookie:'bpa_session=old'});
  assert.equal(await f.auth.recordSessionActivity(req),true);const first=f.sql.prepare("SELECT last_active_at FROM app_sessions WHERE id='old'").get().last_active_at;assert.ok(first);
  f.sql.exec("UPDATE app_sessions SET last_active_at=datetime('now','-1 minute') WHERE id='old'");const recent=f.sql.prepare("SELECT last_active_at FROM app_sessions WHERE id='old'").get().last_active_at;await f.auth.recordSessionActivity(req);assert.equal(f.sql.prepare("SELECT last_active_at FROM app_sessions WHERE id='old'").get().last_active_at,recent);
  f.sql.exec("UPDATE app_sessions SET last_active_at=datetime('now','-6 minutes') WHERE id='old'");await f.auth.recordSessionActivity(req);assert.equal(f.sql.prepare("SELECT last_active_at FROM app_sessions WHERE id='old'").get().last_active_at,first);
  f.sql.exec("UPDATE app_sessions SET revoked_at=CURRENT_TIMESTAMP WHERE id='old'");assert.equal(await f.auth.recordSessionActivity(req),false);assert.equal(await f.auth.getSessionUser(req),null);
 }finally{f.close();}
});
test('actual SMS handler captures the verifying request metadata without acknowledging password policy',async()=>{
 const f=fixture();try{
  f.sql.exec("INSERT INTO sms_login_settings(user_id,mobile,enabled,verified_at) VALUES('A','09120000000',1,CURRENT_TIMESTAMP)");
  const requested=await f.smsLogin.POST(f.request('/api/auth/sms-login',{action:'request',identity:'synthetic.user'}));assert.equal(requested.status,200);const challenge=await requested.json();
  const response=await f.smsLogin.POST(f.request('/api/auth/sms-login',{action:'verify',challengeId:challenge.challengeId,code:f.sent[0].code},{ua:'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Version/17.0 Mobile Safari/604.1'}));assert.equal(response.status,200,await response.clone().text());
  assert.equal((await response.json()).user.mustChangePin,0);const row=f.sql.prepare('SELECT * FROM app_sessions').get();assert.equal(row.device_label,'گوشی iPhone');assert.equal(row.browser_label,'Safari');assert.equal(f.sql.prepare('SELECT password_policy_version FROM factory_users').get().password_policy_version,0);
 }finally{f.close();}
});
test('full password + MFA HTTP handlers capture only final verification UA, create no premature session, and keep replay/policy protections',async()=>{
 const f=fixture();try{
  const enrollment=await mfaService.beginFactorChallenge(f.d1,'A','enroll','totp',f.key,async()=>{throw Error('no SMS');});const step=Math.floor(Date.now()/30000);
  const enabled=await mfaService.confirmFactorChallenge(f.d1,f.key,enrollment.token,await totpAt(enrollment.secret,step-1),'enroll',{userId:'A'});
  const initial=await f.login.POST(f.request('/api/auth/login',{identity:'synthetic.user',pin:'legacy'}));assert.equal(initial.status,200,await initial.clone().text());assert.equal((await initial.json()).secondFactorRequired,true);assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM app_sessions').get().n,0);
  const cookie=initial.headers.get('set-cookie').split(';')[0],request=f.request('/api/auth/mfa',{code:enabled.recoveryCodes[0]},{cookie,ua:'Mozilla/5.0 (Android 15; Mobile) Firefox/131.0'});
  const response=await f.mfaLogin.POST(request);assert.equal(response.status,200,await response.clone().text());const user=(await response.json()).user;assert.equal(user.mustChangePin,0);
  const row=f.sql.prepare('SELECT * FROM app_sessions').get();assert.equal(row.device_label,'دستگاه Android');assert.equal(row.browser_label,'Firefox');assert.ok(row.last_active_at);assert.equal(row.password_policy_version,1);
  assert.equal((await f.mfaLogin.POST(f.request('/api/auth/mfa',{code:enabled.recoveryCodes[0]},{cookie}))).status,410);assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM app_sessions').get().n,1);
  assert.equal(f.sql.prepare('SELECT password_policy_version FROM factory_users').get().password_policy_version,0);
 }finally{f.close();}
});
test('real effective admin user view and edit grants gate another account; finance, guessed role and read-only admin cannot revoke it',async()=>{
 const f=fixture();try{
  f.sql.exec("INSERT INTO factory_users(id,username,display_name,role_title,pin_hash) VALUES('B','foreign.user','Foreign','ordinary','unused');INSERT INTO app_sessions(id,user_id,expires_at) VALUES('actor','A',datetime('now','+1 hour')),('target','B',datetime('now','+1 hour'));INSERT INTO role_permissions VALUES('ordinary','finance',1,1,1,1)");
  const own={cookie:'bpa_session=actor'},other=()=>f.management.GET(f.request('/api/profile/sessions?targetUserId=B',undefined,own));
  assert.equal((await other()).status,403);
  f.sql.exec("UPDATE factory_users SET role_title='مدیر جامع' WHERE id='A'");assert.equal((await other()).status,403);f.sql.exec("UPDATE factory_users SET role_title='ordinary' WHERE id='A'");
  f.sql.exec("INSERT INTO role_permissions VALUES('ordinary','admin',1,0,1,0);INSERT INTO user_permission_overrides(user_id,view_id,can_view,can_record,can_edit,can_approve,updated_by_user_id) VALUES('A','admin:users',1,0,0,0,'A')");
  assert.equal((await other()).status,403);f.sql.exec("UPDATE user_permission_overrides SET can_edit=1 WHERE user_id='A' AND view_id='admin:users'");
  const response=await other();assert.equal(response.status,200,await response.clone().text());const listed=await response.json();assert.equal(listed.sessions.length,1);assert.equal(listed.sessions[0].current,false);
  const revoke=await f.management.POST(f.request('/api/profile/sessions',{action:'revoke',targetUserId:'B',id:listed.sessions[0].id},own));assert.equal(revoke.status,200,await revoke.clone().text());assert.equal(await f.auth.getSessionUser(f.request('/api/auth/me',undefined,{cookie:'bpa_session=target'})),null);assert.equal((await f.auth.getSessionUser(f.request('/api/auth/me',undefined,own))).id,'A');
  const audit=f.sql.prepare("SELECT * FROM audit_events WHERE action='revoke_session'").get();assert.equal(audit.created_by_user_id,'A');assert.equal(JSON.parse(audit.after_data).targetUserId,'B');
 }finally{f.close();}
});
