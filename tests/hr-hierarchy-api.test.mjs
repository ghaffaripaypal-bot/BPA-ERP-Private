import {factoryManager} from './fixtures/factory-hr-manager.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import ts from 'typescript';
import {resolveLeaveAccess,canAccessLeavePerson} from '../app/lib/leave-access.mjs';
import {saveWorkRecord} from '../app/lib/personnel-work.mjs';
import {parseReportDate} from '../app/lib/daily-work-report.mjs';
import {todayInTehran} from '../app/lib/factory-integrity.mjs';
import {backfillHrOrgDefaults} from '../app/lib/hr-org.mjs';
import {hrReviewNotificationTarget} from '../app/lib/notification-target.mjs';
import {personalSoundSnapshot} from '../app/lib/personal-sound-events.mjs';
import {applyPublisherReleaseMigrations,releaseMigrations} from '../deployment/node-host/release-migrations.mjs';

const root=new URL('../',import.meta.url),data=s=>'data:text/javascript;base64,'+Buffer.from(s).toString('base64');
const manager='usr-milad-zamani',rostami='usr-0a582200-0';
const people=['PER-HR-001','PER-HR-002','PER-HR-007','PER-HR-008','PER-HR-011','PER-HR-015','PER-SRC-045','FOREIGN'];
let db,actor,beforeBatch,financialGrant,leaveGrant;
const adapter={prepare(sql){let args=[];return {sql,bind(...values){args=values;return this;},async first(){return db.prepare(sql).get(...args)??null;},async all(){return {results:db.prepare(sql).all(...args)};},async run(){return {meta:{changes:db.prepare(sql).run(...args).changes}};}};},async batch(statements){if(beforeBatch&&statements.some(s=>/UPDATE personnel_(?:work_records|leaves)|INSERT INTO personnel_(?:work_records|leaves)/.test(s.sql))){const hook=beforeBatch;beforeBatch=null;hook();}db.exec('BEGIN');try{const results=[];for(const s of statements)results.push(/^\s*(SELECT|PRAGMA)/i.test(s.sql)?await s.all():await s.run());db.exec('COMMIT');return results;}catch(e){db.exec('ROLLBACK');throw e;}}};
globalThis.__hrHierarchy={adapter,get user(){return actor;},can:(v)=>v==='leave'?leaveGrant:financialGrant};
let source=readFileSync(new URL('app/api/payroll/route.ts',root),'utf8')
 .replace('"../../../db"',JSON.stringify(data('export const getD1=()=>globalThis.__hrHierarchy.adapter;')))
 .replace('"../../../db/auth"',JSON.stringify(data(`export const requireSessionUser=async(request)=>{const id=request.headers.get('x-fixture-worker');return id?{...globalThis.__hrHierarchy.user,id}:globalThis.__hrHierarchy.user;};export const hasRolePermission=async(u,v,a='view')=>globalThis.__hrHierarchy.can(v,a);export const requireRolePermission=async(u,v,a)=>{if(!await hasRolePermission(u,v,a))throw Error('ROLE_PERMISSION_DENIED');};`)))
 .replace('"../../../db/audit"',JSON.stringify(data('export const writeAudit=async()=>{};')))
 .replace('"../../../db/personnel-source.mjs"',JSON.stringify(data('export const authoritativePersonnel=[];export const personnelAssemblyEligible=()=>false;')))
 .replace(/(['"])(\.\.\/\.\.\/lib\/[^'"\n]+\.mjs)\1/g,(_,q,p)=>JSON.stringify(new URL(p,new URL('app/api/payroll/route.ts',root)).href));
const api=await import(data(ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText));
const get=async(scope='work')=>api.GET(new Request('http://localhost/api/payroll?scope='+scope));
const post=(payload,scope='leaves')=>api.POST(new Request('http://localhost/api/payroll'+(scope?'?scope='+scope:''),{method:'POST',body:JSON.stringify(payload)}));
const work=(personnelId,extra={})=>({action:'save-work',personnelId,workType:'overtime',workDate:'1405/07/20',startTime:'16:00',endTime:'18:30',notes:'شرح واقعی کارکرد',requestKey:crypto.randomUUID(),...extra});
const leave=personnelId=>({action:'save-leave',personnelId,leaveType:'daily',leaveCategory:'annual',leaveDate:'1405/07/20'});
const setActor=id=>{actor={id,displayName:'نام جعلی رستمی',roleTitle:'مدیر'};};
const snapshot=()=>JSON.stringify([db.prepare('SELECT * FROM personnel_work_records ORDER BY id').all(),db.prepare('SELECT * FROM audit_events ORDER BY id').all(),db.prepare('SELECT * FROM user_notifications ORDER BY id').all()]);
test('factory HR registration grants allow requests outside a personal team without final approval',async()=>{
 await fixture();
 for(const [index,id] of ['FACTORY-1','FACTORY-2'].entries()){
  setActor(id);
  actor.permissions=[{viewId:'leave',canView:1,canRecord:1,canApprove:1},{viewId:'leave:manage-all',canView:1}];
  const leaves=await(await get('leaves')).json();
  assert.equal(leaves.leaveWriteScope.all,true);
  assert.equal(leaves.canManageLeaveEntitlements,false);
  assert.equal(leaves.permissions.canEditLeaves,false);
  assert.equal((await post({...leave('FOREIGN'),leaveDate:index?'1405/07/21':'1405/07/20'})).status,200);
  for(const workType of ['overtime','mission'])assert.equal((await post(work('FOREIGN',{workType}))).status,200);
 }
 assert.equal(db.prepare("SELECT count(*) n FROM personnel_work_records WHERE personnel_id='FOREIGN'").get().n,4);
 actor.permissions.find(row=>row.viewId==='leave').canApprove=0;
 const readOnly=await(await get('work')).json();assert.equal(readOnly.permissions.canRecord,false);
 assert.equal(readOnly.personnel.some(person=>person.id==='FOREIGN'),true);
 assert.equal((await post(work('FOREIGN',{workType:'mission'}))).status,403);
 setActor('unrelated');
 const before=snapshot();
 assert.equal((await post(work('FOREIGN'))).status,403);
 assert.equal(snapshot(),before);
});
async function fixture(){
 db?.close();db=new DatabaseSync(':memory:');beforeBatch=null;financialGrant=false;leaveGrant=true;setActor(manager);
 for(const file of readdirSync(new URL('drizzle/',root)).filter(f=>/^\d{4}_.+\.sql$/.test(f)).sort())db.exec(readFileSync(new URL('drizzle/'+file,root),'utf8'));
 assert.equal((await get('leaves')).status,200);
 const insert=db.prepare('INSERT INTO personnel(id,personnel_no,full_name,agreed_salary,card_no,mobile) VALUES(?,?,?,999999,?,?)');
 for(let i=0;i<people.length;i++)insert.run(people[i],String(i+1),'فرد '+people[i],'PRIVATE-CARD','PRIVATE-PHONE');
 for(const [userId,personnelId] of [[rostami,'PER-HR-001'],['usr-abdoli','PER-HR-002'],['usr-karimi','PER-HR-007'],['employee','PER-HR-008'],['usr-efa5be24-6','PER-HR-011'],['usr-d78c72f4-1','PER-HR-015']])db.prepare('INSERT INTO daily_report_penalty_links(user_id,personnel_id,source) VALUES(?,?,?)').run(userId,personnelId,'approved-test');
 db.exec(`INSERT OR IGNORE INTO factory_users(id,username,display_name,role_title,is_active) VALUES
  ('usr-milad-zamani','owner','مالک','مدیر کارخانه',1),
  ('usr-0a582200-0','rostami','رستمی','مدیر',1),
  ('usr-abdoli','abdoli','عبدلی','آزمون',1),
  ('usr-karimi','karimi','کریمی','آزمون',1),
  ('employee','employee','کارمند','آزمون',1),
  ('usr-azizi','azizi','عزیزی','کمک‌سرپرست تولید',1),
  ('usr-yazdan','yazdan','یزدان','آزمون',1),
  ('usr-efa5be24-6','u11','کاربر','آزمون',1),
  ('usr-d78c72f4-1','u15','کاربر','آزمون',1)`);
 await backfillHrOrgDefaults(adapter);
}

async function aziziFixture(){
 await fixture();
 db.exec("UPDATE personnel SET department='اداری',job_title='اداری'");
 const insert=db.prepare('INSERT INTO personnel(id,personnel_no,full_name,department,job_title,is_active,agreed_salary,card_no,mobile) VALUES(?,?,?,?,?,?,999999,?,?)');
 const rows=[
  ['AZIZI','کلین روم','مونتاژکار',1],['ASSEMBLY','مونتاژ','اپراتور',1],['INJECTION','تزریق','اپراتور تزریق',1],
  ['CLEAN-ASSEMBLY','کلین روم','مونتاژکار',1],['CLEAN-INJECTION','کلین روم','تزریق کار',1],
  ['INACTIVE-ASSEMBLY','مونتاژ','اپراتور',0],['INACTIVE-INJECTION','تزریق','تزریق کار',0],
  ['QC','کلین روم','کنترل کیفیت',1],['SERVICES','کلین روم','خدمات',1],['SUPERVISOR','کلین روم','سرپرست تولید',1],
  ['NEAR-TITLE','کلین روم','تزریق کار ارشد',1],['OTHER-DEPARTMENT','سوله','تزریق کار',1],
 ];
 rows.forEach(([id,department,jobTitle,active],i)=>insert.run(id,String(200+i),'فرد '+id,department,jobTitle,active,'PRIVATE-CARD','PRIVATE-PHONE'));
 db.prepare('INSERT INTO daily_report_penalty_links(user_id,personnel_id,source) VALUES(?,?,?)').run('usr-azizi','AZIZI','approved-test');
}

test('Azizi rosters use exact active assembly and injection classification without exposing other HR data',async()=>{
 await aziziFixture();setActor('usr-azizi');
 for(const scope of ['leaves','work']){const response=await get(scope);assert.equal(response.status,200);const body=await response.json();assert.deepEqual(body.personnel.map(p=>p.id).sort(),['ASSEMBLY','AZIZI','CLEAN-ASSEMBLY','CLEAN-INJECTION','INJECTION']);assert.equal(body.permissions.canRecord,true);assert.doesNotMatch(JSON.stringify(body),/agreedSalary|PRIVATE-|netPay|baseSalary|cardNo/);}
 db.exec("INSERT INTO personnel(id,personnel_no,full_name,department,job_title) VALUES('NEW-INJECTION','250','نام تازه و مستقل','کلین روم','تزریق کار');UPDATE personnel SET job_title='کنترل کیفیت' WHERE id='CLEAN-ASSEMBLY'");
 const access=await resolveLeaveAccess(adapter,actor,true);assert.deepEqual(access.personnelIds.sort(),['ASSEMBLY','AZIZI','CLEAN-INJECTION','INJECTION','NEW-INJECTION']);
 setActor('employee');actor.username='MozhganAzizi';assert.deepEqual((await (await get()).json()).personnel.map(p=>p.id),['PER-HR-008']);
});

test('Azizi can record workforce leave, overtime and mission without financial authority',async()=>{
 await aziziFixture();
 for(const id of ['AZIZI','ASSEMBLY','CLEAN-INJECTION','QC'])assert.equal((await post(work(id,{workType:'mission'}))).status,200);
 setActor('usr-azizi');
 for(const id of ['ASSEMBLY','INJECTION','CLEAN-ASSEMBLY','CLEAN-INJECTION']){assert.equal((await post(leave(id))).status,200);assert.equal((await post(work(id))).status,200);assert.equal((await post(work(id,{workType:'mission'}))).status,200);}
 for(const id of ['QC','SERVICES','SUPERVISOR','INACTIVE-ASSEMBLY','INACTIVE-INJECTION','NEAR-TITLE','OTHER-DEPARTMENT']){assert.equal((await post(leave(id))).status,403);assert.equal((await post(work(id))).status,403);assert.equal((await post(work(id,{workType:'mission'}))).status,403);}
 assert.equal((await post(work('AZIZI',{workType:'mission'}))).status,200);
 const body=await (await get()).json();assert.deepEqual(body.missionPersonnel.map(p=>p.id).sort(),body.personnel.map(p=>p.id).sort());assert.ok(body.rows.filter(r=>r.workType==='mission').every(r=>body.missionPersonnel.some(p=>p.id===r.personnelId)));assert.equal(body.permissions.canEdit,false);assert.equal(body.permissions.canRecordMission,true);assert.doesNotMatch(JSON.stringify(body),/PRIVATE-|Salary|netPay/);
 for(const action of ['save-payroll','save-personnel','save-advance'])assert.equal((await post({action,personnelId:'ASSEMBLY',id:'ASSEMBLY',personnelNo:'FORGED',fullName:'نام جعلی'})).status,403);
 assert.equal(db.prepare('SELECT count(*) n FROM payroll_entries').get().n,0);assert.equal(db.prepare('SELECT count(*) n FROM payroll_advances').get().n,0);assert.equal(db.prepare("SELECT agreed_salary FROM personnel WHERE id='ASSEMBLY'").get().agreed_salary,999999);
});

test('Azizi workforce access fails closed without one unique own mapping',async()=>{
 for(const mode of ['missing','ambiguous','shared']){
  await aziziFixture();
  if(mode==='missing')db.exec("DELETE FROM daily_report_penalty_links WHERE user_id='usr-azizi'");
  if(mode==='ambiguous')db.exec("DROP TABLE daily_report_penalty_links;CREATE TABLE daily_report_penalty_links(user_id TEXT,personnel_id TEXT,source TEXT);INSERT INTO daily_report_penalty_links VALUES('usr-azizi','AZIZI','approved'),('usr-azizi','MISSING','legacy')");
  if(mode==='shared')db.exec("DROP TABLE daily_report_penalty_links;CREATE TABLE daily_report_penalty_links(user_id TEXT,personnel_id TEXT,source TEXT);INSERT INTO daily_report_penalty_links VALUES('usr-azizi','AZIZI','approved'),('other','AZIZI','legacy')");
  setActor('usr-azizi');const access=await resolveLeaveAccess(adapter,actor,true);assert.deepEqual(access.personnelIds,[]);assert.equal(access.canEdit,false);assert.equal((await post(leave('ASSEMBLY'))).status,403);assert.equal((await post(work('ASSEMBLY'))).status,403);assert.equal((await post(work('ASSEMBLY',{workType:'mission'}))).status,403);
 }
});

test('a racing workforce reclassification or archive rolls overtime and mission back before audit and notification',async()=>{
 for(const type of ['overtime','mission'])for(const change of ["department='اداری'","is_active=0"]){await aziziFixture();setActor('usr-azizi');beforeBatch=()=>db.exec(`UPDATE personnel SET ${change} WHERE id='ASSEMBLY'`);const response=await post(work('ASSEMBLY',{workType:type}));assert.equal(response.status,409,await response.clone().text());assert.equal(db.prepare('SELECT count(*) n FROM personnel_work_records').get().n,0);assert.equal(db.prepare('SELECT count(*) n FROM audit_events').get().n,0);assert.equal(db.prepare('SELECT count(*) n FROM user_notifications').get().n,0);}
});

test('a racing workforce reclassification rolls leave create edit and cancellation back',async()=>{
 for(const action of ['save-leave','update-leave','cancel-leave']){
  await aziziFixture();setActor('usr-azizi');let payload=leave('CLEAN-INJECTION');
  if(action!=='save-leave'){assert.equal((await post(payload)).status,200);const row=(await (await get('leaves')).json()).leaves[0];payload={...payload,action,id:row.id,expectedRevision:row.revision,reason:'دلیل معتبر',notes:'اصلاح شرح'};}
  const before=JSON.stringify(db.prepare('SELECT * FROM personnel_leaves').all()),audit=db.prepare('SELECT count(*) n FROM audit_events').get().n,notices=db.prepare('SELECT count(*) n FROM user_notifications').get().n;
  beforeBatch=()=>db.exec("UPDATE personnel SET job_title='کنترل کیفیت' WHERE id='CLEAN-INJECTION'");
  const response=await post(payload);assert.equal(response.status,409,await response.clone().text());assert.equal(JSON.stringify(db.prepare('SELECT * FROM personnel_leaves').all()),before);assert.equal(db.prepare('SELECT count(*) n FROM audit_events').get().n,audit);assert.equal(db.prepare('SELECT count(*) n FROM user_notifications').get().n,notices);
 }
});

test('deleting Azizi own master during preflight invalidates workforce leave and overtime writes',async()=>{
 for(const payload of [leave('ASSEMBLY'),work('ASSEMBLY')]){await aziziFixture();setActor('usr-azizi');beforeBatch=()=>db.exec("DELETE FROM personnel WHERE id='AZIZI'");const response=await post(payload);assert.equal(response.status,409,await response.clone().text());assert.equal(db.prepare('SELECT count(*) n FROM personnel_leaves').get().n,0);assert.equal(db.prepare('SELECT count(*) n FROM personnel_work_records').get().n,0);assert.equal(db.prepare('SELECT count(*) n FROM audit_events').get().n,0);}
});

test('non-string work types cannot bypass the mission permission or create audit and notification rows',async()=>{
 await fixture();setActor('employee');const before=snapshot();
 for(const workType of [['mission'],['overtime'],{value:'mission'}]){const response=await post(work('PER-HR-008',{workType}));assert.equal(response.status,400,await response.clone().text());assert.equal(snapshot(),before);}
});

test('canonical Abdoli and Karimi rosters include only own and approved direct team, with no payroll fields',async()=>{
 await fixture();for(const [id,expected] of [['usr-abdoli',['PER-HR-002','PER-HR-007','PER-HR-011','PER-HR-015']],['usr-karimi',['PER-HR-007','PER-HR-008','PER-HR-011','PER-HR-015','PER-SRC-045']],['employee',['PER-HR-008']]]){
  setActor(id);for(const scope of ['leaves','work']){const response=await get(scope);assert.equal(response.status,200);const body=await response.json();assert.deepEqual(body.personnel.map(p=>p.id).sort(),expected);assert.equal(body.permissions.canRecord,true);assert.doesNotMatch(JSON.stringify(body),/agreedSalary|PRIVATE-|netPay|baseSalary|cardNo/);}
 }
 assert.equal(canAccessLeavePerson({all:false,personnelId:'OLD'},'OLD'),true);
});
test('Abdoli and Karimi register and audit their own leave while team and foreign writes remain denied',async()=>{
 await fixture();setActor('usr-abdoli');for(const id of ['PER-HR-007','PER-HR-011','PER-HR-015'])assert.equal((await post(leave(id))).status,403);
 assert.equal((await post(leave('PER-HR-008'))).status,403);assert.equal((await post(leave('FOREIGN'))).status,403);
 assert.equal(db.prepare('SELECT count(*) n FROM audit_events').get().n,0);
 assert.equal((await post(leave('PER-HR-002'))).status,200);
 setActor('usr-karimi');for(const id of ['PER-SRC-045','PER-HR-008','PER-HR-002'])assert.equal((await post(leave(id))).status,403);
 assert.equal((await post(leave('PER-HR-007'))).status,200);
 // Both registrations must remain pending; each has an audit event.
 assert.deepEqual(db.prepare('SELECT DISTINCT status FROM personnel_leaves').all().map(r=>r.status),['pending_manager']);
 assert.equal(db.prepare('SELECT count(*) n FROM audit_events').get().n,2);
});
test('team work registration remains private in GET and save responses and never changes financial records',async()=>{
 await fixture();for(const id of people)assert.equal((await post(work(id))).status,200);
 setActor('usr-abdoli');const response=await post(work('PER-HR-007'));assert.equal(response.status,200);const body=await response.json();assert.deepEqual(new Set(body.rows.map(r=>r.personnelId)),new Set(['PER-HR-002','PER-HR-007','PER-HR-011','PER-HR-015']));assert.ok(body.rows.every(r=>typeof r.revision==='string'&&r.revision));assert.equal(body.permissions.canEdit,false);assert.equal(body.permissions.canRecordMission,true);assert.doesNotMatch(JSON.stringify(body),/PRIVATE-|Salary|netPay/);
 assert.equal(db.prepare('SELECT count(*) n FROM payroll_entries').get().n,0);assert.equal(db.prepare('SELECT agreed_salary FROM personnel LIMIT 1').get().agreed_salary,999999);
});
test('future leave, mission and individual or group overtime stay pending without applying payroll',async()=>{
 await fixture();
 setActor('usr-abdoli');
 const future=todayInTehran(new Date(Date.now()+7*86400000));
 const person='PER-HR-002';
 assert.equal((await post({...leave(person),leaveDate:future,leaveEndDate:future})).status,200);
 for(const workType of ['mission','overtime']){
  const response=await post(work(person,{workType,workDate:future}));
  assert.equal(response.status,200,await response.text());
 }
 const group=await post({...work('',{workDate:future}),action:'save-work-group',personnelIds:['PER-HR-007','PER-HR-011']});
 assert.equal(group.status,200,await group.text());
 assert.equal(db.prepare("SELECT COUNT(*) n FROM personnel_leaves WHERE leave_date=? AND status='pending_manager'").get(future).n,1);
 assert.equal(db.prepare('SELECT COUNT(*) n FROM personnel_work_records WHERE work_date=?').get(future).n,4);
 assert.equal(db.prepare("SELECT COUNT(*) n FROM personnel_work_approvals WHERE status='pending_manager'").get().n,4);
 assert.equal(db.prepare('SELECT COUNT(*) n FROM payroll_entries').get().n,0);
 assert.equal((await post(work(person,{workDate:'1450/08/31'}))).status,400);
});
test('work dates use one Jalali day for replay, old approvals, overlap and the monthly payslip',async()=>{
 await fixture();
 const approver=factoryManager(db),person='PER-HR-007';
 setActor('usr-abdoli');
 const request=work(person,{workDate:'۱۴۰۵/۰۷/۲۰'});
 assert.equal((await post(request)).status,200);
 const saved=db.prepare('SELECT id,work_date FROM personnel_work_records').get();
 assert.equal(saved.work_date,'1405/07/20');
 assert.equal((await post({...request,workDate:'1405-07-20'})).status,200);
 assert.equal((await post({...request,requestKey:crypto.randomUUID(),workDate:'2026-02-30'})).status,400);
 assert.equal((await post({...request,requestKey:crypto.randomUUID(),workDate:'1405/07/20x'})).status,400);
 // Old clients stored the actual input string even when the day passed validation.
 db.prepare('UPDATE personnel_work_records SET work_date=? WHERE id=?').run('٢٠٢٦-١٠-١٢',saved.id);
 assert.equal((await post(request)).status,200);
 const second=work(person,{workDate:'1405/07/20'});
 assert.equal((await post(second)).status,200);
 db.prepare("INSERT INTO payroll_entries(id,personnel_id,personnel_name,period_label,work_days,base_salary,created_by_name,created_by_user_id) VALUES('example',?,'example','1405/07',30,10000000,'example','example')").run(person);
 actor=approver;
 const decide=async id=>{
  const rows=(await(await get()).json()).rows;
  const row=rows.find(item=>item.id===id);
  assert.equal(row.workDate,'1405/07/20');
  return post({action:'approve-work',id,expectedRevision:row.revision});
 };
 assert.equal((await decide(saved.id)).status,200);
 assert.equal(db.prepare("SELECT overtime_minutes FROM payroll_entries WHERE id='example'").get().overtime_minutes,150);
 const other=db.prepare('SELECT id FROM personnel_work_records WHERE request_key=?').get(second.requestKey);
 assert.equal((await decide(other.id)).status,409);
 // A later recalculation also includes legacy Persian-digit evidence.
 db.prepare('UPDATE personnel_work_records SET work_date=? WHERE id=?').run('۱۴۰۵/۰۷/۲۰',saved.id);
 const {refreshWorkPayroll}=await import('../app/lib/payroll-overtime.mjs');
 db.prepare("UPDATE payroll_entries SET overtime_minutes=0 WHERE id='example'").run();
 await adapter.batch(refreshWorkPayroll(adapter,person,'۱۴۰۵/۰۷/۲۰'));
 assert.equal(db.prepare("SELECT overtime_minutes FROM payroll_entries WHERE id='example'").get().overtime_minutes,150);
});

test('group overtime commits the selected team atomically and replays only the same membership and details',async()=>{
 await fixture();setActor('usr-abdoli');
 const payload={...work(''),action:'save-work-group',personnelIds:['PER-HR-007','PER-HR-002']};
 const before=snapshot();
 assert.equal((await post({...payload,personnelIds:['PER-HR-007','FOREIGN']})).status,403);
 assert.equal((await post({...payload,personnelIds:['PER-HR-007','PER-HR-007']})).status,400);
 assert.equal((await post({...payload,workType:'mission'})).status,400);
 assert.equal(snapshot(),before);
 assert.equal((await post(payload)).status,200);
 const committed=snapshot();
 assert.deepEqual(db.prepare('SELECT personnel_id FROM personnel_work_records ORDER BY personnel_id').all().map(r=>r.personnel_id),['PER-HR-002','PER-HR-007']);
 assert.equal(db.prepare('SELECT count(*) n FROM audit_events').get().n,2);
 assert.equal(db.prepare("SELECT count(*) n FROM user_notifications WHERE user_id=?").get(rostami).n,0);
 assert.equal(db.prepare("SELECT count(*) n FROM personnel_work_approvals WHERE status='pending_manager'").get().n,2);
 assert.equal((await post({...payload,personnelIds:[...payload.personnelIds].reverse()})).status,200);
 assert.equal((await post({...payload,personnelIds:['PER-HR-002']})).status,409);
 assert.equal((await post({...payload,notes:'شرح کارکرد متفاوت'})).status,409);
 assert.equal(snapshot(),committed);
});

test('group receipt is actor scoped and independent users may reuse the same opaque client key',async()=>{
 await fixture();setActor('usr-abdoli');
 const first={...work(''),action:'save-work-group',personnelIds:['PER-HR-007','PER-HR-002']};
 const read=()=>api.GET(new Request('http://localhost/api/payroll?scope=work&groupRequestKey='+first.requestKey));
 assert.equal((await read()).status,404);
 const result=await post(first);assert.equal(result.status,200);
 assert.deepEqual((await result.json()).groupReceipt,{status:'committed',count:2});
 db.prepare("UPDATE personnel_work_records SET request_key=replace(request_key,'group-v2:usr-abdoli:','group:')").run();
 const captured=snapshot();
 assert.deepEqual((await (await read()).json()).groupReceipt,{status:'committed',count:2});
 assert.equal((await post(first)).status,200,'replay the existing pre-upgrade key');
 assert.equal(snapshot(),captured);
 setActor('usr-karimi');
 assert.equal((await read()).status,404);
 const second={...first,personnelIds:['PER-HR-008']};
 assert.equal((await post(second)).status,200);
 assert.deepEqual((await (await read()).json()).groupReceipt,{status:'committed',count:1});
 setActor('usr-abdoli');
 assert.deepEqual((await (await read()).json()).groupReceipt,{status:'committed',count:2});
 const committed=snapshot();
 for(const change of [{startTime:'17:00'},{notes:'شرح متفاوت دریافت'},{personnelIds:['PER-HR-007']}])
  assert.equal((await post({...first,...change})).status,409);
 leaveGrant=false;assert.equal((await read()).status,403);
 assert.equal(snapshot(),committed);
});

test('group writes arriving concurrently with the same opaque key remain independent by actor',async()=>{
 await fixture();setActor('usr-abdoli');
 const first={...work(''),action:'save-work-group',personnelIds:['PER-HR-007','PER-HR-002']};
 const originalBatch=adapter.batch;let queue=Promise.resolve();
 adapter.batch=statements=>{const result=queue.then(()=>originalBatch.call(adapter,statements));queue=result.catch(()=>{});return result;};
 const send=(id,payload)=>api.POST(new Request('http://localhost/api/payroll?scope=work',{method:'POST',headers:{'x-fixture-worker':id},body:JSON.stringify(payload)}));
 try{
  const [a,b]=await Promise.all([send('usr-abdoli',first),send('usr-karimi',{...first,personnelIds:['PER-HR-008']})]);
  assert.equal(a.status,200,await a.clone().text());assert.equal(b.status,200,await b.clone().text());
  assert.deepEqual((await a.json()).groupReceipt,{status:'committed',count:2});
  assert.deepEqual((await b.json()).groupReceipt,{status:'committed',count:1});
  assert.deepEqual(db.prepare("SELECT created_by_user_id AS actor,count(*) n FROM personnel_work_records GROUP BY actor ORDER BY actor").all().map(row=>[row.actor,row.n]),[['usr-abdoli',2],['usr-karimi',1]]);
 }finally{adapter.batch=originalBatch;}
});

test('group overtime rolls back every row when workforce scope changes during the batch',async()=>{
 await aziziFixture();setActor('usr-azizi');
 const payload={...work(''),action:'save-work-group',personnelIds:['ASSEMBLY','INJECTION']},before=snapshot();
 beforeBatch=()=>db.exec("UPDATE personnel SET department='اداری' WHERE id='INJECTION'");
 assert.equal((await post(payload)).status,409);
 assert.equal(snapshot(),before);
});
test('unlinked, ambiguous and shared own links fail closed for overtime and cannot use forged names or legacy Rostami alias',async()=>{
 await fixture();for(const id of ['unlinked','usr-rostami']){setActor(id);const body=await (await get()).json();assert.deepEqual(body.personnel,[]);assert.deepEqual(body.rows,[]);assert.equal(body.permissions.canRecord,false);assert.equal((await post(work('FOREIGN'))).status,403);}
 db.exec(`DROP TABLE daily_report_penalty_links;CREATE TABLE daily_report_penalty_links(user_id TEXT,personnel_id TEXT,source TEXT);INSERT INTO daily_report_penalty_links VALUES('usr-abdoli','PER-HR-002','approved'),('usr-abdoli','PER-HR-007','approved'),('employee','PER-HR-008','approved'),('duplicate','PER-HR-008','approved');`);
 for(const id of ['usr-abdoli','employee']){setActor(id);const body=await (await get()).json();assert.deepEqual(body.personnel,[]);assert.equal(body.permissions.canRecord,false);assert.equal((await post(work('PER-HR-011'))).status,403);}
});
test('scope helper includes only existing team IDs and denies unlinked supervisors',async()=>{
 await fixture();db.exec("DELETE FROM hr_register_grants WHERE personnel_id='PER-SRC-045';DELETE FROM personnel WHERE id='PER-SRC-045'");setActor('usr-karimi');const access=await resolveLeaveAccess(adapter,actor,true);assert.deepEqual(access.personnelIds.sort(),['PER-HR-007','PER-HR-008','PER-HR-011','PER-HR-015']);db.exec("DELETE FROM daily_report_penalty_links WHERE user_id='usr-karimi'");const unlinked=await resolveLeaveAccess(adapter,actor,true);assert.equal(unlinked.canEdit,false);assert.deepEqual(unlinked.personnelIds,[]);
});
test('a second dangling personnel mapping is ambiguous and cannot grant own or team access',async()=>{
 await fixture();db.exec(`DROP TABLE daily_report_penalty_links;CREATE TABLE daily_report_penalty_links(user_id TEXT,personnel_id TEXT,source TEXT);INSERT INTO daily_report_penalty_links VALUES('usr-abdoli','PER-HR-002','approved'),('usr-abdoli','MISSING-MASTER','legacy');`);setActor('usr-abdoli');for(const scope of ['leaves','work']){const body=await (await get(scope)).json();assert.deepEqual(body.personnel,[]);assert.equal(body.permissions.canRecord,false);}assert.equal((await post(work('PER-HR-007'))).status,403);
});
test('leave and overtime grants cannot grant salary writes or personnel editing',async()=>{
 await fixture();setActor('usr-karimi');const before=JSON.stringify(db.prepare('SELECT * FROM personnel ORDER BY id').all());assert.equal((await post({action:'save-payroll',personnelId:'PER-HR-008',periodLabel:'1405/07',baseSalary:999999})).status,403);assert.equal((await post({action:'save-personnel',id:'PER-HR-008',personnelNo:'NEW',fullName:'نام جعل شده'})).status,403);assert.equal(JSON.stringify(db.prepare('SELECT * FROM personnel ORDER BY id').all()),before);assert.equal(db.prepare('SELECT count(*) n FROM payroll_entries').get().n,0);
});
test('denied leave permission remains denied on direct work GET/create/update despite a valid account mapping',async()=>{
 await fixture();const payload=work('PER-HR-008');assert.equal((await post(payload)).status,200);const row=(await (await get()).json()).rows[0],before=snapshot();leaveGrant=false;for(const id of ['employee',rostami]){setActor(id);assert.equal((await get()).status,403);assert.equal((await post(work('PER-HR-008'))).status,403);assert.equal((await post({...payload,action:'update-work',id:row.id,expectedRevision:row.revision,reason:'دلیل معتبر'})).status,403);}assert.equal(snapshot(),before);
});
test('work helper itself rejects foreign and unlinked create and replay after the own mapping changes',async()=>{
 await fixture();setActor('employee');const body=work('PER-HR-008');await saveWorkRecord(adapter,actor,body);await saveWorkRecord(adapter,actor,body);assert.equal(db.prepare('SELECT count(*) n FROM personnel_work_records').get().n,1);
 const before=snapshot();for(const id of ['FOREIGN','PER-HR-007'])await assert.rejects(saveWorkRecord(adapter,actor,work(id)),e=>e.status===403);assert.equal(snapshot(),before);
 db.exec("DELETE FROM daily_report_penalty_links WHERE user_id='employee'");await assert.rejects(saveWorkRecord(adapter,actor,body),e=>e.status===403);
});
test('work request replay is idempotent and rejects payload or actor reuse without extra audit',async()=>{
 await fixture();setActor('usr-karimi');const payload=work('PER-HR-008');assert.equal((await post(payload)).status,200);const before=snapshot();assert.equal((await post(payload)).status,200);assert.equal(snapshot(),before);
 assert.equal((await post({...payload,notes:'شرح متفاوت'})).status,409);setActor('employee');assert.equal((await post(payload)).status,409);assert.equal(snapshot(),before);
});
test('Abdoli can find work from leave and submit personal overtime and mission to the factory manager',async()=>{
 await fixture();
 const reviewer=factoryManager(db);
 setActor('usr-abdoli');
 const leaves=await (await get('leaves')).json();
 assert.equal(leaves.canRecordWork,true);
 const form=await (await get('work')).json();
 assert.equal(form.permissions.canRecordMission,true);
 assert.deepEqual(form.missionPersonnel.map(person=>person.id),['PER-HR-002']);
 for(const workType of ['overtime','mission']){
  assert.equal((await post(work('PER-HR-002',{workType}))).status,200);
 }
 const submitted=db.prepare('SELECT w.work_type, a.status FROM personnel_work_records w JOIN personnel_work_approvals a ON a.work_id=w.id ORDER BY w.work_type').all();
 assert.deepEqual(submitted.map(r=>[r.work_type,r.status]),[['mission','pending_manager'],['overtime','pending_manager']]);
 assert.deepEqual(db.prepare('SELECT user_id FROM user_notifications ORDER BY id').all().map(n=>n.user_id),[reviewer.id,reviewer.id]);
 const before=snapshot();
 assert.equal((await post(work('PER-HR-007',{workType:'mission'}))).status,403);
 assert.equal(snapshot(),before);
});
test('ordinary personnel can submit both own work types but cannot claim a peer mission; manager never reviews own request',async()=>{
 await fixture();
 const reviewer=factoryManager(db);
 for(const [id,person] of [['employee','PER-HR-008'],['usr-karimi','PER-HR-007'],[reviewer.id,'PER-75fb7cb1-b']]){
  setActor(id);if(id===reviewer.id)actor=reviewer;
  const form=await (await get()).json();
  assert.equal(form.permissions.canRecordMission,true);
  for(const workType of ['overtime','mission']){
   assert.equal((await post(work(person,{workType}))).status,200);
   const recipient=db.prepare('SELECT user_id FROM user_notifications ORDER BY rowid DESC LIMIT 1').get();
   assert.equal(recipient.user_id,id===reviewer.id?manager:reviewer.id);
  }
  if(id!==reviewer.id)assert.equal((await post(work('FOREIGN',{workType:'mission'}))).status,403);
 }
 setActor('unlinked');assert.equal((await (await get()).json()).permissions.canRecordMission,false);
 assert.equal((await post(work('FOREIGN',{workType:'mission'}))).status,403);
 setActor('employee');db.prepare('UPDATE personnel SET is_active=0 WHERE id=?').run('PER-HR-008');
 assert.equal((await (await get()).json()).permissions.canRecordMission,false);
 assert.equal((await post(work('PER-HR-008',{workType:'mission'}))).status,403);
});

test('direct registration credits first review, delegates go to the chart reviewer, and only the final manager confirms',async()=>{
 await aziziFixture();
 const reviewer=factoryManager(db);
 reviewer.permissions=reviewer.permissions.filter(item=>item.viewId==='leave');
 db.exec(`INSERT INTO personnel(id,personnel_no,full_name) VALUES('YAZDAN','9701','همکار مصنوعی');
   INSERT INTO daily_report_penalty_links(user_id,personnel_id,source) VALUES('usr-yazdan','YAZDAN','test');
   UPDATE hr_positions SET parent_id='POS-FACTORY-MANAGER' WHERE id='POS-PER-HR-002';`);
 assert.equal((await get('leaves')).status,200);
 db.exec("UPDATE hr_positions SET parent_id='POS-PER-HR-002' WHERE id='POS-CLEAN-ASSEMBLY'");
 db.exec("UPDATE hr_positions SET parent_id='POS-FACTORY-MANAGER' WHERE id='POS-PER-HR-011'");
 const person='CLEAN-ASSEMBLY';
 db.exec(`INSERT INTO factory_users(id,username,display_name,role_title,is_active)
   VALUES('hr-own-person','hr-own-test','نیروی مصنوعی','آزمون',1);
   INSERT INTO daily_report_penalty_links(user_id,personnel_id,source) VALUES('hr-own-person','CLEAN-ASSEMBLY','test');`);
 setActor('hr-own-person');
 assert.equal((await post({...leave(person),leaveDate:'1405/07/26'})).status,200);
 for(const workType of ['overtime','mission'])assert.equal((await post(work(person,{workType}))).status,200);
 assert.equal(db.prepare("SELECT COUNT(*) AS n FROM personnel_work_approvals WHERE status='pending_supervisor'").get().n,2);

 actor=reviewer; // Deliberately no attendance link and no global workforce grant.
 const roster=await(await get('leaves')).json();
 assert.ok(roster.teamPersonnel.some(candidate=>candidate.id===person));
 assert.ok(roster.teamPersonnel.some(candidate=>candidate.id==='PER-HR-011'));
 assert.ok(!roster.teamPersonnel.some(candidate=>candidate.id==='FOREIGN'));
 assert.ok(!roster.leaveWriteScope.personnelIds.includes('FOREIGN'));
 assert.ok(roster.leaveWriteScope.personnelIds.includes(person));
 assert.deepEqual(Object.keys(roster.teamPersonnel[0]).sort(),['department','fullName','id','jobTitle','personnelNo']);
 assert.equal((await post(leave('PER-HR-011'))).status,200);
 assert.equal(db.prepare("SELECT status FROM personnel_leaves WHERE personnel_id='PER-HR-011'").get().status,'pending_manager');
 assert.equal((await post({...leave(person),leaveDate:'1405/07/21'})).status,200);
 const mgrFiled=db.prepare("SELECT id,status FROM personnel_leaves WHERE personnel_id=? AND leave_date='1405/07/21'").get(person);
 assert.equal(mgrFiled.status,'pending_supervisor');
 for(const [index,delegate] of ['usr-azizi','usr-yazdan'].entries()){
   setActor(delegate);
   assert.equal((await post({...leave(person),leaveDate:'1405/07/'+(22+index)})).status,200);
   assert.equal((await post(leave('QC'))).status,403);
 }
 setActor('usr-yazdan');
 assert.equal((await post(work(person,{workType:'mission'}))).status,403);
 setActor('usr-abdoli');actor.roleTitle='آزمون';
 assert.equal((await post({...leave(person),leaveDate:'1405/07/24'})).status,200);
 assert.equal((await post({...leave(person),leaveCategory:'absence',leaveDate:'1405/07/25'})).status,200);
 for(const workType of ['overtime','mission'])assert.equal((await post(work(person,{workType}))).status,200);
 assert.equal((await post(work('FOREIGN',{workType:'mission'}))).status,403);
 const statuses=db.prepare('SELECT leave_date,status FROM personnel_leaves WHERE personnel_id=? ORDER BY leave_date').all(person);
 assert.deepEqual(statuses.map(x=>[x.leave_date,x.status]),[
   ['1405/07/21','pending_supervisor'],['1405/07/22','pending_supervisor'],['1405/07/23','pending_supervisor'],
   ['1405/07/24','pending_manager'],['1405/07/25','registered'],['1405/07/26','pending_supervisor'],
 ]);
 const credited=db.prepare(`SELECT a.supervisor_user_id AS reviewer,a.supervisor_approved_at AS reviewedAt
   FROM personnel_leave_approvals a JOIN personnel_leaves l ON l.id=a.leave_id WHERE l.leave_date='1405/07/24'`).get();
 assert.equal(credited.reviewer,'usr-abdoli');assert.ok(credited.reviewedAt);
 assert.equal(db.prepare("SELECT COUNT(*) AS n FROM personnel_work_approvals WHERE status='pending_manager' AND supervisor_user_id='usr-abdoli' AND supervisor_approved_at<>''").get().n,2);
 const open=await (await get('leaves')).json();
 const pending=open.leaves.find(row=>row.id===mgrFiled.id);
 assert.ok(pending.canReview);
 const notice=db.prepare('SELECT dedupe_key AS dedupeKey,created_at AS createdAt,target_view AS targetView FROM user_notifications WHERE dedupe_key=?')
   .get('leave-review:'+mgrFiled.id+':usr-abdoli');
 assert.ok(notice);
 assert.equal((await personalSoundSnapshot(adapter,actor,[notice],async (view,action)=>view==='leave'&&action==='view')).events.length,1);
 assert.equal((await post({action:'approve-leave',id:mgrFiled.id,expectedRevision:pending.revision})).status,200);
 assert.equal(db.prepare('SELECT status FROM personnel_leaves WHERE id=?').get(mgrFiled.id).status,'pending_manager');
 const finalNotice=db.prepare('SELECT dedupe_key AS dedupeKey,created_at AS createdAt,target_view AS targetView FROM user_notifications WHERE dedupe_key=?')
   .get('leave-final:'+mgrFiled.id+':'+reviewer.id);
 assert.ok(finalNotice);
 actor=reviewer;
 assert.equal((await personalSoundSnapshot(adapter,actor,[finalNotice],async (view,action)=>view==='leave'&&['view','approve'].includes(action))).events.length,1);
 const final= (await (await get('leaves')).json()).leaves.find(row=>row.id===mgrFiled.id);
 assert.equal((await post({action:'approve-leave',id:mgrFiled.id,expectedRevision:final.revision})).status,200);
 assert.equal(db.prepare('SELECT status FROM personnel_leaves WHERE id=?').get(mgrFiled.id).status,'registered');
});

test('per-person acting supervision is editable with both admin grants, rejects cycles and cannot leak a stale write',async()=>{
 await aziziFixture();
 const reviewer=factoryManager(db);
 assert.equal((await get('leaves')).status,200);
 db.exec("UPDATE hr_positions SET parent_id='POS-FACTORY-MANAGER' WHERE id='POS-PER-HR-002'; UPDATE hr_positions SET parent_id='POS-PER-HR-002' WHERE id='POS-QC'");
 const scope='personnel-supervision&personnelId=QC';
 const assignment={action:'save-personnel-supervision',personnelId:'QC',directSupervisorUserId:'',actingSupervisorUserId:'usr-karimi',expectedRevision:0};
 setActor(manager);financialGrant=false;
 assert.equal((await get(scope)).status,403);
 assert.equal((await post(assignment)).status,403);
 financialGrant=true;
 assert.equal((await(await get(scope)).json()).supervision.revision,0);
 const edited=await post(assignment);assert.equal(edited.status,200,await edited.clone().text());
 const result=await edited.json();assert.equal(result.supervision.revision,1);assert.equal(result.supervision.actingSupervisorUserId,'usr-karimi');
 assert.doesNotMatch(JSON.stringify(result),/PRIVATE-|cardNo|agreedSalary/);
 assert.equal((await post({...assignment,actingSupervisorUserId:'usr-abdoli'})).status,409);
 // A chart parent/holder cannot report to their assigned child position.
 db.prepare("INSERT INTO factory_users(id,username,display_name,role_title,is_active) VALUES('qc-account','qc-test','آزمون','آزمون',1)").run();
 db.prepare("INSERT INTO daily_report_penalty_links(user_id,personnel_id,source) VALUES('qc-account','QC','test')").run();
 assert.equal((await post({...assignment,personnelId:'PER-HR-002',actingSupervisorUserId:'qc-account'})).status,400);
 setActor('usr-karimi');actor.roleTitle='آزمون';financialGrant=false;
 assert.ok((await (await get('leaves')).json()).teamPersonnel.some(person=>person.id==='QC'));
 assert.equal((await post(leave('QC'))).status,200);
 const firstApproval=db.prepare("SELECT supervisor_user_id AS id FROM personnel_leave_approvals a JOIN personnel_leaves l ON l.id=a.leave_id WHERE l.personnel_id='QC'").get();
 assert.equal(firstApproval.id,'usr-karimi');
 const before=snapshot();
 beforeBatch=()=>db.exec("UPDATE personnel_supervision_overrides SET acting_supervisor_user_id='usr-abdoli',revision=2 WHERE personnel_id='QC'");
 assert.equal((await post(work('QC',{workType:'mission'}))).status,409);
 assert.equal(snapshot(),before);
 setActor('usr-karimi');assert.equal((await post(work('QC',{workType:'mission'}))).status,403);
 actor=reviewer;assert.equal((await post(work('QC',{workType:'mission'}))).status,200);
});
test('existing mission scope is preserved; overtime grant never authorizes missions',async()=>{
 await fixture();db.exec("UPDATE personnel SET department='اداری',job_title='اداری' WHERE id='PER-HR-007'");setActor('usr-karimi');assert.equal((await post(work('PER-HR-008',{workType:'mission'}))).status,403);
 db.prepare('INSERT INTO daily_report_penalty_links(user_id,personnel_id,source) VALUES(?,?,?)').run('usr-azizi','FOREIGN','approved-test');
 setActor('usr-azizi');let body=await (await get()).json();assert.equal(body.permissions.canRecordMission,true);assert.equal((await post(work('FOREIGN',{workType:'mission'}))).status,200);assert.equal((await post(work('PER-HR-007',{workType:'mission'}))).status,403);
 for(const id of [manager,rostami]){setActor(id);body=await (await get()).json();assert.equal(body.permissions.canEdit,true);assert.equal(body.permissions.canRecordMission,true);assert.equal(body.personnel.length,people.length);assert.equal((await post(work('PER-HR-007',{workType:'mission'}))).status,200);}
});
test('factory manager can register for an override-only HR subtree without changing the general chart',async()=>{
 await fixture();
 const reviewer=factoryManager(db);
 const save=db.prepare('INSERT INTO personnel_supervision_overrides(personnel_id,direct_supervisor_user_id,acting_supervisor_user_id,updated_by_user_id,revision) VALUES(?,?,?,?,1)');
 save.run('PER-HR-002',reviewer.id,null,manager);
 save.run('FOREIGN',null,'usr-abdoli',manager);
 save.run('PER-HR-008','usr-abdoli','usr-karimi',manager);
 save.run('PER-HR-007','employee',null,manager);
 const chart=JSON.stringify(db.prepare('SELECT * FROM hr_positions ORDER BY id').all());
 actor={...reviewer,permissions:reviewer.permissions.filter(row=>row.viewId==='leave')};
 let team=(await (await get('leaves')).json()).teamPersonnel.map(person=>person.id);
 assert.ok(team.includes('FOREIGN'));
 assert.ok(!team.includes('PER-HR-008'));
 assert.ok(!team.includes('PER-HR-007'));
 assert.equal((await post(leave('FOREIGN'))).status,200);
 for(const workType of ['overtime','mission']) assert.equal((await post(work('FOREIGN',{workType}))).status,200);
 assert.equal((await post(leave('PER-HR-008'))).status,403);
 assert.equal(JSON.stringify(db.prepare('SELECT * FROM hr_positions ORDER BY id').all()),chart);
 db.exec("UPDATE factory_users SET is_active=0 WHERE id='usr-abdoli'");
 team=(await (await get('leaves')).json()).teamPersonnel.map(person=>person.id);
 assert.ok(!team.includes('FOREIGN'));
 assert.equal((await post(work('FOREIGN'))).status,403);
});
test('Rostami and manager can edit work with revision and reason while creator and prior audit remain immutable',async()=>{
 await fixture();setActor('usr-abdoli');assert.equal((await post(work('PER-HR-007'))).status,200);let row=(await (await get()).json()).rows[0];const original=db.prepare('SELECT * FROM personnel_work_records WHERE id=?').get(row.id);
 for(const id of [rostami,manager]){setActor(id);const response=await post({...work('PER-HR-015'),action:'update-work',id:row.id,expectedRevision:row.revision,reason:'اصلاح ساعت با بررسی سابقه',endTime:id===rostami?'19:00':'19:30'});assert.equal(response.status,200,JSON.stringify(await response.clone().json()));row=(await response.json()).rows.find(r=>r.id===row.id);}
 const saved=db.prepare('SELECT * FROM personnel_work_records WHERE id=?').get(row.id);assert.equal(saved.created_by_user_id,original.created_by_user_id);assert.equal(saved.created_by_name,original.created_by_name);assert.equal(saved.created_at,original.created_at);assert.equal(saved.request_key,original.request_key);assert.equal(saved.minutes,210);
 const history=db.prepare("SELECT * FROM audit_events WHERE action='update_work' ORDER BY rowid").all();assert.equal(history.length,2);assert.match(history[0].summary,/اصلاح ساعت/);assert.equal(JSON.parse(history[0].before_data).personnelId,'PER-HR-007');assert.equal(JSON.parse(history[0].after_data).personnelId,'PER-HR-015');assert.equal(db.prepare('SELECT count(*) n FROM payroll_entries').get().n,0);
});
test('work edits require global actor, explicit reason and current revision',async()=>{
 await fixture();setActor('employee');assert.equal((await post(work('PER-HR-008'))).status,200);const row=(await (await get()).json()).rows[0],payload={...work('PER-HR-008'),action:'update-work',id:row.id,expectedRevision:row.revision,reason:'اصلاح شرح'};const before=snapshot();assert.equal((await post(payload)).status,403);setActor('usr-abdoli');assert.equal((await post(payload)).status,403);setActor(rostami);assert.equal((await post({...payload,reason:''})).status,400);assert.equal((await post({...payload,expectedRevision:''})).status,409);assert.equal((await post({...payload,expectedRevision:'stale'})).status,409);assert.equal(snapshot(),before);
});
test('only the creator or the assigned reviewer can edit a pending leave or overtime request without changing its beneficiary',async()=>{
 await fixture();const reviewer=factoryManager(db);const person='PER-HR-008';
 setActor('employee');actor.roleTitle='آزمون';
 db.exec("UPDATE hr_positions SET parent_id='POS-FACTORY-MANAGER' WHERE id='POS-PER-HR-008'");
 assert.equal((await post(leave(person))).status,200);
 assert.equal((await post(work(person))).status,200);
 for(const [scope,field,action,terms,table] of [
  ['leaves','leaves','edit-leave-request',{leaveType:'daily',leaveCategory:'annual',leaveDate:'1405/07/21',leaveEndDate:'1405/07/21'},'personnel_leaves'],
  ['work','rows','edit-overtime-request',{workDate:'1405/07/21',startTime:'16:00',endTime:'19:00'},'personnel_work_records'],
 ]){
  setActor('employee');actor.roleTitle='آزمون';
  const row=(await(await get(scope)).json())[field][0];
  assert.equal(row.status,'pending_manager');
  const input={action,id:row.id,expectedRevision:row.revision,reason:'اصلاح ثبت قبلی',notes:'شرح اصلاح‌شده',...terms};
  setActor('usr-abdoli');actor.roleTitle='آزمون';
  assert.equal((await post(input)).status,403);
  actor=reviewer;
  assert.equal((await(await get(scope)).json())[field].find(item=>item.id===row.id).canEditRequest,true);
  assert.equal((await post({...input,personnelId:'PER-HR-015'})).status,400);
  assert.equal((await post(input)).status,200);
  setActor('employee');actor.roleTitle='آزمون';
  assert.equal((await post(input)).status,409);
  const updated=(await(await get(scope)).json())[field].find(item=>item.id===row.id);
  assert.equal(updated.canEditRequest,true);
  assert.equal((await post({...input,expectedRevision:updated.revision,reason:'',notes:'شرح اصلاح‌شده توسط ثبت‌کننده'})).status,200);
  assert.equal(db.prepare(`SELECT personnel_id AS person,created_by_user_id AS creator FROM ${table} WHERE id=?`).get(row.id).person,person);
  assert.equal(db.prepare(`SELECT created_by_user_id AS creator FROM ${table} WHERE id=?`).get(row.id).creator,'employee');
  assert.deepEqual(db.prepare(`SELECT created_by_user_id AS id FROM audit_events WHERE entity_id=? AND action=? ORDER BY rowid`).all(row.id,action.replaceAll('-','_')).map(item=>item.id),[reviewer.id,'employee']);
 }
 assert.equal(db.prepare('SELECT count(*) n FROM payroll_entries').get().n,0);
});
test('leave edit keeps the ordinary complete payroll response and never leaks payroll to an approver-only scope',async()=>{
 await fixture();const reviewer=factoryManager(db);const person='PER-HR-008';
 db.exec("UPDATE hr_positions SET parent_id='POS-FACTORY-MANAGER' WHERE id='POS-PER-HR-008'");
 setActor('employee');actor.roleTitle='آزمون';assert.equal((await post(leave(person))).status,200);
 const row=(await(await get('leaves')).json()).leaves[0];
 const input={action:'edit-leave-request',id:row.id,expectedRevision:row.revision,
   leaveDate:'1405/07/21',leaveType:'daily',leaveCategory:'annual',notes:'شرح اصلاح'};
 financialGrant=true;
 const full=await post(input,'');assert.equal(full.status,200,await full.clone().text());
 const payroll=await full.json();
 assert.ok(Array.isArray(payroll.payrollEntries));
 assert.ok(Array.isArray(payroll.advances));
 assert.equal(payroll.permissions.canManage,true);
 const edited=payroll.leaves.find(item=>item.id===row.id);
 assert.equal(edited.canEditRequest,true);
 assert.equal(edited.leaveDate,'1405/07/21');
 financialGrant=false;actor=reviewer;
 const scoped=await post({...input,expectedRevision:edited.revision,notes:'شرح بررسی'},'');
 assert.equal(scoped.status,200,await scoped.clone().text());
 assert.equal('payrollEntries' in await scoped.json(),false);
});
test('approved leave and overtime amendments preserve the effective original until both reviewers finish',async()=>{
 await fixture();const reviewer=factoryManager(db);const person='PER-HR-008';
 db.exec(`UPDATE hr_positions SET parent_id='POS-FACTORY-MANAGER' WHERE id='POS-PER-HR-002';
   UPDATE hr_positions SET parent_id='POS-PER-HR-002' WHERE id='POS-PER-HR-008';
   INSERT INTO payroll_entries(id,period_label,personnel_id,personnel_name,base_salary,work_days,gross_pay,net_pay,created_by_user_id,created_by_name)
     VALUES('TEST-PAY','1405/07','PER-HR-008','پرسنل آزمایشی',576000,30,576000,576000,'TEST','آزمون');`);
 const asCreator=()=>{setActor('employee');actor.roleTitle='آزمون';};
 const asSupervisor=()=>{setActor('usr-abdoli');actor.roleTitle='آزمون';};
 for(const scenario of [
   {kind:'leave',scope:'leaves',field:'leaves',seed:leave(person),beforeDate:'1405/07/20',afterDate:'1405/07/21',
     fields:{leaveType:'daily',leaveCategory:'annual',leaveDate:'1405/07/21',leaveEndDate:'1405/07/22',notes:'شرح اصلاح'},
     dateField:'leaveDate',approve:'approve-leave',auditType:'personnel_leave'},
   {kind:'overtime',scope:'work',field:'rows',seed:work(person),beforeDate:'1405/07/20',afterDate:'1405/07/21',
     fields:{workDate:'1405/07/21',startTime:'16:00',endTime:'19:00',notes:'شرح اصلاح'},
     dateField:'workDate',approve:'approve-work',auditType:'personnel_work'},
 ]){
   const {kind,scope,field,seed,beforeDate,afterDate,fields,dateField,approve,auditType}=scenario;
   const lookup=async(id)=>(await (await get(scope)).json())[field].find(row=>!id||id===row.id);
   asCreator();assert.equal((await post(seed)).status,200);
   const id=(await lookup()).id;
   asSupervisor();
   let row=await lookup(id);
   assert.equal(row.status,'pending_supervisor');
   assert.equal((await post({action:approve,id,expectedRevision:row.revision})).status,200);
   actor=reviewer;
   row=await lookup(id);
   assert.equal(row.status,'pending_manager');
   assert.equal((await post({action:approve,id,expectedRevision:row.revision})).status,200);
   asCreator();
   row=await lookup(id);
   assert.equal(row.status,'registered');
   assert.equal(row.canEditRequest,true);
   const auditCount=()=>db.prepare('SELECT count(*) n FROM audit_events WHERE entity_type=? AND entity_id=?').get(auditType,id).n;
   const effectivePayroll=()=>db.prepare("SELECT overtime_minutes, overtime_amount FROM payroll_entries WHERE id='TEST-PAY'").get();
   const originalPayroll=effectivePayroll();
   if(kind==='overtime')assert.deepEqual({...originalPayroll},{overtime_minutes:150,overtime_amount:10500});
   const originalAudits=auditCount();
   const input={action:'edit-'+kind+'-request',id,expectedRevision:row.revision,reason:'اصلاح شرح و زمان',...fields};
   assert.equal((await post({...input,reason:''})).status,400);
   actor=reviewer;
   assert.equal((await lookup(id)).canEditRequest,true);
   asSupervisor();
   assert.equal((await lookup(id)).canEditRequest,true);
   let response=await post(input);
   assert.equal(response.status,200,await response.text());
   row=await lookup(id);
   assert.equal(row.amendment.status,'pending_supervisor');
   assert.equal(row.amendment.canReview,true);
   assert.equal(row.canEditRequest,false);
   assert.equal(row.revision,input.expectedRevision);
   assert.equal(row[dateField],beforeDate);
   assert.deepEqual(effectivePayroll(),originalPayroll);
   assert.equal(auditCount(),originalAudits+1);
   asCreator();
   assert.equal((await post(input)).status,409);
   const initial=(await lookup(id)).amendment;
   const decide={action:'approve-'+kind+'-amendment',id,amendmentId:initial.id,expectedRevision:initial.revision};
   assert.equal((await post(decide)).status,403);
   assert.equal((await post({...decide,action:'reject-'+kind+'-amendment',reason:'تلاش نامجاز'})).status,403);
   const noticeKey='hr-amendment:'+kind+':'+id+':'+initial.id+':usr-abdoli';
   assert.equal(db.prepare('SELECT user_id FROM user_notifications WHERE dedupe_key=? AND is_read=0')
     .get(noticeKey).user_id,'usr-abdoli');
   assert.deepEqual(hrReviewNotificationTarget(noticeKey,'usr-abdoli'),{id,section:scope});
   assert.equal(hrReviewNotificationTarget(noticeKey,'employee'),null);
   asSupervisor();assert.equal((await post(decide)).status,200);
   actor=reviewer;
   row=await lookup(id);
   assert.equal(row.amendment.status,'pending_manager');
   assert.equal(row.amendment.canReview,true);
   assert.equal(row[dateField],beforeDate);
   assert.deepEqual(effectivePayroll(),originalPayroll);
   assert.equal((await post(decide)).status,409);
   response=await post({...decide,expectedRevision:row.amendment.revision});
   assert.equal(response.status,200,await response.text());
   asCreator();
   row=await lookup(id);
   assert.equal(row.amendment.status,'approved');
   assert.equal(row[dateField],afterDate);
   assert.equal(row.status,'registered');
   assert.notEqual(row.revision,input.expectedRevision);
   assert.equal(auditCount(),originalAudits+3);
   if(kind==='overtime')assert.deepEqual({...effectivePayroll()},{overtime_minutes:180,overtime_amount:12600});
   else assert.equal(row.durationDays,2);
 }
});
test('approved request edits preserve posted report excusals and payroll components with no calculation basis',async()=>{
 await fixture();const reviewer=factoryManager(db);const person='PER-HR-008';
 db.exec("UPDATE hr_positions SET parent_id='POS-FACTORY-MANAGER' WHERE id='POS-PER-HR-008'");
 setActor('employee');actor.roleTitle='آزمون';
 assert.equal((await post(leave(person))).status,200);
 assert.equal((await post(work(person))).status,200);
 actor=reviewer;
 const leaveRow=(await(await get('leaves')).json()).leaves[0],workRow=(await(await get()).json()).rows[0];
 assert.equal((await post({action:'approve-leave',id:leaveRow.id,expectedRevision:leaveRow.revision})).status,200);
 assert.equal((await post({action:'approve-work',id:workRow.id,expectedRevision:workRow.revision})).status,200);
 const effectiveLeave=(await(await get('leaves')).json()).leaves[0],effectiveWork=(await(await get()).json()).rows[0];
 db.prepare(`INSERT INTO daily_report_penalties(id,user_id,personnel_id,report_date,period_label,ordinal,amount_rial,status,created_at)
   VALUES('SYNTHETIC-EXCUSED','employee',?,?,'1405/07',1,100,'excused_leave',CURRENT_TIMESTAMP)`).run(person,parseReportDate(effectiveLeave.leaveDate));
 const invalidLeave=await post({action:'edit-leave-request',id:effectiveLeave.id,expectedRevision:effectiveLeave.revision,reason:'تغییر تاریخ',
   leaveDate:'1405/07/21',leaveType:'daily',leaveCategory:'annual',notes:''});
 assert.equal(invalidLeave.status,409);
 assert.match((await invalidLeave.json()).error,/معافیت/);
 db.exec(`INSERT INTO payroll_entries(id,period_label,personnel_id,personnel_name,overtime_minutes,overtime_amount,created_by_user_id,created_by_name)
   VALUES('SYNTHETIC-HOLD','1405/07','PER-HR-008','فرد آزمایشی',150,99000,'TEST','آزمون');`);
 const invalidWork=await post({action:'edit-overtime-request',id:effectiveWork.id,expectedRevision:effectiveWork.revision,reason:'تغییر ساعت',
   workDate:effectiveWork.workDate,startTime:'16:00',endTime:'19:00',notes:effectiveWork.notes});
 assert.equal(invalidWork.status,409);
 assert.match((await invalidWork.json()).error,/مبنا/);
 assert.equal(db.prepare('SELECT count(*) n FROM hr_request_amendments').get().n,0);
 assert.equal(db.prepare("SELECT overtime_amount FROM payroll_entries WHERE id='SYNTHETIC-HOLD'").get().overtime_amount,99000);
 assert.equal(db.prepare("SELECT status FROM daily_report_penalties WHERE id='SYNTHETIC-EXCUSED'").get().status,'excused_leave');
});
test('rejected amendment and racing changes keep the approved overtime and original approval evidence',async()=>{
 await fixture();const reviewer=factoryManager(db);const person='PER-HR-008';
 db.exec("UPDATE hr_positions SET parent_id='POS-FACTORY-MANAGER' WHERE id='POS-PER-HR-008'");
 setActor('employee');actor.roleTitle='آزمون';assert.equal((await post(work(person))).status,200);
 let row=(await(await get()).json()).rows[0];
 actor=reviewer;
 assert.equal((await post({action:'approve-work',id:row.id,expectedRevision:row.revision})).status,200);
 row=(await(await get()).json()).rows[0];assert.equal(row.canEditRequest,true);
 const id=row.id;
 const input={action:'edit-overtime-request',id,expectedRevision:row.revision,reason:'اصلاح زمان ثبت',workDate:row.workDate,startTime:'16:00',endTime:'19:00',notes:row.notes};
 const evidence=()=>db.prepare('SELECT * FROM personnel_work_approvals WHERE work_id=?').get(id);
 const original=evidence();
 assert.equal((await post(input)).status,200);
 row=(await(await get()).json()).rows[0];
 const decide={id,amendmentId:row.amendment.id,expectedRevision:row.amendment.revision};
 // An organizational change must not let one account approve both stages.
 const supervisor=db.prepare('UPDATE hr_request_amendments SET supervisor_user_id=? WHERE id=?');
 supervisor.run(reviewer.id,decide.amendmentId);
 assert.equal((await post({...decide,action:'approve-overtime-amendment'})).status,409);
 supervisor.run('',decide.amendmentId);
 beforeBatch=()=>db.prepare("UPDATE personnel_work_records SET notes='ویرایش هم‌زمان' WHERE id=?").run(id);
 assert.equal((await post({...decide,action:'approve-overtime-amendment'})).status,409);
 assert.equal(db.prepare("SELECT status FROM hr_request_amendments WHERE id=?").get(decide.amendmentId).status,'pending_manager');
 assert.equal((await post({...decide,action:'reject-overtime-amendment',reason:'رد پس از تطبیق'})).status,200);
 assert.equal((await post({...decide,action:'reject-overtime-amendment',reason:'رد تکراری'})).status,409);
 row=(await(await get()).json()).rows[0];
 assert.equal(row.amendment.rejectionReason,'رد پس از تطبیق');
 assert.equal(row.amendment.status,'rejected');
 assert.equal(row.minutes,150);
 assert.equal(row.canEditRequest,true);
 assert.deepEqual(evidence(),original);
 assert.equal(db.prepare("SELECT COUNT(*) n FROM audit_events WHERE entity_id=? AND action='approve_work'").get(id).n,1);
});
test('atomic work edit rejects a racing change and rolls back audit failure without losing original history',async()=>{
 for(const mode of ['race','audit']){await fixture();assert.equal((await post(work('FOREIGN'))).status,200);const row=(await (await get()).json()).rows[0];setActor(rostami);if(mode==='race')beforeBatch=()=>db.exec("UPDATE personnel_work_records SET notes='تغییر همزمان'");else db.exec("CREATE TRIGGER fail_work_audit BEFORE INSERT ON audit_events BEGIN SELECT RAISE(ABORT,'LOCAL_AUDIT_FAILURE');END");
  const response=await post({...work('PER-HR-007'),action:'update-work',id:row.id,expectedRevision:row.revision,reason:'اصلاح آزمون',endTime:'19:00'});assert.equal(response.status,mode==='race'?409:500);const saved=db.prepare('SELECT * FROM personnel_work_records').get();assert.equal(saved.personnel_id,'FOREIGN');assert.equal(saved.end_time,'18:30');assert.equal(saved.notes,mode==='race'?'تغییر همزمان':'شرح واقعی کارکرد');assert.equal(db.prepare('SELECT count(*) n FROM audit_events').get().n,1);
 }
});
test('work date, elapsed duration and notes validations reject invalid records with no side effects',async()=>{
 await fixture();setActor('employee');const before=snapshot();for(const extra of [{workDate:'1405/13/01'},{endTime:'15:00'},{startTime:'25:00'},{notes:''},{workType:'salary'}])assert.equal((await post(work('PER-HR-008',extra))).status,400);assert.equal(snapshot(),before);
});
test('scope changed during work preflight cannot authorize a stale create or replay',async()=>{
 await fixture();setActor('employee');beforeBatch=()=>db.exec("DELETE FROM daily_report_penalty_links WHERE user_id='employee'");const response=await post(work('PER-HR-008'));assert.equal(response.status,409);assert.equal(db.prepare('SELECT count(*) n FROM personnel_work_records').get().n,0);assert.equal(db.prepare('SELECT count(*) n FROM audit_events').get().n,0);
});
test('concurrent identical work retries produce exactly one record and mismatched retry conflicts',async()=>{
 for(const changed of [false,true]){await fixture();setActor('employee');const payload=work('PER-HR-008');beforeBatch=()=>{db.prepare(`INSERT INTO personnel_work_records(id,personnel_id,personnel_name,work_type,work_date,start_time,end_time,minutes,notes,request_key,created_by_user_id,created_by_name) VALUES('RACE',?,'فرد PER-HR-008','overtime',?,?,?,150,?,?,?,?)`).run(payload.personnelId,payload.workDate,payload.startTime,payload.endTime,changed?'محتوای رقیب':payload.notes,payload.requestKey,actor.id,actor.displayName);db.exec("INSERT INTO audit_events(id,area,action,entity_type,entity_id,summary,created_by_user_id,created_by_name) VALUES('RACEAUD','personnel','record_work','personnel_work','RACE','ثبت قبلی','employee','نام')");};assert.equal((await post(payload)).status,changed?409:200);assert.equal(db.prepare('SELECT count(*) n FROM personnel_work_records').get().n,1);assert.equal(db.prepare('SELECT count(*) n FROM audit_events').get().n,1);assert.equal(db.prepare('SELECT count(*) n FROM user_notifications').get().n,0);}
});
test('work audit or notification failure rolls back create and does not touch any financial values',async()=>{
 for(const table of ['audit_events','user_notifications']){await fixture();setActor('employee');
  if(table==='user_notifications')factoryManager(db);
  db.exec(`CREATE TRIGGER fail_create BEFORE INSERT ON ${table} BEGIN SELECT RAISE(ABORT,'LOCAL_CREATE_FAILURE');END`);const before=snapshot();assert.equal((await post(work('PER-HR-008'))).status,500);assert.equal(snapshot(),before);assert.equal(db.prepare('SELECT agreed_salary FROM personnel LIMIT 1').get().agreed_salary,999999);}
});
test('even an identical work edit advances revision and an old revision cannot repeat its audit',async()=>{
 await fixture();const payload=work('FOREIGN');assert.equal((await post(payload)).status,200);let row=(await (await get()).json()).rows[0];const edit={...payload,action:'update-work',id:row.id,expectedRevision:row.revision,reason:'بررسی و ثبت اصلاح'};assert.equal((await post(edit)).status,200);const after=(await (await get()).json()).rows[0];assert.notEqual(after.revision,row.revision);assert.equal((await post(edit)).status,409);assert.equal(db.prepare('SELECT count(*) n FROM audit_events').get().n,2);
});
test('new leave and overtime notify the actual manager once per record without exposing salary fields',async()=>{
 await fixture();const reviewer=factoryManager(db);setActor(manager);const payload=work('FOREIGN');assert.equal((await post(payload)).status,200);assert.equal((await post(payload)).status,200);
 setActor('usr-abdoli');assert.equal((await post(leave('PER-HR-002'))).status,200);
 assert.equal(db.prepare("SELECT status FROM personnel_leaves WHERE personnel_id='PER-HR-002' ORDER BY rowid DESC LIMIT 1").get().status,'pending_manager');
 let notices=db.prepare('SELECT * FROM user_notifications').all();
 assert.equal(notices.filter(n=>String(n.dedupe_key||'').startsWith('hr-record:')).length,0);
 assert.deepEqual(notices.map(n=>n.user_id),[reviewer.id,reviewer.id]);
 assert.doesNotMatch(JSON.stringify(notices),/999999|PRIVATE-|حقوق/);
 setActor(rostami);assert.equal((await post(work('PER-HR-001'))).status,200);assert.equal(db.prepare("SELECT count(*) n FROM user_notifications WHERE user_id=?").get(rostami).n,0);
 setActor('usr-abdoli');assert.equal((await post(work('PER-HR-007'))).status,200);
 assert.equal(db.prepare('SELECT status FROM personnel_work_approvals WHERE work_id=(SELECT id FROM personnel_work_records WHERE personnel_id=? ORDER BY rowid DESC LIMIT 1)').get('PER-HR-007').status,'pending_manager');
});

const leaveSmsRows=()=>db.prepare('SELECT leave_id,state,attempts,result_code FROM leave_request_sms ORDER BY rowid').all();
const insertLegacyLeave=()=>db.exec(`INSERT INTO personnel_leaves
 (id,personnel_id,personnel_name,leave_type,leave_category,leave_date,status,created_by_user_id,created_by_name)
 VALUES('legacy-leave','PER-HR-002','فرد آزمایشی','daily','annual','1405/07/19','registered','usr-abdoli','ثبت‌کنندهٔ آزمایشی')`);

test('a fresh leave queues one SMS; a rejected write, retry, edit and older records queue none',async()=>{
 await fixture();
 const reviewer=factoryManager(db);
 setActor('usr-abdoli');
 actor.roleTitle='آزمون';
 const payload=leave('PER-HR-002');
 assert.equal((await post(leave('FOREIGN'))).status,403);
 assert.equal((await post({...payload,leaveDate:'1405/13/01'})).status,400);
 db.exec("CREATE TRIGGER fail_leave_audit BEFORE INSERT ON audit_events BEGIN SELECT RAISE(ABORT,'LOCAL_LEAVE_AUDIT_FAILURE'); END");
 assert.equal((await post(payload)).status,500);
 db.exec('DROP TRIGGER fail_leave_audit');
 assert.equal(db.prepare('SELECT count(*) n FROM personnel_leaves').get().n,0);
 assert.equal(db.prepare('SELECT count(*) n FROM user_notifications').get().n,0);
 assert.deepEqual(leaveSmsRows(),[]);
 insertLegacyLeave();

 const response=await post(payload);
 assert.equal(response.status,200,await response.clone().text());
 const {operationSummary}=await response.json();
 const id=operationSummary.id;
 assert.deepEqual(leaveSmsRows().map(row=>[row.leave_id,row.state]),[[id,'queued']]);
 assert.equal(db.prepare('SELECT user_id FROM user_notifications WHERE dedupe_key=?').get(`leave-final:${id}:${reviewer.id}`).user_id,reviewer.id);
 assert.equal((await post(payload)).status,409);
 const row=(await (await get('leaves')).json()).leaves.find(item=>item.id===id);
 const edited=await post({action:'edit-leave-request',id,expectedRevision:row.revision,leaveType:'daily',leaveDate:payload.leaveDate,leaveEndDate:payload.leaveDate,notes:'ویرایش آزمایشی'});
 assert.equal(edited.status,200,await edited.clone().text());
 assert.equal((await post({...payload,leaveDate:'1405/07/21',leaveCategory:'absence'})).status,200);
 assert.equal((await post(work('PER-HR-002',{workDate:'1405/07/22'}))).status,200);
 assert.deepEqual(leaveSmsRows().map(row=>row.leave_id),[id]);
});

test('leave SMS migration preserves historical requests, installs an empty queue, and is replay-safe',async()=>{
 await fixture();
 db.exec('DROP TABLE leave_request_sms');
 insertLegacyLeave();
 const old=db.prepare('SELECT * FROM personnel_leaves').all();
 const migration=releaseMigrations.find(row=>row.id==='0172-leave-request-sms');
 assert.equal(migration?.mode,'additive');
 const options={environment:'liara-production',productionEnabled:'0',backupVerified:true,migrations:[migration]};
 assert.deepEqual((await applyPublisherReleaseMigrations(db,options)).applied,[migration.id]);
 assert.deepEqual(db.prepare('SELECT * FROM personnel_leaves').all(),old);
 assert.deepEqual(leaveSmsRows(),[]);
 assert.deepEqual((await applyPublisherReleaseMigrations(db,options)).applied,[]);
 db.exec('DROP INDEX idx_leave_request_sms_due');
 await assert.rejects(applyPublisherReleaseMigrations(db,options),/LEAVE_REQUEST_SMS_SCHEMA_MISMATCH/);
});

test('leave SMS uses the current active destination and concurrent workers submit it only once',async()=>{
 const {drainLeaveRequestSms}=await import('../db/leave-request-sms.mjs');
 await fixture();
 const reviewer=factoryManager(db);
 const setDestination=(mobile,active)=>db.prepare('UPDATE factory_users SET mobile=?,is_active=? WHERE id=?').run(mobile,active,reviewer.id);
 const calls=[];
 const send=async (destination,message)=>{calls.push({destination,message});return {sent:true};};
 setActor('usr-abdoli');
 assert.equal((await post(leave('PER-HR-002'))).status,200);
 db.prepare('UPDATE factory_users SET mobile=? WHERE id=?').run('another-account',manager);
 setDestination('   ',1);
 await drainLeaveRequestSms(adapter,send);
 setDestination('inactive-destination',0);
 await drainLeaveRequestSms(adapter,send);
 assert.deepEqual(calls,[]);
 assert.equal(leaveSmsRows()[0].attempts,0);

 setDestination('current-test-destination',1);
 await Promise.all([drainLeaveRequestSms(adapter,send),drainLeaveRequestSms(adapter,send)]);
 assert.equal(calls.length,1);
 assert.equal(calls[0].destination,'current-test-destination');
 assert.match(calls[0].message,/درخواست مرخصی جدید/);
 assert.doesNotMatch(calls[0].message,/نام|آزمایش|PRIVATE|حقوق/);
 assert.deepEqual(leaveSmsRows().map(row=>[row.state,row.attempts,row.result_code]),[['accepted',1,'provider_accepted']]);
});

test('leave SMS retries definite throttling and never retries ambiguous or permanently rejected sends',async()=>{
 const {drainLeaveRequestSms}=await import('../db/leave-request-sms.mjs');
 await fixture();
 const reviewer=factoryManager(db);
 db.prepare('UPDATE factory_users SET mobile=? WHERE id=?').run('test-destination',reviewer.id);
 setActor('usr-abdoli');
 for(const day of [20,21,22,23])assert.equal((await post({...leave('PER-HR-002'),leaveDate:`1405/07/${day}`})).status,200);
 const due=()=>db.exec("UPDATE leave_request_sms SET next_attempt_at='' WHERE state='queued'");
 const state=()=>leaveSmsRows().map(row=>[row.state,row.attempts,row.result_code]);
 db.exec("UPDATE leave_request_sms SET state='sending',attempts=1,attempted_at=datetime('now','-6 minutes') WHERE rowid=4");
 let calls=0;
 await drainLeaveRequestSms(adapter,async()=>{
  calls++;
  if(calls===1)return {sent:false,reason:'webservice_http_429'};
  if(calls===2)throw new Error('simulated network interruption');
  return {sent:false,reason:'webservice_http_403'};
 });
 assert.deepEqual(state(),[['queued',1,'webservice_http_429'],['unconfirmed',1,'delivery_unconfirmed'],['failed',1,'webservice_http_403'],['unconfirmed',1,'interrupted']]);
 const unavailable=async()=>{calls++;return {sent:false,reason:'webservice_not_configured'};};
 await drainLeaveRequestSms(adapter,unavailable);
 assert.equal(calls,3);
 due();await drainLeaveRequestSms(adapter,unavailable);
 due();await drainLeaveRequestSms(adapter,unavailable);
 await drainLeaveRequestSms(adapter,unavailable);
 assert.equal(calls,5);
 assert.deepEqual(state()[0],['failed',3,'webservice_not_configured']);
});
