import * as base14OperationStore from '../db/access-operations.mjs';
import * as base14OperationHttp from '../app/lib/access-operations.mjs';
import {loadApiV1Auth, loadApiKeyAdmin, loadApiKeyHttp} from './helpers/api-v1-modules.mjs';
import * as runtimeErrors from './helpers/runtime-schema-errors.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import vm from 'node:vm';
import ts from 'typescript';
import {SqliteBinding} from '../deployment/node-host/sqlite.mjs';
import * as password from '../app/lib/password-policy.mjs';
import * as monthly from '../app/lib/monthly-plan-policy.mjs';
import * as access from '../app/lib/access-policy.mjs';
import * as systemAccess from '../app/lib/system-access.mjs';import * as jk4Names from '../app/lib/jk4-access-names.mjs';
import * as role from '../app/lib/role-policy.mjs';
import * as qa from '../app/lib/qa-role.mjs';
import * as injection from '../app/lib/injection-workflow-policy.mjs';
import * as mfa from '../app/lib/mfa-service.mjs';
import {totpAt} from '../app/lib/totp.mjs';
import * as appearance from '../app/lib/appearance.mjs';

async function load(file,imports){
 const sessions=await import('../db/session-management.mjs');
 imports={'./access-operations.mjs':base14OperationStore,'../app/lib/access-operations.mjs':base14OperationHttp,'./session-management.mjs':sessions,'../../../../db/session-management.mjs':sessions,...imports};
 const mod={exports:{}};
 vm.runInNewContext(ts.transpileModule(await readFile(new URL('../'+file,import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,
 {module:mod,exports:mod.exports,require:key=>{if(key==='./access-operations.mjs')return base14OperationStore;if(key==='../app/lib/access-operations.mjs')return base14OperationHttp;if(key==='./api-v1-auth')return loadApiV1Auth(imports['./runtime-schema']);if(key==='../../../db/api-key-admin')return loadApiKeyAdmin({runtime:imports['../../../db/runtime-schema'],auth:imports['../../../db/auth'],database:imports['../../../db']});if(key==='../../lib/api-key-http')return loadApiKeyHttp();assert.ok(key in imports,key);return imports[key];},crypto,TextEncoder,Uint8Array,Date,Error,Request,Response,Headers,URL});
 return mod.exports;
}
const safePassword='vZ!qR7tN2xYm',key='local-only-policy-rollout-key'.repeat(3);
async function fixture({owner=false}={}){
 const d1=new SqliteBinding(':memory:'),sql=d1.database;
 sql.exec(`CREATE TABLE factory_users(id TEXT PRIMARY KEY,username TEXT,display_name TEXT,role_title TEXT,email TEXT DEFAULT '',mobile TEXT DEFAULT '',avatar_key TEXT DEFAULT '',must_change_pin INTEGER DEFAULT 0,is_active INTEGER DEFAULT 1,pin_hash TEXT,pin_salt TEXT DEFAULT '',pin_iterations INTEGER DEFAULT 0,failed_login_count INTEGER DEFAULT 0,locked_until TEXT DEFAULT '',password_policy_version INTEGER NOT NULL DEFAULT 0);
 CREATE TABLE app_sessions(id TEXT PRIMARY KEY,user_id TEXT,expires_at TEXT,created_at TEXT DEFAULT CURRENT_TIMESTAMP,password_policy_version INTEGER NOT NULL DEFAULT 0);
 CREATE TABLE user_appearance_preferences(user_id TEXT PRIMARY KEY,theme TEXT DEFAULT 'light',background_key TEXT DEFAULT '');
 CREATE TABLE role_permissions(role_title TEXT,view_id TEXT,can_view INTEGER,can_record INTEGER,can_edit INTEGER,can_approve INTEGER);
 CREATE TABLE audit_events(id TEXT PRIMARY KEY,area TEXT,action TEXT,entity_type TEXT,entity_id TEXT,summary TEXT,before_data TEXT,after_data TEXT,created_by_user_id TEXT,created_by_name TEXT);
 CREATE TABLE pin_reset_tokens(id TEXT PRIMARY KEY,user_id TEXT,code_hash TEXT,code_salt TEXT,expires_at TEXT,attempt_count INTEGER DEFAULT 0,used_at TEXT DEFAULT '',requested_at TEXT DEFAULT CURRENT_TIMESTAMP);`);
 for(const file of ['0067_sms_login.sql','0070_optional_mfa.sql','0072_detailed_access.sql'])sql.exec(await readFile(new URL('../drizzle/'+file,import.meta.url),'utf8'));
 sql.exec(await readFile(new URL('../drizzle/0109_session_management.sql',import.meta.url),'utf8'));
 const id=owner?'usr-milad-zamani':'synthetic';
 sql.prepare('INSERT INTO factory_users(id,username,display_name,role_title,mobile,pin_hash) VALUES(?,?,?,?,?,?)').run(id,'synthetic.user','Synthetic','ordinary','09120000000',createHash('sha256').update('legacy').digest('hex'));
 sql.prepare("INSERT INTO app_sessions(id,user_id,expires_at) VALUES('existing',?,datetime('now','+2 hours'))").run(id);
 const auth=await load('db/auth.ts',{'../app/lib/password-policy.mjs':password,'../app/lib/monthly-plan-policy.mjs':monthly,'../app/lib/access-policy.mjs':access,'../app/lib/system-access.mjs':systemAccess,'../app/lib/jk4-access-names.mjs':jk4Names,'../app/lib/role-policy.mjs':role,'../app/lib/qa-role.mjs':qa,'../app/lib/injection-workflow-policy.mjs':injection,'./runtime-schema':{getRuntimeD1:()=>d1},'./audit':{writeAudit:async()=>{}}});
 const request=(session='existing',path='/api/auth/me',payload)=>new Request('https://erp.invalid'+path,{method:payload?'POST':'GET',headers:{cookie:'bpa_session='+session,origin:'https://erp.invalid','Content-Type':'application/json'},...(payload?{body:JSON.stringify(payload)}:{})});
 const user=await auth.getSessionUser(request());
 return {d1,sql,id,auth,user,request,close:()=>d1.close(),snapshot:()=>JSON.stringify(['factory_users','app_sessions','audit_events','pin_reset_tokens'].map(table=>sql.prepare('SELECT * FROM '+table).all()))};
}

test('owner reversal: new and existing password sessions remain usable without forced change',async()=>{
 const f=await fixture();try{
  assert.equal((await f.auth.requireSessionUser(f.request())).id,f.id);
  const expires=f.sql.prepare("SELECT expires_at FROM app_sessions WHERE id='existing'").get().expires_at;
  const login=await f.auth.startSession('synthetic.user','legacy');
  assert.equal(login.user.mustChangePin,0);
  const fresh=f.request(login.id);
  assert.equal((await f.auth.getSessionUser(fresh)).mustChangePin,0);
  assert.equal((await f.auth.requireSessionUser(fresh)).id,f.id);
  assert.equal((await f.auth.requireSessionUser(f.request())).id,f.id);
  assert.equal(f.sql.prepare("SELECT expires_at FROM app_sessions WHERE id='existing'").get().expires_at,expires);
  assert.equal(f.sql.prepare('SELECT must_change_pin,password_policy_version FROM factory_users').get().must_change_pin,0);
  assert.equal(f.sql.prepare('SELECT password_policy_version FROM factory_users').get().password_policy_version,0,'hash upgrade is not policy acknowledgement');
  assert.doesNotMatch(JSON.stringify(login.user),/pinHash|pin_hash|pinSalt|pin_salt|credentialHash/);
 }finally{f.close();}
});

test('strong self password change and audit atomically acknowledge the policy and unlock the fresh session',async()=>{
 const f=await fixture();try{
  const login=await f.auth.startSession('synthetic.user','legacy'),user=await f.auth.getSessionUser(f.request(login.id));
  const before=f.snapshot();
  await assert.rejects(f.auth.updateUserProfile(user,{currentPin:'legacy',newPin:'weak'}),/WEAK_PASSWORD/);assert.equal(f.snapshot(),before);
  f.sql.exec("CREATE TRIGGER reject_password_audit BEFORE INSERT ON audit_events BEGIN SELECT RAISE(ABORT,'audit unavailable'); END");
  await assert.rejects(f.auth.updateUserProfile(user,{currentPin:'legacy',newPin:safePassword},f.request(login.id)),/audit unavailable/);assert.equal(f.snapshot(),before);
  f.sql.exec('DROP TRIGGER reject_password_audit');
  const changed=await f.auth.updateUserProfile(user,{currentPin:'legacy',newPin:safePassword},f.request(login.id));
  assert.equal(changed.mustChangePin,0);
  assert.equal(f.sql.prepare('SELECT password_policy_version FROM factory_users').get().password_policy_version,1);
  assert.equal((await f.auth.requireSessionUser(f.request(login.id))).id,f.id);
  assert.equal((await f.auth.startSession('synthetic.user',safePassword)).user.mustChangePin,0);
  const audit=f.sql.prepare('SELECT * FROM audit_events').all();assert.equal(audit.length,1);assert.equal(audit[0].action,'self_change_password');
  assert.doesNotMatch(JSON.stringify(audit),/vZ!qR7tN2xYm|legacy|pin_hash|pin_salt/);
 }finally{f.close();}
});

test('SMS login does not force a password change or acknowledge policy',async()=>{
 const f=await fixture();try{
  f.sql.prepare("INSERT INTO sms_login_settings(user_id,mobile,enabled,verified_at) VALUES(?,?,1,CURRENT_TIMESTAMP)").run(f.id,'09120000000');
  const challenge=await f.auth.createSmsLoginChallenge(f.user,'login'),login=await f.auth.finishSmsLogin(challenge.id,challenge.code);
  assert.equal(login.user.mustChangePin,0);assert.equal((await f.auth.requireSessionUser(f.request(login.id))).id,f.id);
  assert.equal(f.sql.prepare('SELECT password_policy_version FROM factory_users').get().password_policy_version,0);
 }finally{f.close();}
});

test('optional MFA and recovery verification remain required without a password-change gate',async()=>{
 const f=await fixture({owner:true});try{
  assert.equal((await f.auth.startSession('synthetic.user','legacy')).user.mustChangePin,0);
  const begin=(purpose)=>mfa.beginFactorChallenge(f.d1,f.id,purpose,'totp',key,async()=>{throw Error('no SMS');});
  const enrollment=await begin('enroll');const step=Math.floor(Date.now()/30000);
  const enabled=await mfa.confirmFactorChallenge(f.d1,key,enrollment.token,await totpAt(enrollment.secret,step-1),'enroll',{userId:f.id,keepSessionId:'existing'});
  const pending=await f.auth.startSession('synthetic.user','legacy');assert.equal(pending.secondFactorRequired,true);assert.equal(pending.id,undefined);
  for(const code of [await totpAt(enrollment.secret,step),enabled.recoveryCodes[0]]){
   const challenge=await begin('login'),login=await mfa.confirmFactorChallenge(f.d1,key,challenge.token,code,'login');
   assert.equal((await f.auth.getSessionUser(f.request(login.sessionId))).mustChangePin,0);
   assert.equal((await f.auth.requireSessionUser(f.request(login.sessionId))).id,f.id);
  }
  assert.equal(f.sql.prepare('SELECT password_policy_version FROM factory_users').get().password_policy_version,0);
 }finally{f.close();}
});

test('verified SMS password recovery acknowledges only with atomic password+token+audit commit, retaining MFA',async()=>{
 const f=await fixture();try{
  f.sql.prepare("INSERT INTO user_mfa(user_id,method,recovery_hashes) VALUES(?,'totp','[]')").run(f.id);
  const token=await f.auth.requestPinRecovery('synthetic.user','09120000000');
  f.sql.exec("CREATE TRIGGER reject_recovery_audit BEFORE INSERT ON audit_events BEGIN SELECT RAISE(ABORT,'audit unavailable'); END");const before=f.snapshot();
  await assert.rejects(f.auth.resetPinWithSmsCode('synthetic.user',token.code,safePassword),/RESET_CODE_INVALID/);assert.equal(f.snapshot(),before);
  f.sql.exec('DROP TRIGGER reject_recovery_audit');
  assert.equal((await f.auth.resetPinWithSmsCode('synthetic.user',token.code,safePassword)).reset,true);
  assert.equal(f.sql.prepare('SELECT password_policy_version FROM factory_users').get().password_policy_version,1);
  assert.equal(f.sql.prepare('SELECT action FROM audit_events').get().action,'recover_password');
  assert.equal(f.sql.prepare('SELECT method FROM user_mfa').get().method,'totp');
  assert.equal((await f.auth.startSession('synthetic.user',safePassword)).secondFactorRequired,true);
  const committed=f.snapshot();await assert.rejects(f.auth.resetPinWithSmsCode('synthetic.user',token.code,safePassword),/RESET_CODE_INVALID/);assert.equal(f.snapshot(),committed);
 }finally{f.close();}
});

test('new admin reset does not schedule a forced personal password change',async()=>{
 const f=await fixture();try{
  f.sql.exec('UPDATE factory_users SET password_policy_version=1');
  const manager={id:'synthetic-admin',roleTitle:'admin',accessResolved:true,permissions:[{viewId:'admin',canView:1,canEdit:1}]};
  await f.auth.adminSaveUser(manager,{id:f.id,username:'synthetic.user',displayName:'Synthetic',roleTitle:'ordinary',newPin:safePassword});
  const row=f.sql.prepare('SELECT password_policy_version,must_change_pin FROM factory_users').get();assert.equal(row.must_change_pin,0);assert.equal(row.password_policy_version,0);
  assert.equal((await f.auth.startSession('synthetic.user',safePassword)).user.mustChangePin,0);
 }finally{f.close();}
});

test('legacy forced-change flags are ignored by read-only auth without mutating any stored row',async()=>{
 const f=await fixture();try{f.sql.exec("UPDATE factory_users SET must_change_pin=1,password_policy_version=0;UPDATE app_sessions SET password_policy_version=99");const before=f.snapshot();for(let i=0;i<2;i++){const user=await f.auth.requireSessionUser(f.request());assert.equal(user.id,f.id);assert.equal(user.mustChangePin,0);}assert.equal(f.snapshot(),before);}finally{f.close();}
});

test('profile update and optional password change both return an unrestricted response',async()=>{
 const f=await fixture();try{
  const login=await f.auth.startSession('synthetic.user','legacy');
  const profile=await load('app/api/profile/route.ts',{'../../lib/password-policy.mjs':password,'cloudflare:workers':{env:{}},'../../../db':{getD1:()=>f.d1},'../../../db/auth':f.auth});
  const noPassword=await profile.PATCH(f.request(login.id,'/api/profile',{email:'synthetic@example.invalid'}));
  assert.equal(noPassword.status,200);assert.equal((await noPassword.json()).user.mustChangePin,0);
  assert.equal((await f.auth.requireSessionUser(f.request(login.id))).id,f.id);
  const changed=await profile.PATCH(f.request(login.id,'/api/profile',{currentPin:'legacy',newPin:safePassword}));
  assert.equal(changed.status,200);assert.equal((await changed.json()).user.mustChangePin,0);
  assert.equal((await f.auth.requireSessionUser(f.request(login.id))).id,f.id);
 }finally{f.close();}
});

test('migration preserves every existing credential/session and business record while assigning version zero',async()=>{
 const d1=new SqliteBinding(':memory:'),sql=d1.database;try{
  sql.exec("CREATE TABLE factory_users(id TEXT PRIMARY KEY,pin_hash TEXT,must_change_pin INTEGER);CREATE TABLE app_sessions(id TEXT PRIMARY KEY,user_id TEXT,expires_at TEXT);CREATE TABLE operational_records(id TEXT,qty INTEGER);INSERT INTO factory_users VALUES('legacy','CANARY-HASH',0);INSERT INTO app_sessions VALUES('existing','legacy','2099-01-01');INSERT INTO operational_records VALUES('preserve',127)");
  const snapshot=()=>JSON.stringify([sql.prepare('SELECT id,pin_hash,must_change_pin FROM factory_users').all(),sql.prepare('SELECT id,user_id,expires_at FROM app_sessions').all(),sql.prepare('SELECT * FROM operational_records').all()]);const before=snapshot();
  sql.exec(await readFile(new URL('../drizzle/0107_password_policy_rollout.sql',import.meta.url),'utf8'));
  assert.equal(snapshot(),before);assert.equal(sql.prepare('SELECT password_policy_version FROM factory_users').get().password_policy_version,0);assert.equal(sql.prepare('SELECT password_policy_version FROM app_sessions').get().password_policy_version,0);
 }finally{d1.close();}
});

test('real login/me/profile and ERP reads accept legacy flags without writing auth rows',async()=>{
 const f=await fixture();try{
  const noMfa={mfaFailure:()=>Response.json({error:'auth failed'},{status:503})};
  const loginApi=await load('app/api/auth/login/route.ts',{'../../../../db/auth':f.auth,'../../../../db/mfa':noMfa,'../../../../db/runtime-schema':runtimeErrors});
  const response=await loginApi.POST(f.request('existing','/api/auth/login',{identity:'synthetic.user',pin:'legacy'}));assert.equal(response.status,200);assert.equal((await response.json()).user.mustChangePin,0);
  const sessionId=response.headers.get('set-cookie').match(/bpa_session=([^;]+)/)[1];
  const me=await load('app/api/auth/me/route.ts',{'../../../../db/auth':f.auth,'../../../../db/runtime-schema':runtimeErrors});
  const profile=await load('app/api/profile/route.ts',{'../../lib/password-policy.mjs':password,'cloudflare:workers':{env:{}},'../../../db':{getD1:()=>f.d1},'../../../db/auth':f.auth});
  const erp=await load('app/api/appearance/route.ts',{'cloudflare:workers':{env:{}},'../../../db':{getD1:()=>f.d1},'../../../db/auth':f.auth,'../../lib/appearance.mjs':appearance});
  const before=f.snapshot();
  assert.equal((await (await me.GET(f.request(sessionId))).json()).user.mustChangePin,0);
  const ownProfile=await profile.GET(f.request(sessionId));assert.equal(ownProfile.status,200);assert.equal((await ownProfile.json()).user.mustChangePin,0);
  assert.equal((await erp.GET(f.request(sessionId))).status,200);
  assert.equal(f.snapshot(),before,'auth and forbidden ERP reads must not write credentials/session/audit');
 }finally{f.close();}
});
