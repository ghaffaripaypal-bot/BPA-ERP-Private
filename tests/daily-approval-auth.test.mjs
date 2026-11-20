import test from 'node:test';
import assert from 'node:assert/strict';
import {dailyApprovalFixture} from './fixtures/daily-approval-auth-api.mjs';

const approval={action:'approve',id:'DAILY-REPORT',requestId:'daily-real-auth-approval-0001'};

test('two factory report recipients read submitted reports without taking over the owner workflow',async t=>{
 const f=await dailyApprovalFixture({approval:1});t.after(()=>f.close());
 const sql=f.db.database;
 sql.exec("UPDATE factory_users SET role_title='مدیر کارخانه' WHERE id='DAILY-FOREIGN'; INSERT OR IGNORE INTO role_permissions(id,role_title,view_id,can_view,can_record,can_edit,can_approve) VALUES('ROLE-FACTORY-REPORT','مدیر کارخانه','daily-reports',1,1,0,0),('ROLE-FACTORY-COPY','مدیر کارخانه','daily-reports:receive-all',1,0,0,0); INSERT INTO factory_users(id,username,display_name,role_title,is_active) VALUES('DAILY-OTHER-MANAGER','daily-other-manager','Another manager','مدیر کارخانه',1); INSERT INTO app_sessions(id,user_id,expires_at) VALUES('DAILY-SESSION-manager2','DAILY-OTHER-MANAGER','2999-01-01 00:00:00')");
 for(const actor of ['foreign','manager2']){
  const response=await f.get(actor,'?mode=inbox&authorId=DAILY-STAFF');
  assert.equal(response.status,200,await response.clone().text());
  const data=await response.json();
  assert.equal(data.canApprove,false);assert.equal(data.isManager,false);assert.deepEqual(data.roster,[]);
  assert.equal(data.reports[0].id,'DAILY-REPORT');
  assert.equal((await f.post(actor,approval)).status,403);
  assert.equal((await f.post(actor,{action:'mark-seen',id:'DAILY-REPORT'})).status,403);
 }
 assert.equal((await f.get('staff','?mode=inbox')).status,403);
});

test('legacy recipient still reads the inbox but needs stored approval authority to review',async t=>{
 const f=await dailyApprovalFixture({approval:null});t.after(()=>f.close());
 const grantRows=()=>JSON.stringify(['role_permissions','user_permission_overrides','access_operation_grants'].map(table=>[table,f.db.database.prepare('SELECT * FROM '+table+' ORDER BY rowid').all()]));
 const beforeGrants=grantRows(),before=f.snapshot();
 const response=await f.get();assert.equal(response.status,200);const inbox=await response.json();
 assert.equal(inbox.canApprove,false);assert.equal(inbox.reports[0].id,'DAILY-REPORT');
 assert.equal(f.snapshot(),before,'capability GET must not write business data');
 assert.equal((await f.post('owner',approval)).status,403);
 assert.equal(f.snapshot(),before,'denied approval must not write business data');
 assert.equal(grantRows(),beforeGrants,'reading and denied approval do not create grants');
});

test('migrated auditor retains approval of reports addressed to the existing recipient',async t=>{
 const f=await dailyApprovalFixture({approval:null});t.after(()=>f.close());
 // Reproduce the existing production auditor parent grant (0138 also seeds it on fresh databases). Migration 0129
 // supplies the system-owner and daily-report grants under this role.
 f.db.database.exec(`UPDATE factory_users SET role_title='ممیز جامع سامانه' WHERE id='usr-milad-zamani';
  INSERT OR REPLACE INTO role_permissions(id,role_title,view_id,can_view,can_record,can_edit,can_approve)
  VALUES('ROLE-AUDITOR-ADMIN','ممیز جامع سامانه','admin',1,1,1,1);`);
 const response=await f.get();assert.equal(response.status,200);assert.equal((await response.json()).canApprove,true);
 assert.equal((await f.post('owner',approval)).status,200);
 for(const actor of ['owner','staff'])assert.equal((await(await f.get(actor,'?discussion=DAILY-REPORT')).json()).approved,true);
});

test('actual auth preserves the recipient role approval grant in GET and session permissions',async t=>{
 const f=await dailyApprovalFixture();t.after(()=>f.close());
 const user=await f.auth.getSessionUser(f.request());
 assert.equal(await f.auth.hasRolePermission(user,'daily-reports','approve'),true);
 const response=await f.get();assert.equal(response.status,200);
 assert.equal((await response.json()).canApprove,true);
});

test('one recipient approval with real cookie auth opens both sides without scores or operation grants',async t=>{
 const f=await dailyApprovalFixture();t.after(()=>f.close());
 const response=await f.post('owner',approval);assert.equal(response.status,200,await response.clone().text());
 assert.equal((await response.json()).report.reviewApproved,1);
 assert.equal((await f.post('owner',approval)).status,200,'same request is idempotent');
 for(const table of ['daily_report_reviews','daily_report_review_bands','access_operation_grants'])assert.equal(f.db.database.prepare('SELECT count(*) n FROM '+table).get().n,0,table);
 assert.equal(f.db.database.prepare('SELECT count(*) n FROM daily_report_approvals').get().n,1);
 for(const actor of ['owner','staff']){
  const discussion=await f.get(actor,'?discussion=DAILY-REPORT');assert.equal(discussion.status,200);
  assert.equal((await discussion.json()).approved,true);
  assert.equal((await f.post(actor,{action:'reply',id:'DAILY-REPORT',body:'پاسخ ساختگی '+actor,requestId:'daily-real-reply-'+actor+'-0001'})).status,200);
 }
 const thread=await(await f.get('staff','?discussion=DAILY-REPORT')).json();assert.equal(thread.messages.length,2);
 const before=f.snapshot();assert.equal((await f.get('foreign','?discussion=DAILY-REPORT')).status,404);assert.equal(f.snapshot(),before);
});

for(const denial of ['role','personal-approve','personal-record'])test('explicit '+denial+' denial keeps capability false and direct approval read-only',async t=>{
 const f=await dailyApprovalFixture({approval:denial==='role'?0:1});t.after(()=>f.close());
 if(denial!=='role')f.override('owner',denial==='personal-record'?{record:0,approve:1}:{approve:0});
 const response=await f.get();assert.equal(response.status,200);assert.equal((await response.json()).canApprove,false);
 const before=f.snapshot();assert.equal((await f.post('owner',approval)).status,403);assert.equal(f.snapshot(),before);
});

test('a foreign manager with an explicit approval grant cannot review the recipient inbox',async t=>{
 const f=await dailyApprovalFixture();t.after(()=>f.close());f.override('foreign',{approve:1});
 const user=await f.auth.getSessionUser(f.request('foreign'));
 assert.equal(await f.auth.hasRolePermission(user,'daily-reports','approve'),true);
 const response=await f.get('foreign','?mode=mine');assert.equal(response.status,200);assert.equal((await response.json()).canApprove,false);
 const before=f.snapshot();assert.equal((await f.post('foreign',approval)).status,403);assert.equal(f.snapshot(),before);
});

for(const denial of ['approve','record'])test('personal '+denial+' denial overrides the legacy recipient fallback',async t=>{
 const f=await dailyApprovalFixture({approval:null});t.after(()=>f.close());
 f.override('owner',denial==='record'?{record:0,approve:1}:{approve:0});
 const response=await f.get();assert.equal(response.status,200);assert.equal((await response.json()).canApprove,false);
 const before=f.snapshot();assert.equal((await f.post('owner',approval)).status,403);assert.equal(f.snapshot(),before);
});

test('personal view denial prevents both inbox reads and legacy fallback review',async t=>{
 const f=await dailyApprovalFixture({approval:null});t.after(()=>f.close());f.override('owner',{approve:1});
 f.db.database.prepare("UPDATE user_permission_overrides SET can_view=0 WHERE user_id=? AND view_id='daily-reports'").run(f.actors.owner);
 const before=f.snapshot();assert.equal((await f.get()).status,403);assert.equal((await f.post('owner',approval)).status,403);assert.equal(f.snapshot(),before);
});

test('a missing grant never gives other accounts the recipient fallback',async t=>{
 const f=await dailyApprovalFixture({approval:null});t.after(()=>f.close());
 const user=await f.auth.getSessionUser(f.request('foreign'));assert.equal(await f.auth.hasRolePermission(user,'daily-reports','approve'),false);
 assert.equal((await(await f.get('foreign','?mode=mine')).json()).canApprove,false);
 const before=f.snapshot();assert.equal((await f.post('foreign',approval)).status,403);assert.equal(f.snapshot(),before);
});
