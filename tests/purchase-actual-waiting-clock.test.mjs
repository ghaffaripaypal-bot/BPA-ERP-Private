import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import {spawnSync} from 'node:child_process';
import {routePushNotice} from '../db/push-routing.mjs';

const reminders=await import('../db/purchase-stage-reminders.mjs').catch(()=>({}));
test('stage clock counts complete Tehran working days and refuses unknown calendar years',()=>{
 assert.equal(typeof reminders.purchaseStageClock,'function');
 const clock=reminders.purchaseStageClock;
 assert.deepEqual(clock('2026-10-17 06:00:00',new Date('2026-10-20T05:59:59Z')),{known:true,days:2});
 assert.deepEqual(clock('2026-10-17 06:00:00',new Date('2026-10-20T06:00:00Z')),{known:true,days:3});
 assert.deepEqual(clock('2026-10-21 06:00:00',new Date('2026-10-24T06:00:00Z')),{known:true,days:1});
 assert.equal(clock('2027-03-19 06:00:00',new Date('2027-03-24T06:00:00Z')).known,false);
 assert.equal(clock('2026-02-30 06:00:00',new Date('2026-10-20T06:00:00Z')).known,false);
});

const ids={buyer:'usr-saghian',manager:'usr-milad-zamani',delivery:'usr-ghavamzadeh'};
function fixture(t){
 const sql=new DatabaseSync(':memory:');t.after(()=>sql.close());
 for(const name of readdirSync(new URL('../drizzle/',import.meta.url)).filter(n=>/^\d{4}_.+\.sql$/.test(n)).sort())sql.exec(readFileSync(new URL('../drizzle/'+name,import.meta.url),'utf8'));
 sql.exec("ALTER TABLE factory_users ADD COLUMN mobile TEXT NOT NULL DEFAULT ''");
 for(const id of [...Object.values(ids),'wrong-person'])sql.prepare('INSERT INTO factory_users(id,username,display_name,role_title,mobile) VALUES(?,?,?,?,?)').run(id,id,id,'مدیر','09120000000');
 let beforeBatch=null,beforeSend=null;const denied=new Set(),sent=[];
 const db={prepare(q){let args=[];return {bind(...v){args=v;return this;},async first(){return sql.prepare(q).get(...args)||null;},async all(){return {results:sql.prepare(q).all(...args)};},execute(){return {meta:{changes:Number(sql.prepare(q).run(...args).changes)}};},async run(){return this.execute();}};},async batch(statements){if(beforeBatch){const h=beforeBatch;beforeBatch=null;h();}sql.exec('BEGIN');try{const r=statements.map(s=>s.execute());sql.exec('COMMIT');return r;}catch(e){sql.exec('ROLLBACK');throw e;}}};
 const resolver=async id=>denied.has(id)?null:{user:{id,mobile:'09120000000'},scope:{sql:'1',args:[]},guard:{sql:"EXISTS(SELECT 1 FROM factory_users WHERE id=? AND is_active=1)",args:[id]}};
 const sendSms=async(user,message,event)=>{if(beforeSend)await beforeSend();sent.push({user,message,event});return {sent:true};};
 const purchase=(status='approved',stamp='2026-10-17 06:00:00')=>{sql.prepare(`INSERT INTO purchase_requests(id,request_no,status,subject,requested_by_user_id,requested_by_name,items,approved_at,approved_by_user_id,purchased_at,buyer_user_id,receipt_tracking_version) VALUES('P-1','DRK-1',?,'قطعه','other','همکار',?,?,'usr-milad-zamani',?,'usr-saghian',1)`).run(status,JSON.stringify([{lineId:'L-1',itemName:'قطعه',unit:'عدد',quantity:10,warehouseId:'WH-1'}]),stamp,['purchased','partially_received'].includes(status)?stamp:'');history('approval','approve','pending','approved',stamp,ids.manager);if(['purchased','partially_received'].includes(status))history('purchased','mark-purchased','purchasing','purchased',stamp,ids.buyer);};
 function history(id,action,before,after,stamp,actor){sql.prepare("INSERT INTO purchase_request_history(id,purchase_request_id,request_no,action,before_data,after_data,created_at,created_by_user_id,created_by_name) VALUES(?,'P-1','DRK-1',?,?,?,?,?,?)").run(id,action,JSON.stringify({status:before}),JSON.stringify({status:after}),stamp,actor,actor);}
 const run=(date='2026-11-04T06:00:00Z',send=sendSms)=>reminders.createPurchaseStageReminders(db,{resolveRecipient:resolver,sendSms:send},new Date(date));
 return {sql,db,purchase,history,run,denied,sent,resolver,beforeBatch:f=>{beforeBatch=f;},notices:()=>sql.prepare("SELECT * FROM user_notifications WHERE dedupe_key LIKE 'purchase-stage:%'").all()};
}

test('manual awaiting confirmation retains approved buying clock episode existing reminder types and dedupe',async t=>{
 const f=fixture(t);f.purchase('awaiting_confirmation');f.history('manual-wait','await-confirmation','purchasing','awaiting_confirmation','2026-10-18 06:00:00',ids.buyer);
 const {purchaseDelayReadback}=await import('../app/lib/purchase-delay.mjs'),row={id:'P-1',status:'awaiting_confirmation'};await purchaseDelayReadback(f.db,[row],new Date('2026-11-04T06:00:00Z'));assert.equal(row.delay.known,true);assert.equal(row.delay.stage,'buying');assert.equal(row.delay.overdue,true);
 await Promise.all([f.run(),f.run()]);assert.equal(f.sent.length,2);assert.deepEqual(f.sent.map(s=>s.user.id).sort(),[ids.manager,ids.buyer].sort());assert.ok(f.sent.every(s=>s.event.startsWith('purchase_stage_reminder_')));const claims=f.sql.prepare('SELECT * FROM purchase_stage_reminder_claims').all();assert.ok(claims.every(c=>c.episode_id==='approval'));assert.equal(f.sql.prepare("SELECT count(*) n FROM purchase_request_history WHERE action='approve'").get().n,1);
 const buyer=claims.find(c=>c.recipient_user_id===ids.buyer);assert.equal(await reminders.currentPurchaseStageReminder(f.db,{id:ids.buyer},buyer.dedupe_key,f.resolver,new Date('2026-11-04T06:00:00Z')),true);f.sql.exec("UPDATE purchase_requests SET status='purchasing'");await f.run();assert.equal(f.sent.length,2);assert.equal(f.sql.prepare('SELECT status FROM purchase_requests').get().status,'purchasing');
});
