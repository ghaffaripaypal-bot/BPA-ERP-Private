import * as base14OperationStore from '../db/access-operations.mjs';
import * as base14OperationHttp from '../app/lib/access-operations.mjs';
import {loadApiV1Auth} from './helpers/api-v1-modules.mjs';
import * as runtimeErrors from './helpers/runtime-schema-errors.mjs';
import * as passwordPolicy from '../app/lib/password-policy.mjs';
import * as monthlyPlanPolicy from '../app/lib/monthly-plan-policy.mjs';
import * as systemAccess from '../app/lib/system-access.mjs';import * as jk4Names from '../app/lib/jk4-access-names.mjs';
import * as accessPolicy from '../app/lib/access-policy.mjs';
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
import * as mfa from '../app/lib/mfa-service.mjs';
import {totpAt,decryptFactorSecret} from '../app/lib/totp.mjs';
async function load(file,mocks,sandboxCrypto=crypto){
 const sessions=await import('../db/session-management.mjs');
 mocks={'./session-management.mjs':sessions,'../../../../db/session-management.mjs':sessions,...mocks};
 const source=await readFile(new URL('../'+file,import.meta.url),'utf8'),mod={exports:{}};
 const code=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}}).outputText;
 vm.runInNewContext(code,{module:mod,exports:mod.exports,require:key=>{if(key==='./access-operations.mjs')return base14OperationStore;if(key==='../app/lib/access-operations.mjs')return base14OperationHttp;if(key==='./api-v1-auth')return loadApiV1Auth(mocks['./runtime-schema']);if(key==='../app/lib/password-policy.mjs')return passwordPolicy;if(key==='../app/lib/monthly-plan-policy.mjs')return monthlyPlanPolicy;if(key==='../app/lib/system-access.mjs')return systemAccess;if(key==='../app/lib/jk4-access-names.mjs')return jk4Names;if(!(key in mocks))throw Error('Unexpected import '+key);return mocks[key];},crypto:sandboxCrypto,TextEncoder,Uint8Array,Request,Response,Headers,URL,Date,Error,console});return mod.exports;
}
async function fixture(options={}){
 const sql=new DatabaseSync(':memory:');
 sql.exec(`CREATE TABLE factory_users(id TEXT PRIMARY KEY,username TEXT,display_name TEXT,role_title TEXT,email TEXT DEFAULT '',mobile TEXT,avatar_key TEXT DEFAULT '',must_change_pin INTEGER DEFAULT 0,is_active INTEGER DEFAULT 1,pin_hash TEXT,pin_salt TEXT DEFAULT '',pin_iterations INTEGER DEFAULT 0,failed_login_count INTEGER DEFAULT 0,locked_until TEXT DEFAULT '');
 CREATE TABLE app_sessions(id TEXT PRIMARY KEY,user_id TEXT,expires_at TEXT,created_at TEXT DEFAULT CURRENT_TIMESTAMP);
 CREATE TABLE audit_events(id TEXT PRIMARY KEY,area TEXT,action TEXT,entity_type TEXT,entity_id TEXT,summary TEXT,before_data TEXT,after_data TEXT,created_by_user_id TEXT,created_by_name TEXT);
 CREATE TABLE role_permissions(role_title TEXT,view_id TEXT,can_view INTEGER,can_record INTEGER,can_edit INTEGER,can_approve INTEGER);`);
 sql.exec(await readFile(new URL('../drizzle/0067_sms_login.sql',import.meta.url),'utf8'));
 sql.exec(await readFile(new URL('../drizzle/0070_optional_mfa.sql',import.meta.url),'utf8'));
 sql.exec(await readFile(new URL('../drizzle/0072_detailed_access.sql',import.meta.url),'utf8'));
 sql.exec(await readFile(new URL('../drizzle/0107_password_policy_rollout.sql',import.meta.url),'utf8'));
 sql.exec(await readFile(new URL('../drizzle/0109_session_management.sql',import.meta.url),'utf8'));
 sql.prepare('INSERT INTO factory_users(id,username,display_name,role_title,mobile,pin_hash) VALUES(?,?,?,?,?,?)').run('test-user','test.user','کاربر آزمایشی','آزمایشی','09120000000',createHash('sha256').update('test-password').digest('hex'));
 const executed=[];
 const d1={prepare(text){let args=[];const statement={bind(...v){args=v;return statement;},async first(){executed.push({text,args:[...args]});return sql.prepare(text).get(...args)||null;},async all(){executed.push({text,args:[...args]});return {results:sql.prepare(text).all(...args)};},async run(){executed.push({text,args:[...args]});const r=sql.prepare(text).run(...args);return {meta:{changes:Number(r.changes)}};}};return statement;},async batch(queries){sql.exec('BEGIN');try{const result=[];for(const q of queries)result.push(await q.run());sql.exec('COMMIT');return result;}catch(e){sql.exec('ROLLBACK');throw e;}}};
 const auth=await load('db/auth.ts',{'../app/lib/access-policy.mjs':accessPolicy,'./runtime-schema':{getRuntimeD1:()=>d1},'./audit':{writeAudit:async()=>{}},'../app/lib/role-policy.mjs':{roleAllowsView},'../app/lib/qa-role.mjs':qa,'../app/lib/injection-workflow-policy.mjs':injection},options.crypto||crypto);
 const user=await auth.smsLoginUser('test.user'),sent=[],audits=[];
 const profile=await load('app/api/profile/login-methods/route.ts',{'../../../../db/auth':auth,'../../../../db':{getD1:()=>d1},'../../../../db/audit':{writeAudit:async(_u,a)=>audits.push(a)},'../../../../db/login-sms':{sendLoginCodeSms:async(mobile,code)=>sent.push({mobile,code})}});
 const login=await load('app/api/auth/sms-login/route.ts',{'../../../../db/auth':auth,'../../../../db/login-sms':{sendLoginCodeSms:async(mobile,code)=>sent.push({mobile,code})}});
 sql.prepare("INSERT INTO app_sessions(id,user_id,expires_at,created_at) VALUES('local-session','test-user',datetime('now','+3 hours'),CURRENT_TIMESTAMP)").run();
 const request=(path,payload,origin='https://erp.invalid')=>new Request('https://erp.invalid'+path,{method:'POST',headers:{cookie:'bpa_session=local-session',origin,'Content-Type':'application/json'},body:JSON.stringify(payload)});
 return {sql,d1,auth,user,profile,login,sent,audits,request,queries:executed};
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
  const entered=await f.login.POST(f.request('/api/auth/sms-login',{action:'verify',challengeId:loginChallenge.challengeId,code:f.sent.at(-1).code}));assert.equal(entered.status,200);assert.match(entered.headers.get('Set-Cookie'),/HttpOnly; SameSite=Strict; Secure; Max-Age=34560000/);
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
  const seconds=f.sql.prepare("SELECT CAST(strftime('%s',expires_at)-strftime('%s','now') AS INTEGER) AS seconds FROM app_sessions WHERE id='local-session'").get().seconds;assert.equal(seconds,34560000);
  f.sql.exec("UPDATE app_sessions SET expires_at=datetime('now','-1 second')");assert.equal(await f.auth.recordSessionActivity(request),false);assert.equal(await f.auth.getSessionUser(request),null);
 }finally{f.sql.close();}
});
test('activity resends a persistent cookie only for an active browser session and supports requests from existing tabs',async()=>{
 const f=await fixture();try{
  const activity=await load('app/api/auth/activity/route.ts',{'../../../../db/auth':f.auth});
  const before=()=>f.sql.prepare("SELECT expires_at FROM app_sessions WHERE id='local-session'").get().expires_at;
  const legacyExpiry=before();
  assert.equal((await activity.POST(f.request('/api/auth/activity',{userId:'other-account'}))).status,401);
  assert.equal((await activity.POST(f.request('/api/auth/activity',{},'https://other.invalid'))).status,403);
  assert.equal(before(),legacyExpiry);
  const response=await activity.POST(f.request('/api/auth/activity',{}));
  assert.equal(response.status,200);
  assert.match(response.headers.get('Set-Cookie'),/bpa_session=local-session; Path=\/; HttpOnly; SameSite=Strict; Secure; Max-Age=34560000/);
  assert.ok(before()>legacyExpiry);
  f.sql.exec("UPDATE app_sessions SET revoked_at=CURRENT_TIMESTAMP WHERE id='local-session'");
  const rejected=await activity.POST(f.request('/api/auth/activity',{userId:'test-user'}));
  assert.equal(rejected.status,401);
  assert.equal(rejected.headers.get('Set-Cookie'),null);
 }finally{f.sql.close();}
});
test('runtime upgrade preserves business data and never extends existing sessions on restart',async()=>{
 const f=await fixture();try{
  const source=await readFile(new URL('../deployment/node-host/server.mjs',import.meta.url),'utf8');
  const upgrade=source.match(/DB\.database\.exec\(`(BEGIN IMMEDIATE;[\s\S]*?COMMIT;)`\)/)?.[1];assert.ok(upgrade);
  f.sql.exec("CREATE TABLE production_test(id TEXT PRIMARY KEY,qty REAL);INSERT INTO production_test VALUES('preserve',127);UPDATE app_sessions SET expires_at=datetime('now','+400 days')");
  f.sql.exec(upgrade);assert.equal(f.sql.prepare("SELECT CAST(strftime('%s',expires_at)-strftime('%s','now') AS INTEGER) AS seconds FROM app_sessions").get().seconds,34560000);
  f.sql.exec("UPDATE app_sessions SET expires_at=datetime('now','+1 minute')");f.sql.exec(upgrade);
  assert.equal(f.sql.prepare("SELECT CAST(strftime('%s',expires_at)-strftime('%s','now') AS INTEGER) AS seconds FROM app_sessions").get().seconds,60);
  assert.equal(f.sql.prepare('SELECT qty FROM production_test').get().qty,127);
 }finally{f.sql.close();}
});
test('profile password change keeps only the verified current browser session',async()=>{
 const f=await fixture();try{
  f.sql.prepare("INSERT INTO app_sessions(id,user_id,expires_at) VALUES('other-session','test-user',datetime('now','+400 days'))").run();
  const current=f.request('/api/profile',{});
  const other=new Request('https://erp.invalid/api/auth/me',{headers:{cookie:'bpa_session=other-session'}});
  const changed=await f.auth.updateUserProfile(f.user,{currentPin:'test-password',newPin:'new-test-password'},current);
  assert.equal(changed.id,f.user.id);
  assert.ok(await f.auth.getSessionUser(current));
  assert.equal(Boolean(await f.auth.getSessionUser(other)),false);
  assert.equal(await f.auth.recordSessionActivity(other),false);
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

const key='local-only-encryption-root-'.repeat(3),currentStep=()=>Math.floor(Date.now()/30000);
const begin=(f,purpose,method='totp')=>mfa.beginFactorChallenge(f.d1,f.user.id,purpose,method,key,async(mobile,code)=>f.sent.push({mobile,code}));
test('TOTP matches RFC 6238 vectors and secrets are encrypted with user-bound authenticated encryption',async()=>{
 const secret='GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
 for(const [seconds,code] of [[59,'94287082'],[1111111109,'07081804'],[1111111111,'14050471'],[1234567890,'89005924'],[2000000000,'69279037'],[20000000000,'65353130']])assert.equal(await totpAt(secret,Math.floor(seconds/30),8),code);
 const {encryptFactorSecret}=await import('../app/lib/totp.mjs');const cipher=await encryptFactorSecret(key,'A',secret);assert.ok(!cipher.includes(secret));assert.equal(await decryptFactorSecret(key,'A',cipher),secret);await assert.rejects(decryptFactorSecret(key,'B',cipher));await assert.rejects(decryptFactorSecret('different'.repeat(8),'A',cipher));
});
test('TOTP enrollment is opt-in; password alone and direct SMS cannot bypass it; recovery is one-use',async()=>{
 const f=await fixture();try{
  assert.ok((await f.auth.startSession('test.user','test-password')).id);f.sql.exec('DELETE FROM app_sessions');
  const setup=await begin(f,'enroll');assert.equal((await mfa.publicMfaSettings(f.d1,f.user.id,key)).enabled,false);
  await assert.rejects(mfa.confirmFactorChallenge(f.d1,key,setup.token,'bad','enroll',{userId:f.user.id}));
  const enrollmentCode=await totpAt(setup.secret,currentStep());
  const enabled=await mfa.confirmFactorChallenge(f.d1,key,setup.token,enrollmentCode,'enroll',{userId:f.user.id});assert.equal(enabled.recoveryCodes.length,8);
  assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM app_sessions WHERE revoked_at=''").get().n,0);
  const password=await f.auth.startSession('test.user','test-password');assert.equal(password.secondFactorRequired,true);assert.equal(password.id,undefined);
  f.sql.prepare("INSERT INTO sms_login_settings(user_id,mobile,enabled) VALUES('test-user','09120000000',1)").run();assert.equal((await f.auth.smsLoginSettings(f.user)).smsEnabled,false);
  const old=await f.auth.createSmsLoginChallenge(f.user,'enable');await assert.rejects(f.auth.consumeSmsLoginChallenge(old.id,old.code,'login'));
  assert.equal((await f.login.POST(f.request('/api/auth/sms-login',{action:'request',identity:'test.user'}))).status,400);
  const pending=await begin(f,'login');await assert.rejects(mfa.confirmFactorChallenge(f.d1,key,pending.token,enrollmentCode,'login'),/قبلاً/);
  const result=await mfa.confirmFactorChallenge(f.d1,key,pending.token,enabled.recoveryCodes[0],'login');assert.ok(result.sessionId);assert.equal((await mfa.publicMfaSettings(f.d1,f.user.id,key)).recoveryRemaining,7);
  await assert.rejects(mfa.confirmFactorChallenge(f.d1,key,pending.token,enabled.recoveryCodes[0],'login'),e=>e.status===410);
  const next=await begin(f,'login');await assert.rejects(mfa.confirmFactorChallenge(f.d1,key,next.token,enabled.recoveryCodes[0],'login'));assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM app_sessions WHERE revoked_at=''").get().n,1);
  const state=f.sql.prepare('SELECT * FROM user_mfa').get();assert.ok(!state.secret_cipher.includes(setup.secret));assert.ok(!state.recovery_hashes.includes(enabled.recoveryCodes[1]));
 }finally{f.sql.close();}
});
test('SMS MFA has purpose separation, enrolled mobile, account-wide failed-attempt limit and expiry',async()=>{
 const f=await fixture();try{
  const setup=await begin(f,'enroll','sms');assert.equal(f.sent.length,1);const code=f.sent.at(-1).code;await assert.rejects(mfa.confirmFactorChallenge(f.d1,key,setup.token,code,'login'),e=>e.status===410);
  await mfa.confirmFactorChallenge(f.d1,key,setup.token,code,'enroll',{userId:f.user.id});
  await assert.rejects(begin(f,'login'),e=>e.status===429);f.sql.exec("UPDATE mfa_challenges SET created_at=datetime('now','-2 minutes');UPDATE factory_users SET mobile='09121111111'");
  const login=await begin(f,'login');assert.equal(f.sent.at(-1).mobile,'09120000000','changing profile phone cannot redirect enrolled second factor');
  for(let i=0;i<5;i++)await assert.rejects(mfa.confirmFactorChallenge(f.d1,key,login.token,'BAD','login'));
  await assert.rejects(begin(f,'login'),e=>e.status===429);assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM app_sessions WHERE id<>?').get('local-session').n,0);
  f.sql.exec("UPDATE user_mfa SET locked_until='',failed_attempts=0;UPDATE mfa_challenges SET created_at=datetime('now','-2 minutes')");const expired=await begin(f,'login');f.sql.exec("UPDATE mfa_challenges SET expires_at=datetime('now','-1 second')");await assert.rejects(mfa.confirmFactorChallenge(f.d1,key,expired.token,f.sent.at(-1).code,'login'),e=>e.status===410);
 }finally{f.sql.close();}
});
test('MFA audit failure rolls back activation; password changes and disabled accounts invalidate pending login',async()=>{
 const f=await fixture();try{
  const setup=await begin(f,'enroll');const code=await totpAt(setup.secret,currentStep());f.sql.exec("CREATE TRIGGER fail_mfa BEFORE INSERT ON audit_events BEGIN SELECT RAISE(ABORT,'local audit failure');END");await assert.rejects(mfa.confirmFactorChallenge(f.d1,key,setup.token,code,'enroll',{userId:f.user.id}));assert.equal((await mfa.publicMfaSettings(f.d1,f.user.id,key)).enabled,false);assert.equal(f.sql.prepare('SELECT used_at FROM mfa_challenges').get().used_at,'');f.sql.exec('DROP TRIGGER fail_mfa');
  const enrolled=await mfa.confirmFactorChallenge(f.d1,key,setup.token,code,'enroll',{userId:f.user.id});const login=await begin(f,'login');f.sql.exec("UPDATE factory_users SET pin_hash='password-changed'");await assert.rejects(mfa.confirmFactorChallenge(f.d1,key,login.token,enrolled.recoveryCodes[0],'login'),e=>e.status===409);
  const fresh=await begin(f,'login');f.sql.exec('UPDATE factory_users SET is_active=0');await assert.rejects(mfa.confirmFactorChallenge(f.d1,key,fresh.token,enrolled.recoveryCodes[0],'login'),e=>e.status===409);
 }finally{f.sql.close();}
});
test('disabling MFA requires its current factor, invalidates old challenges, and preserves only current session',async()=>{
 const f=await fixture();try{
  const setup=await begin(f,'enroll');const enabled=await mfa.confirmFactorChallenge(f.d1,key,setup.token,await totpAt(setup.secret,currentStep()),'enroll',{userId:f.user.id,keepSessionId:'local-session'});
  f.sql.exec("INSERT INTO app_sessions(id,user_id,expires_at,created_at) VALUES('other','test-user',datetime('now','+3 hours'),CURRENT_TIMESTAMP)");const pending=await begin(f,'login'),disable=await begin(f,'disable');await assert.rejects(mfa.confirmFactorChallenge(f.d1,key,disable.token,'test-password','disable',{userId:f.user.id}));
  await mfa.confirmFactorChallenge(f.d1,key,disable.token,enabled.recoveryCodes[0],'disable',{userId:f.user.id,keepSessionId:'local-session'});assert.equal((await mfa.publicMfaSettings(f.d1,f.user.id,key)).enabled,false);assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM app_sessions WHERE revoked_at=''").get().n,1);assert.equal(f.sql.prepare("SELECT id FROM app_sessions WHERE revoked_at=''").get().id,'local-session');await assert.rejects(mfa.confirmFactorChallenge(f.d1,key,pending.token,enabled.recoveryCodes[1],'login'),e=>e.status===409);
 }finally{f.sql.close();}
});
test('password login sets only a pending-factor cookie until the second factor creates a session',async()=>{
 const f=await fixture();try{
  const setup=await begin(f,'enroll');const enabled=await mfa.confirmFactorChallenge(f.d1,key,setup.token,await totpAt(setup.secret,currentStep()),'enroll',{userId:f.user.id});
  const glue={beginMfa:(_id,purpose)=>begin(f,purpose),mfaCookie:(_request,token)=>'bpa_mfa='+token+'; HttpOnly; SameSite=Strict',mfaFailure:error=>Response.json({error:error.message},{status:error.status||503})};
  const api=await load('app/api/auth/login/route.ts',{'../../../../db/auth':f.auth,'../../../../db/mfa':glue,'../../../../db/runtime-schema':runtimeErrors});const response=await api.POST(f.request('/api/auth/login',{identity:'test.user',pin:'test-password'}));assert.equal(response.status,200);assert.equal((await response.json()).secondFactorRequired,true);assert.match(response.headers.get('set-cookie'),/^bpa_mfa=/);assert.doesNotMatch(response.headers.get('set-cookie'),/bpa_session/);assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM app_sessions WHERE revoked_at=''").get().n,0);
  const token=response.headers.get('set-cookie').split(';')[0].slice('bpa_mfa='.length);const done=await mfa.confirmFactorChallenge(f.d1,key,token,enabled.recoveryCodes[0],'login');assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM app_sessions WHERE id=?').get(done.sessionId).n,1);
  assert.equal((await api.POST(f.request('/api/auth/login',{identity:'test.user',pin:'test-password'},'https://evil.invalid'))).status,403);
 }finally{f.sql.close();}
});

test('an SMS outage does not bypass MFA or prevent password-plus-recovery login',async()=>{
 const f=await fixture();try{const setup=await begin(f,'enroll','sms');const enabled=await mfa.confirmFactorChallenge(f.d1,key,setup.token,f.sent.at(-1).code,'enroll',{userId:f.user.id});f.sql.exec("UPDATE mfa_challenges SET created_at=datetime('now','-2 minutes')");const pending=await mfa.beginFactorChallenge(f.d1,f.user.id,'login','',key,async()=>{throw Error('local simulated outage');});assert.equal(pending.smsSent,false);assert.match(pending.message,/بازیابی/);const result=await mfa.confirmFactorChallenge(f.d1,key,pending.token,enabled.recoveryCodes[0],'login');assert.ok(result.sessionId);}finally{f.sql.close();}
});

test('one TOTP cannot authorize two parallel login challenges',async()=>{
 const f=await fixture();try{const setup=await begin(f,'enroll');await mfa.confirmFactorChallenge(f.d1,key,setup.token,await totpAt(setup.secret,currentStep()-1),'enroll',{userId:f.user.id});const first=await begin(f,'login'),second=await begin(f,'login');const code=await totpAt(setup.secret,currentStep());const results=await Promise.allSettled([mfa.confirmFactorChallenge(f.d1,key,first.token,code,'login'),mfa.confirmFactorChallenge(f.d1,key,second.token,code,'login')]);assert.equal(results.filter(row=>row.status==='fulfilled').length,1);assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM app_sessions WHERE revoked_at=''").get().n,1);}finally{f.sql.close();}
});

test('password login resolves username, email and Iranian mobile formats to the same account',async()=>{
 const f=await fixture();try{
  f.sql.exec("UPDATE factory_users SET email='employee@example.invalid'");
  for(const identity of ['TEST.USER','employee@example.invalid','09120000000','9120000000','+98 912 000 0000','00989120000000','989120000000','۰۹۱۲۰۰۰۰۰۰۰','٠٩١٢٠٠٠٠٠٠٠']){
   const session=await f.auth.startSession(identity,'test-password');assert.equal(session?.user?.id,'test-user',identity);
  }
  assert.equal(await f.auth.startSession('0912000000','test-password'),null);
  assert.equal(await f.auth.startSession('09120000000','wrong-password'),null);
 }finally{f.sql.close();}
});

test('mobile password login preserves MFA and shares lockout across username and mobile',async()=>{
 const f=await fixture();try{
  f.sql.prepare("INSERT INTO user_mfa(user_id,method) VALUES('test-user','totp')").run();
  const result=await f.auth.startSession('+989120000000','test-password');assert.equal(result.secondFactorRequired,true);assert.equal(result.id,undefined);
  assert.equal(f.sql.prepare('SELECT count(*) AS n FROM app_sessions').get().n,1);
  for(let i=0;i<5;i++)assert.equal(await f.auth.startSession(i%2?'test.user':'۰۹۱۲۰۰۰۰۰۰۰','wrong-password'),null);
  assert.equal((await f.auth.startSession('test.user','test-password')).locked,true);
  assert.equal((await f.auth.startSession('09120000000','test-password')).locked,true);
 }finally{f.sql.close();}
});

test('ambiguous mobiles and numeric usernames fail closed; disabled accounts cannot log in',async()=>{
 const f=await fixture();try{
  f.sql.prepare('INSERT INTO factory_users(id,username,display_name,role_title,mobile,pin_hash) SELECT ?,?,?,?, ?,pin_hash FROM factory_users WHERE id=?').run('duplicate','another.user','دیگر','آزمایشی','+989120000000','test-user');
  assert.equal(await f.auth.startSession('09120000000','test-password'),null);assert.equal(await f.auth.smsLoginUser('09120000000'),null);
  assert.equal((await f.auth.startSession('test.user','test-password')).user.id,'test-user');
  f.sql.exec("UPDATE factory_users SET mobile='',username='09120000000' WHERE id='duplicate'");
  assert.equal(await f.auth.startSession('۰۹۱۲۰۰۰۰۰۰۰','test-password'),null);
  assert.equal(await f.auth.startSession('09120000000','test-password'),null);
  f.sql.exec("DELETE FROM factory_users WHERE id='duplicate';UPDATE factory_users SET is_active=0");
  assert.equal(await f.auth.startSession('test.user','test-password'),null);assert.equal(await f.auth.startSession('09120000000','test-password'),null);
 }finally{f.sql.close();}
});

test('admin creates phone-enabled accounts without forced password change, prevents collisions and preserves omitted mobile',async()=>{
 const f=await fixture();try{
  const manager={id:'local-admin',displayName:'مدیر آزمون',roleTitle:'مدیر',accessResolved:true,permissions:[{viewId:'admin',canView:1,canRecord:1,canEdit:1,canApprove:0},{viewId:'admin:users',canView:1,canRecord:1,canEdit:1,canApprove:0}]};
  const payload={username:'new.employee',displayName:'همکار آزمون',roleTitle:'مسئول QC',mobile:'۰۹۱۳۰۰۰۰۰۰۰',newPin:'test-initial-password'};
  await f.auth.adminSaveUser(manager,payload);
  const saved=f.sql.prepare("SELECT id,mobile,must_change_pin FROM factory_users WHERE username='new.employee'").get();assert.equal(saved.mobile,'09130000000');assert.equal(saved.must_change_pin,0);
  assert.equal((await f.auth.startSession('09130000000','test-initial-password')).user.id,saved.id);
  await assert.rejects(f.auth.adminSaveUser(manager,{...payload,username:'other.employee',mobile:'+989130000000'}),/MOBILE_TAKEN/);
  await assert.rejects(f.auth.adminSaveUser(manager,{...payload,username:'09130000000',mobile:''}),/USERNAME_TAKEN/);
  await assert.rejects(f.auth.adminSaveUser(manager,{...payload,username:'other.employee',mobile:'123'}),/MOBILE_INVALID/);
  const {mobile,...edit}=payload;await f.auth.adminSaveUser(manager,{...edit,id:saved.id,newPin:'',displayName:'نام اصلاح‌شده'});
  assert.equal(f.sql.prepare('SELECT mobile FROM factory_users WHERE id=?').get(saved.id).mobile,'09130000000');
  await assert.rejects(f.auth.adminSaveUser({...manager,accessResolved:true,permissions:[]},payload),/FORBIDDEN/);
  await assert.rejects(f.auth.updateUserProfile(f.user,{mobile:'+989130000000',currentPin:'test-password'}),/MOBILE_TAKEN/);
  await assert.rejects(f.auth.updateUserProfile(f.user,{username:'09130000000'}),/USERNAME_TAKEN/);
  assert.equal(f.sql.prepare('SELECT count(*) AS n FROM factory_users').get().n,2);
 }finally{f.sql.close();}
});

function watchCrypto(){
 const state={digests:0,calls:[]};
 const subtle={
  digest:async(...args)=>{state.digests+=1;return crypto.subtle.digest(...args);},
  importKey:(...args)=>crypto.subtle.importKey(...args),
  deriveBits:async(algorithm,key,length)=>{state.calls.push({iterations:algorithm.iterations,salt:new TextDecoder().decode(algorithm.salt)});return crypto.subtle.deriveBits(algorithm,key,length);},
 };
 return {state,crypto:{subtle,getRandomValues:crypto.getRandomValues.bind(crypto),randomUUID:crypto.randomUUID.bind(crypto)}};
}
async function pbkdf(pin,salt,iterations){
 const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(pin),'PBKDF2',false,['deriveBits']);
 const bits=await crypto.subtle.deriveBits({name:'PBKDF2',hash:'SHA-256',salt:new TextEncoder().encode(salt),iterations},key,256);
 return Array.from(new Uint8Array(bits),byte=>byte.toString(16).padStart(2,'0')).join('');
}
test('mobile login seeks the mobile index and an unknown identity pays the strong pin hash',async()=>{
 const watch=watchCrypto(),f=await fixture({crypto:watch.crypto});
 try{
  const migration=await readFile(new URL('../drizzle/0141_factory_user_mobile_index.sql',import.meta.url),'utf8');
  assert.equal(migration,await readFile(new URL('../deployment/node-host/release-migrations/0141_factory_user_mobile_index.sql',import.meta.url),'utf8'));
  assert.match(migration,/CREATE INDEX IF NOT EXISTS idx_factory_users_mobile ON factory_users\(mobile\);/);
  assert.match(await readFile(new URL('../deployment/node-host/release-migrations.mjs',import.meta.url),'utf8'),/\{id:'0141-factory-user-mobile-index',file:'0141_factory_user_mobile_index\.sql',mode:'additive'\}/);
  f.sql.exec(migration);
  f.queries.length=0;watch.state.digests=0;watch.state.calls.length=0;
  assert.equal((await f.auth.startSession('۰۹۱۲۰۰۰۰۰۰۰','test-password')).user.id,'test-user');
  const mobileSql=f.queries.filter(query=>/mobile\s+in\s*\(/i.test(query.text));
  assert.equal(mobileSql.length,1);
  assert.equal(mobileSql[0].text.includes("?<>''"),false);
  for(const query of f.queries)assert.equal(query.text.includes("?<>''"),false);
  for(const form of ['09120000000','9120000000','989120000000','00989120000000','+989120000000','۰۹۱۲۰۰۰۰۰۰۰','٠٩١٢٠٠٠٠٠٠٠'])assert.equal(mobileSql[0].args.includes(form),true,form);
  const plan=f.sql.prepare('EXPLAIN QUERY PLAN '+mobileSql[0].text).all(...mobileSql[0].args).map(row=>row.detail).join('\n');
  assert.match(plan,/idx_factory_users_mobile/);assert.doesNotMatch(plan,/SCAN/);
  const sessions=()=>f.sql.prepare('SELECT count(*) AS n FROM app_sessions').get().n,before=sessions();
  f.queries.length=0;watch.state.digests=0;watch.state.calls.length=0;
  assert.equal(await f.auth.startSession('nobody-unknown','not-a-real-pin'),null);
  assert.equal(sessions(),before);assert.equal(watch.state.digests,0);assert.equal(watch.state.calls.length,1);
  assert.equal(watch.state.calls[0].iterations,100000);assert.equal(watch.state.calls[0].salt,'bpa-erp-unknown-login-pin');
  for(const query of f.queries)assert.equal(query.text.includes("?<>''"),false);
  f.sql.prepare('INSERT INTO factory_users(id,username,display_name,role_title,mobile,pin_hash) VALUES(?,?,?,?,?,?)').run('second-mobile','second.user','دیگر','آزمایشی','+989120000000',f.sql.prepare('SELECT pin_hash AS pinHash FROM factory_users WHERE id=?').get('test-user').pinHash);
  assert.equal(await f.auth.startSession('09120000000','test-password'),null);assert.equal(await f.auth.startSession('missing-mobile-user','test-password'),null);
  assert.equal(sessions(),before);
  const modernSalt='modern-account-salt',modernIterations=100000;
  f.sql.prepare('INSERT INTO factory_users(id,username,display_name,role_title,mobile,pin_hash,pin_salt,pin_iterations) VALUES(?,?,?,?,?,?,?,?)').run('modern-user','modern.user','کاربر مدرن','آزمایشی','09121111111',await pbkdf('modern-password',modernSalt,modernIterations),modernSalt,modernIterations);
  watch.state.digests=0;watch.state.calls.length=0;
  assert.equal(await f.auth.startSession('modern.user','wrong-password'),null);
  assert.equal(watch.state.calls.length,1);assert.equal(watch.state.calls[0].salt,modernSalt);assert.equal(watch.state.calls[0].iterations,modernIterations);
  assert.notEqual(watch.state.calls[0].salt,'bpa-erp-unknown-login-pin');assert.equal(sessions(),before);
  watch.state.calls.length=0;
  assert.equal((await f.auth.startSession('09121111111','modern-password')).user.id,'modern-user');
  assert.equal(watch.state.calls.at(-1).salt,modernSalt);assert.equal(watch.state.calls.at(-1).iterations,modernIterations);
 }finally{f.sql.close();}
});
