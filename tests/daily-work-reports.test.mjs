import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import vm from 'node:vm';
import ts from 'typescript';
import * as helpers from '../app/lib/daily-work-report.mjs';
import * as hashes from '../app/lib/operation-payload.mjs';
const root=new URL('../',import.meta.url);
function module(path,mocks){const source=ts.transpileModule(readFileSync(new URL(path,root),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;const m={exports:{}};vm.runInNewContext(source,{module:m,exports:m.exports,require:id=>{if(!(id in mocks))throw Error('Unexpected import '+id);return mocks[id];},crypto,Request,Response,Headers,Date,URL,Error,console,TextEncoder,Uint8Array});return m.exports;}
function fixture(){
 const db=new DatabaseSync(':memory:');db.exec(`CREATE TABLE factory_users(id TEXT PRIMARY KEY,display_name TEXT,role_title TEXT,is_active INTEGER);INSERT INTO factory_users VALUES('usr-a','کاربر الف','QC',1),('usr-b','کاربر ب','انبار',1),('usr-milad-zamani','زمانی','مدیر',1),('inactive','غیرفعال','',0)`);
 let hook=null,deny=false,user={id:'usr-a',displayName:'کاربر الف',roleTitle:'QC'};
 const adapter={prepare(sql){let args=[];return {sql,bind(...v){args=v;return this;},async first(){return db.prepare(sql).get(...args)||null;},async all(){return {results:db.prepare(sql).all(...args)};},async run(){return {meta:{changes:db.prepare(sql).run(...args).changes}};},execute(){return {meta:{changes:db.prepare(sql).run(...args).changes}};}};},async batch(stmts){if(hook&&stmts.some(s=>s.sql.startsWith('INSERT INTO daily_work_reports'))){const run=hook;hook=null;run();}db.exec('BEGIN');try{const out=stmts.map(s=>s.execute());db.exec('COMMIT');return out;}catch(e){db.exec('ROLLBACK');throw e;}}};
 const files=new Map();const bucket={async head(key){return files.get(key)||null;},async get(key){const f=files.get(key);return f?{...f,body:'FILE',writeHttpMetadata(h){h.set('Content-Type','application/pdf');}}:null;},async put(key,_body,options){files.set(key,{size:100,...options});}};
 const auth={requireSessionUser:async()=>{if(!user)throw Error('AUTH_REQUIRED');return user;},requireRolePermission:async()=>{if(deny)throw Error('ROLE_PERMISSION_DENIED');},hasRolePermission:async()=>!deny,canCreatePurchaseRequest:()=>true};
 const daily=module('db/daily-work-reports.ts',{'../app/lib/daily-work-report.mjs':helpers});
 const mocks={'cloudflare:workers':{env:{BPA_FILES:bucket}},'../../../db':{getD1:()=>adapter},'../../../db/auth':auth,'../../../db/daily-work-reports':daily,'../../lib/daily-work-report.mjs':helpers,'../../lib/operation-payload.mjs':hashes};
 const api=module('app/api/daily-reports/route.ts',mocks);
 const fileApi=module('app/api/files/route.ts',{...mocks,'../../../db/purchase-access':{purchaseReadScope:async()=>({sql:'1',args:[]})},'../../lib/appearance.mjs':{ownsBackground:()=>false}});
 const today=helpers.tehranDay(),base={reportDate:today,title:'عنوان',body:'شرح واقعی آزمایشی محلی',attachments:[],revision:0,requestId:'request-000001',action:'submit'};
 const request=(body)=>new Request('http://test/api/daily-reports',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
 return {db,adapter,daily,api,fileApi,files,today,base,post:body=>api.POST(request({...base,...body})),get:query=>api.GET(new Request('http://test/api/daily-reports'+(query||''))),setUser:value=>{user=value;},deny:()=>{deny=true;},race:run=>{hook=run;}};
}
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
test('revision conflicts cannot overwrite a concurrent draft or append a false audit',async()=>{
 const f=fixture();await f.post({action:'draft'});f.race(()=>f.db.exec("UPDATE daily_work_reports SET revision=2,title='دستگاه دوم',last_request_id='concurrent'"));
 assert.equal((await f.post({action:'draft',requestId:'changed-000002',revision:1,title:'دستگاه اول'})).status,409);
 assert.equal(f.db.prepare('SELECT title FROM daily_work_reports').get().title,'دستگاه دوم');assert.equal(f.db.prepare('SELECT count(*) n FROM audit_events').get().n,1);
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
 const f=fixture();await f.post({});const before=new Date(Date.now()+86400000).toISOString();
 f.db.prepare(`INSERT INTO daily_report_workdays VALUES(?,?,1,?,'manager','now')`).run('usr-a',f.today,before);
 await f.daily.runDailyReportDeadlines(f.adapter,new Date(Date.now()+2*86400000));
 assert.equal(f.db.prepare('SELECT count(*) n FROM daily_report_breaches').get().n,0);
});
test('migration and runtime schema describe the same report tables',()=>{
 const schema=module('db/daily-work-reports.ts',{'../app/lib/daily-work-report.mjs':helpers});
 const migration=readFileSync(new URL('drizzle/0063_daily_work_reports.sql',root),'utf8').trimStart().replace(/^--[^\r\n]*[\r\n]+/,'').replace(/\s+/g,' ').trim();
 assert.equal(schema.dailyReportSchema.join(';\n').concat(';').replace(/\s+/g,' ').trim(),migration);
});
