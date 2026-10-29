import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {routePushNotice} from '../db/push-routing.mjs';
import {collectPushWork,deliverPushWork} from '../db/push-outbox.mjs';

// Execute the real production table definitions. Only the D1 transport is adapted.
function fixture(){
 const db=new DatabaseSync(':memory:');
 for(const file of ['app/api/chat/route.ts','db/daily-work-reports.ts']){
  const source=readFileSync(new URL('../'+file,import.meta.url),'utf8');
  for(const match of source.matchAll(/`(CREATE TABLE IF NOT EXISTS [^`]+)`/g))db.exec(match[1]);
 }
 db.exec("CREATE TABLE factory_users(id TEXT PRIMARY KEY,is_active INTEGER);INSERT INTO factory_users VALUES('author',1),('usr-milad-zamani',1),('outsider',1)");
 db.exec(readFileSync(new URL('../drizzle/0078_web_push.sql',import.meta.url),'utf8'));
 const d1={prepare(sql){let args=[];return{bind(...values){args=values;return this;},async first(){return db.prepare(sql).get(...args)||null;},async all(){return{results:db.prepare(sql).all(...args)};},async run(){return{meta:{changes:db.prepare(sql).run(...args).changes}};},execute(){return db.prepare(sql).run(...args);}};},async batch(statements){db.exec('BEGIN');try{const result=statements.map(s=>s.execute());db.exec('COMMIT');return result;}catch(error){db.exec('ROLLBACK');throw error;}}};
 db.exec(`INSERT INTO conversations(id,type,created_by_user_id,created_by_name) VALUES('CHAT-1','direct','author','همکار');
  INSERT INTO conversation_members(id,conversation_id,user_id) VALUES('CM-1','CHAT-1','author'),('CM-2','CHAT-1','usr-milad-zamani');
  INSERT INTO conversation_messages(id,conversation_id,sender_user_id,sender_name,body,created_at) VALUES('MSG-1','CHAT-1','author','همکار','متن خصوصی که نباید در Push باشد','2026-10-24 09:00:00');
  INSERT INTO daily_work_reports(id,user_id,report_date,author_name,author_role,recipient_user_id,status,last_request_id,request_hash,created_at,updated_at)
   VALUES('DR-1','author','2026-10-24','همکار','کارشناس','usr-milad-zamani','submitted','report-request','hash','now','now');
  INSERT INTO daily_report_reviews VALUES('DR-1',80,1,'usr-milad-zamani','مدیر','now','review-request');
  INSERT INTO daily_report_approvals VALUES('DR-1','usr-milad-zamani','now');
  INSERT INTO daily_report_review_receipts VALUES('review-request','DR-1','review-hash');
  INSERT INTO daily_report_messages VALUES('DRM-1','DR-1','author','همکار','پاسخ خصوصی','hash','now');
  INSERT INTO daily_report_messages VALUES('DRM-REVIEW-review-request','DR-1','usr-milad-zamani','مدیر','پاسخ مدیر خصوصی','hash','now');`);
 const notice=(view,key,user='usr-milad-zamani')=>{db.prepare("INSERT INTO user_notifications(id,dedupe_key,user_id,title,detail,target_view) VALUES(?,?,?,'خصوصی','خصوصی',?)").run('N-'+key,key,user,view);return{dedupeKey:key,targetView:view,targetRecordId:''};};
 const chat=notice('chat','chat-room:CHAT-1:MSG-1:usr-milad-zamani');
 const reply=notice('daily-reports','daily-report-message:DR-1:DRM-1');
 const review=notice('daily-reports','daily-report-review:DR-1:review-request','author');
 let permitted=true;
 const route=(n=chat,user='usr-milad-zamani')=>routePushNotice(d1,{id:user,displayName:'آزمون'},n,async()=>permitted);
 return{db,d1,notice,chat,reply,review,route,deny:()=>{permitted=false;}};
}
test('unread chat uses the exact stored key when notificationList has no targetRecordId',async()=>{
 const f=fixture();try{assert.deepEqual(await f.route(),{key:'chat-room:CHAT-1:MSG-1:usr-milad-zamani',category:'action',target:'/?view=chat&conversationId=CHAT-1'});}finally{f.db.close();}
});
test('chat delivery rechecks membership, active room, deleted message, sender and read cursor',async()=>{
 for(const sql of ["DELETE FROM conversation_members WHERE user_id='usr-milad-zamani'","UPDATE conversations SET is_active=0","UPDATE conversation_messages SET deleted_at='now'","UPDATE conversation_messages SET sender_user_id='usr-milad-zamani'","UPDATE conversation_members SET last_read_at='2026-10-24 09:00:00' WHERE user_id='usr-milad-zamani'","UPDATE user_notifications SET is_read=1"]){
  const f=fixture();try{assert.ok(await f.route());f.db.exec(sql);assert.equal(await f.route(),null,sql);}finally{f.db.close();}
 }
});
test('chat rejects another recipient, forged target, missing notice and lost role access',async()=>{
 const f=fixture();try{
  assert.equal(await f.route(f.chat,'outsider'),null);
  assert.equal(await f.route({...f.chat,targetRecordId:'CHAT-OTHER'}),null);
  assert.equal(await f.route({...f.chat,dedupeKey:'chat-room:CHAT-1:MSG-1:usr-milad-zamani:extra'}),null);
  f.db.exec('DELETE FROM user_notifications');assert.equal(await f.route(),null);
  f.notice('chat',f.chat.dedupeKey);f.deny();assert.equal(await f.route(),null);
 }finally{f.db.close();}
});
test('report replies and review results target the exact report with generic action category',async()=>{
 const f=fixture();try{
  assert.deepEqual(await f.route(f.reply),{key:'daily-report-message:DR-1:DRM-1',category:'action',target:'/?view=daily-reports&task=DR-1'});
  assert.deepEqual(await f.route(f.review,'author'),{key:'daily-report-review:DR-1:review-request',category:'action',target:'/?view=daily-reports&task=DR-1'});
 }finally{f.db.close();}
});
test('report reply requires current submitted approved report, real peer message and no read receipt',async()=>{
 for(const sql of ["UPDATE daily_work_reports SET status='draft'","DELETE FROM daily_work_reports","DELETE FROM daily_report_approvals","DELETE FROM daily_report_messages WHERE id='DRM-1'","UPDATE daily_report_messages SET sender_user_id='usr-milad-zamani' WHERE id='DRM-1'","UPDATE daily_report_messages SET sender_user_id='outsider' WHERE id='DRM-1'","INSERT INTO daily_report_message_reads VALUES('usr-milad-zamani','DRM-1','now')","UPDATE user_notifications SET is_read=1"]){
  const f=fixture();try{assert.ok(await f.route(f.reply));f.db.exec(sql);assert.equal(await f.route(f.reply),null,sql);}finally{f.db.close();}
 }
});
test('report review checks recipient author, committed receipt and initial reply read state',async()=>{
 for(const sql of ["UPDATE daily_work_reports SET status='draft'","DELETE FROM daily_report_review_receipts","UPDATE daily_report_approvals SET approved_by='outsider'","INSERT INTO daily_report_message_reads VALUES('author','DRM-REVIEW-review-request','now')","UPDATE user_notifications SET is_read=1"]){
  const f=fixture();try{assert.ok(await f.route(f.review,'author'));f.db.exec(sql);assert.equal(await f.route(f.review,'author'),null,sql);}finally{f.db.close();}
 }
 const f=fixture();try{
  f.db.exec("DELETE FROM daily_report_messages WHERE id='DRM-REVIEW-review-request';DELETE FROM daily_report_approvals");
  assert.equal(await f.route(f.review,'author'),null,'historical grading alone does not create a new approval push');
  const outsider=f.notice('daily-reports','daily-report-message:DR-1:missing','outsider');assert.equal(await f.route(outsider,'outsider'),null);
  f.deny();assert.equal(await f.route(f.review,'author'),null);
 }finally{f.db.close();}
});
test('send-time SQLite revalidation expires messages read after enqueue and sends no private content',async()=>{
 const f=fixture();try{
  f.db.exec("INSERT INTO push_subscriptions(id,user_id,endpoint,p256dh,auth,session_hash) VALUES('device','usr-milad-zamani','https://fcm.googleapis.com/fcm/send/local','test','test','session')");
  const candidates=async()=>{const rows=await Promise.all([f.route(f.chat),f.route(f.reply)]);return rows.filter(Boolean);};
  await collectPushWork(f.d1,[{userId:'usr-milad-zamani',notices:await candidates()}],1000);
  assert.equal(f.db.prepare('SELECT COUNT(*) n FROM push_outbox').get().n,2);
  f.db.exec("UPDATE conversation_members SET last_read_at='2026-10-24 09:00:00' WHERE user_id='usr-milad-zamani'");
  const sent=[];await deliverPushWork(f.d1,{now:1001,candidates,send:async(_subscription,body)=>sent.push(JSON.parse(body))});
  assert.equal(sent.length,1);assert.equal(sent[0].url,'/?view=daily-reports&task=DR-1');assert.equal(sent[0].body,'یک کار نیازمند اقدام شماست.');
  assert.equal(f.db.prepare("SELECT COUNT(*) n FROM push_outbox WHERE status='expired'").get().n,1);
 }finally{f.db.close();}
});

test('approved report replies remain eligible without any score record',async()=>{const f=fixture();try{f.db.exec('DELETE FROM daily_report_reviews');assert.ok(await f.route(f.reply));assert.ok(await f.route(f.review,'author'));}finally{f.db.close()}});
