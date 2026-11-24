import * as base14OperationStore from '../db/access-operations.mjs';
import * as base14OperationHttp from '../app/lib/access-operations.mjs';
import {loadApiV1Auth} from './helpers/api-v1-modules.mjs';
import * as passwordPolicy from '../app/lib/password-policy.mjs';
import * as systemAccess from '../app/lib/system-access.mjs';
import * as jk4Names from '../app/lib/jk4-access-names.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {SqliteBinding} from '../deployment/node-host/sqlite.mjs';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
import ts from 'typescript';
import * as monthly from '../app/lib/monthly-plan-policy.mjs';
import * as access from '../app/lib/access-policy.mjs';
import * as role from '../app/lib/role-policy.mjs';
import * as qa from '../app/lib/qa-role.mjs';
import * as injection from '../app/lib/injection-workflow-policy.mjs';

async function fixture({race=false,beforeBatch,failBatch=false,ignoreConsume=false}={}) {
 const binding=new SqliteBinding(':memory:'),sql=binding.database;
 sql.exec(`CREATE TABLE factory_users(id TEXT PRIMARY KEY,username TEXT,display_name TEXT,role_title TEXT,email TEXT DEFAULT '',mobile TEXT,avatar_key TEXT DEFAULT '',must_change_pin INTEGER DEFAULT 1,is_active INTEGER DEFAULT 1,pin_hash TEXT,pin_salt TEXT DEFAULT '',pin_iterations INTEGER DEFAULT 0,failed_login_count INTEGER DEFAULT 4,locked_until TEXT DEFAULT 'locked');
 CREATE TABLE pin_reset_tokens(id TEXT PRIMARY KEY,user_id TEXT,code_hash TEXT,code_salt TEXT,expires_at TEXT,attempt_count INTEGER DEFAULT 0,used_at TEXT DEFAULT '',requested_at TEXT DEFAULT CURRENT_TIMESTAMP);
 CREATE TABLE app_sessions(id TEXT,user_id TEXT,expires_at TEXT); CREATE TABLE role_permissions(role_title TEXT,view_id TEXT,can_view INTEGER,can_record INTEGER,can_edit INTEGER,can_approve INTEGER); CREATE TABLE user_permission_overrides(user_id TEXT,view_id TEXT,can_view INTEGER,can_record INTEGER,can_edit INTEGER,can_approve INTEGER);`);
 sql.exec("INSERT INTO factory_users(id,username,display_name,role_title,mobile,pin_hash) VALUES('synthetic','synthetic','test','test','09120000000','unchanged'); INSERT INTO app_sessions VALUES('synthetic-session','synthetic','2099-01-01')");
 sql.exec(await readFile(new URL('../drizzle/0107_password_policy_rollout.sql',import.meta.url),'utf8'));
 sql.exec(await readFile(new URL('../drizzle/0109_session_management.sql',import.meta.url),'utf8'));
 sql.exec('CREATE TABLE audit_events(id TEXT PRIMARY KEY,area TEXT,action TEXT,entity_type TEXT,entity_id TEXT,summary TEXT,before_data TEXT,after_data TEXT,created_by_user_id TEXT,created_by_name TEXT)');
 let reads=0,release;const barrier=new Promise(r=>release=r);let queue=Promise.resolve(),batches=0;
 if(failBatch)sql.exec("CREATE TRIGGER synthetic_failure BEFORE UPDATE OF used_at ON pin_reset_tokens BEGIN SELECT RAISE(ABORT,'synthetic batch failure'); END");
 if(ignoreConsume)sql.exec("CREATE TRIGGER synthetic_ignore BEFORE UPDATE OF used_at ON pin_reset_tokens BEGIN SELECT RAISE(IGNORE); END");
 const d1={prepare(text){let actual=binding.prepare(text);const q={get actual(){return actual;},bind(...values){actual=actual.bind(...values);return q;},async first(){const row=await actual.first();if(race&&text.includes('FROM pin_reset_tokens')&&text.includes('codeHash')){if(++reads===2)release();await barrier;}return row;},all(){return actual.all();},run(){return actual.run();}};return q;},batch(queries){const run=queue.then(async()=>{++batches;await beforeBatch?.(sql);return binding.batch(queries.map(q=>q.actual));});queue=run.catch(()=>{});return run;}};
 const mocks={'../app/lib/monthly-plan-policy.mjs':monthly,'../app/lib/access-policy.mjs':access,'../app/lib/role-policy.mjs':role,'../app/lib/qa-role.mjs':qa,'../app/lib/injection-workflow-policy.mjs':injection,'./runtime-schema':{getRuntimeD1:()=>d1},'./audit':{writeAudit:async()=>{}}};
 mocks['./session-management.mjs']=await import('../db/session-management.mjs');
 const mod={exports:{}};vm.runInNewContext(ts.transpileModule(await readFile(new URL('../db/auth.ts',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{module:mod,exports:mod.exports,require:key=>{if(key==='./access-operations.mjs')return base14OperationStore;if(key==='../app/lib/access-operations.mjs')return base14OperationHttp;if(key==='./api-v1-auth')return loadApiV1Auth(mocks['./runtime-schema']);if(key==='../app/lib/password-policy.mjs')return passwordPolicy;if(key==='../app/lib/system-access.mjs')return systemAccess;if(key==='../app/lib/jk4-access-names.mjs')return jk4Names;assert.ok(key in mocks);return mocks[key];},crypto,TextEncoder,Uint8Array,Date,Error});
 const auth=mod.exports;const token=await auth.requestPinRecovery('synthetic','09120000000');
 const snapshot=()=>JSON.stringify([sql.prepare('SELECT * FROM factory_users').all(),sql.prepare('SELECT * FROM pin_reset_tokens').all(),sql.prepare('SELECT * FROM app_sessions').all(),sql.prepare('SELECT * FROM audit_events').all()]);
 return {sql,auth,token,snapshot,reads:()=>reads,batches:()=>batches};
}

test('barriered recovery reads on real SQLite allow exactly one serialized batch winner',async()=>{
 const f=await fixture({race:true});try{const results=await Promise.allSettled([f.auth.resetPinWithSmsCode('synthetic',f.token.code,'vZ!qR7tN2xYm-first'),f.auth.resetPinWithSmsCode('synthetic',f.token.code,'vZ!qR7tN2xYm-second')]);assert.equal(f.reads(),2);assert.equal(f.batches(),2);assert.equal(results.filter(r=>r.status==='fulfilled').length,1,'only one recovery may succeed');assert.equal(results.filter(r=>r.status==='rejected'&&r.reason.message==='RESET_CODE_INVALID').length,1);const state=f.snapshot();await assert.rejects(f.auth.resetPinWithSmsCode('synthetic',f.token.code,'vZ!qR7tN2xYm-replay'),/RESET_CODE_INVALID/);assert.equal(f.snapshot(),state);assert.equal(f.sql.prepare('SELECT count(*) n FROM app_sessions').get().n,1);assert.ok(f.sql.prepare('SELECT revoked_at FROM app_sessions').get().revoked_at);}finally{f.sql.close();}
});

test('recovery batch failure rolls back password and token together',async()=>{const f=await fixture({failBatch:true});try{const before=f.snapshot();await assert.rejects(f.auth.resetPinWithSmsCode('synthetic',f.token.code,'vZ!qR7tN2x'),error=>{assert.equal(error.message,'RESET_CODE_INVALID');assert.equal(error.cause?.message,'synthetic batch failure');return true;});assert.equal(f.snapshot(),before);}finally{f.sql.close();}});

for(const [name,change] of [['consumed',"UPDATE pin_reset_tokens SET used_at=CURRENT_TIMESTAMP"],['expired',"UPDATE pin_reset_tokens SET expires_at=strftime('%Y-%m-%dT%H:%M:%fZ','now')"],['attempt limit',"UPDATE pin_reset_tokens SET attempt_count=5"],['inactive user',"UPDATE factory_users SET is_active=0"]])test('recovery rechecks '+name+' inside actual SQLite batch',async()=>{let baseline;const f=await fixture({beforeBatch(sql){sql.exec(change);baseline=f.snapshot();}});try{await assert.rejects(f.auth.resetPinWithSmsCode('synthetic',f.token.code,'vZ!qR7tN2x'),/RESET_CODE_INVALID/);assert.equal(f.snapshot(),baseline);}finally{f.sql.close();}});

test('new recovery policy succeeds and weak passwords preserve atomic state',async()=>{const f=await fixture();try{const before=f.snapshot();await assert.rejects(f.auth.resetPinWithSmsCode('synthetic',f.token.code,'abcde'),/WEAK_PASSWORD/);assert.equal(f.snapshot(),before);assert.equal((await f.auth.resetPinWithSmsCode('synthetic',f.token.code,'vZ!qR7tN2x')).reset,true);const u=f.sql.prepare('SELECT * FROM factory_users').get();assert.equal(u.must_change_pin,0);assert.equal(u.failed_login_count,0);assert.equal(u.locked_until,'');assert.equal(u.pin_iterations,100000);}finally{f.sql.close();}});

test('four failures still permit the fifth verification and five failures block recovery',async()=>{const f=await fixture();try{for(let i=0;i<4;i++)await assert.rejects(f.auth.resetPinWithSmsCode('synthetic','synthetic-wrong','vZ!qR7tN2x'),/RESET_CODE_INVALID/);assert.equal(f.sql.prepare('SELECT attempt_count n FROM pin_reset_tokens').get().n,4);assert.equal((await f.auth.resetPinWithSmsCode('synthetic',f.token.code,'vZ!qR7tN2x')).reset,true);}finally{f.sql.close();}const g=await fixture();try{for(let i=0;i<5;i++)await assert.rejects(g.auth.resetPinWithSmsCode('synthetic','synthetic-wrong','vZ!qR7tN2x'),/RESET_CODE_INVALID/);const before=g.snapshot();await assert.rejects(g.auth.resetPinWithSmsCode('synthetic',g.token.code,'vZ!qR7tN2x'),/RESET_CODE_INVALID/);assert.equal(g.snapshot(),before);}finally{g.sql.close();}});

test('recovery rejects exact expiry without any mutation',async()=>{const f=await fixture();try{f.sql.prepare('UPDATE pin_reset_tokens SET expires_at=?').run(new Date().toISOString());const before=f.snapshot();await assert.rejects(f.auth.resetPinWithSmsCode('synthetic',f.token.code,'vZ!qR7tN2x'),/RESET_CODE_INVALID/);assert.equal(f.snapshot(),before);}finally{f.sql.close();}});


test('zero-row token consumption aborts the password update before commit',async()=>{const f=await fixture({ignoreConsume:true});try{const before=f.snapshot();await assert.rejects(f.auth.resetPinWithSmsCode('synthetic',f.token.code,'vZ!qR7tN2x'),/RESET_CODE_INVALID/);assert.equal(f.snapshot(),before);}finally{f.sql.close();}});
