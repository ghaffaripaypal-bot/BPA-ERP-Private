import * as miladNotificationPolicy from '../app/lib/milad-notification-policy.mjs';
import * as purchaseStageReminders from '../db/purchase-stage-reminders.mjs';
import * as dailyWorkReport from '../app/lib/daily-work-report.mjs';
import * as dailyReportRecipient from '../app/lib/daily-report-recipient.mjs';
import * as purchaseApprovalAudience from '../app/lib/purchase-approval-audience.mjs';
import * as purchaseBuyerNotes from '../app/lib/purchase-buyer-notes.mjs';
import * as purchaseStageAccess from '../app/lib/purchase-stage-access.mjs';
import {pendingAssignments} from '../app/lib/assigned-notifications.mjs';
import {prepareInjectionReturnDeclaration} from '../app/lib/injection-report-return.mjs';
import {routePushNotice} from '../db/push-routing.mjs';
import test from 'node:test';
import * as goods from '../app/lib/goods-requests.mjs';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import * as targets from '../app/lib/notification-target.mjs';
import * as monthly from '../app/lib/monthly-plan-policy.mjs';
import * as custody from '../app/lib/cleanroom-custody.mjs';
import * as time from '../app/lib/notification-time.mjs';
import * as purchaseReviewReminders from '../db/purchase-review-reminders.mjs';
const root=new URL('../',import.meta.url);
function fixture(auth={}){const sql=new DatabaseSync(':memory:');for(const f of readdirSync(new URL('drizzle/',root)).filter(f=>/^\d{4}_.+\.sql$/.test(f)).sort())sql.exec(readFileSync(new URL('drizzle/'+f,root),'utf8'));sql.exec(`INSERT INTO factory_users(id,username,display_name,role_title) VALUES('usr-abdoli','abdoli','عبدلی','برنامه‌ریز'),('usr-vahedi','vahedi','واحدی','انبار'),('usr-ghavamzadeh','ghavam','قوام','سرپرست انبارها');INSERT INTO warehouses(id,code,name,warehouse_type,keeper_user_id) VALUES('clean','WH-CLEAN','کلین‌روم','cleanroom','usr-vahedi');INSERT INTO cleanroom_material_requests(id,request_no,production_order_id,order_code,product_name,bom_revision_id,bom_revision_no,cleanroom_warehouse_id,needed_date,requested_by_user_id,requested_by_name,status) VALUES('req','CR-1','','','محصول','',0,'clean','1405/08/01','usr-ghavamzadeh','قوام','requested');INSERT INTO cleanroom_material_request_history(id,request_id,action,detail,created_by_user_id,created_by_name) VALUES('history','req','delivery','تحویل','usr-vahedi','واحدی');`);
let user={id:'usr-abdoli',roleTitle:'برنامه‌ریز',accessResolved:true,permissions:[{viewId:'plan',canView:1,canRecord:0,canEdit:0,canApprove:0},{viewId:'plan:monthly',canView:1,canRecord:0,canEdit:0,canApprove:0}]},writes=0;const db={prepare(q){let args=[];return{bind(...a){args=a;return this},async all(){return{results:sql.prepare(q).all(...args)}},async first(){return sql.prepare(q).get(...args)||null},async run(){writes++;return{meta:{changes:sql.prepare(q).run(...args).changes}}}}},async batch(st){sql.exec('BEGIN');try{for(const s of st)await s.run();sql.exec('COMMIT')}catch(e){sql.exec('ROLLBACK');throw e}}};
const mocks={'../../lib/goods-requests.mjs':goods,'../../lib/milad-notification-policy.mjs':miladNotificationPolicy,'../../lib/notification-time.mjs':time,'../../lib/monthly-plan-policy.mjs':monthly,'../../lib/cleanroom-custody.mjs':custody,'../../../db':{getD1:()=>db},'../../../db/runtime-schema':{getRuntimeD1:()=>db},'../../../db/auth':{requireSessionUser:async()=>user,hasRolePermission:async(_user,view,action)=>auth.denied!==`${view}:${action}`,isProductionManager:()=>auth.globalWarehouse??true},'../../lib/notification-target.mjs':targets,'../../lib/assigned-notifications.mjs':{pendingAssignments:auth.assignments??(async()=>[])},'../../lib/injection-workflow-policy.mjs':{injectionExecutorUserId:async()=>''}};
mocks['../../../db/purchase-review-reminders.mjs']=purchaseReviewReminders;
mocks['../../lib/daily-work-report.mjs']=dailyWorkReport;
mocks['../../lib/daily-report-recipient.mjs']=dailyReportRecipient;
mocks['../../lib/purchase-approval-audience.mjs']=purchaseApprovalAudience;
 mocks['../../lib/purchase-buyer-notes.mjs']=purchaseBuyerNotes;
 mocks['../../lib/purchase-stage-access.mjs']=purchaseStageAccess;
 mocks['../../../db/purchase-stage-reminders.mjs']=purchaseStageReminders;
 mocks['../../../db/purchase-stage-reminders']={currentPurchaseStageReminderForUser:async()=>false};
const m={exports:{}};vm.runInNewContext(ts.transpileModule(readFileSync(new URL('app/api/notifications/route.ts',root),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{module:m,exports:m.exports,require:id=>{if(!(id in mocks))throw Error(id);return mocks[id]},URL,Request,Response,Date,Intl,console});
return{sql,api:m.exports,user,db,writes:()=>writes,async get(){const r=await m.exports.GET(new Request('http://test/api'));assert.equal(r.status,200,await r.clone().text());return(await r.json()).notifications},notice(id,key,uid,view){sql.prepare('INSERT INTO user_notifications(id,dedupe_key,user_id,title,detail,target_view) VALUES(?,?,?,?,?,?)').run(id,key,uid,'اعلان','شرح',view)},plan(id,batch='AP0508',status='active'){sql.prepare(`INSERT INTO production_plans(id,plan_code,plan_batch_code,plan_month,product_name,target_count,start_date,due_date,status,created_by_user_id,created_by_name) VALUES(?,?,?,'آبان 1405','محصول',100,'2026-10-23','2026-11-21',?,'usr-milad-zamani','زمانی')`).run(id,batch+'-'+id,batch,status)}}}
test('monthly key resolves only for fixed recipient',()=>{assert.equal(targets.monthlyPlanRecordIdFromNotificationKey('monthly-plan:PLAN-hyphen:usr-abdoli','usr-abdoli'),'PLAN-hyphen');assert.equal(targets.monthlyPlanRecordIdFromNotificationKey('monthly-plan:PLAN:other','other'),'');assert.equal(targets.monthlyPlanRecordIdFromNotificationKey('monthly-plan::usr-abdoli','usr-abdoli'),'')});
test('all stored plan notices fail closed despite broad role grants; exact target remains for Abdoli',async()=>{const f=fixture();f.notice('foreign','legacy','usr-ghavamzadeh','plan');f.user.id='usr-ghavamzadeh';f.user.permissions=[{viewId:'plan',canView:1,canRecord:1,canEdit:1,canApprove:1}];assert.equal((await f.get()).some(n=>n.id==='foreign'),false);f.user.id='usr-abdoli';f.user.permissions=[{viewId:'plan',canView:1,canRecord:0,canEdit:0,canApprove:0},{viewId:'plan:monthly',canView:1,canRecord:0,canEdit:0,canApprove:0}];f.notice('own','monthly-plan:P-1:usr-abdoli',f.user.id,'plan');assert.equal((await f.get()).find(n=>n.id==='own').targetRecordId,'P-1');assert.equal(f.writes(),0)});
test('read-only recovery groups active unallocated program and dedupes durable notices',async()=>{const f=fixture();f.plan('P1');f.plan('P2');let rows=(await f.get()).filter(n=>n.targetView==='plan');assert.equal(rows.length,1);assert.equal(rows[0].targetRecordId,'P1');assert.match(rows[0].detail,/BOM/);f.notice('persisted','monthly-plan:P2:usr-abdoli',f.user.id,'plan');rows=(await f.get()).filter(n=>n.targetView==='plan');assert.equal(rows.length,1);assert.equal(rows[0].id,'persisted');assert.equal(f.writes(),0)});
test('recovery excludes any closed or allocated program and every other recipient',async()=>{const f=fixture();f.plan('P1');f.plan('P2','AP0508','closed');f.plan('P3','AP0509');f.sql.exec(`INSERT INTO production_orders(id,order_code,plan_id,plan_code,product_name,bom_revision_id,bom_revision_no,work_date,target_count,responsible_name,created_by_user_id,created_by_name) VALUES('O1','O1','P3','','محصول','',0,'2026-10-23',10,'عبدلی','manager','مدیر')`);assert.equal((await f.get()).filter(n=>n.targetView==='plan').length,0);f.plan('P4','AP0510');f.user.id='usr-milad-zamani';assert.equal((await f.get()).filter(n=>n.targetView==='plan').length,0);assert.equal(f.writes(),0)});
test('cleanroom pending actions belong only to exact active Vahedi custody; requester delivery history remains',async()=>{const f=fixture();f.notice('stale','cleanroom-request:req','usr-ghavamzadeh','cleanroom-requests');f.notice('delivered','cleanroom-delivery:history','usr-ghavamzadeh','cleanroom-requests');f.user.id='usr-ghavamzadeh';let rows=await f.get();assert.equal(rows.some(n=>n.id==='stale'||n.id.startsWith('CR-ACTION:')),false);assert.equal(rows.find(n=>n.id==='delivered').targetRecordId,'req');f.user.id='usr-vahedi';rows=await f.get();assert.equal(rows.filter(n=>n.id.startsWith('CR-ACTION:')).length,1);f.sql.exec("UPDATE warehouses SET is_active=0 WHERE code='WH-CLEAN'");assert.equal((await f.get()).filter(n=>n.id.startsWith('CR-ACTION:')).length,0);assert.equal(f.writes(),0)});

test('reading recovered program persists exactly one original-time notice and does not regenerate',async()=>{const f=fixture();f.plan('P1');f.plan('P2');const row=(await f.get()).find(n=>n.targetView==='plan');const response=await f.api.POST(new Request('http://test/api',{method:'POST',body:JSON.stringify({action:'read',id:row.id})}));assert.equal(response.status,200,await response.clone().text());const notices=(await response.json()).notifications.filter(n=>n.targetView==='plan');assert.equal(notices.length,1);assert.equal(notices[0].isRead,1);assert.equal(notices[0].targetRecordId,'P1');assert.equal(notices[0].createdAt,row.createdAt);const before=f.writes();assert.equal((await f.get()).filter(n=>n.targetView==='plan').length,1);assert.equal(f.writes(),before);assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM user_notifications WHERE target_view='plan'").get().n,1)});
test('exact cleanroom code with inactive keeper never falls back to broad supervisor access',async()=>{const f=fixture();f.user.id='usr-vahedi';f.sql.exec("UPDATE factory_users SET is_active=0 WHERE id='usr-vahedi'");assert.equal((await f.get()).filter(n=>n.id.startsWith('CR-ACTION:')).length,0);f.sql.exec("UPDATE factory_users SET is_active=1 WHERE id='usr-vahedi';UPDATE warehouses SET code='OTHER-CLEAN' WHERE id='clean'");assert.equal((await f.get()).filter(n=>n.id.startsWith('CR-ACTION:')).length,0);assert.equal(f.writes(),0)});

test('inbox pages every authorized durable notice beyond100, filters before cursor and retains exact target',async()=>{const f=fixture();for(let i=0;i<325;i++){f.notice('n'+String(i).padStart(3,'0'),'purchase-buy-P-'+i+'-'+f.user.id,f.user.id,'purchase');}f.notice('foreign-page','x','other','purchase');let cursor='',ids=[];do{const r=await f.api.GET(new Request('http://test/api?limit=30'+(cursor?'&cursor='+encodeURIComponent(cursor):'')));assert.equal(r.status,200);const body=await r.json();assert.ok(body.notifications.length<=30);ids.push(...body.notifications.map(n=>n.id));cursor=body.nextCursor;}while(cursor);assert.equal(ids.length,325);assert.equal(new Set(ids).size,325);assert.equal(ids.includes('foreign-page'),false);assert.equal(f.writes(),0);const all=await f.get();assert.equal(all.length,325);assert.equal(all[0].targetRecordId,'P-324');});
test('inbox unread/type/Tehran-day filters apply before pagination and reject malformed input',async()=>{const f=fixture();f.notice('a','a',f.user.id,'purchase');f.notice('b','b',f.user.id,'chat');f.notice('c','c',f.user.id,'purchase');f.sql.exec("UPDATE user_notifications SET created_at='2026-11-06 21:00:00';UPDATE user_notifications SET is_read=1 WHERE id='c'");let r=await f.api.GET(new Request('http://test/api?limit=30&unread=1&type=purchase&from=2026-11-07&to=2026-11-07'));assert.equal(r.status,200);assert.deepEqual((await r.json()).notifications.map(n=>n.id),['a']);for(const query of ['cursor=garbage','from=2026-02-30','from=2026-11-08&to=2026-11-07','limit=31']){r=await f.api.GET(new Request('http://test/api?limit=30&'+query));assert.equal(r.status,400,query);}assert.equal(f.writes(),0);});
test('read-all and single read are user-only and persist across reload; write failure never claims success',async()=>{const f=fixture();f.notice('own','own',f.user.id,'purchase');f.notice('foreign','foreign','other','purchase');let r=await f.api.POST(new Request('http://test/api',{method:'POST',body:JSON.stringify({action:'read',id:'foreign',userId:'other'})}));assert.equal(r.status,200);assert.equal(f.sql.prepare("SELECT is_read FROM user_notifications WHERE id='foreign'").get().is_read,0);r=await f.api.POST(new Request('http://test/api',{method:'POST',body:JSON.stringify({action:'read-all',userId:'other'})}));assert.equal(r.status,200);assert.equal((await f.get()).find(n=>n.id==='own').isRead,1);assert.equal(f.sql.prepare("SELECT is_read FROM user_notifications WHERE id='foreign'").get().is_read,0);f.sql.exec("CREATE TRIGGER fail_read BEFORE UPDATE ON user_notifications BEGIN SELECT RAISE(ABORT,'local-test-failure'); END;");r=await f.api.POST(new Request('http://test/api',{method:'POST',body:JSON.stringify({action:'read',id:'own'})}));assert.equal(r.status,500);assert.match((await r.json()).error,/ثبت وضعیت اعلان انجام نشد/ );});

test('read-all persists every recovered program beyond100 without regeneration or foreign recipients',async()=>{const f=fixture();for(let i=0;i<115;i++)f.plan('P'+i,'B'+i);const before=await f.get();assert.equal(before.length,115);assert.equal(f.writes(),0);const r=await f.api.POST(new Request('http://test/api',{method:'POST',body:JSON.stringify({action:'read-all'})}));assert.equal(r.status,200);const after=(await r.json()).notifications;assert.equal(after.length,115);assert.ok(after.every(row=>row.isRead===1));assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM user_notifications WHERE user_id=?').get(f.user.id).n,115);const writes=f.writes();assert.equal((await f.get()).filter(row=>!row.isRead).length,0);assert.equal(f.writes(),writes);});

test('goods inbox resolves only scoped manager queues and decisions for the requester',async()=>{
 const f=fixture(),id='GR-EXAMPLE',reviewer='usr-c25f4657-3';
 f.sql.prepare("INSERT INTO goods_requests(id,requester_id,requester_name,item_name,unit,quantity) VALUES(?,?,'کاربر','نمونه','عدد',1)").run(id,f.user.id);
 f.sql.prepare("INSERT INTO goods_request_approvals(goods_request_id,reviewer_id,status) VALUES(?,?,'pending')").run(id,reviewer);
 f.notice('review','goods-review-'+id,reviewer,'goods-requests');
 const original=f.user.id;Object.assign(f.user,{id:reviewer,roleTitle:'مدیر کارخانه'});
 assert.equal((await f.get()).find(n=>n.id==='review')?.targetRecordId,id);
 f.user.roleTitle='برنامه‌ریز';assert.ok(!(await f.get()).some(n=>n.id==='review'));
 f.sql.prepare("UPDATE goods_request_approvals SET status='rejected',decided_name='مدیر',decided_by=reviewer_id,decided_at=CURRENT_TIMESTAMP,reason='دلیل'").run();
 f.user.roleTitle='مدیر کارخانه';assert.ok(!(await f.get()).some(n=>n.id==='review'));
 f.notice('reject','goods-rejected-'+id,original,'goods-requests');f.user.id=original;
 assert.equal((await f.get()).find(n=>n.id==='reject')?.targetRecordId,id);
});

test('only the authorized raw-material keeper gets pending injection-return bells and stable read state',async t=>{
 const receiver='usr-ghavamzadeh',author='usr-arefnia';
 const auth={assignments:pendingAssignments,globalWarehouse:false,denied:''};
 const f=fixture(auth);t.after(()=>f.sql.close());
 Object.assign(f.user,{id:receiver,displayName:'قوام',roleTitle:'انبار'});
 f.sql.exec(`INSERT INTO warehouses(id,code,name,warehouse_type,keeper_user_id) VALUES('raw','WH-RAW','مواد اولیه','raw','usr-ghavamzadeh');
 INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES('TEST-RAW-CATALOG','TEST-RAW-CODE','ماده آزمون','کیلوگرم');
 INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,unit) VALUES('raw-item','raw','TEST-RAW-CATALOG','ماده آزمون','کیلوگرم');
 INSERT INTO injection_material_requests(id,request_no,request_date,machine_code,material_item_id,material_name,requested_kg,requested_by_user_id,requested_by_name)
 VALUES('WF-PENDING-1','MR-TEST','1405/09/07','آزمون','raw-item','ماده آزمون',3,'usr-arefnia','عارف‌نیا');`);
 const addReport=(id,reportedBy,stamp,result='',form='injection')=>{
  f.sql.prepare(`INSERT INTO workflow_records(id,form_type,plan_id,plan_code,work_order_code,product_name,work_date,material_name,result,created_by_user_id,created_by_name,created_at)
  VALUES(?,?,'','','','قطعه آزمون','1405/09/06','ماده آزمون',?,?,'عارف‌نیا',?)`).run(id,form,result,reportedBy,stamp);
  const details={injection:{returnedMaterialKg:2}};
  prepareInjectionReturnDeclaration(details,'TEST-RAW-CATALOG');
  f.sql.prepare("INSERT INTO record_operation_details VALUES(?,'production',?)").run(id,JSON.stringify(details));
 };
 addReport('WF-PENDING-1',author,'2026-11-27 08:15:00');
 addReport('WF-PENDING-2',author,'2026-11-28 09:30:00');
 addReport('WF-OTHER-AUTHOR','usr-vahedi','2026-11-28 10:30:00');
 addReport('WF-CANCELLED',author,'2026-11-28 10:30:00','cancelled');
 addReport('WF-OTHER-FORM',author,'2026-11-28 10:30:00','','production');
 const returns=async()=>(await f.get()).filter(n=>n.dedupeKey?.startsWith('injection-material:return:'));
 const pending=await returns();
 assert.deepEqual(pending.map(n=>n.targetRecordId),['WF-PENDING-2','WF-PENDING-1']);
 assert.ok(pending.every(n=>n.targetView==='injection-materials'&&n.isRead===0));
 assert.equal(pending[0].createdAt,'2026-11-28 09:30:00');
 assert.equal(f.writes(),0);
 const normal=(await f.get()).find(n=>n.dedupeKey?.startsWith('injection-material:requested:'));
 assert.equal(normal.targetRecordId,'WF-PENDING-1');
 const can=async()=>true;
 assert.ok(await routePushNotice(f.db,f.user,normal,can));
 assert.equal(await routePushNotice(f.db,f.user,pending[1],can),null);

 const read=async payload=>{
  const response=await f.api.POST(new Request('http://test/api/notifications',{method:'POST',body:JSON.stringify(payload)}));
  assert.equal(response.status,200,await response.clone().text());
  return (await response.json()).notifications;
 };
 for(let attempt=0;attempt<2;attempt++)await read({action:'read',id:pending[0].id});
 assert.deepEqual((await returns()).map(n=>[n.id,n.isRead]),[[pending[0].id,1],[pending[1].id,0]]);
 await read({action:'read-all'});
 assert.ok((await returns()).every(n=>n.isRead===1));
 assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM user_notifications WHERE dedupe_key LIKE 'injection-material:return:%'").get().n,2);

 for(const other of [author,'usr-vahedi','usr-milad-zamani']){
  f.user.id=other;
  auth.globalWarehouse=true;
  assert.deepEqual(await returns(),[]);
  await read({action:'read',id:pending[0].id});
 }
 assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM user_notifications WHERE dedupe_key LIKE 'injection-material:return:%'").get().n,2);
 f.user.id=receiver;
 auth.globalWarehouse=false;
 for(const grant of ['warehouse:approve','warehouse:injection:approve']){
  auth.denied=grant;
  assert.deepEqual(await returns(),[]);
 }
 auth.denied='';
 f.sql.exec("UPDATE warehouses SET is_active=0 WHERE id='raw'");
 assert.deepEqual(await returns(),[]);
 f.sql.exec("UPDATE warehouses SET is_active=1 WHERE id='raw'; UPDATE warehouses SET keeper_user_id='usr-vahedi' WHERE id='raw'");
 assert.deepEqual(await returns(),[]);
 f.sql.exec("UPDATE warehouses SET keeper_user_id='usr-ghavamzadeh' WHERE id='raw'");
 f.sql.exec("INSERT INTO audit_events(id,area,action,entity_type,entity_id,summary,created_by_user_id,created_by_name) VALUES('INJECTION-REPORT-RETURN-WF-PENDING-2','injection','confirm_report_return','workflow','WF-PENDING-2','آزمون','usr-ghavamzadeh','انبار')");
 assert.deepEqual((await returns()).map(n=>n.targetRecordId),['WF-PENDING-1']);
 assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM user_notifications WHERE dedupe_key LIKE 'injection-material:return:%'").get().n,2);
});
