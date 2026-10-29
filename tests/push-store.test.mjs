import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {createECDH,randomBytes} from 'node:crypto';
import ts from 'typescript';
import * as store from '../db/push-store.mjs';
import {validateSubscription,saveSubscription,revokeSubscriptions,savePushPreferences,pushSettings} from '../db/push-store.mjs';
function setup(){const db=new DatabaseSync(':memory:');db.exec("CREATE TABLE factory_users(id TEXT PRIMARY KEY,is_active INTEGER);INSERT INTO factory_users VALUES('A',1),('B',1)");db.exec(readFileSync(new URL('../drizzle/0078_web_push.sql',import.meta.url),'utf8'));const d1={prepare(sql){let v=[];return{bind(...args){v=args;return this;},async all(){return{results:db.prepare(sql).all(...v)};},async first(){return db.prepare(sql).get(...v)||null;},async run(){return{meta:{changes:db.prepare(sql).run(...v).changes}};}};},async batch(ss){db.exec('BEGIN');try{const result=[];for(const s of ss)result.push(await s.run());db.exec('COMMIT');return result;}catch(e){db.exec('ROLLBACK');throw e;}}};return{db,d1};}
const subscription=(suffix='one')=>{const curve=createECDH('prime256v1');curve.generateKeys();return{endpoint:'https://fcm.googleapis.com/fcm/send/'+suffix,keys:{p256dh:curve.getPublicKey().toString('base64url'),auth:randomBytes(16).toString('base64url')}};};
test('push subscriptions reject SSRF, credentials, fragments, invalid keys and unbounded input',()=>{
 const s=subscription();assert.equal(validateSubscription(s).endpoint,s.endpoint);
 for(const endpoint of ['http://fcm.googleapis.com/a','https://127.0.0.1/a','https://fcm.googleapis.com.evil.invalid/a','https://user@fcm.googleapis.com/a','https://fcm.googleapis.com:444/a','https://fcm.googleapis.com/a#x'])assert.throws(()=>validateSubscription({...s,endpoint}));
 assert.throws(()=>validateSubscription({...s,keys:{...s.keys,auth:'bad'}}));assert.throws(()=>validateSubscription({...s,endpoint:s.endpoint+'x'.repeat(4096)}));
});
test('push API is authenticated, same-origin, read-only on GET and scoped to self',async()=>{
 const {db,d1}=setup(),user={id:'A'},config={BPA_PUSH_ENABLED:'1',BPA_VAPID_PUBLIC_KEY:'B'+'x'.repeat(86)};let authenticated=true;
 const exports={};const compiled=ts.transpileModule(readFileSync(new URL('../app/api/push/route.ts',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 new Function('require','exports',compiled)(name=>{if(name==='cloudflare:workers')return{env:config};if(name.endsWith('runtime-schema'))return{getRuntimeD1:()=>d1};if(name.endsWith('/auth'))return{requireSessionUser:async()=>{if(!authenticated)throw Error('AUTH_REQUIRED');return user;}};if(name.endsWith('push-store.mjs'))return store;if(name.endsWith('/push'))return{listPushCandidates:async()=>[{key:'old'}]};throw Error(name);},exports);
 const req=(p,origin='https://erp.test')=>new Request('https://erp.test/api/push',{method:'POST',headers:{origin,cookie:'bpa_session=local', 'Content-Type':'application/json'},body:JSON.stringify(p)});
 try{const before=db.prepare('SELECT total_changes() n').get().n;assert.equal((await exports.GET(new Request('https://erp.test/api/push'))).status,200);assert.equal(db.prepare('SELECT total_changes() n').get().n,before);
  assert.equal((await exports.POST(req({action:'subscribe',subscription:subscription()},'https://evil.test'))).status,403);
  const response=await exports.POST(req({action:'subscribe',subscription:subscription(),userId:'B'}));assert.equal(response.status,200,await response.clone().text());assert.ok((await response.json()).currentDeviceId);assert.equal(db.prepare('SELECT user_id FROM push_subscriptions').get().user_id,'A');assert.equal(db.prepare('SELECT notice_key FROM push_seen').get().notice_key,'old');
  assert.equal((await exports.POST(req({action:'preferences',preferences:{approval:'false'}}))).status,400);
  authenticated=false;assert.equal((await exports.GET(new Request('https://erp.test/api/push'))).status,401);
 }finally{db.close();}
});
test('device ownership, per-session revoke, preferences and inactive users fail closed',async()=>{
 const {db,d1}=setup(),s=subscription();try{
  await saveSubscription(d1,'A','session-a',s,'Chrome');assert.equal(db.prepare('SELECT COUNT(*) n FROM push_subscriptions').get().n,1);
  await saveSubscription(d1,'A','session-a',s,'Chrome');assert.equal(db.prepare('SELECT COUNT(*) n FROM push_subscriptions').get().n,1);
  await assert.rejects(saveSubscription(d1,'B','session-b',s,'Edge'));
  await savePushPreferences(d1,'A',{action:false,approval:true,purchase:true,ncr:false});assert.equal((await pushSettings(d1,'A')).preferences.action,false);assert.equal((await pushSettings(d1,'B')).preferences.action,true);
  await revokeSubscriptions(d1,'A',{sessionHash:'other'});assert.equal(db.prepare('SELECT enabled FROM push_subscriptions').get().enabled,1);
  await revokeSubscriptions(d1,'A',{sessionHash:'session-a'});assert.equal(db.prepare('SELECT enabled FROM push_subscriptions').get().enabled,0);
  await saveSubscription(d1,'B','session-b',s,'Edge');assert.equal(db.prepare('SELECT user_id FROM push_subscriptions').get().user_id,'B');
  db.exec("UPDATE factory_users SET is_active=0 WHERE id='B'");await assert.rejects(saveSubscription(d1,'B','session-b',s,'Edge'));
 }finally{db.close();}
});
