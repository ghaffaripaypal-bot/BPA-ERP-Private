import * as dailyReportRecipient from '../../app/lib/daily-report-recipient.mjs';
import * as localeFormat from '../../app/lib/locale-format.mjs';
import * as reportTime from '../../app/lib/report-time.mjs';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';import vm from 'node:vm';import ts from 'typescript';
import * as helpers from '../../app/lib/daily-work-report.mjs';import * as p from '../../app/lib/report-performance.mjs';import * as penalties from '../../app/lib/daily-report-penalties.mjs';import * as hashes from '../../app/lib/operation-payload.mjs';import * as sterileCase from '../../app/lib/sterile-case.mjs';
const Clock=class extends Date{constructor(...args){super(...(args.length?args:['2026-10-29T09:00:00Z']));}static now(){return new Clock().getTime();}};
function load(path,mocks){const code=ts.transpileModule(readFileSync(new URL('../../'+path,import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,m={exports:{}};vm.runInNewContext(code,{exports:m.exports,module:m,require:id=>{if(!(id in mocks))throw Error('Unexpected import '+id);return mocks[id];},Date:Clock,Request,Response,Headers,URL,crypto,console,TextEncoder,Uint8Array});return m.exports;}
export async function performanceFixture(){
 const db=new DatabaseSync(':memory:');db.exec(`CREATE TABLE factory_users(id TEXT PRIMARY KEY,display_name TEXT,role_title TEXT,is_active INTEGER,mobile TEXT);INSERT INTO factory_users VALUES('usr-milad-zamani','مدیر','مدیر',1,''),('a','الف','کاربر',1,''),('b','ب','کاربر',1,''),('c','ج','کاربر',1,''),('d','د','کاربر',1,'');`);
 const adapter={prepare(sql){let args=[];return {bind(...v){args=v;return this;},async first(){return db.prepare(sql).get(...args)||null;},async all(){return {results:db.prepare(sql).all(...args)};},async run(){return {meta:{changes:db.prepare(sql).run(...args).changes}};}};},async batch(stmts){return Promise.all(stmts.map(s=>s.run()));}};
 const h={...helpers,tehranDay:(now=new Clock())=>helpers.tehranDay(now)};
 const daily=load('db/daily-work-reports.ts',{'../app/lib/daily-work-report.mjs':h,'../app/lib/daily-report-penalties.mjs':penalties});await daily.ensureDailyReportSchema(adapter);
 const rows=[['a','الف','2026-10-23',100,null],['a','الف','2026-10-24',60,3],['a','الف','2026-09-23',0,null],['b','ب','2026-10-23',10,null],['c','ج','2026-10-23',null,null],['d','د','2026-10-23',80,null],['a','الف','invalid',null,null]];
 for(const [i,[user,name,date,score,band]] of rows.entries()){const id='perf-'+i;db.prepare(`INSERT INTO daily_work_reports(id,user_id,report_date,author_name,author_role,recipient_user_id,title,body,attachments,status,submitted_at,seen_at,revision,created_at,updated_at,last_request_id,request_hash) VALUES(?,?,?,?,'کاربر','usr-milad-zamani','عنوان','شرح','[]','submitted','2026-10-23','','1','','','','')`).run(id,user,date,name);if(score!==null)db.prepare("INSERT INTO daily_report_reviews VALUES(?,?,1,'usr-milad-zamani','مدیر','2026-10-23',?)").run(id,score,id);if(band)db.prepare('INSERT INTO daily_report_review_bands VALUES(?,?)').run(id,band);}
 let user={id:helpers.DAILY_REPORT_RECIPIENT,displayName:'مدیر',roleTitle:'مدیر'};
 const api=load('app/api/daily-reports/route.ts',{'../../lib/locale-format.mjs':localeFormat,'../../lib/report-time.mjs':reportTime,'cloudflare:workers':{env:{}},'../../../db':{getD1:()=>adapter},'../../../db/auth':{requireSessionUser:async()=>user,requireRolePermission:async()=>{},hasRolePermission:async(candidate,view,action)=>candidate.id===helpers.DAILY_REPORT_RECIPIENT&&view==='daily-reports'&&['record','approve'].includes(action)},'../../../db/daily-work-reports':daily,'../../lib/daily-work-report.mjs':h,'../../lib/report-performance.mjs':p,'../../lib/operation-payload.mjs':hashes,'../../lib/sterile-case.mjs':sterileCase,'../../lib/daily-report-recipient.mjs':dailyReportRecipient});
 return {db,api,setUser(value){user=value;}};
}

