import test from 'node:test';import assert from 'node:assert/strict';import {DatabaseSync} from 'node:sqlite';import {readFileSync} from 'node:fs';
import {collectPushWork,deliverPushWork} from '../db/push-outbox.mjs';
import {saveSubscription,revokeSubscriptions} from '../db/push-store.mjs';
import {createECDH,randomBytes} from 'node:crypto';
function setup(){const db=new DatabaseSync(':memory:');db.exec("CREATE TABLE factory_users(id TEXT PRIMARY KEY,is_active INTEGER);INSERT INTO factory_users VALUES('A',1)");db.exec(readFileSync(new URL('../drizzle/0078_web_push.sql',import.meta.url),'utf8'));const d1={prepare(sql){let v=[];return{bind(...a){v=a;return this;},async all(){return{results:db.prepare(sql).all(...v)};},async first(){return db.prepare(sql).get(...v)||null;},async run(){return{meta:{changes:db.prepare(sql).run(...v).changes}};}};},async batch(ss){db.exec('BEGIN');try{const r=[];for(const s of ss)r.push(await s.run());db.exec('COMMIT');return r;}catch(e){db.exec('ROLLBACK');throw e;}}};return{db,d1};}
const notice={key:'new:A',category:'approval',target:'/?view=purchase&record=one'};
test('reenrollment expires prior pending work even if the endpoint remains the same',async()=>{const {db,d1}=setup();try{await device(d1);await collectPushWork(d1,[{userId:'A',notices:[notice]}],1000);await revokeSubscriptions(d1,'A',{all:true});await device(d1,'one',[notice.key]);let sends=0;await deliverPushWork(d1,{now:1001,candidates:async()=>[notice],send:async()=>sends++});assert.equal(sends,0);}finally{db.close();}});
async function device(d1,key='one',baseline=[]){const c=createECDH('prime256v1');c.generateKeys();await saveSubscription(d1,'A','session',{endpoint:'https://fcm.googleapis.com/fcm/send/'+key,keys:{p256dh:c.getPublicKey().toString('base64url'),auth:randomBytes(16).toString('base64url')}},'test',baseline);}
test('atomic event/outbox dedupes, enroll baseline suppresses backlog and each new device skips old notices',async()=>{
 const {db,d1}=setup();try{await device(d1,'one',['old']);const users=[{userId:'A',notices:[{...notice,key:'old'},notice]}];await collectPushWork(d1,users,1000);await collectPushWork(d1,users,1000);assert.equal(db.prepare('SELECT COUNT(*) n FROM push_outbox').get().n,1);
 await device(d1,'two',['old',notice.key]);await collectPushWork(d1,users,2000);assert.equal(db.prepare('SELECT COUNT(*) n FROM push_outbox').get().n,1);
 const before=db.prepare('SELECT COUNT(*) n FROM push_events').get().n;db.exec("CREATE TRIGGER fail_queue BEFORE INSERT ON push_outbox BEGIN SELECT RAISE(ABORT,'TEST_ROLLBACK'); END;");await assert.rejects(collectPushWork(d1,[{userId:'A',notices:[{...notice,key:'rollback'}]}],3000));assert.equal(db.prepare('SELECT COUNT(*) n FROM push_events').get().n,before);
 }finally{db.close();}
});
test('sender rechecks authorization, leases, backoff, expiry and permanent endpoint failure without throwing into ERP',async()=>{
 const {db,d1}=setup();let sent=0,allowed=true,fail=429;const candidates=async()=>allowed?[notice]:[];const send=async()=>{sent++;if(fail)throw{statusCode:fail};};try{await device(d1);await collectPushWork(d1,[{userId:'A',notices:[notice]}],1000);
 await deliverPushWork(d1,{now:1000,candidates,send});assert.equal(sent,1);assert.equal(db.prepare('SELECT attempts FROM push_outbox').get().attempts,1);await deliverPushWork(d1,{now:1001,candidates,send});assert.equal(sent,1);
 fail=0;await Promise.all([deliverPushWork(d1,{now:100000,candidates,send}),deliverPushWork(d1,{now:100000,candidates,send})]);assert.equal(sent,2);assert.equal(db.prepare('SELECT status FROM push_outbox').get().status,'sent');
 await collectPushWork(d1,[{userId:'A',notices:[{...notice,key:'revoked'}]}],110000);allowed=false;await deliverPushWork(d1,{now:110001,candidates,send});assert.equal(sent,2);assert.equal(db.prepare("SELECT status FROM push_outbox WHERE status='expired'").get().status,'expired');
 await collectPushWork(d1,[{userId:'A',notices:[notice,{...notice,key:'gone'}]}],120000);allowed=true;fail=410;await deliverPushWork(d1,{now:120001,candidates:async()=>[{...notice,key:'gone'}],send});assert.equal(db.prepare('SELECT enabled FROM push_subscriptions').get().enabled,0);
 }finally{db.close();}
});
