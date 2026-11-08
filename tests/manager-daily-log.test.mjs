import test from 'node:test';import assert from 'node:assert/strict';import {DatabaseSync} from 'node:sqlite';
import {readManagerDailyLog} from '../app/lib/manager-daily-log.mjs';
import * as access from '../app/lib/access-policy.mjs';
import {enforceRequestOperation} from '../app/lib/access-operations.mjs';
function fixture(){const db=new DatabaseSync(':memory:');db.exec(`CREATE TABLE audit_events(id TEXT PRIMARY KEY,area TEXT,action TEXT,entity_id TEXT,summary TEXT,created_by_name TEXT,created_at TEXT);CREATE TABLE daily_report_reminders(id TEXT,user_id TEXT,report_date TEXT,kind TEXT,status TEXT,attempted_at TEXT,finished_at TEXT,provider TEXT,reason TEXT);CREATE TABLE factory_users(id TEXT,display_name TEXT);CREATE TABLE purchase_request_history(id TEXT,purchase_request_id TEXT,request_no TEXT,action TEXT,comment TEXT,created_by_name TEXT,created_at TEXT);`);const adapter={prepare(q){let args=[];return{bind(...a){args=a;return this},async all(){return{results:db.prepare(q).all(...args)}},async first(){return db.prepare(q).get(...args)||null}}}};return{db,adapter};}
test('daily operational log is Tehran-scoped, redacted, paged stably and read-only',async()=>{const{db,adapter}=fixture();try{
const insert=db.prepare('INSERT INTO audit_events VALUES(?,?,?,?,?,?,?)');insert.run('before','warehouse','move','X','old','مدیر','2026-10-26T20:29:59Z');insert.run('edge','warehouse','move','X','شماره 09123456789 secret=abc','مدیر','2026-10-26T20:30:00Z');insert.run('after','warehouse','move','X','next','مدیر','2026-10-27T20:30:00Z');for(let i=0;i<102;i++)insert.run('a'+String(i).padStart(3,'0'),'warehouse','move','X','ثبت انتقال','مدیر','2026-10-27 12:00:00');
db.exec("INSERT INTO daily_report_reminders VALUES('sms','u','2026-10-27','reminder','failed','2026-10-27T15:00:00Z','2026-10-27T15:00:01Z','private','token=SECRETPAYLOAD');INSERT INTO factory_users VALUES('u','همکار');");
const before=db.prepare('SELECT total_changes() n').get().n;const first=await readManagerDailyLog(adapter,{date:'2026-10-27'});assert.equal(first.rows.length,100);assert.ok(first.nextCursor);const second=await readManagerDailyLog(adapter,{date:'2026-10-27',cursor:first.nextCursor});assert.equal(second.rows.length,4);assert.equal(second.nextCursor,null);const rows=[...first.rows,...second.rows];assert.equal(new Set(rows.map(r=>r.id)).size,104);assert.equal(rows.some(r=>r.id==='audit:before'||r.id==='audit:after'),false);assert.doesNotMatch(JSON.stringify(rows),/09123456789|SECRETPAYLOAD|secret=abc/);assert.ok(rows.some(r=>r.status==='failed'));assert.equal(db.prepare('SELECT total_changes() n').get().n,before);
await assert.rejects(readManagerDailyLog(adapter,{date:'2026-02-30'}));await assert.rejects(readManagerDailyLog(adapter,{date:'2026-10-27',cursor:'[1,2]'}));
}finally{db.close()}});

test('daily log API gives equal access to explicit viewers and keeps hidden modes closed',async()=>{
 const {readFileSync}=await import('node:fs'),vm=await import('node:vm'),ts=await import('typescript');let user,opens=0;
 const actor=(id,canView=1,parentView=1)=>({id,roleTitle:'مدیر',permissions:[{viewId:'admin',canView:parentView},{viewId:'admin:daily-log',canView}]});
 const source=ts.transpileModule(readFileSync(new URL('../app/api/manager-daily-log/route.ts',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,m={exports:{}};
 const mocks={'../../../db/runtime-schema':{getRuntimeD1:()=>{opens++;return{}}},'../../../db/auth':{requireSessionUser:async()=>{if(!user)throw Error('AUTH_REQUIRED');return user},requireRolePermission:async(user,scope,action)=>{if(!access.permissionAllows(user,scope,action))throw Error('ROLE_PERMISSION_DENIED')}},'../../lib/access-policy.mjs':access,'../../lib/daily-work-report.mjs':{tehranDay:()=> '2026-10-27'},'../../lib/manager-daily-log.mjs':{readManagerDailyLog:async()=>({rows:[],nextCursor:null})}};
 vm.runInNewContext(source,{module:m,exports:m.exports,require:id=>mocks[id],Response,URL,Error});const request=(query='')=>new Request('http://test/api/manager-daily-log'+query);
 assert.equal((await m.exports.GET(request())).status,401);
 for(const denied of [{...actor('no-explicit'),permissions:[{viewId:'admin',canView:1}]},actor('usr-milad-zamani',0),actor('delegate',1,0)]){
  user=denied;assert.equal((await m.exports.GET(request())).status,403);assert.equal(opens,0);
 }
 for(const id of ['usr-milad-zamani','delegate']){
  user=actor(id);
  const r=await m.exports.GET(request());
  assert.equal(r.status,200);
  assert.equal(r.headers.get('cache-control'),'private, no-store');
 }
 for(const query of ['?raw=1','?export=1','?print=1','?kind=all&kind=sms'])assert.equal((await m.exports.GET(request(query))).status,400);
 for(const query of ['?purpose=export','?export=1','?purpose=print','?print=1']){
  await assert.rejects(enforceRequestOperation(user,request(query),access.permissionAllows),{code:'ACCESS_OPERATION_DENIED'});
 }
 assert.equal(opens,2);
});


test('purchase-stage attempts appear in manager SMS log with exact outcome and without provider payload',async()=>{
 const {db,adapter}=fixture();try{
 db.exec("CREATE TABLE purchase_stage_reminder_events(id TEXT PRIMARY KEY,claim_key TEXT,request_id TEXT,status TEXT,reason TEXT,created_at TEXT)");
 for(const [i,status] of ['attempted','ambiguous','failed'].entries())db.prepare('INSERT INTO purchase_stage_reminder_events VALUES(?,?,?,?,?,?)').run('E'+i,'private-key','REQ-1',status,'09123456789 token=PRIVATE','2026-10-27T12:00:00Z');
 const before=db.prepare('SELECT total_changes() n').get().n, result=await readManagerDailyLog(adapter,{date:'2026-10-27',kind:'sms'});
 assert.deepEqual(result.rows.map(r=>r.status).sort(),['ambiguous','attempted','failed']);assert.ok(result.rows.every(r=>r.reference==='REQ-1'));
 assert.doesNotMatch(JSON.stringify(result),/09123456789|PRIVATE|private-key/);assert.equal(db.prepare('SELECT total_changes() n').get().n,before);
 }finally{db.close();}
});
