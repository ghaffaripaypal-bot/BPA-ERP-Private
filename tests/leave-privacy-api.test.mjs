import {factoryManager} from './fixtures/factory-hr-manager.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import ts from 'typescript';

const root=new URL('../',import.meta.url),data=s=>'data:text/javascript;base64,'+Buffer.from(s).toString('base64');
let db,actor,denied,beforeWriteBatch;
const adapter={prepare(sql){let args=[];return {sql,bind(...values){args=values;return this;},async first(){return db.prepare(sql).get(...args)??null;},async all(){return {results:db.prepare(sql).all(...args)};},async run(){return {meta:{changes:db.prepare(sql).run(...args).changes}};}};},async batch(statements){if(beforeWriteBatch&&statements.some(s=>/INSERT INTO payroll_entries|INSERT INTO attendance_records/.test(s.sql))){const hook=beforeWriteBatch;beforeWriteBatch=null;hook();}db.exec('BEGIN');try{const results=[];for(const s of statements)results.push(/^\s*(SELECT|PRAGMA)/i.test(s.sql)?await s.all():await s.run());db.exec('COMMIT');return results;}catch(e){db.exec('ROLLBACK');throw e;}}};
globalThis.__leavePrivacy={adapter,get user(){return actor;},can:(view,action)=>!denied.has(view+':'+action)};
let source=readFileSync(new URL('app/api/payroll/route.ts',root),'utf8')
 .replace('"../../../db"',JSON.stringify(data('export const getD1=()=>globalThis.__leavePrivacy.adapter;')))
 .replace('"../../../db/auth"',JSON.stringify(data(`export const requireSessionUser=async()=>globalThis.__leavePrivacy.user;export const hasRolePermission=async(u,v,a='view')=>globalThis.__leavePrivacy.can(v,a);export const requireRolePermission=async(u,v,a)=>{if(!await hasRolePermission(u,v,a))throw Error('ROLE_PERMISSION_DENIED');};`)))
 .replace('"../../../db/audit"',JSON.stringify(data('export const writeAudit=async()=>{};export {prepareAudit} from '+JSON.stringify(new URL('tests/helpers/prepared-audit.mjs',root).href)+';')))
 .replace('"../../../db/personnel-source.mjs"',JSON.stringify(data('export const authoritativePersonnel=[];export const personnelAssemblyEligible=()=>false;')))
 .replace(/(['"])(\.\.\/\.\.\/lib\/[^'"\n]+\.mjs)\1/g,(_,q,p)=>JSON.stringify(new URL(p,new URL('app/api/payroll/route.ts',root)).href));
const api=await import(data(ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText));
const get=async(scope='leaves')=>api.GET(new Request('http://localhost/api/payroll'+(scope?'?scope='+scope:'')));
const post=payload=>api.POST(new Request('http://localhost/api/payroll?scope=leaves',{method:'POST',body:JSON.stringify(payload)}));
// New-month bank/privacy scenarios supply the approved complete monetary inputs.
const completePayrollInputs={baseSalary:0,overtimeAmount:0,undertimeAmount:0,lunchCost:0,disciplinaryFine:0,performanceFine:0,performanceReward:0,advanceDeduction:0,insuranceDeduction:0,taxDeduction:0,otherEarnings:0,otherDeductions:0,serviceDriverCost:0};
const leave=(personnelId,date='1405/07/20')=>({action:'save-leave',personnelId,leaveType:'daily',leaveCategory:'annual',leaveDate:date});
async function fixture(){
 db?.close();db=new DatabaseSync(':memory:');denied=new Set();beforeWriteBatch=null;actor={id:'usr-milad-zamani',roleTitle:'ممیز جامع سامانه',displayName:'مدیر'};
 for(const file of readdirSync(new URL('drizzle/',root)).filter(f=>/^\d{4}_.+\.sql$/.test(f)).sort())db.exec(readFileSync(new URL('drizzle/'+file,root),'utf8'));
 assert.equal((await get()).status,200);
 db.exec(`INSERT INTO personnel(id,personnel_no,full_name) VALUES('SELF','SELF','خود'),('OTHER','OTHER','دیگری');INSERT INTO daily_report_penalty_links(user_id,personnel_id,source) VALUES('employee','SELF','owner-confirmed-test');`);
 db.exec(`INSERT INTO personnel_leaves(id,personnel_id,personnel_name,leave_type,leave_category,leave_date,leave_end_date,covered_dates,created_by_user_id,created_by_name) VALUES
 ('LEGACY-SELF','SELF','خود','daily','annual','1405/07/20','1405/07/20','["1405/07/20"]','test','test'),
 ('LEGACY-OTHER','OTHER','دیگری','daily','annual','1405/07/20','1405/07/20','["1405/07/20"]','test','test')`);
 actor={id:'employee',roleTitle:'مدیر تولید',displayName:'فاطمه رستمی'};
}
test('employee sees only own linked personnel and leaves despite payroll grants or forged role/name',async()=>{
 await fixture();const body=await (await get()).json();assert.deepEqual(body.personnel.map(p=>p.id),['SELF']);assert.deepEqual(body.leaves.map(l=>l.personnelId),['SELF']);assert.equal(body.permissions.canEditLeaves,true);
});

test('FIN15 Rostami retains authorized historical correction with audit but a changed date requires fresh manager approval',async()=>{
 await fixture();actor={id:'usr-0a582200-0',displayName:'رستمی',roleTitle:'آزمون'};
 const initial=(await (await get()).json()).leaves.find(row=>row.personnelId==='OTHER');
 assert.equal(initial.status,'registered');
 const payload={...initial,action:'update-leave',expectedRevision:initial.revision,leaveDate:'1405/07/22',leaveEndDate:'1405/07/22',notes:'اصلاح مستقیم آزمون'};
 const response=await post(payload);assert.equal(response.status,200,await response.clone().text());
 const changed=(await response.json()).leaves.find(row=>row.id===initial.id);
 assert.equal(changed.status,'pending_manager');assert.equal(changed.leaveDate,'1405/07/22');
 const audit=db.prepare("SELECT before_data,after_data FROM audit_events WHERE entity_id=? AND action='update_leave'").get(initial.id);
 assert.equal(JSON.parse(audit.before_data).leaveDate,initial.leaveDate);assert.equal(JSON.parse(audit.after_data).leaveDate,'1405/07/22');
 const before=JSON.stringify(db.prepare('SELECT * FROM personnel_leaves').all());
 assert.equal((await post(payload)).status,409);assert.equal(JSON.stringify(db.prepare('SELECT * FROM personnel_leaves').all()),before);
});

test('FIN14 final approval allocates known surplus as unpaid and unknown basis stays unknown',async()=>{
 await fixture();
 db.exec("INSERT INTO personnel_leave_entitlements(personnel_id,effective_from,opening_minutes,annual_minutes,carry_minutes,revision,updated_by_user_id,updated_by_name) VALUES('SELF','1405/07/19',540,0,0,1,'TEST','TEST')");
 db.exec(`INSERT INTO factory_users(id,username,display_name,role_title) VALUES
 ('supervisor','sup','سرپرست','آزمون'),('factory','mgr','مدیر','مدیر کارخانه');
 INSERT INTO personnel_leave_supervisors(personnel_id,supervisor_user_id,updated_by_user_id) VALUES('SELF','supervisor','test'),('OTHER','supervisor','test');`);
 const manager=factoryManager(db);
 const approve=async person=>{
  const requester=actor;
  const created=await post(leave(person,'1405/07/22'));assert.equal(created.status,200);
  let row=(await created.json()).leaves.find(l=>l.personnelId===person&&l.leaveDate==='1405/07/22');
  assert.equal(row.status,'pending_supervisor');
  actor={id:'supervisor',displayName:'سرپرست',roleTitle:'آزمون'};
  const first=await post({action:'approve-leave',id:row.id,expectedRevision:row.revision});
  assert.equal(first.status,200,await first.clone().text());
  assert.equal(db.prepare('SELECT count(*) AS n FROM personnel_leave_allocations WHERE leave_id=?').get(row.id).n,0);
  actor=manager;
  row=(await(await get()).json()).leaves.find(r=>r.id===row.id);
  assert.equal(row.status,'pending_manager');
  const accepted=await post({action:'approve-leave',id:row.id,expectedRevision:row.revision});
  actor=requester;
  assert.equal(accepted.status,200,await accepted.clone().text());
  return accepted;
 };
 let response=await approve('SELF');
 let data=await response.json(),row=data.leaves.find(l=>l.leaveDate==='1405/07/22');
 assert.equal(row.status,'registered');assert.equal(row.annualMinutes,0);assert.equal(row.unpaidMinutes,540);assert.match(data.operationSummary.warning,/بدون حقوق/);
 assert.equal(data.leaveBalances.find(b=>b.personnelId==='SELF').availableMinutes,0);
 assert.equal((await post({action:'save-payroll',periodLabel:'1405/07',personnelId:'SELF',...completePayrollInputs})).status,200);
 const payroll=(await (await get('')).json()).payrollEntries.find(entry=>entry.personnelId==='SELF');assert.equal(payroll.leaveDays,1,'unpaid day must not consume annual leave again');assert.equal(payroll.leaveMinutes,0);
 actor={id:'usr-0a582200-0',displayName:'رستمی',roleTitle:'آزمون'};
 response=await approve('OTHER');data=await response.json();row=data.leaves.find(l=>l.personnelId==='OTHER'&&l.leaveDate==='1405/07/22');
 assert.equal(row.annualMinutes,null);assert.equal(row.unpaidMinutes,null);assert.match(data.operationSummary.warning,/نامشخص/);
});

test('FIN14 fixed-cutoff personnel usage excludes both daily and hourly unpaid surplus',async()=>{
 await fixture();db.exec("INSERT INTO personnel_leave_entitlements(personnel_id,effective_from,opening_minutes,annual_minutes,carry_minutes,revision,updated_by_user_id,updated_by_name) VALUES('SELF','1405/05/01',0,0,0,1,'TEST','TEST')");
 assert.equal((await post(leave('SELF','1405/05/02'))).status,200);
 assert.equal((await post({...leave('SELF','1405/05/03'),leaveType:'hourly',startTime:'07:00',endTime:'08:00'})).status,200);
 const person=(await (await get('')).json()).personnel.find(row=>row.id==='SELF');
 assert.equal(person.leaveUsedDaysTo14050601,0);assert.equal(person.leaveUsedMinutesTo14050601,0);
});
test('all full and operational directory responses hide foreign leave details and aggregates',async()=>{
 await fixture();db.exec(`INSERT INTO payroll_entries(id,period_label,personnel_id,personnel_name,net_pay,reported_leave_days,reported_leave_minutes,total_leave_used_text,created_by_user_id,created_by_name) VALUES('PAY','1405/07','OTHER','دیگری',123,9,42,'خصوصی','manager','مدیر');INSERT INTO attendance_records(id,personnel_id,personnel_name,device_code,work_date,hourly_leave_minutes,created_by_user_id,created_by_name) VALUES('ATT','OTHER','دیگری','OTHER','1405/07/20',42,'manager','مدیر');`);
 for(const full of [true,false]){if(!full)denied.add('payroll:view');const body=await (await get('')).json();assert.equal(body.leaves.some(l=>l.personnelId==='OTHER'),false);assert.equal('leaveUsedDaysTo14050601' in body.personnel.find(p=>p.id==='OTHER'),false);if(full){assert.equal(body.payrollEntries[0].netPay,123);for(const key of ['approvedLeave','leaveDays','leaveMinutes','reportedLeaveDays','reportedLeaveMinutes','totalLeaveUsedText'])assert.equal(key in body.payrollEntries[0],false);assert.equal('hourlyLeaveMinutes' in body.attendance[0],false);}}
});
test('foreign create/edit/cancel and reassigning own leave are denied without altering leave/audit history',async()=>{
 await fixture();const own=db.prepare("SELECT id FROM personnel_leaves WHERE personnel_id='SELF'").get();actor.id='usr-milad-zamani';const all=await (await get()).json();actor.id='employee';const foreign=all.leaves.find(l=>l.personnelId==='OTHER'),self=all.leaves.find(l=>l.id===own.id);
 const snapshot=()=>JSON.stringify([db.prepare('SELECT * FROM personnel_leaves ORDER BY id').all(),db.prepare("SELECT * FROM audit_events WHERE entity_type='personnel_leave' ORDER BY id").all()]);const before=snapshot();
 for(const payload of [leave('OTHER','1405/07/21'),{...leave('OTHER'),action:'update-leave',id:foreign.id,expectedRevision:foreign.revision},{action:'cancel-leave',id:foreign.id,expectedRevision:foreign.revision,reason:'test'},{...leave('OTHER'),action:'update-leave',id:self.id,expectedRevision:self.revision}])assert.equal((await post(payload)).status,403);
 assert.equal(snapshot(),before);
});
test('unlinked and ambiguous mappings fail closed and expose accurate editing capability',async()=>{
 await fixture();actor.id='unlinked';let body=await (await get()).json();assert.deepEqual(body.personnel,[]);assert.deepEqual(body.leaves,[]);assert.equal(body.permissions.canEditLeaves,false);assert.equal((await post(leave('SELF','1405/07/21'))).status,403);
 db.exec(`DROP TABLE daily_report_penalty_links;CREATE TABLE daily_report_penalty_links(user_id TEXT,personnel_id TEXT,source TEXT);INSERT INTO daily_report_penalty_links VALUES('employee','SELF','approved'),('employee','OTHER','approved');`);actor.id='employee';body=await (await get()).json();assert.deepEqual(body.personnel,[]);assert.equal(body.permissions.canEditLeaves,false);
});
test('linked employee can create, edit and cancel own leave preserving audit and cancelled history',async()=>{
 await fixture();assert.equal((await post(leave('SELF','1405/07/21'))).status,200);let body=await (await get()).json(),row=body.leaves.find(l=>l.leaveDate==='1405/07/21');assert.equal((await post({...leave('SELF','1405/07/22'),action:'update-leave',id:row.id,expectedRevision:row.revision})).status,200);body=await (await get()).json();row=body.leaves.find(l=>l.id===row.id);assert.equal((await post({action:'cancel-leave',id:row.id,expectedRevision:row.revision,reason:'اصلاح'})).status,200);assert.equal(db.prepare('SELECT status FROM personnel_leaves WHERE id=?').get(row.id).status,'cancelled');assert.equal(db.prepare("SELECT count(*) n FROM audit_events WHERE entity_id=?").get(row.id).n,3);
});
test('fixed Rostami and Milad accounts can read and edit others without personnel links',async()=>{
 await fixture();for(const id of ['usr-0a582200-0','usr-milad-zamani']){actor.id=id;const body=await (await get()).json();assert.deepEqual(new Set(body.personnel.map(p=>p.id)),new Set(['SELF','OTHER']));assert.equal(body.leaves.length,2);assert.equal(body.permissions.canEditLeaves,true);const row=body.leaves.find(l=>l.personnelId==='OTHER');assert.equal((await post({...leave('OTHER'),action:'update-leave',id:row.id,expectedRevision:row.revision,notes:id})).status,200);}
});
test('read-only users retain scoped visibility but cannot change leaves',async()=>{
 await fixture();denied.add('leave:edit');denied.add('leave:record');denied.add('payroll:record');denied.add('payroll:edit');const body=await (await get('')).json();assert.equal(body.permissions.canEditLeaves,false);assert.deepEqual(body.leaves.map(l=>l.personnelId),['SELF']);assert.equal((await post(leave('SELF','1405/07/21'))).status,403);
});
test('shared personnel mapping fails closed even when the user has exactly one link',async()=>{
 await fixture();db.exec(`DROP TABLE daily_report_penalty_links;CREATE TABLE daily_report_penalty_links(user_id TEXT,personnel_id TEXT,source TEXT);INSERT INTO daily_report_penalty_links VALUES('employee','SELF','approved'),('another','SELF','approved');`);const body=await (await get()).json();assert.deepEqual(body.leaves,[]);assert.equal(body.permissions.canEditLeaves,false);
});
test('full payroll POST response applies identical leave privacy after a permitted unrelated payroll write',async()=>{
 await fixture();db.exec(`INSERT INTO payroll_entries(id,period_label,personnel_id,personnel_name,reported_leave_days,reported_leave_minutes,total_leave_used_text,created_by_user_id,created_by_name) VALUES('PAY','1405/07','OTHER','دیگری',9,42,'خصوصی','manager','مدیر');`);const response=await api.POST(new Request('http://localhost/api/payroll',{method:'POST',body:JSON.stringify({action:'save-payroll',personnelId:'OTHER',periodLabel:'1405/07',workDays:10,baseSalary:123})}));assert.equal(response.status,200);const body=await response.json();assert.deepEqual(body.leaves.map(l=>l.personnelId),['SELF']);assert.deepEqual(body.leavePersonnel.map(p=>p.id),['SELF']);assert.equal(body.payrollEntries[0].personnelId,'OTHER');assert.equal(body.payrollEntries[0].netPay,123);const saved=db.prepare("SELECT * FROM payroll_entries WHERE id='PAY'").get();assert.equal(saved.reported_leave_days,9);assert.equal(saved.reported_leave_minutes,42);assert.equal(saved.total_leave_used_text,'خصوصی');
});
test('forged foreign payroll leave values never override historical private values through salary save or import',async()=>{
 await fixture();db.exec(`INSERT INTO payroll_entries(id,period_label,personnel_id,personnel_name,reported_leave_days,reported_leave_minutes,total_leave_used_text,created_by_user_id,created_by_name) VALUES('PAY','1405/07','OTHER','دیگری',9,42,'تاریخی','manager','مدیر');`);
 const privateFields={reportedLeaveDays:99,reportedLeaveMinutes:999,totalLeaveUsedText:'جعلی'};
 for(const actorId of ['employee','unlinked'])for(const action of ['save-payroll','import-payroll']){
  actor.id=actorId;const row={personnelId:'OTHER',personnelNo:'OTHER',personnelName:'دیگری',workDays:10,baseSalary:123,...privateFields};
  const payload=action==='save-payroll'?{action,periodLabel:'1405/07',...row}:{action,periodLabel:'1405/07',rows:[row],sourceFile:'local-test.xlsx'};
  const response=await post(payload);assert.equal(response.status,200,JSON.stringify(await response.json()));
  const saved=db.prepare("SELECT reported_leave_days,reported_leave_minutes,total_leave_used_text,net_pay FROM payroll_entries WHERE id='PAY'").get();assert.equal(saved.reported_leave_days,9);assert.equal(saved.reported_leave_minutes,42);assert.equal(saved.total_leave_used_text,'تاریخی');assert.equal(saved.net_pay,123);
 }
});
test('new foreign payroll rows cannot introduce private leave values but own and fixed managerial rows retain authorized entry',async()=>{
 await fixture();for(const action of ['save-payroll','import-payroll']){
  const periodLabel=action==='save-payroll'?'1405/08':'1405/09',row={...completePayrollInputs,personnelId:'OTHER',personnelNo:'OTHER',personnelName:'دیگری',workDays:10,reportedLeaveDays:99,reportedLeaveMinutes:999,totalLeaveUsedText:'جعلی'};
  assert.equal((await post(action==='save-payroll'?{action,periodLabel,...row}:{action,periodLabel,rows:[row]})).status,200);
  const saved=db.prepare('SELECT reported_leave_days,reported_leave_minutes,total_leave_used_text FROM payroll_entries WHERE personnel_id=? AND period_label=?').get('OTHER',periodLabel);assert.equal(saved.reported_leave_days,0);assert.equal(saved.reported_leave_minutes,0);assert.equal(saved.total_leave_used_text,'');
 }
 for(const [id,personnelId] of [['employee','SELF'],['usr-milad-zamani','OTHER'],['usr-0a582200-0','OTHER']]){actor.id=id;assert.equal((await post({action:'save-payroll',periodLabel:'1405/10',personnelId,reportedLeaveDays:3,reportedLeaveMinutes:30,totalLeaveUsedText:'مجاز'})).status,200);const saved=db.prepare('SELECT reported_leave_days FROM payroll_entries WHERE personnel_id=? AND period_label=?').get(personnelId,'1405/10');assert.equal(saved.reported_leave_days,3);}
});
test('attendance imports cannot overwrite foreign or unmatched private leave duration and status reasons',async()=>{
 await fixture();db.exec(`INSERT INTO attendance_records(id,personnel_id,personnel_name,device_code,work_date,status,hourly_leave_minutes,worked_minutes,created_by_user_id,created_by_name) VALUES('ATT','OTHER','دیگری','OTHER','1405/07/20','مرخصی استعلاجی: تاریخی',42,360,'manager','مدیر');`);
 for(const actorId of ['employee','unlinked'])for(const status of ['مرخصی جعلی: محرمانه','حاضر']){
  actor.id=actorId;const response=await post({action:'import-attendance',rows:[{deviceCode:'OTHER',personnelName:'دیگری',workDate:'1405/07/20',status,hourlyLeaveMinutes:999,workedMinutes:480}]});assert.equal(response.status,200);const saved=db.prepare("SELECT status,hourly_leave_minutes,worked_minutes FROM attendance_records WHERE id='ATT'").get();assert.equal(saved.status,'مرخصی استعلاجی: تاریخی');assert.equal(saved.hourly_leave_minutes,42);assert.equal(saved.worked_minutes,480);
 }
 for(const deviceCode of ['OTHER','UNKNOWN']){assert.equal((await post({action:'import-attendance',rows:[{deviceCode,personnelName:deviceCode==='OTHER'?'دیگری':'بدون شناسه',workDate:'1405/07/21',status:'مرخصی جعلی',hourlyLeaveMinutes:999,workedMinutes:123}]})).status,200);const saved=db.prepare('SELECT status,hourly_leave_minutes,worked_minutes FROM attendance_records WHERE device_code=? AND work_date=?').get(deviceCode,'1405/07/21');assert.equal(saved.status,'');assert.equal(saved.hourly_leave_minutes,0);assert.equal(saved.worked_minutes,123);}
 actor.id='employee';assert.equal((await post({action:'import-attendance',rows:[{deviceCode:'SELF',personnelName:'خود',workDate:'1405/07/21',status:'مرخصی خود',hourlyLeaveMinutes:30}]})).status,200);assert.equal(db.prepare("SELECT hourly_leave_minutes FROM attendance_records WHERE personnel_id='SELF'").get().hourly_leave_minutes,30);
 actor.id='usr-0a582200-0';assert.equal((await post({action:'import-attendance',rows:[{deviceCode:'OTHER',personnelName:'دیگری',workDate:'1405/07/20',status:'مرخصی اصلاح مجاز',hourlyLeaveMinutes:60}]})).status,200);assert.equal(db.prepare("SELECT hourly_leave_minutes FROM attendance_records WHERE id='ATT'").get().hourly_leave_minutes,60);
});
test('attendance import cannot reassign another persons private leave into own scope',async()=>{await fixture();db.exec(`INSERT INTO attendance_records(id,personnel_id,personnel_name,device_code,work_date,status,hourly_leave_minutes,created_by_user_id,created_by_name) VALUES('LEGACY','OTHER','دیگری','LEGACY','1405/07/20','مرخصی تاریخی',42,'manager','مدیر');`);const before=JSON.stringify(db.prepare("SELECT * FROM attendance_records WHERE id='LEGACY'").get());assert.equal((await post({action:'import-attendance',rows:[{deviceCode:'LEGACY',personnelName:'خود',workDate:'1405/07/20',status:'حاضر',hourlyLeaveMinutes:0}]})).status,403);assert.equal(JSON.stringify(db.prepare("SELECT * FROM attendance_records WHERE id='LEGACY'").get()),before);});
test('unrelated payroll and attendance imports cannot revert a concurrent authorized private leave correction',async()=>{
 await fixture();db.exec(`INSERT INTO payroll_entries(id,period_label,personnel_id,personnel_name,reported_leave_days,created_by_user_id,created_by_name) VALUES('PAY','1405/07','OTHER','دیگری',9,'manager','مدیر');INSERT INTO attendance_records(id,personnel_id,personnel_name,device_code,work_date,status,hourly_leave_minutes,created_by_user_id,created_by_name) VALUES('ATT','OTHER','دیگری','OTHER','1405/07/20','مرخصی تاریخی',42,'manager','مدیر');`);
 for(const action of ['save-payroll','import-payroll']){db.exec("UPDATE payroll_entries SET reported_leave_days=9 WHERE id='PAY'");beforeWriteBatch=()=>db.exec("UPDATE payroll_entries SET reported_leave_days=12 WHERE id='PAY'");const row={personnelId:'OTHER',personnelNo:'OTHER',personnelName:'دیگری',reportedLeaveDays:99};assert.equal((await post(action==='save-payroll'?{action,periodLabel:'1405/07',...row}:{action,periodLabel:'1405/07',rows:[row]})).status,200);assert.equal(db.prepare("SELECT reported_leave_days FROM payroll_entries WHERE id='PAY'").get().reported_leave_days,12);}
 beforeWriteBatch=()=>db.exec("UPDATE attendance_records SET hourly_leave_minutes=60,status='مرخصی اصلاح تازه' WHERE id='ATT'");assert.equal((await post({action:'import-attendance',rows:[{deviceCode:'OTHER',personnelName:'دیگری',workDate:'1405/07/20',status:'حاضر',hourlyLeaveMinutes:0,workedMinutes:480}]})).status,200);const row=db.prepare("SELECT status,hourly_leave_minutes,worked_minutes FROM attendance_records WHERE id='ATT'").get();assert.equal(row.status,'مرخصی اصلاح تازه');assert.equal(row.hourly_leave_minutes,60);assert.equal(row.worked_minutes,480);
});
test('attendance reassignment cannot cross into newly private foreign history between preflight and write',async()=>{await fixture();db.exec(`INSERT INTO attendance_records(id,personnel_id,personnel_name,device_code,work_date,status,created_by_user_id,created_by_name) VALUES('LEGACY','OTHER','دیگری','LEGACY','1405/07/20','حاضر','manager','مدیر');`);beforeWriteBatch=()=>db.exec("UPDATE attendance_records SET status='مرخصی تازه ثبت‌شده',hourly_leave_minutes=42 WHERE id='LEGACY'");assert.equal((await post({action:'import-attendance',rows:[{deviceCode:'LEGACY',personnelName:'خود',workDate:'1405/07/20',status:'حاضر',hourlyLeaveMinutes:0}]})).status,409);const row=db.prepare("SELECT personnel_id,status,hourly_leave_minutes FROM attendance_records WHERE id='LEGACY'").get();assert.equal(row.personnel_id,'OTHER');assert.equal(row.hourly_leave_minutes,42);assert.equal(row.status,'مرخصی تازه ثبت‌شده');});

test('attendance import rolls back changed and new days when its receipt fails, then persists one receipt on retry',async()=>{
  await fixture();
  const payload = {
    action:'import-attendance', sourceFile:'atomic-fixture.xlsx', periodLabel:'1405/07',
    rows:[
      {deviceCode:'SELF',personnelName:'خود',workDate:'1405/07/20',workedMinutes:420},
      {deviceCode:'OTHER',personnelName:'دیگری',workDate:'1405/07/21',workedMinutes:350},
    ],
  };
  db.exec(`INSERT INTO attendance_records(id,personnel_id,personnel_name,device_code,work_date,worked_minutes,created_by_user_id,created_by_name)
    VALUES('existing','SELF','خود','SELF','1405/07/20',75,'older','Older');
    CREATE TRIGGER reject_receipt BEFORE INSERT ON payroll_import_batches WHEN NEW.import_type='attendance'
    BEGIN SELECT RAISE(ABORT,'synthetic receipt failure'); END;`);
  const days = () => db.prepare('SELECT * FROM attendance_records ORDER BY id').all();
  const before = days();
  assert.equal((await post(payload)).status,500);
  assert.deepEqual(days(),before);
  assert.equal(db.prepare('SELECT count(*) n FROM payroll_import_batches').get().n,0);
  db.exec(`DROP TRIGGER reject_receipt;
    CREATE TRIGGER reject_import_audit BEFORE INSERT ON audit_events WHEN NEW.action='import_attendance'
    BEGIN SELECT RAISE(ABORT,'synthetic audit failure'); END;`);
  assert.equal((await post(payload)).status,500);
  assert.deepEqual(days(),before);
  assert.equal(db.prepare('SELECT count(*) n FROM payroll_import_batches').get().n,0);
  db.exec('DROP TRIGGER reject_import_audit');
  const response = await post(payload);
  assert.equal(response.status,200,await response.clone().text());
  assert.deepEqual(days().map(day=>day.worked_minutes).sort(),[350,420]);
  const receipts = db.prepare("SELECT id,total_rows,matched_rows,unmatched_rows FROM payroll_import_batches WHERE import_type='attendance'").all();
  assert.equal(receipts.length,1);
  const {id:batchId,...counts} = receipts[0];
  assert.deepEqual(counts,{total_rows:2,matched_rows:2,unmatched_rows:0});
  const audits = db.prepare("SELECT after_data FROM audit_events WHERE action='import_attendance'").all();
  assert.equal(audits.length,1);
  assert.equal(JSON.parse(audits[0].after_data).batchId,batchId);
});
