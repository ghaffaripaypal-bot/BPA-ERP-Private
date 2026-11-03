import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import ts from 'typescript';
import {SqliteBinding} from '../deployment/node-host/sqlite.mjs';

async function fixture(){
 const store=await import('../db/session-management.mjs');
 const d1=new SqliteBinding(':memory:'),sql=d1.database;
 sql.exec(`CREATE TABLE factory_users(id TEXT PRIMARY KEY,is_active INTEGER DEFAULT 1);INSERT INTO factory_users VALUES('A',1),('B',1),('C',1);
 CREATE TABLE app_sessions(id TEXT PRIMARY KEY,user_id TEXT,expires_at TEXT,created_at TEXT DEFAULT CURRENT_TIMESTAMP,password_policy_version INTEGER DEFAULT 0);
 CREATE TABLE audit_events(id TEXT PRIMARY KEY,area TEXT,action TEXT,entity_type TEXT,entity_id TEXT,summary TEXT,before_data TEXT,after_data TEXT,created_by_user_id TEXT,created_by_name TEXT);`);
 sql.exec(readFileSync(new URL('../drizzle/0078_web_push.sql',import.meta.url),'utf8'));
 sql.exec("INSERT INTO app_sessions(id,user_id,expires_at) VALUES('current-secret','A',datetime('now','+1 hour')),('other-secret','A',datetime('now','+2 hours')),('foreign-secret','B',datetime('now','+2 hours')),('expired-secret','A',datetime('now','-1 hour'))");
 const before=JSON.stringify(sql.prepare('SELECT * FROM app_sessions').all());
 sql.exec(readFileSync(new URL('../drizzle/0109_session_management.sql',import.meta.url),'utf8'));
 const req=(payload,session='current-secret',origin='https://erp.test',target='')=>new Request('https://erp.test/api/profile/sessions'+(target?'?targetUserId='+target:''),{method:payload?'POST':'GET',headers:{cookie:'bpa_session='+session,origin,'Content-Type':'application/json'},...(payload?{body:JSON.stringify(payload)}:{})});
 let admin=false,restricted=false;
 const exports={};const code=ts.transpileModule(readFileSync(new URL('../app/api/profile/sessions/route.ts',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 new Function('require','exports',code)(name=>{
  if(name.endsWith('/auth'))return {getSessionUser:async request=>{const id=store.sessionCookieId(request);const row=sql.prepare("SELECT user_id FROM app_sessions WHERE id=? AND revoked_at='' AND expires_at>CURRENT_TIMESTAMP").get(id);return row?{id:row.user_id,displayName:'Synthetic',mustChangePin:Number(restricted)}:null;},requireRolePermission:async(user,view,action)=>{assert.equal(view,'admin:users');assert.ok(['view','edit'].includes(action));if(!admin)throw Error('ROLE_PERMISSION_DENIED');}};
  if(name.endsWith('runtime-schema'))return {getRuntimeD1:()=>d1};
  if(name.endsWith('session-management.mjs'))return store;
  throw Error(name);
 },exports);
 const hash=id=>createHash('sha256').update(id).digest('hex');
 for(const [id,owner,secret] of [['p-current','A','current-secret'],['p-other','A','other-secret'],['p-foreign','B','foreign-secret']]){
  sql.prepare('INSERT INTO push_subscriptions(id,user_id,endpoint,p256dh,auth,session_hash) VALUES(?,?,?,?,?,?)').run(id,owner,'https://fcm.googleapis.com/'+id,'private-p256dh','private-auth',hash(secret));
  sql.prepare('INSERT INTO push_events(id,user_id,category,notice_key,target,created_at,expires_at) VALUES(?,?,?,?,?,?,?)').run(id,owner,'action',id,'/',0,9999999999);
  sql.prepare('INSERT INTO push_outbox(id,event_id,subscription_id) VALUES(?,?,?)').run(id,id,id);
 }
 return {store,d1,sql,before,req,route:exports,admin:()=>{admin=true;},restrict:()=>{restricted=true;},close:()=>d1.close(),snapshot:()=>JSON.stringify(['app_sessions','push_subscriptions','push_outbox','audit_events'].map(t=>sql.prepare('SELECT * FROM '+t+' ORDER BY id').all()))};
}

test('session migration preserves credentials, expiry and legacy policy and leaves historical metadata unknown',async()=>{
 const f=await fixture();try{
  const rows=f.sql.prepare('SELECT id,user_id,expires_at,created_at,password_policy_version FROM app_sessions').all();assert.equal(JSON.stringify(rows),f.before);
  assert.equal(f.sql.prepare("SELECT device_label,browser_label,last_active_at,revoked_at FROM app_sessions WHERE id='current-secret'").get().last_active_at,null);
 }finally{f.close();}
});
test('GET returns only owner active sessions, current flag and opaque noncredential IDs without writes or expiry renewal',async()=>{
 const f=await fixture();try{
  const before=f.snapshot(),changes=f.sql.prepare('SELECT total_changes() n').get().n;
  const response=await f.route.GET(f.req());assert.equal(response.status,200);const data=await response.json();assert.equal(data.sessions.length,2);
  assert.equal(data.sessions.filter(s=>s.current).length,1);assert.ok(data.sessions.every(s=>s.device==='نامشخص'&&s.browser==='نامشخص'&&s.lastActiveAt===null&&s.ip==='نامشخص'));
  assert.match(data.sessions[0].id,/^[0-9a-f]{64}$/);assert.notEqual(data.sessions.find(s=>s.current).id,createHash('sha256').update('current-secret').digest('hex'));
  assert.doesNotMatch(JSON.stringify(data),/current-secret|other-secret|foreign-secret|session_hash|private-auth|private-p256dh|password_policy|user_id/);
  assert.equal(f.snapshot(),before);assert.equal(f.sql.prepare('SELECT total_changes() n').get().n,changes);assert.match(response.headers.get('cache-control'),/no-store/);
 }finally{f.close();}
});
test('selected other-session revoke atomically invalidates auth, disables its push and records one private-safe audit; replay rejected',async()=>{
 const f=await fixture();try{
  const sessions=(await(await f.route.GET(f.req())).json()).sessions,other=sessions.find(s=>!s.current);
  const response=await f.route.POST(f.req({action:'revoke',id:other.id}));assert.equal(response.status,200,await response.clone().text());assert.equal((await response.json()).loggedOut,false);
  assert.equal((await f.route.GET(f.req(undefined,'other-secret'))).status,401);assert.equal((await f.route.GET(f.req())).status,200);
  assert.equal(f.sql.prepare("SELECT enabled FROM push_subscriptions WHERE id='p-other'").get().enabled,0);assert.equal(f.sql.prepare("SELECT status FROM push_outbox WHERE id='p-other'").get().status,'expired');
  assert.equal(f.sql.prepare("SELECT enabled FROM push_subscriptions WHERE id='p-current'").get().enabled,1);assert.equal(f.sql.prepare("SELECT enabled FROM push_subscriptions WHERE id='p-foreign'").get().enabled,1);
  const audits=f.sql.prepare('SELECT * FROM audit_events').all();assert.equal(audits.length,1);assert.equal(audits[0].created_by_user_id,'A');assert.doesNotMatch(JSON.stringify(audits),/other-secret|current-secret|private-auth|private-p256dh/);
  assert.equal((await f.route.POST(f.req({action:'revoke',id:other.id}))).status,404);assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM audit_events').get().n,1);
 }finally{f.close();}
});
test('foreign ownership, unauthorized admin target, absent auth and cross-origin requests fail closed',async()=>{
 const f=await fixture();try{
  const foreign=(await(await f.route.GET(f.req(undefined,'foreign-secret'))).json()).sessions[0];const before=f.snapshot();
  assert.equal((await f.route.POST(f.req({action:'revoke',id:foreign.id}))).status,404);
  assert.equal((await f.route.GET(f.req(undefined,'current-secret','https://erp.test','B'))).status,403);
  assert.equal((await f.route.POST(f.req({action:'revoke',id:foreign.id,targetUserId:'B'}))).status,403);
  assert.equal((await f.route.POST(f.req({action:'revoke-others',confirmed:true},'current-secret','https://evil.test'))).status,403);
  assert.equal((await f.route.POST(f.req({action:'revoke-others',confirmed:true},'absent'))).status,401);assert.equal(f.snapshot(),before);
 }finally{f.close();}
});
test('all-other revoke preserves current and each foreign session, requires confirmation and rolls back on audit failure',async()=>{
 const f=await fixture();try{
  f.sql.exec("INSERT INTO app_sessions(id,user_id,expires_at) VALUES('third-secret','A',datetime('now','+1 hour'))");
  const before=f.snapshot();assert.equal((await f.route.POST(f.req({action:'revoke-others'}))).status,400);assert.equal(f.snapshot(),before);
  f.sql.exec("CREATE TRIGGER reject_session_audit BEFORE INSERT ON audit_events BEGIN SELECT RAISE(ABORT,'audit unavailable'); END");
  assert.equal((await f.route.POST(f.req({action:'revoke-others',confirmed:true}))).status,503);assert.equal(f.snapshot(),before);
  f.sql.exec('DROP TRIGGER reject_session_audit');assert.equal((await f.route.POST(f.req({action:'revoke-others',confirmed:true}))).status,200);
  assert.equal((await f.route.GET(f.req())).status,200);assert.equal((await f.route.GET(f.req(undefined,'foreign-secret'))).status,200);assert.equal((await f.route.GET(f.req(undefined,'other-secret'))).status,401);
  assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM audit_events').get().n,2,'one audit per session');
 }finally{f.close();}
});
test('two concurrent selected revokes yield one committed audit and one conflict, never a second successful mutation',async()=>{
 const f=await fixture();try{
  const other=(await(await f.route.GET(f.req())).json()).sessions.find(s=>!s.current);
  const results=await Promise.all([f.route.POST(f.req({action:'revoke',id:other.id})),f.route.POST(f.req({action:'revoke',id:other.id}))]);
  assert.deepEqual(results.map(r=>r.status).sort(),[200,409]);assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM audit_events').get().n,1);assert.equal(f.sql.prepare("SELECT enabled FROM push_subscriptions WHERE id='p-other'").get().enabled,0);
 }finally{f.close();}
});
test('all-other revoke rejects a changed session set rather than reporting success while leaving a newly created other login active',async()=>{
 const f=await fixture();try{
  const batch=f.d1.batch.bind(f.d1);f.d1.batch=async statements=>{f.sql.exec("INSERT INTO app_sessions(id,user_id,expires_at) VALUES('arrived-concurrently','A',datetime('now','+1 hour'))");return batch(statements);};
  const response=await f.route.POST(f.req({action:'revoke-others',confirmed:true}));assert.equal(response.status,409);
  assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM audit_events').get().n,0);assert.equal(f.sql.prepare("SELECT revoked_at FROM app_sessions WHERE id='other-secret'").get().revoked_at,'');assert.equal(f.sql.prepare("SELECT enabled FROM push_subscriptions WHERE id='p-other'").get().enabled,1);
 }finally{f.close();}
});
test('explicit selected current-session revoke clears cookie and all future requests require login',async()=>{
 const f=await fixture();try{
  const current=(await(await f.route.GET(f.req())).json()).sessions.find(s=>s.current);const before=f.snapshot();
  assert.equal((await f.route.POST(f.req({action:'revoke',id:current.id}))).status,400);assert.equal(f.snapshot(),before);
  const response=await f.route.POST(f.req({action:'revoke',id:current.id,confirmed:true}));assert.equal(response.status,200);assert.equal((await response.json()).loggedOut,true);assert.match(response.headers.get('set-cookie'),/bpa_session=;.*Max-Age=0/);assert.equal((await f.route.GET(f.req())).status,401);
 }finally{f.close();}
});
test('only admin users with effective view AND edit may manage an explicitly selected account, audited as the actor',async()=>{
 const f=await fixture();try{
  f.admin();const foreign=(await(await f.route.GET(f.req(undefined,'current-secret','https://erp.test','B'))).json()).sessions[0];assert.equal(foreign.current,false);
  const response=await f.route.POST(f.req({action:'revoke',id:foreign.id,targetUserId:'B'}));assert.equal(response.status,200,await response.clone().text());assert.equal((await response.json()).loggedOut,false);assert.equal((await f.route.GET(f.req(undefined,'foreign-secret'))).status,401);assert.equal((await f.route.GET(f.req())).status,200);
  const audit=f.sql.prepare('SELECT * FROM audit_events').get();assert.equal(audit.created_by_user_id,'A');assert.equal(JSON.parse(audit.after_data).targetUserId,'B');
 }finally{f.close();}
});
test('an inactive account has no active login sessions even if an old row has not expired',async()=>{
 const f=await fixture();try{f.admin();f.sql.exec("UPDATE factory_users SET is_active=0 WHERE id='B'");const response=await f.route.GET(f.req(undefined,'current-secret','https://erp.test','B'));assert.equal(response.status,200);assert.deepEqual((await response.json()).sessions,[]);}finally{f.close();}
});
test('legacy password flag does not override explicit session-administration permissions',async()=>{
 const f=await fixture();try{f.restrict();f.admin();assert.equal((await f.route.GET(f.req())).status,200);assert.equal((await f.route.GET(f.req(undefined,'current-secret','https://erp.test','B'))).status,200);}finally{f.close();}
});
test('metadata classifies actual sanitized UA without persisting UA, addresses, versions or fabricated device identifiers',async()=>{
 const f=await fixture();try{
  assert.deepEqual(f.store.sessionRequestMetadata(new Request('https://erp.test',{headers:{'user-agent':'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/130.0 Safari/537.36','x-forwarded-for':'1.2.3.4'}})),{device:'رایانه ویندوز',browser:'Chrome'});
  assert.deepEqual(f.store.sessionRequestMetadata(),{device:'',browser:''});
  assert.deepEqual(f.store.sessionRequestMetadata(new Request('https://erp.test',{headers:{'user-agent':'custom-client tracking-secret'}})),{device:'',browser:''});
 }finally{f.close();}
});


test('current legacy session uses only its own request metadata without rewriting old or foreign sessions',async()=>{
 const f=await fixture();try{
  const before=f.snapshot();
  const request=new Request('https://erp.test/api/profile/sessions',{headers:{cookie:'bpa_session=current-secret','user-agent':'Mozilla/5.0 (Windows NT 10.0) Chrome/130.0 Safari/537.36'}});
  const result=await f.store.listManagedSessions(f.d1,{id:'A'},request);
  assert.equal(result.sessions.find(s=>s.current).device,'رایانه ویندوز');
  assert.equal(result.sessions.find(s=>s.current).browser,'Chrome');
  assert.equal(result.sessions.find(s=>!s.current).device,'نامشخص');
  assert.equal(f.snapshot(),before);
 }finally{f.close();}
});

test('device metadata handles desktop iPad UA and known client hints without inventing unknown devices',async()=>{
 const f=await fixture();try{
  assert.equal(f.store.sessionRequestMetadata(new Request('https://erp.test',{headers:{'user-agent':'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15) Version/17.0 Mobile/15E148 Safari/604.1'}})).device,'تبلت iPad');
  assert.equal(f.store.sessionRequestMetadata(new Request('https://erp.test',{headers:{'sec-ch-ua-platform':'"Windows"'}})).device,'رایانه ویندوز');
 }finally{f.close();}
});
