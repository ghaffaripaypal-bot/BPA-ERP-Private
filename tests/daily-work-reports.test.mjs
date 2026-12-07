import {seedVerifiedHostSchema} from './helpers/host-migration-fixture.mjs';
import * as localeFormat from '../app/lib/locale-format.mjs';
import * as reportTime from '../app/lib/report-time.mjs';
import * as performance from '../app/lib/report-performance.mjs';
import * as penalties from '../app/lib/daily-report-penalties.mjs';
import * as smsOutcomes from '../app/lib/purchase-sms-result.mjs';
import * as purchaseStageAccess from '../app/lib/purchase-stage-access.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {applyAdditiveReleaseMigrations,applyPublisherReleaseMigrations,releaseMigrations} from '../deployment/node-host/release-migrations.mjs';
import {DatabaseSync} from 'node:sqlite';
import vm from 'node:vm';
import ts from 'typescript';
import * as helpers from '../app/lib/daily-work-report.mjs';
import * as recipients from '../app/lib/daily-report-recipient.mjs';
import * as hashes from '../app/lib/operation-payload.mjs';
import {assignmentRecordIdFromNotificationKey} from '../app/lib/notification-target.mjs';
import * as sterileCase from '../app/lib/sterile-case.mjs';
// Keep API submission tests independent of the real clock passing 20:00 Tehran.
const FixtureDate=class extends Date {constructor(...args){super(...(args.length?args:[new Date().toISOString().slice(0,10)+'T09:00:00.000Z']));}static now(){return new FixtureDate().getTime();}};
const fixtureHelpers={...helpers,tehranDay:(now=new FixtureDate())=>helpers.tehranDay(now)};
const root=new URL('../',import.meta.url);
function module(path,mocks){const source=ts.transpileModule(readFileSync(new URL(path,root),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;const m={exports:{}};vm.runInNewContext(source,{module:m,exports:m.exports,require:id=>{if(!(id in mocks))throw Error('Unexpected import '+id);return mocks[id];},crypto,Request,Response,Headers,Date:FixtureDate,URL,Error,console,TextEncoder,Uint8Array});return m.exports;}
function fixture(){
 const db=new DatabaseSync(':memory:');db.exec(`CREATE TABLE factory_users(id TEXT PRIMARY KEY,display_name TEXT,role_title TEXT,is_active INTEGER,mobile TEXT);INSERT INTO factory_users VALUES('usr-a','کاربر الف','QC',1,'09120000001'),('usr-b','کاربر ب','انبار',1,'09120000002'),('usr-milad-zamani','زمانی','مدیر',1,'09120000003'),('inactive','غیرفعال','',0,'09120000004')`);
 db.exec('CREATE TABLE role_permissions(role_title TEXT,view_id TEXT,can_view INTEGER); CREATE TABLE user_permission_overrides(user_id TEXT,view_id TEXT,can_view INTEGER)');
 let hook=null,deny=false,approveDenied=false,user={id:'usr-a',displayName:'کاربر الف',roleTitle:'QC'};
 for(const migration of ['0142_daily_report_backup_structure.sql','0145_daily_report_reminder_structure.sql'])db.exec(readFileSync(new URL('drizzle/'+migration,root),'utf8'));
 const prepared=[];const adapter={prepare(sql){prepared.push(sql);let args=[];return {sql,bind(...v){args=v;return this;},async first(){return db.prepare(sql).get(...args)||null;},async all(){return {results:db.prepare(sql).all(...args)};},async run(){return {meta:{changes:db.prepare(sql).run(...args).changes}};},execute(){return {meta:{changes:db.prepare(sql).run(...args).changes}};}};},async batch(stmts){if(hook&&stmts.some(s=>/^INSERT(?: OR IGNORE)? INTO (daily_work_reports|daily_report_reviews|daily_report_review_receipts)/.test(s.sql))){const run=hook;hook=null;run();}db.exec('BEGIN');try{const out=stmts.map(s=>s.execute());db.exec('COMMIT');return out;}catch(e){db.exec('ROLLBACK');throw e;}}};
 const files=new Map();const bucket={async head(key){return files.get(key)||null;},async get(key){const f=files.get(key);return f?{...f,body:'FILE',writeHttpMetadata(h){h.set('Content-Type','application/pdf');}}:null;},async put(key,_body,options){files.set(key,{size:100,...options});}};
 const auth={requireSessionUser:async()=>{if(!user)throw Error('AUTH_REQUIRED');return user;},requireRolePermission:async()=>{if(deny)throw Error('ROLE_PERMISSION_DENIED');},hasRolePermission:async(_u,_v,action)=>!deny&&!(action==='approve'&&approveDenied),canCreatePurchaseRequest:()=>true};
 const daily=module('db/daily-work-reports.ts',{'../app/lib/daily-work-report.mjs':fixtureHelpers,'../app/lib/daily-report-penalties.mjs':penalties});
 const mocks={'../../lib/locale-format.mjs':localeFormat,'../../lib/report-time.mjs':reportTime,'../../lib/sterile-case.mjs':sterileCase,'../../lib/report-performance.mjs':performance,'cloudflare:workers':{env:{BPA_FILES:bucket}},'../../../db':{getD1:()=>adapter},'../../../db/auth':auth,'../../../db/daily-work-reports':daily,'../../lib/daily-work-report.mjs':fixtureHelpers,'../../lib/daily-report-recipient.mjs':recipients,'../../lib/operation-payload.mjs':hashes,'../../lib/daily-report-penalties.mjs':penalties};
 let smsCalls=[],smsResult={sent:true,provider:'test'},smsError=null;const reminders=module('db/daily-report-reminders.ts',{'../app/lib/purchase-sms-result.mjs':smsOutcomes,'./sms':{sendWorkflowSms:async(...args)=>{smsCalls.push(args);if(smsError)throw smsError;return smsResult;}},'./daily-work-reports':daily,'../app/lib/daily-work-report.mjs':fixtureHelpers,'../app/lib/daily-report-penalties.mjs':penalties});
 const api=module('app/api/daily-reports/route.ts',mocks);
 const fileApi=module('app/api/files/route.ts',{...mocks,'../../lib/purchase-stage-access.mjs':purchaseStageAccess,'../../../db/purchase-access':{purchaseReadScope:async()=>({sql:'1',args:[]})},'../../lib/appearance.mjs':{ownsBackground:()=>false}});
 const today=helpers.tehranDay(new FixtureDate()),base={reportDate:today,title:'عنوان',body:'شرح واقعی آزمایشی محلی',attachments:[],revision:0,requestId:'request-000001',action:'submit'};
 const request=(body)=>new Request('http://test/api/daily-reports',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
 return {db,adapter,prepared,daily,reminders,smsCalls,setSmsResult:r=>{smsError=null;smsResult=r;},setSmsError:e=>{smsError=e;},api,fileApi,files,today,base,post:body=>api.POST(request({...base,...body})),get:query=>api.GET(new Request('http://test/api/daily-reports'+(query||''))),setUser:value=>{user=value;},deny:()=>{deny=true;},denyApproval:()=>{approveDenied=true;},race:run=>{hook=run;}};
}
test('submitted daily reports go once to both currently granted factory recipients and retain primary ownership',async()=>{
 const f=fixture();
 try{
  f.db.exec(`INSERT INTO factory_users VALUES('manager-a','مدیر الف','مدیر کارخانه',1,''),('manager-b','مدیر ب','مدیر کارخانه',1,''),('manager-denied','مدیر بدون دسترسی','مدیر کارخانه',1,''),('manager-inactive','مدیر غیرفعال','مدیر کارخانه',0,'');
    INSERT INTO role_permissions VALUES('مدیر کارخانه','daily-reports:receive-all',1);
    INSERT INTO user_permission_overrides VALUES('manager-denied','daily-reports',0)`);
  const key='attachments/daily-report/factory-scope-test.pdf';
  f.files.set(key,{size:100,customMetadata:{kind:'daily-report',ownerUserId:'usr-a'}});
  const attachments=[{name:'scope.pdf',type:'application/pdf',size:100,data:'r2:'+key}];
  const response=await f.post({attachments});assert.equal(response.status,200,await response.clone().text());
  const report=(await response.json()).report;
  assert.equal(report.recipientUserId,helpers.DAILY_REPORT_RECIPIENT);
  assert.equal((await(await f.post({attachments})).json()).replayed,true);
  assert.deepEqual(f.db.prepare("SELECT user_id FROM user_notifications WHERE dedupe_key LIKE 'daily-report:%' ORDER BY user_id").all().map(row=>row.user_id),['manager-a','manager-b',helpers.DAILY_REPORT_RECIPIENT]);
  f.setUser({id:'manager-a',roleTitle:'مدیر کارخانه',permissions:[{viewId:'daily-reports',canView:1},{viewId:'daily-reports:receive-all',canView:1}]});
  const request=new Request('http://test/api/files?key='+encodeURIComponent(key));
  assert.equal((await f.fileApi.GET(request)).status,200);
  f.setUser({id:'usr-b',roleTitle:'انبار'});
  assert.equal((await f.fileApi.GET(request)).status,403);
 }finally{f.db.close();}
});
test('manager approves a report and replies without creating any score, replay is safe and discussion is private',async()=>{
 const f=fixture();try{const report=(await(await f.post({})).json()).report;
 assert.equal((await f.post({action:'approve',id:report.id,requestId:'approval-no-score-0001'})).status,403);
 f.setUser({id:helpers.DAILY_REPORT_RECIPIENT,displayName:'مدیر',roleTitle:'مدیر'});
 const payload={action:'approve',id:report.id,reply:'پاسخ مدیر',requestId:'approval-no-score-0001'};
 assert.equal((await f.post(payload)).status,200);assert.equal((await f.post(payload)).status,200);
 assert.equal(f.db.prepare('SELECT count(*) n FROM daily_report_reviews').get().n,0);assert.equal(f.db.prepare('SELECT count(*) n FROM daily_report_review_bands').get().n,0);
 assert.equal(f.db.prepare('SELECT count(*) n FROM daily_report_messages').get().n,1);
 const blocked=await f.post({action:'review',id:report.id,score:80,expectedReviewRevision:0,requestId:'new-score-disabled'});assert.equal(blocked.status,409);
 f.setUser({id:'usr-a',displayName:'الف'});const discussion=await(await f.get('?discussion='+report.id)).json();assert.equal(discussion.approved,true);assert.equal(discussion.messages.length,1);
 assert.equal((await f.post({action:'reply',id:report.id,body:'پاسخ همکار',requestId:'employee-reply-0001'})).status,200);
 f.setUser({id:'usr-b',displayName:'دیگری'});assert.equal((await f.get('?discussion='+report.id)).status,404);
 }finally{f.db.close();}
});

test('Tehran deadline and Jalali dates stay correct around midnight and 20:00',()=>{
 assert.equal(helpers.tehranDay(new Date('2026-10-05T21:00:00Z')),'2026-10-06');
 assert.equal(helpers.reportDeadline('2026-10-06'),'2026-10-06T16:30:00.000Z');
 assert.equal(helpers.parseReportDate('۱۴۰۵/۰۷/۱۴'),'2026-10-06');assert.equal(helpers.parseReportDate('1405/07/32'),'');assert.equal(helpers.validReportDate('2026-02-30'),false);
 const duty={isRequired:1,deadlineAt:helpers.reportDeadline('2026-10-06')};
 assert.equal(helpers.reportDutyStatus(duty,{status:'draft',submittedAt:''},new Date('2026-10-06T16:30:00Z')),'due');
 assert.equal(helpers.reportDutyStatus(duty,{status:'draft',submittedAt:''},new Date('2026-10-06T16:30:00.001Z')),'missing');
 assert.equal(helpers.reportDutyStatus(duty,{status:'submitted',submittedAt:duty.deadlineAt}),'on-time');
 assert.equal(helpers.reportDutyStatus(null,null),'not-required');
});
test('report, notification and audit commit together; retries do not duplicate',async()=>{
 const f=fixture();let response=await f.post({});assert.equal(response.status,200);let out=await response.json();assert.equal(out.report.status,'submitted');
 assert.equal(f.db.prepare('SELECT count(*) n FROM daily_work_reports').get().n,1);assert.equal(f.db.prepare('SELECT count(*) n FROM user_notifications').get().n,1);
 assert.equal(f.db.prepare('SELECT user_id,target_view FROM user_notifications').get().user_id,helpers.DAILY_REPORT_RECIPIENT);
 response=await f.post({});assert.equal(response.status,200);assert.equal((await response.json()).replayed,true);
 assert.equal(f.db.prepare('SELECT count(*) n FROM audit_events').get().n,1);
 assert.equal((await f.post({body:'محتوای متفاوت'})).status,409);assert.equal((await f.post({requestId:'different-000002'})).status,409);
});
test('drafts are private and do not notify or satisfy a daily requirement',async()=>{
 const f=fixture();assert.equal((await f.post({action:'draft',body:''})).status,200);assert.equal(f.db.prepare('SELECT count(*) n FROM user_notifications').get().n,0);
 f.setUser({id:helpers.DAILY_REPORT_RECIPIENT,displayName:'زمانی',roleTitle:'مدیر'});const inbox=await(await f.get('?mode=inbox')).json();assert.equal(inbox.reports.length,0);
 f.setUser({id:'usr-b',displayName:'ب',roleTitle:'انبار'});assert.equal((await f.get('?mode=inbox')).status,403);assert.equal((await(await f.get()).json()).reports.length,0);
 f.setUser({id:'usr-a',displayName:'الف',roleTitle:'QC'});assert.equal((await f.post({requestId:'new-submit-0002',revision:1})).status,200);
});
test('Abdoli receives only copied submissions with read-only report and attachment access',async()=>{
 const f=fixture();try{
  f.db.prepare('INSERT INTO factory_users VALUES(?,?,?,?,?)').run('usr-karimi','کریمی','QC',1,'');
  f.setUser({id:'usr-karimi',displayName:'کریمی',roleTitle:'QC'});
  const abdoli={id:'usr-abdoli',displayName:'عبدلی',roleTitle:'برنامه‌ریزی'};
  const file={name:'نمونه.pdf',type:'application/pdf',size:100,data:'r2:attachments/daily-report/test/copy.pdf'};
  const key=file.data.slice(3);
  f.files.set(key,{size:100,customMetadata:{kind:'daily-report',ownerUserId:'usr-karimi',originalName:file.name}});
  const historicalDate=new Date(Date.parse(f.today)-86400000).toISOString().slice(0,10);
  const historical=(await (await f.post({reportDate:historicalDate,requestId:'historical-00001'})).json()).report;
  f.db.prepare('INSERT INTO factory_users VALUES(?,?,?,?,?)').run(abdoli.id,abdoli.displayName,abdoli.roleTitle,1,'');
  await f.post({action:'draft',attachments:[file]});
  f.setUser(abdoli);
  assert.equal((await f.fileApi.GET(new Request('http://test/api/files?key='+encodeURIComponent(key)))).status,403);
  f.setUser({id:'usr-karimi',displayName:'کریمی',roleTitle:'QC'});
  const payload={requestId:'copied-report-00001',revision:1,attachments:[file]};
  const submitted=await f.post(payload);assert.equal(submitted.status,200,await submitted.clone().text());
  const report=(await submitted.json()).report;
  assert.equal((await f.post(payload)).status,200);
  assert.equal((await f.post({reportDate:historicalDate,requestId:'historical-00001'})).status,200);
  const copies=f.db.prepare("SELECT user_id,dedupe_key FROM user_notifications WHERE dedupe_key LIKE ? ORDER BY user_id").all('daily-report:'+report.id+':%');
  assert.deepEqual(copies.map(row=>row.user_id),['usr-abdoli','usr-milad-zamani']);
  assert.equal(assignmentRecordIdFromNotificationKey(copies[0].dedupe_key,abdoli.id),report.id);
  assert.equal(assignmentRecordIdFromNotificationKey(copies[0].dedupe_key,'usr-b'),'');
  f.db.prepare('UPDATE user_notifications SET is_read=1 WHERE dedupe_key=?').run(copies[0].dedupe_key);
  f.setUser({id:helpers.DAILY_REPORT_RECIPIENT,displayName:'زمانی',roleTitle:'مدیر'});
  assert.equal((await f.post({action:'approve',id:report.id,reply:'گفتگوی خصوصی',requestId:'manager-copy-approval'})).status,200);
  f.setUser(abdoli);
  const response=await f.get('?mode=inbox&reportId='+report.id);assert.equal(response.status,200);
  const inbox=await response.json();
  assert.equal(inbox.focused.id,report.id);assert.deepEqual(inbox.reports.map(row=>row.id),[report.id]);
  assert.equal(inbox.focused.reviewApproved,false);assert.equal(inbox.focused.discussionUnreadCount,0);
  assert.equal(inbox.isManager,false);assert.equal(inbox.canApprove,false);
  assert.deepEqual(inbox.roster,[]);assert.deepEqual(inbox.authors,[]);
  assert.equal((await (await f.get('?reportId='+historical.id)).json()).focused,null);
  assert.equal((await f.get('?mode=inbox&performance=1')).status,403);
  assert.equal((await f.get('?discussion='+report.id)).status,404);
  for(const action of ['approve','mark-seen','set-workday'])assert.equal((await f.post({action,id:report.id,requestId:'copy-denied-00001'})).status,403);
  assert.equal((await f.fileApi.GET(new Request('http://test/api/files?key='+encodeURIComponent(key)))).status,200);
  assert.equal((await f.post({requestId:'abdoli-personal-0001'})).status,200);
  assert.equal(f.db.prepare("SELECT COUNT(*) AS n FROM user_notifications WHERE user_id='usr-abdoli' AND dedupe_key LIKE 'daily-report:%'").get().n,1);
  f.setUser({id:'usr-b',displayName:'دیگری',roleTitle:'برنامه‌ریزی'});
  assert.equal((await f.get('?mode=inbox')).status,403);
  assert.equal((await (await f.get('?reportId='+report.id)).json()).focused,null);
 }finally{f.db.close();}
});
test('both verified author identities can be copied while a matching display name cannot grant access',async()=>{
 const f=fixture();try{
  f.db.prepare('INSERT INTO factory_users VALUES(?,?,?,?,?)').run('usr-abdoli','عبدلی','برنامه‌ریزی',1,'');
  for(const [id,name] of [['usr-karimi','نام تغییرکرده کریمی'],['usr-efa5be24-6','نام تغییرکرده منصوری'],['spoof-third','خانم منصوری']]){
   f.db.prepare('INSERT INTO factory_users VALUES(?,?,?,?,?)').run(id,name,'QC',1,'');
   f.setUser({id,displayName:name,roleTitle:'QC'});
   const response=await f.post({requestId:'identity-copy-'+id});assert.equal(response.status,200);
  }
  f.setUser({id:'usr-abdoli',displayName:'عبدلی',roleTitle:'برنامه‌ریزی'});
  const dto=await(await f.get('?mode=inbox')).json();
  assert.deepEqual(dto.reports.map(row=>row.userId).sort(),['usr-efa5be24-6','usr-karimi']);
  assert.equal(f.db.prepare("SELECT COUNT(*) n FROM user_notifications WHERE user_id='usr-abdoli'").get().n,2);
  f.deny();assert.equal((await f.get('?mode=inbox')).status,403);
 }finally{f.db.close();}
});
test('revision conflicts cannot overwrite a concurrent draft or append a false audit',async()=>{
 const f=fixture();await f.post({action:'draft'});f.race(()=>f.db.exec("UPDATE daily_work_reports SET revision=2,title='دستگاه دوم',last_request_id='concurrent'"));
 assert.equal((await f.post({action:'draft',requestId:'changed-000002',revision:1,title:'دستگاه اول'})).status,409);
 assert.equal(f.db.prepare('SELECT title FROM daily_work_reports').get().title,'دستگاه دوم');assert.equal(f.db.prepare('SELECT count(*) n FROM audit_events').get().n,1);
});
test('Abdoli cannot read a third author through stale copy receipts, search, direct IDs or attachments',async()=>{
 const f=fixture();try{
  f.db.prepare('INSERT INTO factory_users VALUES(?,?,?,?,?)').run('usr-abdoli','عبدلی','برنامه‌ریزی',1,'');
  const file={name:'private-third.pdf',type:'application/pdf',size:100,data:'r2:attachments/daily-report/third/private.pdf'};
  f.files.set(file.data.slice(3),{size:100,customMetadata:{kind:'daily-report',ownerUserId:'usr-a',originalName:file.name}});
  const report=(await(await f.post({attachments:[file],body:'private-third-body'})).json()).report;
  assert.equal(f.db.prepare("SELECT COUNT(*) n FROM user_notifications WHERE user_id='usr-abdoli'").get().n,0,'new third-author submissions must not create a copy');
  f.db.prepare(`INSERT INTO user_notifications(id,dedupe_key,user_id,title,detail,target_view,created_at) VALUES(?,?,'usr-abdoli','legacy-copy','private-third-body','daily-reports',?)`).run('legacy-third','daily-report:'+report.id+':usr-abdoli',new Date().toISOString());
  f.setUser({id:'usr-abdoli',displayName:'عبدلی',roleTitle:'برنامه‌ریزی'});
  for(const query of ['?mode=inbox','?mode=inbox&search=private-third','?reportId='+report.id,'?mode=inbox&reportId='+report.id+'&period=all']){
   const response=await f.get(query);assert.equal(response.status,200);
   const dto=await response.json();assert.deepEqual(dto.reports,[]);assert.equal(dto.focused,null);assert.equal(dto.nextOffset,null);
   assert.equal(JSON.stringify(dto).includes('private-third'),false);
  }
  assert.equal((await f.fileApi.GET(new Request('http://test/api/files?key='+encodeURIComponent(file.data.slice(3))))).status,403);
  assert.equal(f.db.prepare('SELECT COUNT(*) n FROM daily_work_reports').get().n,1);
  assert.equal(f.db.prepare("SELECT COUNT(*) n FROM user_notifications WHERE id='legacy-third'").get().n,1);
 }finally{f.db.close();}
});
test('notification failure rolls back report and audit rather than falsely succeeding',async()=>{
 const f=fixture();await f.daily.ensureDailyReportSchema(f.adapter);f.db.exec("CREATE TRIGGER fail_notification BEFORE INSERT ON user_notifications BEGIN SELECT RAISE(ABORT,'test failure'); END");
 assert.equal((await f.post({})).status,500);assert.equal(f.db.prepare('SELECT count(*) n FROM daily_work_reports').get().n,0);assert.equal(f.db.prepare('SELECT count(*) n FROM audit_events').get().n,0);
});
test('attachment ownership, missing files and private manager download are enforced',async()=>{
 const f=fixture(),key='attachments/daily-report/test/file.pdf',file={name:'نمونه.pdf',type:'application/pdf',size:100,data:'r2:'+key};
 f.files.set(key,{size:100,customMetadata:{kind:'daily-report',ownerUserId:'usr-b',originalName:file.name}});
 assert.equal((await f.post({attachments:[file]})).status,403);
 f.files.set(key,{size:100,customMetadata:{kind:'daily-report',ownerUserId:'usr-a',originalName:file.name}});
 f.setUser({id:helpers.DAILY_REPORT_RECIPIENT,displayName:'زمانی',roleTitle:'مدیر'});
 const getFile=()=>f.fileApi.GET(new Request('http://test/api/files?key='+encodeURIComponent(key)));
 assert.equal((await getFile()).status,403);
 f.setUser({id:'usr-a',displayName:'الف',roleTitle:'QC'});assert.equal((await f.post({attachments:[file]})).status,200);
 f.setUser({id:helpers.DAILY_REPORT_RECIPIENT,displayName:'زمانی',roleTitle:'مدیر'});const response=await getFile();assert.equal(response.status,200);assert.match(response.headers.get('Content-Disposition'),/filename\*=UTF-8/);
 f.setUser({id:'usr-b',displayName:'ب',roleTitle:'انبار'});assert.equal((await getFile()).status,403);
});
test('manager alone configures explicit future workdays; retroactive penalties are blocked',async()=>{
 const f=fixture();const future='2099-01-05';assert.equal((await f.post({action:'set-workday',reportDate:future,userIds:['usr-a']})).status,403);
 f.setUser({id:helpers.DAILY_REPORT_RECIPIENT,displayName:'زمانی',roleTitle:'مدیر'});
 assert.equal((await f.post({action:'set-workday',reportDate:future,userIds:['inactive']})).status,400);
 assert.equal((await f.post({action:'set-workday',reportDate:'2000-01-01',userIds:['usr-a']})).status,409);
 assert.equal((await f.post({action:'set-workday',reportDate:future,userIds:['usr-a']})).status,200);
 const due=f.db.prepare('SELECT * FROM daily_report_workdays WHERE user_id=?').get('usr-a');assert.equal(due.is_required,1);assert.equal(due.deadline_at,'2099-01-05T16:30:00.000Z');
 assert.equal(f.db.prepare('SELECT is_required FROM daily_report_workdays WHERE user_id=?').get('usr-b').is_required,0);
});
test('deadline job records missing and late only for workdays, once, with no finance changes',async()=>{
 const f=fixture();await f.daily.ensureDailyReportSchema(f.adapter);f.db.exec(`INSERT INTO daily_report_workdays VALUES('usr-a','2026-10-05',1,'2026-10-05T16:30:00.000Z','manager','now'),('usr-b','2026-10-05',0,'2026-10-05T16:30:00.000Z','manager','now')`);
 await f.daily.runDailyReportDeadlines(f.adapter,new Date('2026-10-05T16:30:00.001Z'));await f.daily.runDailyReportDeadlines(f.adapter,new Date('2026-10-05T18:00:00Z'));
 assert.equal(f.db.prepare('SELECT count(*) n FROM daily_report_breaches').get().n,1);assert.equal(f.db.prepare('SELECT count(*) n FROM user_notifications').get().n,2);
 assert.equal(f.db.prepare('SELECT status FROM daily_report_breaches').get().status,'pending_rule');
 assert.deepEqual(f.db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND (name LIKE 'payroll%' OR name LIKE 'finance%')").all(),[]);
});
test('20:01 manager notice lists currently missing active staff without duplicating or naming submitted staff',async()=>{
 const f=fixture();await f.daily.ensureDailyReportSchema(f.adapter);
 f.db.exec("INSERT INTO daily_report_workdays VALUES('usr-a','2026-10-05',1,'2026-10-05T16:30:00.000Z','manager','now'),('usr-b','2026-10-05',1,'2026-10-05T16:30:00.000Z','manager','now')");
 f.setUser({id:'usr-b',displayName:'کاربر ب',roleTitle:'انبار'});await f.post({reportDate:'2026-10-05'});f.db.exec("UPDATE daily_work_reports SET submitted_at='2026-10-05T16:30:30.000Z',status='submitted' WHERE user_id='usr-b'");
 await f.daily.runDailyReportDeadlines(f.adapter,new Date('2026-10-05T16:30:59.000Z'));
 assert.equal(f.db.prepare("SELECT COUNT(*) n FROM user_notifications WHERE dedupe_key='daily-report-breaches:2026-10-05'").get().n,0);
 await f.daily.runDailyReportDeadlines(f.adapter,new Date('2026-10-05T16:31:00.000Z'));await f.daily.runDailyReportDeadlines(f.adapter,new Date('2026-10-05T16:31:30.000Z'));
 const rows=f.db.prepare("SELECT title,detail FROM user_notifications WHERE user_id='usr-milad-zamani' AND dedupe_key='daily-report-breaches:2026-10-05'").all();assert.equal(rows.length,1);assert.match(rows[0].detail,/کاربر الف/);assert.doesNotMatch(rows[0].detail,/کاربر ب/);assert.match(rows[0].title,/۲۰:۰۰/);assert.doesNotMatch(rows[0].title,/۲۰:۰۱/);
});
test('authentication and denied roles fail closed; clients cannot change author or recipient',async()=>{
 const f=fixture();f.setUser(null);assert.equal((await f.get()).status,401);assert.equal((await f.post({})).status,401);
 f.setUser({id:'usr-a',displayName:'الف',roleTitle:'QC'});const response=await f.post({userId:'usr-b',recipientUserId:'usr-b'});assert.equal(response.status,200);
 assert.equal(f.db.prepare('SELECT user_id FROM daily_work_reports').get().user_id,'usr-a');assert.equal(f.db.prepare('SELECT recipient_user_id FROM daily_work_reports').get().recipient_user_id,helpers.DAILY_REPORT_RECIPIENT);
 f.deny();assert.equal((await f.get()).status,403);
});
test('submission validation rejects empty text, future dates and duplicate or invalid attachments',async()=>{
 const f=fixture();assert.equal((await f.post({body:'  '})).status,400);assert.equal((await f.post({reportDate:'2099-01-01'})).status,400);
 assert.throws(()=>helpers.normalizeDailyReport({attachments:[{name:'x',type:'text/plain',size:1,data:'r2:attachments/purchase/secret'}]}));
});
test('on-time reports remain exempt from a deadline breach',async()=>{
 const f=fixture();const day='2026-10-05';await f.post({reportDate:day});const before=helpers.reportDeadline(day);
 f.db.prepare(`INSERT INTO daily_report_workdays VALUES(?,?,1,?,'manager','now')`).run('usr-a',day,before);
 f.db.prepare('UPDATE daily_work_reports SET submitted_at=?').run('2026-10-05T12:00:00.000Z');
 await f.daily.runDailyReportDeadlines(f.adapter,new Date('2026-10-06T18:00:00Z'));
 assert.equal(f.db.prepare('SELECT count(*) n FROM daily_report_breaches').get().n,0);
});
test('migration and runtime schema describe the same report tables',()=>{
 const schema=module('db/daily-work-reports.ts',{'../app/lib/daily-work-report.mjs':fixtureHelpers,'../app/lib/daily-report-penalties.mjs':penalties});
 const migration=readFileSync(new URL('drizzle/0063_daily_work_reports.sql',root),'utf8').trimStart().replace(/^--[^\r\n]*[\r\n]+/,'').replace(/\s+/g,' ').trim();
 assert.equal(schema.dailyReportSchema.join(';\n').concat(';').replace(/\s+/g,' ').trim(),migration);
});

test('factory calendar excludes Thursday Friday official holidays and unknown years; owner never has a duty',()=>{
 assert.equal(helpers.factoryWorkday('2026-10-19').working,true);
 for(const d of ['2026-10-22','2026-10-23','2026-12-23','2027-02-28'])assert.equal(helpers.factoryWorkday(d).working,false,d);
 assert.equal(helpers.factoryWorkday('2027-04-01').known,false);
 assert.equal(helpers.effectiveReportDuty(helpers.DAILY_REPORT_RECIPIENT,'2026-10-19',{isRequired:1}).isRequired,0);
 assert.equal(helpers.effectiveReportDuty('usr-a','2026-10-22',{isRequired:1}).isRequired,0);
 assert.equal(helpers.effectiveReportDuty('usr-a','2026-10-19',null).isRequired,1);
 assert.equal(helpers.effectiveReportDuty('usr-a','2026-10-19',{isRequired:0}).isRequired,0);
});
test('18 Tehran reminder sends only to active missing/draft reporters once across restarts and failures',async()=>{
 const f=fixture(),at=new Date('2026-10-19T14:30:00Z');
 await f.daily.ensureDailyReportSchema(f.adapter);
 assert.equal((await f.reminders.runDailyReportReminders(f.adapter,new Date('2026-10-19T14:29:59Z'))).attempted,0);
 await f.post({reportDate:'2026-10-19'});
 let r=await f.reminders.runDailyReportReminders(f.adapter,at);assert.equal(r.attempted,1);assert.equal(r.accepted,1);assert.equal(f.smsCalls.length,1);assert.match(f.smsCalls[0][1],/۲۰/);
 await f.reminders.runDailyReportReminders(f.adapter,at);assert.equal(f.smsCalls.length,1);
 assert.equal(f.db.prepare('SELECT user_id FROM daily_report_reminders').get().user_id,'usr-b');
 for(const date of ['2026-10-22T14:30:00Z','2026-10-23T14:30:00Z','2026-12-23T14:30:00Z','2026-10-19T16:30:00Z'])assert.equal((await f.reminders.runDailyReportReminders(f.adapter,new Date(date))).attempted,0);
 const g=fixture();g.setSmsResult({sent:false,reason:'blocked'});await g.reminders.runDailyReportReminders(g.adapter,at);await g.reminders.runDailyReportReminders(g.adapter,at);assert.equal(g.smsCalls.length,2);assert.equal(g.db.prepare('SELECT count(*) n FROM user_notifications').get().n,0);assert.equal(g.db.prepare("SELECT count(*) n FROM daily_report_reminders WHERE status='failed' AND reason='blocked'").get().n,2);
});
test('unknown SMS transport is recorded as unknown and is not retried as a failure',async()=>{
 const f=fixture(),at=new Date('2026-10-19T14:30:00Z');
 await f.daily.ensureDailyReportSchema(f.adapter);
 await f.post({reportDate:'2026-10-19'});
 f.setSmsError(new Error('timeout'));
 const first=await f.reminders.runDailyReportReminders(f.adapter,at);
 assert.equal(first.attempted,1);assert.equal(first.accepted,0);assert.equal(f.smsCalls.length,1);
 assert.equal(f.db.prepare("SELECT status,reason FROM daily_report_reminders WHERE user_id='usr-b'").get().status,'unknown');
 assert.equal(f.db.prepare("SELECT reason FROM daily_report_reminders WHERE user_id='usr-b'").get().reason,'transport_outcome_unknown');
 await f.reminders.runDailyReportReminders(f.adapter,at);
 assert.equal(f.smsCalls.length,1);
 assert.equal(f.db.prepare("SELECT count(*) n FROM daily_report_reminders WHERE status='failed'").get().n,0);
});
test('manager is exempt in roster and cannot be added to duty; owner-only SMS test uses own number and idempotency',async()=>{
 const f=fixture();f.db.exec(readFileSync(new URL('drizzle/0142_daily_report_backup_structure.sql',root),'utf8'));f.setUser({id:helpers.DAILY_REPORT_RECIPIENT,displayName:'زمانی',roleTitle:'مدیر'});
 const data=await(await f.get('?date=2026-10-19')).json();assert.equal(data.duty.isRequired,0);assert.equal(data.users.some(u=>u.id===helpers.DAILY_REPORT_RECIPIENT),false);assert.equal(data.users.length,2);assert.equal(data.roster.filter(u=>u.isRequired).length,2);
 assert.equal((await f.post({action:'set-workday',reportDate:'2099-01-05',userIds:[helpers.DAILY_REPORT_RECIPIENT]})).status,400);
 assert.equal((await f.post({action:'submit'})).status,403);
 await assert.rejects(f.reminders.testDailyReportReminder(f.adapter,'usr-a','test-owner-000001'),/DENIED/);
 await f.reminders.testDailyReportReminder(f.adapter,helpers.DAILY_REPORT_RECIPIENT,'test-owner-000001');await f.reminders.testDailyReportReminder(f.adapter,helpers.DAILY_REPORT_RECIPIENT,'test-owner-000001');assert.equal(f.smsCalls.length,1);assert.equal(f.smsCalls[0][0],'09120000003');assert.match(f.smsCalls[0][1],/آزمایشی/);
});


test('inbox filters all dates and one author before pagination, with inclusive ranges and normalized search',async()=>{
 const f=fixture();await f.post({reportDate:'2026-08-01',title:'بررسي كيفيت'});
 const base=f.db.prepare('SELECT * FROM daily_work_reports').get();
 for(let i=1;i<61;i++){const date=new Date(Date.UTC(2026,7,1+i)).toISOString().slice(0,10),row={...base,id:'archive-'+i,report_date:date};const keys=Object.keys(row);f.db.prepare(`INSERT INTO daily_work_reports(${keys.join(',')}) VALUES(${keys.map(()=>'?').join(',')})`).run(...Object.values(row));}
 f.setUser({id:'usr-b',displayName:'ب',roleTitle:'انبار'});await f.post({reportDate:'2026-08-05',title:'گزارش فرد دوم'});
 f.setUser({id:helpers.DAILY_REPORT_RECIPIENT,displayName:'زمانی',roleTitle:'مدیر'});
 const first=await(await f.get('?mode=inbox&period=all&authorId=usr-a')).json();assert.equal(first.reports.length,50);assert.equal(first.nextOffset,50);assert.ok(first.reports.every(r=>r.userId==='usr-a'));
 const last=await(await f.get('?mode=inbox&period=all&authorId=usr-a&offset=50')).json();assert.equal(last.reports.length,11);assert.equal(last.nextOffset,null);assert.equal(new Set([...first.reports,...last.reports].map(r=>r.id)).size,61);
 const range=await(await f.get('?mode=inbox&period=range&authorId=usr-a&from=2026-08-01&to=2026-08-03&search='+encodeURIComponent('بررسی کیفیت'))).json();assert.equal(range.reports.length,3);assert.deepEqual(Array.from(range.reports,r=>r.reportDate),['2026-08-03','2026-08-02','2026-08-01']);
 assert.equal((await(await f.get('?mode=inbox&period=day&date=2026-08-01')).json()).reports.length,1);
 assert.equal((await f.get('?mode=inbox&period=range&from=2026-08-03&to=2026-08-01')).status,400);
 assert.equal((await f.get('?mode=inbox&period=range&from=bad')).status,400);
 assert.equal((await f.get('?mode=inbox&period=range')).status,400);
 f.setUser({id:'usr-a',displayName:'الف',roleTitle:'QC'});assert.equal((await f.get('?period=all&authorId=usr-b')).status,403);assert.ok((await(await f.get('?period=all')).json()).reports.every(r=>r.userId==='usr-a'));
});

test('historical exact scores remain private while all new scoring requests are disabled',async()=>{const f=fixture();try{const r=(await(await f.post({})).json()).report;f.db.prepare("INSERT INTO daily_report_reviews VALUES(?,0,1,'usr-milad-zamani','مدیر','2026-10-19','historical-score')").run(r.id);const before=f.db.prepare('SELECT * FROM daily_report_reviews').all();f.setUser({id:helpers.DAILY_REPORT_RECIPIENT,displayName:'مدیر'});assert.equal((await f.post({action:'review',id:r.id,score:80,expectedReviewRevision:1,requestId:'disabled-score-001'})).status,409);assert.deepEqual(f.db.prepare('SELECT * FROM daily_report_reviews').all(),before);f.setUser({id:'usr-a',displayName:'الف'});assert.equal((await(await f.get()).json()).mine.reviewScore,0);f.setUser({id:'usr-b',displayName:'ب'});assert.equal((await f.get('?discussion='+r.id)).status,404);}finally{f.db.close();}});

test('approval validates payload, drafts and missing reports without writing synthetic grades',async()=>{const f=fixture();try{const r=(await(await f.post({action:'draft'})).json()).report;f.setUser({id:helpers.DAILY_REPORT_RECIPIENT,displayName:'مدیر'});assert.equal((await f.post({action:'approve',id:r.id,requestId:'approve-draft-001'})).status,404);assert.equal((await f.post({action:'approve',id:'missing',requestId:'approve-missing-001'})).status,404);for(const score of [-1,0,80,101,null,'80'])assert.equal((await f.post({action:'approve',id:r.id,score,requestId:'approve-score-001'})).status,400);assert.equal((await f.post({action:'approve',id:r.id,requestId:'short'})).status,400);assert.equal(f.db.prepare('SELECT COUNT(*) n FROM daily_report_reviews').get().n,0);assert.equal(f.db.prepare('SELECT COUNT(*) n FROM daily_report_approvals').get().n,0);}finally{f.db.close();}});

test('review migration and runtime schema agree without changing old report migration',()=>{
 const d=module('db/daily-work-reports.ts',{'../app/lib/daily-work-report.mjs':fixtureHelpers,'../app/lib/daily-report-penalties.mjs':penalties});
 assert.equal(d.dailyReportReviewSchema.trim().replace(/\s+/g,' '),readFileSync(new URL('drizzle/0076_daily_report_reviews.sql',root),'utf8').trim().replace(/;$/,'').replace(/\s+/g,' '));
});


test('performance uses all filtered submitted reports beyond pagination, keeps zero, excludes ungraded and enforces identity',async()=>{
 const f=fixture();await f.post({reportDate:'2026-09-22'});const base=f.db.prepare('SELECT * FROM daily_work_reports').get();
 for(let i=1;i<61;i++){const row={...base,id:'performance-'+i,report_date:new Date(Date.UTC(2026,8,22+i)).toISOString().slice(0,10)};f.db.prepare(`INSERT INTO daily_work_reports(${Object.keys(row).join(',')}) VALUES(${Object.keys(row).map(()=>'?').join(',')})`).run(...Object.values(row));}
 const ids=f.db.prepare('SELECT id FROM daily_work_reports ORDER BY report_date').all();for(const [i,r] of ids.entries())if(i<60)f.db.prepare("INSERT INTO daily_report_reviews VALUES(?,?,1,'usr-milad-zamani','زمانی','2026-12-01','req')").run(r.id,i===0?0:100);
 f.setUser({id:'usr-b',displayName:'ب',roleTitle:'انبار'});await f.post({reportDate:'2026-09-22'});await f.post({action:'draft',reportDate:'2026-09-23',requestId:'draft-performance-002'});
 f.setUser({id:helpers.DAILY_REPORT_RECIPIENT,displayName:'زمانی',roleTitle:'مدیر'});
 const out=await(await f.get('?mode=inbox&period=all&performance=1&authorId=usr-a')).json();assert.equal(out.reports.length,0);assert.equal(out.nextOffset,null);assert.equal(out.performance.totals.submitted,61);assert.equal(out.performance.totals.rated,60);assert.equal(out.performance.totals.unrated,1);assert.equal(out.performance.totals.average,5900/60);assert.equal(out.performance.people[0].months.length,3);
 const range=await(await f.get('?mode=inbox&period=range&from=2026-09-22&to=2026-09-23&performance=1&authorId=usr-a')).json();assert.equal(range.performance.totals.average,50);assert.equal(range.performance.totals.submitted,2);
 f.setUser({id:'usr-b',displayName:'ب',roleTitle:'انبار'});const self=await(await f.get('?period=all&performance=1')).json();assert.equal(self.performance.totals.submitted,1);assert.equal(self.performance.totals.average,null);assert.equal(self.performance.people.length,1);assert.equal(self.performance.people[0].userId,'usr-b');assert.equal((await f.get('?performance=1&authorId=usr-a')).status,403);
});

test('performance groups by Jalali report month, weights report scores and does not infer missing scores',()=>{
 const rows=[...Array.from({length:3},(_,i)=>({userId:'a',authorName:'الف',reportDate:'2026-10-'+(19+i),score:100})),{userId:'a',authorName:'الف',reportDate:'2026-10-23',score:0},{userId:'a',authorName:'الف',reportDate:'2026-10-24',score:null}];
 const out=performance.buildReportPerformance(rows);assert.equal(out.totals.average,75);assert.equal(out.totals.rated,4);assert.equal(out.totals.unrated,1);assert.equal(out.people[0].months[0].month,'1405/07');assert.equal(out.people[0].months[0].average,100);assert.equal(out.people[0].months[1].month,'1405/08');assert.equal(out.people[0].months[1].average,0);assert.equal(out.people[0].trend.at(-1).score,null);assert.equal(performance.buildReportPerformance([]).totals.average,null);
});

test('report discussion is private and stays locked until explicit manager approval plus score',async()=>{
 const f=fixture();const report=(await(await f.post({})).json()).report;
 let d=await(await f.get('?discussion='+report.id)).json();assert.equal(d.approved,false);assert.deepEqual(d.messages,[]);
 assert.equal((await f.post({action:'reply',id:report.id,body:'پاسخ زودهنگام',requestId:'reply-before-0001'})).status,409);
 f.setUser({id:'usr-b',displayName:'دیگری'});assert.equal((await f.get('?discussion='+report.id)).status,404);assert.equal((await f.post({action:'reply',id:report.id,body:'غیرمجاز',requestId:'reply-foreign-0001'})).status,404);
 f.setUser({id:helpers.DAILY_REPORT_RECIPIENT,displayName:'مدیر'});
 await f.post({action:'review',id:report.id,score:0,expectedReviewRevision:0,requestId:'score-old-000001'});
 assert.equal((await(await f.get('?discussion='+report.id)).json()).approved,false,'legacy score alone must not silently approve');
 const approved=await f.post({action:'approve',id:report.id,reply:'دریافت شد؛ جزئیات را بفرستید',requestId:'approve-reply-0001'});assert.equal(approved.status,200);assert.equal((await approved.json()).report.reviewApproved,1);
 d=await(await f.get('?discussion='+report.id)).json();assert.equal(d.approved,true);assert.equal(d.messages.length,1);assert.equal(d.messages[0].isManager,true);
 f.setUser({id:'usr-a',displayName:'کاربر الف'});assert.equal((await f.post({action:'reply',id:report.id,body:'جزئیات پاسخ',requestId:'reply-after-0001'})).status,200);
 d=await(await f.get('?discussion='+report.id)).json();assert.equal(d.messages.length,2);assert.equal(d.messages[1].body,'جزئیات پاسخ');
 f.db.close();
});
test('approval response retries and discussion retries are idempotent and reject payload reuse',async()=>{
 const f=fixture(),report=(await(await f.post({})).json()).report;f.setUser({id:helpers.DAILY_REPORT_RECIPIENT,displayName:'مدیر'});
 const review={action:'approve',id:report.id,reply:'پاسخ مدیر',requestId:'approve-once-0001'};
 assert.equal((await f.post(review)).status,200);assert.equal((await f.post(review)).status,200);assert.equal((await f.post({...review,reply:'تغییر پاسخ'})).status,409);
 f.setUser({id:'usr-a',displayName:'کاربر الف'});const reply={action:'reply',id:report.id,body:'پاسخ پرسنل',requestId:'message-once-0001'};
 assert.equal((await f.post(reply)).status,200);assert.equal((await f.post(reply)).status,200);assert.equal((await f.post({...reply,body:'تغییر متن'})).status,409);
 assert.equal(f.db.prepare('SELECT COUNT(*) n FROM daily_report_messages').get().n,2);
 assert.equal(f.db.prepare("SELECT COUNT(*) n FROM user_notifications WHERE title='پاسخ به گزارش روزانه'").get().n,1);
 f.db.close();
});
test('approval, first response and score roll back together if the notification fails',async()=>{
 const f=fixture(),report=(await(await f.post({})).json()).report;f.setUser({id:helpers.DAILY_REPORT_RECIPIENT,displayName:'مدیر'});
 f.db.exec("CREATE TRIGGER fail_thread_notify BEFORE INSERT ON user_notifications WHEN NEW.dedupe_key LIKE 'daily-report-review:%' BEGIN SELECT RAISE(ABORT,'local failure'); END");
 assert.equal((await f.post({action:'approve',id:report.id,reply:'پاسخ',requestId:'approval-atomic-0001'})).status,500);
 for(const table of ['daily_report_reviews','daily_report_approvals','daily_report_messages'])assert.equal(f.db.prepare('SELECT COUNT(*) n FROM '+table).get().n,0);
 f.db.close();
});

test('same review key with a raced different payload cannot change score or approve',async()=>{
 const f=fixture(),report=(await(await f.post({})).json()).report;f.setUser({id:helpers.DAILY_REPORT_RECIPIENT,displayName:'مدیر'});
 const id='raced-approval-0001',hash=await hashes.payloadHash({id:report.id,score:20,approve:false,reply:''});
 f.race(()=>{f.db.prepare("INSERT INTO daily_report_reviews VALUES(?,20,1,'usr-milad-zamani','مدیر','2026-10-19',?)").run(report.id,id);f.db.prepare('INSERT INTO daily_report_review_receipts VALUES(?,?,?)').run(id,report.id,hash);});
 assert.equal((await f.post({action:'approve',id:report.id,reply:'پاسخ بازنده',requestId:id})).status,409);
 assert.equal(f.db.prepare('SELECT score FROM daily_report_reviews').get().score,20);assert.equal(f.db.prepare('SELECT COUNT(*) n FROM daily_report_approvals').get().n,0);assert.equal(f.db.prepare('SELECT COUNT(*) n FROM daily_report_messages').get().n,0);f.db.close();
});
test('discussion pages retain all messages with equal timestamps and validate input without changing reports',async()=>{
 const f=fixture(),report=(await(await f.post({})).json()).report;f.setUser({id:helpers.DAILY_REPORT_RECIPIENT,displayName:'مدیر'});
 await f.post({action:'approve',id:report.id,requestId:'paging-approval-0001'});
 const add=f.db.prepare("INSERT INTO daily_report_messages VALUES(?,?,'usr-a','الف',?,'hash','2026-10-19T12:00:00.000Z')");for(let i=0;i<121;i++)add.run(String(i).padStart(4,'0'),report.id,'پاسخ '+i);
 let cursor='',ids=[];do{const d=await(await f.get('?discussion='+report.id+(cursor?'&before='+encodeURIComponent(cursor):''))).json();ids.push(...d.messages.map(x=>x.id));cursor=d.nextCursor;}while(cursor);
 assert.equal(new Set(ids).size,121);assert.equal(ids.length,121);
 assert.equal((await f.get('?discussion='+report.id+'&before=bad')).status,400);
 for(const body of ['',true,' '.repeat(20),'x'.repeat(5001)])assert.equal((await f.post({action:'reply',id:report.id,body,requestId:'invalid-reply-0001'})).status,400);
 assert.equal(f.db.prepare('SELECT COUNT(*) n FROM daily_report_messages').get().n,121);assert.equal(f.db.prepare('SELECT revision FROM daily_work_reports').get().revision,1);f.db.close();
});

test('discussion migration matches runtime schema and reply failures roll back the complete operation',async()=>{
 const f=fixture(),report=(await(await f.post({})).json()).report;
 const normalize=s=>s.trim().replace(/;$/,'').replace(/\s+/g,' ');
 assert.equal(normalize(f.daily.dailyReportDiscussionSchema.join('; ')),normalize(readFileSync(new URL('drizzle/0077_daily_report_discussion.sql',root),'utf8')));
 f.setUser({id:helpers.DAILY_REPORT_RECIPIENT,displayName:'مدیر'});
 await f.post({action:'approve',id:report.id,requestId:'approve-rollback-0001'});
 f.setUser({id:'usr-a',displayName:'الف'});
 f.db.exec("CREATE TRIGGER fail_reply_notify BEFORE INSERT ON user_notifications WHEN NEW.title='پاسخ به گزارش روزانه' BEGIN SELECT RAISE(ABORT,'local failure'); END");
 assert.equal((await f.post({action:'reply',id:report.id,body:'پاسخ برگشتی',requestId:'reply-rollback-0001'})).status,500);
 assert.equal(f.db.prepare('SELECT COUNT(*) n FROM daily_report_messages').get().n,0);
 assert.equal(f.db.prepare("SELECT COUNT(*) n FROM audit_events WHERE action='reply'").get().n,0);
 f.db.close();
});


test('approval is permanent while later manager messages notify the exact report author',async()=>{
 const f=fixture(),report=(await(await f.post({})).json()).report;f.setUser({id:helpers.DAILY_REPORT_RECIPIENT,displayName:'مدیر'});
 const first={action:'approve',id:report.id,reply:'پاسخ اول مدیر',requestId:'fixed-score-0001'};
 assert.equal((await f.post(first)).status,200);const stored=f.db.prepare('SELECT * FROM daily_report_reviews').get();
 assert.equal((await f.post({...first,score:90,expectedReviewRevision:1,requestId:'fixed-score-0002'})).status,400);
 assert.equal((await f.post({...first,expectedReviewRevision:1,reply:'دوباره',requestId:'fixed-score-0003'})).status,409);
 assert.equal((await f.post(first)).status,200);
 assert.equal((await f.post({action:'reply',id:report.id,body:'پیگیری بعدی مدیر',requestId:'fixed-followup-0001'})).status,200);
 assert.deepEqual(f.db.prepare('SELECT * FROM daily_report_reviews').get(),stored);
 const notifications=f.db.prepare("SELECT * FROM user_notifications WHERE dedupe_key LIKE 'daily-report-review:%' OR dedupe_key LIKE 'daily-report-message:%' ORDER BY created_at,id").all();
 assert.equal(notifications.length,2);assert.ok(notifications.every(n=>n.user_id==='usr-a'&&n.target_view==='daily-reports'&&n.dedupe_key.includes(report.id)));assert.ok(notifications.every(n=>/پاسخ/.test(n.title)));
 f.db.close();
});

test('legacy zero score is preserved when the manager approves without grading',async()=>{const f=fixture();try{const r=(await(await f.post({})).json()).report;f.setUser({id:helpers.DAILY_REPORT_RECIPIENT,displayName:'مدیر'});f.db.prepare("INSERT INTO daily_report_reviews VALUES(?,0,1,'old-manager','بازبین قدیمی','2026-10-19','legacy-zero')").run(r.id);const before=f.db.prepare('SELECT * FROM daily_report_reviews').get(),payload={action:'approve',id:r.id,reply:'نظر مدیر',requestId:'legacy-approve-001'};assert.equal((await f.post(payload)).status,200);assert.equal((await f.post(payload)).status,200);assert.equal((await f.post({...payload,requestId:'legacy-approve-002'})).status,409);assert.deepEqual(f.db.prepare('SELECT * FROM daily_report_reviews').get(),before);assert.equal(f.db.prepare('SELECT COUNT(*) n FROM daily_report_messages').get().n,1);}finally{f.db.close();}});


test('a concurrent winning approval cannot be overwritten or create a second first reply',async()=>{const f=fixture();try{const r=(await(await f.post({})).json()).report;f.setUser({id:helpers.DAILY_REPORT_RECIPIENT,displayName:'مدیر'});f.race(()=>f.db.prepare("INSERT INTO daily_report_approvals VALUES(?,'usr-milad-zamani','2026-10-19')").run(r.id));assert.equal((await f.post({action:'approve',id:r.id,reply:'پاسخ بازنده',requestId:'racing-approve-001'})).status,409);assert.equal(f.db.prepare('SELECT COUNT(*) n FROM daily_report_approvals').get().n,1);assert.equal(f.db.prepare('SELECT COUNT(*) n FROM daily_report_messages').get().n,0);assert.equal(f.db.prepare('SELECT COUNT(*) n FROM daily_report_reviews').get().n,0);}finally{f.db.close();}});

test('future interval grading is refused and approval leaves both score tables empty',async()=>{const f=fixture();try{const r=(await(await f.post({})).json()).report;f.setUser({id:helpers.DAILY_REPORT_RECIPIENT,displayName:'مدیر'});for(const scoreBand of [0,1,2,3,4,5,6]){assert.equal((await f.post({action:'review',id:r.id,scoreBand,requestId:'disabled-band-001'})).status,409);assert.equal((await f.post({action:'approve',id:r.id,scoreBand,requestId:'disabled-band-002'})).status,400);}assert.equal((await f.post({action:'approve',id:r.id,requestId:'no-band-approve-001'})).status,200);assert.equal(f.db.prepare('SELECT COUNT(*) n FROM daily_report_reviews').get().n,0);assert.equal(f.db.prepare('SELECT COUNT(*) n FROM daily_report_review_bands').get().n,0);}finally{f.db.close();}});
test('interval analytics keep exact historical scores and aggregate honest bounds',()=>{
 const rows=[{userId:'a',authorName:'الف',reportDate:'2026-10-19',score:80},{userId:'a',authorName:'الف',reportDate:'2026-10-20',score:60,scoreBand:3},{userId:'a',authorName:'الف',reportDate:'2026-10-21',score:null}];
 const out=performance.buildReportPerformance(rows);assert.equal(out.totals.average,65);assert.equal(out.totals.averageLower,60);assert.equal(out.totals.averageUpper,70);assert.equal(out.totals.rated,2);assert.equal(out.people[0].trend[0].score,80);assert.equal(out.people[0].trend[1].score,null);assert.equal(out.people[0].trend[1].scoreLower,40);assert.equal(out.people[0].trend[1].scoreUpper,60);
});

test('historical interval precision survives new approval and stays visible to its author',async()=>{const f=fixture();try{const r=(await(await f.post({})).json()).report;f.db.prepare("INSERT INTO daily_report_reviews VALUES(?,60,1,'usr-milad-zamani','مدیر','2026-10-19','legacy-band')").run(r.id);f.db.prepare('INSERT INTO daily_report_review_bands(report_id,band) VALUES(?,3)').run(r.id);const before=f.db.prepare('SELECT * FROM daily_report_review_bands').all();f.setUser({id:helpers.DAILY_REPORT_RECIPIENT,displayName:'مدیر'});assert.equal((await f.post({action:'approve',id:r.id,requestId:'legacy-band-approve'})).status,200);f.setUser({id:'usr-a',displayName:'الف'});assert.equal((await(await f.get()).json()).mine.reviewScoreBand,3);assert.deepEqual(f.db.prepare('SELECT * FROM daily_report_review_bands').all(),before);}finally{f.db.close();}});
test('approval failure preserves historical grades and cannot attach a new interval',async()=>{const f=fixture();try{const r=(await(await f.post({})).json()).report;f.db.prepare("INSERT INTO daily_report_reviews VALUES(?,60,1,'usr-milad-zamani','مدیر','2026-10-19','legacy-band')").run(r.id);f.db.prepare('INSERT INTO daily_report_review_bands(report_id,band) VALUES(?,3)').run(r.id);f.db.exec("CREATE TRIGGER fail_new_approval BEFORE INSERT ON user_notifications WHEN NEW.dedupe_key LIKE 'daily-report-review:%' BEGIN SELECT RAISE(ABORT,'failure');END");const before=f.db.prepare('SELECT * FROM daily_report_reviews').all();f.setUser({id:helpers.DAILY_REPORT_RECIPIENT,displayName:'مدیر'});assert.equal((await f.post({action:'approve',id:r.id,reply:'بازخورد',requestId:'failed-approval-001'})).status,500);assert.deepEqual(f.db.prepare('SELECT * FROM daily_report_reviews').all(),before);assert.equal(f.db.prepare('SELECT COUNT(*) n FROM daily_report_approvals').get().n,0);assert.equal(f.db.prepare('SELECT COUNT(*) n FROM daily_report_messages').get().n,0);assert.equal(f.db.prepare('SELECT band FROM daily_report_review_bands').get().band,3);}finally{f.db.close();}});
test('band migration agrees with runtime and leaves historical exact reviews untouched',()=>{
 const f=fixture();const migration=readFileSync(new URL('drizzle/0080_daily_report_review_bands.sql',root),'utf8').trim().replace(/;$/,'').replace(/\s+/g,' ');assert.equal(f.daily.dailyReportReviewBandSchema.trim().replace(/\s+/g,' '),migration);f.db.exec(f.daily.dailyReportReviewSchema);f.db.exec("INSERT INTO daily_report_reviews VALUES('legacy',37,1,'manager','مدیر','2026-10-19','original')");f.db.exec(migration);assert.equal(f.db.prepare("SELECT score FROM daily_report_reviews WHERE report_id='legacy'").get().score,37);assert.equal(f.db.prepare('SELECT COUNT(*) n FROM daily_report_review_bands').get().n,0);f.db.close();
});


test('discussion unread receipts belong to one user and report and acknowledge only displayed message IDs',async()=>{
 const f=fixture(),a=(await(await f.post({})).json()).report;
 f.setUser({id:'usr-b',displayName:'کاربر ب',roleTitle:'انبار'});const b=(await(await f.post({requestId:'second-report-0001'})).json()).report;
 f.setUser({id:helpers.DAILY_REPORT_RECIPIENT,displayName:'مدیر'});
 for(const [i,r] of [a,b].entries())assert.equal((await f.post({action:'approve',id:r.id,reply:'نظر مدیر',requestId:'read-approval-000'+i})).status,200);
 const add=f.db.prepare("INSERT INTO daily_report_messages VALUES(?,?,?,'همکار','پاسخ','hash','2026-10-19T12:00:00.000Z')");
 add.run('message-a1',a.id,'usr-a');add.run('message-b1',b.id,'usr-b');
 const inbox=async()=> (await(await f.get('?mode=inbox&period=all')).json()).reports;
 let summary=await(await f.get('?unread=1')).json();assert.equal(summary.unread.find(r=>r.reportId===a.id).count,1);
 let rows=await inbox();assert.equal(rows.find(r=>r.id===a.id).discussionUnreadCount,1);assert.equal(rows.find(r=>r.id===b.id).discussionUnreadCount,1);
 const page=await(await f.get('?discussion='+a.id)).json();assert.equal((await inbox()).find(r=>r.id===a.id).discussionUnreadCount,1,'fetching alone is not reading');
 add.run('message-a2',a.id,'usr-a');
 const read={action:'read-discussion',id:a.id,messageIds:page.messages.map(m=>m.id)};
 assert.equal((await f.post(read)).status,200);assert.equal((await f.post(read)).status,200);
 rows=await inbox();assert.equal(rows.find(r=>r.id===a.id).discussionUnreadCount,1,'new message at same timestamp remains unread');assert.equal(rows.find(r=>r.id===b.id).discussionUnreadCount,1);
 assert.equal((await f.post({action:'read-discussion',id:a.id,messageIds:['message-b1']})).status,200);
 assert.equal((await inbox()).find(r=>r.id===b.id).discussionUnreadCount,1,'foreign IDs cannot mark another report');
 f.setUser({id:'usr-b',displayName:'دیگری'});assert.equal((await f.post(read)).status,404);
 f.setUser({id:'usr-a',displayName:'الف'});assert.equal((await(await f.get()).json()).reports[0].discussionUnreadCount,1,'own replies excluded, manager reply unread');
 const ownPage=await(await f.get('?discussion='+a.id)).json();assert.equal((await f.post({...read,messageIds:ownPage.messages.map(m=>m.id)})).status,200);
 assert.equal((await(await f.get()).json()).reports[0].discussionUnreadCount,0);
 assert.equal(f.db.prepare("SELECT is_read FROM user_notifications WHERE dedupe_key LIKE 'daily-report-review:'||?||':%'").get(a.id).is_read,1,'seeing initial manager reply reads its combined notification');
 f.setUser({id:helpers.DAILY_REPORT_RECIPIENT,displayName:'مدیر'});assert.equal((await inbox()).find(r=>r.id===a.id).discussionUnreadCount,1,'author reading does not read for manager');
 f.db.close();
});

test('unapproved discussion cannot be marked read and receipt migration matches runtime',async()=>{
 const f=fixture(),r=(await(await f.post({})).json()).report;
 assert.equal((await f.post({action:'read-discussion',id:r.id,messageIds:['missing']})).status,409);
 const normalize=s=>s.trim().replace(/;$/,'').replace(/\s+/g,' ');
 assert.equal(normalize(f.daily.dailyReportReadSchema),normalize(readFileSync(new URL('drizzle/0081_daily_report_message_reads.sql',root),'utf8')));
 f.db.close();
});


test('performance presets filter actual SQLite reports by Tehran Jalali months and preserve score history',async()=>{
 const f=fixture();try{await f.post({});const original=f.db.prepare('SELECT * FROM daily_work_reports').get();
 const current=performance.performanceDateRange('this_month',new FixtureDate());
 const previous=performance.performanceDateRange('last_month',new FixtureDate());
 for(const [id,day,score,band] of [['preset-start',current.from,0,null],['preset-end',current.to,100,null],['preset-previous',previous.from,60,3]]){
 const row={...original,id,report_date:day};f.db.prepare(`INSERT OR REPLACE INTO daily_work_reports(${Object.keys(row)}) VALUES(${Object.keys(row).map(()=>'?')})`).run(...Object.values(row));
 f.db.prepare("INSERT INTO daily_report_reviews VALUES(?,?,1,'usr-milad-zamani','مدیر','2026-10-19',?)").run(id,score,id);if(band)f.db.prepare('INSERT INTO daily_report_review_bands VALUES(?,?)').run(id,band);
 }
 const before=f.db.prepare('SELECT * FROM daily_report_reviews ORDER BY report_id').all();
 f.setUser({id:helpers.DAILY_REPORT_RECIPIENT,displayName:'مدیر'});
 for(const preset of ['this_month','last_month','last3months']){const response=await f.get('?mode=inbox&performance=1&period='+preset);assert.equal(response.status,200);const out=await response.json();assert.deepEqual(out.effectiveFilters,{period:preset,...performance.performanceDateRange(preset,new FixtureDate())});assert.equal(out.performance.totals.rated,preset==='this_month'?2:preset==='last_month'?1:3);assert.equal(out.performance.totals.average,50);}
 assert.equal((await f.get('?performance=1&period=wrong')).status,400);
 assert.equal((await f.get('?performance=1&period=range&from=2026-10-30&to=2026-10-01')).status,400);
 assert.deepEqual(f.db.prepare('SELECT * FROM daily_report_reviews ORDER BY report_id').all(),before);
 }finally{f.db.close();}
});

test('manager inbox defaults to all dates without hiding older submitted reports or exposing drafts',async()=>{
 const f=fixture();try{
  await f.post({});const original=f.db.prepare('SELECT * FROM daily_work_reports').get();
  const previous=performance.performanceDateRange('last_month',new FixtureDate());
  for(const [id,status,recipient] of [['older-submitted','submitted',helpers.DAILY_REPORT_RECIPIENT],['older-draft','draft',helpers.DAILY_REPORT_RECIPIENT],['other-recipient','submitted','usr-b']]){
   const row={...original,id,user_id:id==='older-submitted'?'usr-a':id==='older-draft'?'usr-b':'inactive',report_date:previous.from,status,recipient_user_id:recipient};
   f.db.prepare(`INSERT INTO daily_work_reports(${Object.keys(row)}) VALUES(${Object.keys(row).map(()=>'?')})`).run(...Object.values(row));
  }
  const before=f.db.prepare('SELECT * FROM daily_work_reports ORDER BY id').all();
  f.setUser({id:helpers.DAILY_REPORT_RECIPIENT,displayName:'مدیر'});
  const response=await f.get('?mode=inbox');assert.equal(response.status,200);
  const out=await response.json();assert.deepEqual(out.effectiveFilters,{period:'all',from:'',to:''});
  assert.deepEqual(new Set(out.reports.map(r=>r.id)),new Set([original.id,'older-submitted']));
  const day=await(await f.get('?mode=inbox&period=day')).json();assert.deepEqual(day.reports.map(r=>r.id),[original.id]);
  assert.deepEqual(f.db.prepare('SELECT * FROM daily_work_reports ORDER BY id').all(),before);
 }finally{f.db.close();}
});

test('period month aliases the established current Jalali month for manager reports and performance',async()=>{
 const f=fixture();try{
  await f.post({});const original=f.db.prepare('SELECT * FROM daily_work_reports').get();
  const current=performance.performanceDateRange('this_month',new FixtureDate()),previous=performance.performanceDateRange('last_month',new FixtureDate());
  for(const [id,day] of [['alias-start',current.from],['alias-end',current.to],['alias-previous',previous.from]]){
   const row={...original,id,user_id:id==='alias-start'?'usr-b':id==='alias-end'?'inactive':'usr-a',report_date:day};f.db.prepare(`INSERT INTO daily_work_reports(${Object.keys(row)}) VALUES(${Object.keys(row).map(()=>'?')})`).run(...Object.values(row));
  }
  const before=f.db.prepare('SELECT * FROM daily_work_reports ORDER BY id').all();
  f.setUser({id:helpers.DAILY_REPORT_RECIPIENT,displayName:'مدیر'});
  for(const extra of ['','&performance=1']){
   const response=await f.get('?mode=inbox&period=month'+extra);assert.equal(response.status,200);
   const out=await response.json(),canonical=await(await f.get('?mode=inbox&period=this_month'+extra)).json();
   assert.deepEqual(out,canonical);assert.deepEqual(out.effectiveFilters,{period:'this_month',...current});
   if(!extra)assert.deepEqual(new Set(out.reports.map(r=>r.id)),new Set([original.id,'alias-start','alias-end']));
  }
  assert.equal((await f.get('?mode=inbox&period=months')).status,400);
  f.setUser({id:'usr-b',displayName:'کاربر ب'});assert.equal((await f.get('?mode=inbox&period=month')).status,403);
  assert.deepEqual(f.db.prepare('SELECT * FROM daily_work_reports ORDER BY id').all(),before);
 }finally{f.db.close();}
});

test('performance DTO emits only known instant fields as explicit ISO without mutating history or ordinary daily reports',async()=>{
 const f=fixture();try{const row=(await(await f.post({})).json()).report;
 f.db.prepare("UPDATE daily_work_reports SET created_at='2026-10-29 09:01:02',submitted_at='2026-10-29 09:02:03',updated_at='2026-10-29T09:03:04',seen_at='' WHERE id=?").run(row.id);
 f.db.prepare("INSERT INTO daily_report_reviews VALUES(?,0,1,'usr-milad-zamani','مدیر','2026-10-29 09:04:05','legacy-instant')").run(row.id);
 const before=f.db.prepare('SELECT * FROM daily_work_reports WHERE id=?').get(row.id),ordinary=await(await f.get()).json(),out=await(await f.get('?performance=1&period=all&reportId='+row.id)).json();
 assert.equal(out.mine.createdAt,'2026-10-29T09:01:02.000Z');assert.equal(out.mine.submittedAt,'2026-10-29T09:02:03.000Z');assert.equal(out.mine.updatedAt,null);assert.equal(out.mine.reviewedAt,'2026-10-29T09:04:05.000Z');assert.equal(out.mine.seenAt,null);assert.equal(out.focused.createdAt,out.mine.createdAt);assert.equal(out.mine.reportDate,f.today);assert.equal(out.today,f.today);assert.equal(ordinary.mine.createdAt,'2026-10-29 09:01:02');assert.equal(ordinary.mine.updatedAt,'2026-10-29T09:03:04');assert.deepEqual(f.db.prepare('SELECT * FROM daily_work_reports WHERE id=?').get(row.id),before);
 }finally{f.db.close();}
});


test('daily report approval capability requires the recipient identity and effective approve grant',async()=>{
 const f=fixture();try{
  const report=(await(await f.post({})).json()).report;
  f.setUser({id:helpers.DAILY_REPORT_RECIPIENT,displayName:'مدیر'});
  assert.equal((await(await f.get('?mode=inbox')).json()).canApprove,true);
  f.denyApproval();
  const data=await(await f.get('?mode=inbox')).json();assert.equal(data.canApprove,false);
  const before=f.db.prepare('SELECT count(*) n FROM daily_report_approvals').get().n;
  assert.equal((await f.post({action:'approve',id:report.id,requestId:'approval-denied-0001'})).status,403);
  assert.equal(f.db.prepare('SELECT count(*) n FROM daily_report_approvals').get().n,before);
 }finally{f.db.close();}
});

test('the report scheduler sends neither a reminder nor a breach for an approved covered day',async()=>{
 const f=fixture();
 try{
  f.db.exec(`CREATE TABLE personnel (id TEXT PRIMARY KEY);
   CREATE TABLE personnel_leaves(id TEXT PRIMARY KEY,personnel_id TEXT,leave_type TEXT,leave_category TEXT,leave_date TEXT,leave_end_date TEXT,covered_dates TEXT,status TEXT);
   INSERT INTO personnel VALUES('PERSON-A');
   INSERT INTO personnel_leaves VALUES('L','PERSON-A','daily','sick','1405/07/27','1405/07/27','["1405/07/27"]','registered');`);
  await penalties.ensureReportPenaltySchema(f.adapter);
  f.db.exec("INSERT INTO daily_report_penalty_links(user_id,personnel_id,source) VALUES('usr-a','PERSON-A','verified-local')");
  await f.reminders.runDailyReportReminders(f.adapter,new Date('2026-10-19T14:40:00.000Z'));
  assert.equal(f.db.prepare("SELECT COUNT(*) n FROM daily_report_reminders WHERE user_id='usr-a'").get().n,0);
  await f.daily.runDailyReportDeadlines(f.adapter,new Date('2026-10-19T16:31:30.000Z'));
  assert.equal(f.db.prepare("SELECT COUNT(*) n FROM daily_report_breaches WHERE user_id='usr-a'").get().n,0);
  assert.equal(f.db.prepare("SELECT COUNT(*) n FROM daily_report_breaches WHERE user_id='usr-b'").get().n,1);
 }finally{f.db.close();}
});


test('approved full-day leave is not shown as a missing report or penalty warning',async()=>{
 const f=fixture();
 try{
  await f.daily.ensureDailyReportSchema(f.adapter);
  f.db.exec(`CREATE TABLE personnel (id TEXT PRIMARY KEY);
   CREATE TABLE personnel_leaves(id TEXT PRIMARY KEY,personnel_id TEXT,leave_type TEXT,leave_category TEXT,leave_date TEXT,leave_end_date TEXT,covered_dates TEXT,status TEXT);
   INSERT INTO personnel VALUES('PERSON-A');
   INSERT INTO personnel_leaves VALUES('L','PERSON-A','daily','sick','1405/07/27','1405/07/27','["1405/07/27"]','registered');
   INSERT INTO daily_report_workdays VALUES('usr-a','2026-10-19',1,'2026-10-19T16:30:00.000Z','manager','now'),('usr-b','2026-10-19',1,'2026-10-19T16:30:00.000Z','manager','now');`);
  await penalties.ensureReportPenaltySchema(f.adapter);
  f.db.exec("INSERT INTO daily_report_penalty_links(user_id,personnel_id,source) VALUES('usr-a','PERSON-A','verified-local')");
  const mine=await(await f.get('?date=2026-10-19')).json();
  assert.equal(mine.dutyStatus,'on-leave');
  f.setUser({id:helpers.DAILY_REPORT_RECIPIENT,displayName:'مدیر'});
  const manager=await(await f.get('?date=2026-10-19')).json();
  assert.equal(manager.roster.find(u=>u.id==='usr-a').dutyStatus,'on-leave');
  assert.equal(manager.roster.find(u=>u.id==='usr-b').dutyStatus,'missing');
 }finally{f.db.close();}
});

test('migrated daily report read prepares no CREATE',async()=>{
 const f=fixture();
 try{
  f.db.exec(readFileSync(new URL('drizzle/0142_daily_report_backup_structure.sql',root),'utf8'));
  f.db.exec(`CREATE TABLE personnel(id TEXT PRIMARY KEY);
   CREATE TABLE personnel_leaves(id TEXT PRIMARY KEY,personnel_id TEXT,leave_type TEXT,leave_category TEXT,leave_date TEXT,leave_end_date TEXT,covered_dates TEXT,status TEXT);`);
  f.prepared.length=0;
  assert.equal((await f.get()).status,200);
  f.setUser({id:helpers.DAILY_REPORT_RECIPIENT,displayName:'مدیر',roleTitle:'مدیر'});
  assert.equal((await f.get('?mode=inbox')).status,200);
  for(const sql of f.prepared)assert.equal(/^\s*CREATE\b/i.test(sql),false,sql);
 }finally{f.db.close();}
});

test('fresh schema and an upgrade from the previous migration both create report and backup structure',async()=>{
 const id='0142-daily-report-backup-structure',file='0142_daily_report_backup_structure.sql';
 const sql=readFileSync(new URL('drizzle/'+file,root),'utf8');
 assert.equal(sql,readFileSync(new URL('deployment/node-host/release-migrations/'+file,root),'utf8'));
 assert.deepEqual(releaseMigrations.find(migration=>migration.id===id),{id,file,mode:'additive'});
 assert.doesNotMatch(sql,/\b(DROP|ALTER|INSERT|UPDATE|DELETE)\b/i);
 const tables=['daily_work_reports','daily_report_workdays','daily_report_breaches','daily_report_reviews','daily_report_review_bands','daily_report_approvals','daily_report_review_receipts','daily_report_messages','daily_report_message_reads','daily_report_penalty_links','daily_report_penalties','user_notifications','audit_events','maintenance_backup_history'];
 const indexes=['idx_daily_reports_recipient_date','idx_daily_workdays_deadline','idx_daily_report_messages_page','idx_maintenance_backup_history_created'];
 const present=db=>{
  for(const name of tables)assert.equal(db.prepare('SELECT type FROM sqlite_schema WHERE name=?').get(name)?.type,'table',name);
  for(const name of indexes)assert.equal(db.prepare('SELECT type FROM sqlite_schema WHERE name=?').get(name)?.type,'index',name);
 };
 const files=readdirSync(new URL('drizzle/',root)).filter(name=>/^\d{4}_.+\.sql$/.test(name)).sort();
 const fresh=new DatabaseSync(':memory:');fresh.exec('PRAGMA foreign_keys=ON');
 try{for(const name of files)fresh.exec(readFileSync(new URL('drizzle/'+name,root),'utf8'));present(fresh);}finally{fresh.close();}
 const prior=new DatabaseSync(':memory:');prior.exec('PRAGMA foreign_keys=ON');
 try{
  for(const name of files.filter(name=>Number(name.slice(0,4))<142))prior.exec(readFileSync(new URL('drizzle/'+name,root),'utf8'));
  prior.exec('PRAGMA foreign_keys=OFF');
  for(const name of ['daily_report_review_bands','daily_report_reviews','daily_report_message_reads','daily_report_messages','daily_report_review_receipts','daily_report_approvals','daily_report_breaches','daily_report_workdays','daily_work_reports','daily_report_penalty_links','daily_report_penalties','maintenance_backup_history'])prior.exec('DROP TABLE IF EXISTS '+name);
  for(const name of tables.filter(name=>name!=='user_notifications'&&name!=='audit_events'))assert.equal(prior.prepare('SELECT name FROM sqlite_schema WHERE name=?').get(name),undefined,name);
  prior.exec("CREATE TABLE IF NOT EXISTS host_schema_updates(id TEXT PRIMARY KEY,applied_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)");
  const mark=prior.prepare('INSERT INTO host_schema_updates(id) VALUES(?)');
  seedVerifiedHostSchema(prior);
  prior.exec(readFileSync(new URL('deployment/node-host/release-migrations/0169_inventory_catalog_consolidations.sql',root),'utf8'));
  for(const migration of releaseMigrations)if(migration.id!==id)mark.run(migration.id);
  prior.exec('PRAGMA foreign_keys=ON');
  const first=await applyAdditiveReleaseMigrations(prior,{sqlDirectory:new URL('drizzle/',root)});
  assert.deepEqual(first.applied,[id]);
  present(prior);
  assert.deepEqual((await applyAdditiveReleaseMigrations(prior,{sqlDirectory:new URL('drizzle/',root)})).applied,[]);
  assert.deepEqual(prior.prepare('PRAGMA foreign_key_check').all(),[]);
 }finally{prior.close();}
 const alone=new DatabaseSync(':memory:');try{alone.exec(sql);present(alone);}finally{alone.close();}
});

test('report writes and both scheduled jobs use migrated tables without issuing DDL',async()=>{
 const f=fixture();
 try{
  f.prepared.length=0;
  assert.equal((await f.post({...f.base,action:'draft'})).status,200);
  await f.reminders.runDailyReportReminders(f.adapter,new Date('2026-10-05T14:30:00Z'));
  await f.daily.runDailyReportDeadlines(f.adapter,new Date('2026-10-05T16:31:00Z'));
  assert.deepEqual(f.prepared.filter(sql=>/^\s*(CREATE|ALTER|DROP)\b/i.test(sql)),[]);
 }finally{f.db.close();}
});

test('daily reminder migration preserves old rows and adds the missing fine column once',async()=>{
 const db=new DatabaseSync(':memory:');
 try{
  const id='0145-daily-report-reminder-structure';
  db.exec("CREATE TABLE host_schema_updates(id TEXT PRIMARY KEY); CREATE TABLE payroll_entries(id TEXT PRIMARY KEY); INSERT INTO payroll_entries VALUES('older')");
  const apply=()=>applyPublisherReleaseMigrations(db,{environment:'liara-production',productionEnabled:'0',backupVerified:true,sqlDirectory:new URL('drizzle/',root),migrations:releaseMigrations.filter(m=>m.id===id)});
  assert.deepEqual((await apply()).applied,[id]);
  assert.equal(db.prepare("SELECT daily_report_fine FROM payroll_entries WHERE id='older'").get().daily_report_fine,0);
  db.exec("INSERT INTO daily_report_reminders(id,user_id,report_date,kind,status,attempted_at) VALUES('receipt','user','2026-11-01','reminder','accepted','now')");
  assert.deepEqual((await apply()).applied,[]);
  assert.equal(db.prepare('SELECT count(*) n FROM daily_report_reminders').get().n,1);
 }finally{db.close();}
});

test('daily reminder migration rejects a drifted fine or missing unique SMS receipt without recording its marker',async()=>{
 const id='0145-daily-report-reminder-structure';
 for(const drift of ['fine','reminder']){
  const db=new DatabaseSync(':memory:');
  try{
   db.exec('CREATE TABLE host_schema_updates(id TEXT PRIMARY KEY)');
   if(drift==='fine')db.exec('CREATE TABLE payroll_entries(id TEXT PRIMARY KEY,daily_report_fine TEXT)');
   else db.exec(readFileSync(new URL('drizzle/0074_daily_report_reminders.sql',root),'utf8').replace(/,\s*UNIQUE\(user_id,report_date,kind\)/,''));
   await assert.rejects(applyPublisherReleaseMigrations(db,{environment:'liara-production',productionEnabled:'0',backupVerified:true,sqlDirectory:new URL('drizzle/',root),migrations:releaseMigrations.filter(m=>m.id===id)}),/DAILY_REPORT_(FINE|REMINDER)_SCHEMA_MISMATCH/);
   assert.equal(db.prepare('SELECT count(*) n FROM host_schema_updates').get().n,0);
  }finally{db.close();}
 }
});
