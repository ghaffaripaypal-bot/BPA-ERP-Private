import * as miladNotificationPolicy from '../app/lib/milad-notification-policy.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import * as reminders from '../db/purchase-review-reminders.mjs';
import * as targets from '../app/lib/notification-target.mjs';
import * as monthly from '../app/lib/monthly-plan-policy.mjs';
import * as time from '../app/lib/notification-time.mjs';
import * as stageTargets from '../db/purchase-stage-reminders.mjs';
import * as dailyWorkReport from '../app/lib/daily-work-report.mjs';
import {productionJobHandlers} from '../deployment/node-host/jobs.mjs';
import {routePushNotice} from '../db/push-routing.mjs';
import * as dailyReportRecipient from '../app/lib/daily-report-recipient.mjs';
import * as purchaseApprovalAudience from '../app/lib/purchase-approval-audience.mjs';
import * as purchaseBuyerNotes from '../app/lib/purchase-buyer-notes.mjs';
import * as purchaseStageAccess from '../app/lib/purchase-stage-access.mjs';

const manager='usr-milad-zamani',entered='2026-10-01 12:00:00',day3=new Date('2026-10-04T12:00:00Z'),day7=new Date('2026-10-08T12:00:00Z');
const root=new URL('../',import.meta.url);
function fixture(t){
 const sql=new DatabaseSync(':memory:');t.after(()=>sql.close());
 for(const name of readdirSync(new URL('drizzle/',root)).filter(name=>/^\d{4}_.+\.sql$/.test(name)).sort())sql.exec(readFileSync(new URL('drizzle/'+name,root),'utf8'));
 sql.prepare('INSERT INTO factory_users(id,username,display_name,role_title) VALUES(?,?,?,?)').run(manager,'milad','میلاد زمانی','مدیر');
 let beforeBatch=null,writes=0;const denied=new Set();
 const db={prepare(q){let args=[];return{bind(...values){args=values;return this;},async first(){return sql.prepare(q).get(...args)||null;},async all(){return{results:sql.prepare(q).all(...args)};},execute(){writes++;return{meta:{changes:Number(sql.prepare(q).run(...args).changes)}};},async run(){return this.execute();}};},async batch(statements){if(beforeBatch){const hook=beforeBatch;beforeBatch=null;hook();}sql.exec('BEGIN');try{const out=statements.map(statement=>statement.execute());sql.exec('COMMIT');return out;}catch(error){sql.exec('ROLLBACK');throw error;}}};
 const user={id:manager,roleTitle:'مدیر',displayName:'میلاد زمانی'},can=async(view,action='view')=>view==='purchase'&&!denied.has(action);
 function history(id='episode-1',at=entered,action='under-review',before='pending',after='under_review'){
  sql.prepare(`INSERT INTO purchase_request_history(id,purchase_request_id,request_no,action,before_data,after_data,created_by_user_id,created_by_name,created_at) VALUES(?,'P-1','DRK-2026-123456',?,?,?,?,? ,?)`).run(id,action,JSON.stringify({status:before}),JSON.stringify({status:after}),manager,'میلاد زمانی',at);
 }
 function purchase(){sql.prepare(`INSERT INTO purchase_requests(id,request_no,status,subject,requested_by_user_id,requested_by_name,created_at) VALUES('P-1','DRK-2026-123456','under_review','قطعه','requester','همکار','2020-01-01 00:00:00')`).run();history();}
 const notices=()=>sql.prepare("SELECT * FROM user_notifications WHERE dedupe_key LIKE 'purchase-review:%' ORDER BY dedupe_key").all();
 return{sql,db,user,denied,can,history,purchase,notices,writes:()=>writes,beforeBatch:hook=>{beforeBatch=hook;},run:now=>reminders.createPurchaseReviewReminders(db,user,can,now)};
}

test('review reminders use three and seven full elapsed days from review history, not request creation',async t=>{
 const f=fixture(t);f.purchase();assert.equal((await f.run(new Date(day3.getTime()-1))).created,0);
 assert.equal((await f.run(day3)).created,1);let rows=f.notices();assert.equal(rows.length,1);assert.equal(rows[0].user_id,manager);assert.equal(rows[0].target_view,'purchase');assert.equal(rows[0].is_read,0);assert.match(rows[0].title,/نتیجه.*بررسی/);assert.match(rows[0].detail,/۳/);assert.match(rows[0].detail,/DRK-2026-123456/);
 assert.equal((await f.run(new Date(day7.getTime()-1))).created,0);assert.equal((await f.run(day7)).created,1);assert.equal(f.notices().length,2);
 assert.equal(f.sql.prepare("SELECT status FROM purchase_requests WHERE id='P-1'").get().status,'under_review');assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM purchase_request_history').get().n,1);
});

test('first run after seven days catches both thresholds once across concurrent runs and read receipts',async t=>{
 const f=fixture(t);f.purchase();await Promise.all([f.run(day7),f.run(day7),f.run(day7)]);assert.equal(f.notices().length,2);
 f.sql.exec('UPDATE user_notifications SET is_read=1');assert.equal((await f.run(new Date('2026-11-01T00:00:00Z'))).created,0);assert.equal(f.notices().length,2);assert.ok(f.notices().every(row=>row.is_read===1));
});

test('missing, malformed, future or unproven history never guesses a review date',async t=>{
 const f=fixture(t);f.purchase();
 for(const mutate of [()=>f.sql.exec('DELETE FROM purchase_request_history'),()=>{f.history('bad-date','2026-02-30 12:00:00');},()=>{f.sql.exec('DELETE FROM purchase_request_history');f.history('future','2027-01-01 00:00:00');},()=>{f.sql.exec('DELETE FROM purchase_request_history');f.history();f.sql.exec("UPDATE purchase_request_history SET before_data='{bad'");},()=>f.sql.exec("UPDATE purchase_request_history SET before_data='{}'"),()=>f.sql.exec("UPDATE purchase_request_history SET before_data='{\"status\":\"approved\"}'"),()=>f.sql.exec("UPDATE purchase_request_history SET created_by_user_id='other'")]){mutate();assert.equal((await f.run(day7)).created,0);}
 assert.equal(f.notices().length,0);
});

test('only the active actual manager with view and approval scope can receive reminders',async t=>{
 const f=fixture(t);f.purchase();
 for(const action of ['view','approve']){f.denied.add(action);assert.equal((await f.run(day7)).created,0);f.denied.clear();}
 f.user.id='other-manager';assert.equal((await f.run(day7)).created,0);f.user.id=manager;
 f.sql.exec('UPDATE factory_users SET is_active=0');assert.equal((await f.run(day7)).created,0);f.sql.exec('UPDATE factory_users SET is_active=1');
 f.beforeBatch(()=>f.sql.exec('UPDATE factory_users SET is_active=0'));assert.equal((await f.run(day7)).created,0);assert.equal(f.notices().length,0);
});

test('approve or reject winning before the reminder transaction produces no stale reminder',async t=>{
 const f=fixture(t);f.purchase();
 for(const status of ['approved','rejected']){f.sql.exec("UPDATE purchase_requests SET status='under_review'");f.beforeBatch(()=>f.sql.prepare('UPDATE purchase_requests SET status=?').run(status));assert.equal((await f.run(day7)).created,0);assert.equal(f.notices().length,0);}
});

test('a later review episode gets its own clock and durable receipts, including equal timestamps',async t=>{
 const f=fixture(t);f.purchase();await f.run(day7);const old=f.notices()[0].dedupe_key;
 f.history('decision',entered,'reject','under_review','rejected');f.history('a-new-episode',entered);assert.equal((await f.run(day7)).created,2);assert.equal(f.notices().length,4);
 assert.equal(await reminders.currentPurchaseReviewReminder(f.db,f.user,old,f.can,day7),false);
 const current=f.notices().find(row=>row.dedupe_key.includes('a-new-episode'));assert.equal(await reminders.currentPurchaseReviewReminder(f.db,f.user,current.dedupe_key,f.can,day7),true);
 f.history('next','2026-10-08 11:00:00');assert.equal((await f.run(day7)).created,0);
});

test('a changed review episode before insertion cannot create a reminder on the old clock',async t=>{
 const f=fixture(t);f.purchase();f.beforeBatch(()=>f.history('fresh','2026-10-08 11:59:59'));assert.equal((await f.run(day7)).created,0);assert.equal(f.notices().length,0);
});

test('the production host job creates reminders through the active manager and effective permission resolver',async t=>{
 const f=fixture(t);f.purchase();
 let stageRuns=0;
 const mod={exports:{}},mocks={'./purchase-stage-reminders':{runPurchaseStageReminders:async()=>{stageRuns++;return {created:0,attempted:0};}},'./purchase-review-reminders.mjs':reminders,'./auth':{permissionsForUser:async user=>[{viewId:'purchase',canView:Number(!f.denied.has('view')),canApprove:Number(!f.denied.has('approve')),roleTitle:user.roleTitle}],hasRolePermission:async(user,view,action)=>!!user.accessResolved&&user.permissions.some(row=>row.viewId===view&&row[action==='approve'?'canApprove':'canView']===1)}};
 vm.runInNewContext(ts.transpileModule(readFileSync(new URL('db/purchase-review-reminders.ts',root),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{module:mod,exports:mod.exports,require:id=>{if(!(id in mocks))throw Error(id);return mocks[id];},Date});
 const applicationJobs={runPurchaseReviewReminders:db=>mod.exports.runPurchaseReviewReminders(db,day7)};
 const jobs=productionJobHandlers({db:f.db,barrier:{run:task=>task()},data:'unused',store:{},applicationJobs});
 f.denied.add('approve');await jobs['purchase-review-reminder']();assert.equal(f.notices().length,0);f.denied.clear();
 f.sql.exec('UPDATE factory_users SET is_active=0');await jobs['purchase-review-reminder']();assert.equal(f.notices().length,0);f.sql.exec('UPDATE factory_users SET is_active=1');
 await jobs['purchase-review-reminder']();assert.equal(f.notices().length,2);await jobs['purchase-review-reminder']();assert.equal(f.notices().length,2);
 assert.equal(stageRuns,4);
});

function api(f){
 // These review-only fixtures have no staged reminders; current-stage notices stay excluded.
 const mocks={'../../lib/milad-notification-policy.mjs':miladNotificationPolicy,'../../../db/purchase-stage-reminders.mjs':stageTargets,'../../../db/purchase-stage-reminders':{currentPurchaseStageReminderForUser:async()=>false},'../../../db/purchase-review-reminders.mjs':reminders,'../../lib/notification-time.mjs':time,'../../lib/monthly-plan-policy.mjs':monthly,'../../lib/cleanroom-custody.mjs':{activeCleanroomCustody:async()=>null},'../../../db':{getD1:()=>f.db},'../../../db/runtime-schema':{getRuntimeD1:()=>f.db},'../../../db/auth':{requireSessionUser:async()=>f.user,hasRolePermission:async(_user,view,action)=>f.can(view,action),isProductionManager:()=>true},'../../lib/notification-target.mjs':targets,'../../lib/assigned-notifications.mjs':{pendingAssignments:async()=>[]},'../../lib/injection-workflow-policy.mjs':{injectionExecutorUserId:async()=>''}};
 mocks['../../lib/daily-work-report.mjs']=dailyWorkReport;
 mocks['../../lib/daily-report-recipient.mjs']=dailyReportRecipient;
 mocks['../../lib/purchase-approval-audience.mjs']=purchaseApprovalAudience;
 mocks['../../lib/purchase-buyer-notes.mjs']=purchaseBuyerNotes;
 mocks['../../lib/purchase-stage-access.mjs']=purchaseStageAccess;
 const mod={exports:{}};vm.runInNewContext(ts.transpileModule(readFileSync(new URL('app/api/notifications/route.ts',root),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{module:mod,exports:mod.exports,require:id=>{if(!(id in mocks))throw Error(id);return mocks[id];},Request,Response,Date,Intl,console});return mod.exports;
}

test('notification API keeps exact purchase links and read state but hides resolved or unauthorized review reminders without writes',async t=>{
 const f=fixture(t);f.purchase();await f.run(day7);const route=api(f),key=f.notices()[0].dedupe_key;let rows=await route.notificationList(f.db,f.user);let reminder=rows.find(row=>row.dedupeKey===key);assert.ok(reminder);assert.equal(reminder.targetRecordId,'P-1');
 const response=await route.POST(new Request('http://local/api/notifications',{method:'POST',body:JSON.stringify({action:'read',id:reminder.id})}));assert.equal(response.status,200);assert.equal((await response.json()).notifications.find(row=>row.dedupeKey===key).isRead,1);
 const before=f.writes();for(const action of ['approve','view']){f.denied.add(action);rows=await route.notificationList(f.db,f.user);assert.equal(rows.some(row=>row.dedupeKey===key),false);f.denied.clear();}
 f.sql.exec("UPDATE user_notifications SET user_id='other-manager'");f.user.id='other-manager';assert.equal((await route.notificationList(f.db,f.user)).some(row=>String(row.dedupeKey).startsWith('purchase-review:')),false);f.user.id=manager;f.sql.exec("UPDATE user_notifications SET user_id='usr-milad-zamani'");
 for(const status of ['approved','rejected']){f.sql.prepare('UPDATE purchase_requests SET status=?').run(status);assert.equal((await route.notificationList(f.db,f.user)).some(row=>String(row.dedupeKey).startsWith('purchase-review:')),false);}
 assert.equal(f.writes(),before);
});

test('review reminders remain inside the app even for a manager eligible for external approval push',async t=>{
 const f=fixture(t);f.purchase();await f.run(day7);
 for(const row of f.notices())assert.equal(await routePushNotice(f.db,f.user,{dedupeKey:row.dedupe_key,targetView:'purchase',targetRecordId:'P-1'},f.can),null);
});
