import {readFileSync,readdirSync} from 'node:fs';
import {createRequire} from 'node:module';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {SqliteBinding} from '../../deployment/node-host/sqlite.mjs';

const root=fileURLToPath(new URL('../../',import.meta.url)),require=createRequire(import.meta.url);
const esbuild=require(require.resolve('esbuild',{paths:[path.dirname(require.resolve('wrangler/package.json'))]}));
let modules;
async function actualModules(){
 if(!modules)modules=(async()=>{
  const bundle=await esbuild.build({stdin:{contents:"export * as auth from './db/auth.ts';export * as chat from './app/api/chat/route.ts';export * as api from './app/api/daily-reports/route.ts';export * as store from './db/daily-work-reports.ts';",resolveDir:root},bundle:true,write:false,platform:'node',format:'esm',logLevel:'silent',plugins:[{name:'synthetic-daily-db',setup(build){
   build.onResolve({filter:/runtime-schema$/},()=>({path:'db',namespace:'daily-fixture'}));
   build.onResolve({filter:/^(?:\.\.\/)+db$/},()=>({path:'db',namespace:'daily-fixture'}));
   build.onResolve({filter:/^cloudflare:workers$/},()=>({path:'env',namespace:'daily-fixture'}));
   build.onLoad({filter:/.*/,namespace:'daily-fixture'},args=>({contents:args.path==='env'?'export const env={};':'export const getD1=()=>globalThis.__dailyApprovalTestDb;export const getRuntimeD1=getD1;export const RUNTIME_SCHEMA_MISSING="RUNTIME_SCHEMA_MISSING";export const runtimeSchemaErrorMessage=(_error,fallback)=>fallback;'}));
  }}]});
  return import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].text).toString('base64'));
 })();
 return modules;
}

// Only storage/env boundaries are substituted; auth, permissions, operation
// enforcement and the daily-report API are the production implementations.
export async function dailyApprovalFixture({approval=1}={}){
 const db=new SqliteBinding(':memory:');globalThis.__dailyApprovalTestDb=db;
 for(const file of readdirSync(path.join(root,'drizzle')).filter(f=>/^\d{4}_.+\.sql$/.test(f)).sort())db.database.exec(readFileSync(path.join(root,'drizzle',file),'utf8'));
 for(const [name,type] of [['email',"TEXT NOT NULL DEFAULT ''"],['mobile',"TEXT NOT NULL DEFAULT ''"],['avatar_key',"TEXT NOT NULL DEFAULT ''"],['must_change_pin','INTEGER NOT NULL DEFAULT 0']])if(!db.database.prepare('PRAGMA table_info(factory_users)').all().some(c=>c.name===name))db.database.exec(`ALTER TABLE factory_users ADD COLUMN ${name} ${type}`);
 const actors={owner:'usr-milad-zamani',staff:'DAILY-STAFF',foreign:'DAILY-FOREIGN'};
 for(const [name,id] of Object.entries(actors)){
  db.database.prepare('INSERT INTO factory_users(id,username,display_name,role_title,is_active) VALUES(?,?,?,?,1)').run(id,id,name,name==='staff'?'کارمند اداری':'مدیر تولید');
  db.database.prepare("INSERT INTO app_sessions(id,user_id,expires_at) VALUES(?,?,'2999-01-01 00:00:00')").run('DAILY-SESSION-'+name,id);
 }
 if(approval!==null)db.database.prepare("INSERT INTO role_permissions(id,role_title,view_id,can_view,can_record,can_edit,can_approve) VALUES('DAILY-ROLE','مدیر تولید','daily-reports',1,1,0,?)").run(approval);
 const loaded=await actualModules();await loaded.store.ensureDailyReportSchema(db);
 db.database.prepare("INSERT INTO daily_work_reports(id,user_id,report_date,author_name,author_role,recipient_user_id,title,body,status,submitted_at,last_request_id,request_hash,created_at,updated_at) VALUES('DAILY-REPORT',?,'2026-11-04','همکار ساختگی','کارمند اداری',?,'گزارش ساختگی همکار','شرح آزمایشی','submitted','2026-11-04T06:00:00Z','DAILY-SEED','synthetic-only','2026-11-04T06:00:00Z','2026-11-04T06:00:00Z')").run(actors.staff,actors.owner);
 const request=(actor='owner',query='',body)=>new Request('http://local/api/daily-reports'+query,{method:body?'POST':'GET',headers:{cookie:'bpa_session=DAILY-SESSION-'+actor,'content-type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});
 const snapshot=()=>JSON.stringify(['daily_work_reports','daily_report_approvals','daily_report_messages','daily_report_review_receipts','daily_report_reviews','daily_report_review_bands','user_notifications','audit_events','access_operation_grants'].map(table=>[table,db.database.prepare('SELECT * FROM '+table+' ORDER BY rowid').all()]));
 const override=(actor,flags)=>db.database.prepare("INSERT INTO user_permission_overrides(user_id,view_id,can_view,can_record,can_edit,can_approve,updated_by_user_id) VALUES(?,'daily-reports',1,?,0,?,'usr-milad-zamani') ON CONFLICT(user_id,view_id) DO UPDATE SET can_record=excluded.can_record,can_approve=excluded.can_approve").run(actors[actor],flags.record??1,flags.approve??0);
 return {db,actors,auth:loaded.auth,chat:loaded.chat,api:loaded.api,request,snapshot,override,
  get:(actor='owner',query='?mode=inbox')=>loaded.api.GET(request(actor,query)),
  post:(actor,body)=>loaded.api.POST(request(actor,'',body)),
  close(){db.close();if(globalThis.__dailyApprovalTestDb===db)delete globalThis.__dailyApprovalTestDb;}};
}
