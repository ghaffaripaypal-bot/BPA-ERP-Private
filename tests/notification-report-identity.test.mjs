import * as miladNotificationPolicy from '../app/lib/milad-notification-policy.mjs';
import * as purchaseStageReminders from '../db/purchase-stage-reminders.mjs';
import * as dailyWorkReport from '../app/lib/daily-work-report.mjs';
import * as dailyReportRecipient from '../app/lib/daily-report-recipient.mjs';
import * as purchaseApprovalAudience from '../app/lib/purchase-approval-audience.mjs';
import * as purchaseBuyerNotes from '../app/lib/purchase-buyer-notes.mjs';
import * as purchaseStageAccess from '../app/lib/purchase-stage-access.mjs';
import * as notificationTarget from '../app/lib/notification-target.mjs';
import * as monthlyPlanPolicy from '../app/lib/monthly-plan-policy.mjs';
import * as notificationTime from '../app/lib/notification-time.mjs';
import * as purchaseReviewReminders from '../db/purchase-review-reminders.mjs';
import test from 'node:test';import assert from 'node:assert/strict';import {DatabaseSync} from 'node:sqlite';import {readFileSync} from 'node:fs';import vm from 'node:vm';import ts from 'typescript';
function fixture(userId='manager',stageVisible=()=>false,purchaseAccess=false){
 const db=new DatabaseSync(':memory:');db.exec(`CREATE TABLE user_notifications(id TEXT PRIMARY KEY,dedupe_key TEXT,user_id TEXT,title TEXT,detail TEXT,target_view TEXT,is_read INTEGER,read_at TEXT,created_at TEXT);CREATE TABLE daily_work_reports(id TEXT PRIMARY KEY,user_id TEXT,recipient_user_id TEXT,author_name TEXT,report_date TEXT,status TEXT);INSERT INTO daily_work_reports VALUES('r1','a','manager','خانم الف','2026-10-19','submitted'),('r2','b','manager','آقای ب','2026-10-19','submitted'),('secret','c','other-manager','نباید دیده شود','2026-10-19','submitted');`);
 const insert=db.prepare("INSERT INTO user_notifications VALUES(?,?,?,'پاسخ به گزارش روزانه','2026-10-19 — پاسخ جدید به گزارش شما','daily-reports',0,'','2026-10-19T12:00:00Z')");insert.run('n1','daily-report-message:r1:m1',userId);insert.run('n2','daily-report-message:r2:m2',userId);insert.run('n-secret','daily-report-message:secret:m3',userId);
 let writes=0;const adapter={prepare(sql){let args=[];return{bind(...values){assert.ok(values.length<=100);args=values;return this;},async all(){return{results:db.prepare(sql).all(...args)};},async first(){return db.prepare(sql).get(...args)||null;},async run(){writes++;throw Error('Unexpected write');}};}};
 const mocks={'../../lib/milad-notification-policy.mjs':miladNotificationPolicy,'../../lib/monthly-plan-policy.mjs':monthlyPlanPolicy,'../../lib/cleanroom-custody.mjs':{activeCleanroomCustody:async()=>null},'../../lib/notification-time.mjs':notificationTime,'../../../db':{getD1:()=>adapter},'../../../db/runtime-schema':{getRuntimeD1:()=>adapter},'../../../db/auth':{isProductionManager:()=>false,requireSessionUser:async()=>({id:userId,roleTitle:'مدیر'}),hasRolePermission:async(_u,view,action)=>view==='daily-reports'||purchaseAccess&&view==='purchase'&&action==='view'},'../../lib/notification-target.mjs':notificationTarget,'../../lib/assigned-notifications.mjs':{pendingAssignments:async()=>[]},'../../lib/injection-workflow-policy.mjs':{injectionExecutorUserId:async()=>''}};
 mocks['../../../db/purchase-review-reminders.mjs']=purchaseReviewReminders;
 mocks['../../lib/daily-work-report.mjs']=dailyWorkReport;
 mocks['../../lib/daily-report-recipient.mjs']=dailyReportRecipient;
 mocks['../../lib/purchase-approval-audience.mjs']=purchaseApprovalAudience;
 mocks['../../lib/purchase-buyer-notes.mjs']=purchaseBuyerNotes;
 mocks['../../lib/purchase-stage-access.mjs']=purchaseStageAccess;
 mocks['../../../db/purchase-stage-reminders.mjs']=purchaseStageReminders;
 mocks['../../../db/purchase-stage-reminders']={currentPurchaseStageReminderForUser:async(_db,_user,key)=>stageVisible(key)};
 const source=ts.transpileModule(readFileSync(new URL('../app/api/notifications/route.ts',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,m={exports:{}};vm.runInNewContext(source,{module:m,exports:m.exports,require:id=>{if(!(id in mocks))throw Error('Unexpected import '+id);return mocks[id];},URL,Response,Request,Date,Intl,console});return{db,api:m.exports,adapter,writes:()=>writes};
}
test('report reply notices identify the peer by name and preserve the exact report target without writes',async()=>{
 const f=fixture();const rows=await f.api.notificationList(f.adapter,{id:'manager',roleTitle:'مدیر'});const a=rows.find(r=>r.id==='n1'),b=rows.find(r=>r.id==='n2');assert.match(a.title+' '+a.detail,/خانم الف/);assert.match(b.title+' '+b.detail,/آقای ب/);assert.equal(a.targetRecordId,'r1');assert.equal(b.targetRecordId,'r2');assert.equal(f.writes(),0);f.db.close();
});
test('a stored notice cannot expose a report belonging to other participants',async()=>{const f=fixture();const rows=await f.api.notificationList(f.adapter,{id:'manager',roleTitle:'مدیر'});assert.equal(rows.some(r=>r.id==='n-secret'),false);f.db.close();});
test('Abdoli notification copies hide third authors and orphan targets without deleting history',async()=>{
 const f=fixture('usr-abdoli');try{
  f.db.exec('DELETE FROM user_notifications; DELETE FROM daily_work_reports;');
  const reports=[['allowed-karimi','usr-karimi','کریمی'],['allowed-mansouri','usr-efa5be24-6','منصوری'],['third','usr-third','نام خصوصی سوم']];
  for(const [id,author,name] of reports){
   f.db.prepare("INSERT INTO daily_work_reports VALUES(?,?,'usr-milad-zamani',?,'2026-11-09','submitted')").run(id,author,name);
   f.db.prepare("INSERT INTO user_notifications VALUES(?,?,'usr-abdoli','گزارش جدید',?,'daily-reports',0,'','2026-11-09T10:00:00Z')").run('copy-'+id,'daily-report:'+id+':usr-abdoli',name);
  }
  f.db.prepare("INSERT INTO user_notifications VALUES('orphan','daily-report:missing:usr-abdoli','usr-abdoli','متن خصوصی یتیم','نباید دیده شود','daily-reports',0,'','2026-11-09T10:00:00Z')").run();
  const rows=await f.api.notificationList(f.adapter,{id:'usr-abdoli',roleTitle:'برنامه‌ریزی'});
  assert.deepEqual(rows.map(row=>row.targetRecordId).sort(),['allowed-karimi','allowed-mansouri']);
  assert.equal(JSON.stringify(rows).includes('خصوصی'),false);
  const page=await(await f.api.GET(new Request('http://test/api/notifications?limit=30&type=daily-reports'))).json();
  assert.equal(page.notifications.length,2);assert.equal(page.nextCursor,null);
  assert.equal(f.db.prepare('SELECT COUNT(*) n FROM user_notifications').get().n,4);assert.equal(f.writes(),0);
 }finally{f.db.close();}
});
test('a report author sees manager identity without learning another reporters name',async()=>{const f=fixture('a');const rows=await f.api.notificationList(f.adapter,{id:'a',roleTitle:'کاربر'});assert.equal(rows.length,1);assert.match(rows[0].title+' '+rows[0].detail,/مدیر/);assert.doesNotMatch(rows[0].title+' '+rows[0].detail,/آقای ب|نباید/);f.db.close();});

test('all105 report notices stay within the D1 parameter limit',async()=>{const f=fixture();f.db.exec('DELETE FROM user_notifications;DELETE FROM daily_work_reports;');for(let i=0;i<105;i++){f.db.prepare("INSERT INTO daily_work_reports VALUES(?,?,'manager',?,'2026-10-19','submitted')").run('r'+i,'a'+i,'همکار '+i);f.db.prepare("INSERT INTO user_notifications VALUES(?,?,?,'پاسخ','توضیح','daily-reports',0,'','2026-10-19T12:00:00Z')").run('n'+i,'daily-report-message:r'+i+':m'+i,'manager');}const rows=await f.api.notificationList(f.adapter,{id:'manager',roleTitle:'مدیر'});assert.equal(rows.length,105);assert.ok(rows.every(r=>r.title.includes('همکار')));assert.equal(f.writes(),0);f.db.close();});

test('obsolete stage QC approval reminders are hidden without deleting them or other notices',async()=>{const f=fixture();try{for(const [id,key] of [['Q','quality-review-Q-manager'],['T','transfer-quality-T-manager']])f.db.prepare("INSERT INTO user_notifications VALUES(?,?,?,'درخواست قدیمی QC','اطلاعات تاریخی','daily-reports',0,'','2026-10-19T12:00:00Z')").run(id,key,'manager');const rows=await f.api.notificationList(f.adapter,{id:'manager',roleTitle:'مدیر'});assert.equal(rows.some(r=>r.id==='Q'||r.id==='T'),false);assert.ok(rows.some(r=>r.id==='n1'));assert.equal(f.db.prepare('SELECT COUNT(*) n FROM user_notifications').get().n,5);assert.equal(f.writes(),0);}finally{f.db.close();}});


test('stage reminder links exact purchase and preserves read state only while current recipient remains authorized',async()=>{
 let current=true;const user='usr-milad-zamani',key='purchase-stage:REQ-1:EP-1:manager:1:'+user;
 const f=fixture(user,()=>current,true);
 try{
  f.db.prepare("INSERT INTO user_notifications VALUES(?,?,?,'یادآوری بررسی خرید','پیگیری نتیجه','purchase',1,'2026-10-19T12:10:00Z','2026-10-19T12:00:00Z')").run('stage',key,user);
  const rows=await f.api.notificationList(f.adapter,{id:user,roleTitle:'مدیر'});const found=rows.find(r=>r.id==='stage');
  assert.ok(found);assert.equal(found.targetRecordId,'REQ-1');assert.equal(Number(found.isRead),1);
  current=false;assert.equal((await f.api.notificationList(f.adapter,{id:user,roleTitle:'مدیر'})).some(r=>r.id==='stage'),false);
  assert.equal(f.db.prepare("SELECT COUNT(*) n FROM user_notifications WHERE id='stage'").get().n,1);assert.equal(f.writes(),0);
 }finally{f.db.close();}
});
