import {factoryManager} from './fixtures/factory-hr-manager.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import ts from 'typescript';
import {resolveLeaveAccess,scopeLeaveResponse,payrollLeaveWriteValues,attendanceLeaveWriteValues} from '../app/lib/leave-access.mjs';
import {backfillHrOrgDefaults} from '../app/lib/hr-org.mjs';

const root=new URL('../',import.meta.url),moduleUrl=text=>'data:text/javascript;base64,'+Buffer.from(text).toString('base64');
let db,actor,denied,beforeWrite;
const adapter={prepare(sql){let args=[];return {sql,bind(...values){args=values;return this;},async first(){return db.prepare(sql).get(...args)??null;},async all(){return {results:db.prepare(sql).all(...args)};},async run(){return {meta:{changes:db.prepare(sql).run(...args).changes}};}};},async batch(statements){
 if(beforeWrite&&statements.some(row=>/INSERT INTO personnel_leaves|UPDATE personnel_leaves/.test(row.sql))){const hook=beforeWrite;beforeWrite=null;hook();}
 db.exec('BEGIN');try{const results=[];for(const row of statements)results.push(/^\s*(SELECT|PRAGMA)/i.test(row.sql)?await row.all():await row.run());db.exec('COMMIT');return results;}catch(error){db.exec('ROLLBACK');throw error;}
}};
globalThis.__fin17={adapter,get user(){return actor;},can:(view,action)=>!denied.has(view+':'+action)};
let source=readFileSync(new URL('app/api/payroll/route.ts',root),'utf8')
 .replace('"../../../db"',JSON.stringify(moduleUrl('export const getD1=()=>globalThis.__fin17.adapter;')))
 .replace('"../../../db/auth"',JSON.stringify(moduleUrl("export const requireSessionUser=async()=>globalThis.__fin17.user;export const hasRolePermission=async(u,v,a='view')=>globalThis.__fin17.can(v,a);export const requireRolePermission=async(u,v,a)=>{if(!await hasRolePermission(u,v,a))throw Error('ROLE_PERMISSION_DENIED');};")))
 .replace('"../../../db/audit"',JSON.stringify(moduleUrl('export const writeAudit=async()=>{};')))
 .replace('"../../../db/personnel-source.mjs"',JSON.stringify(moduleUrl('export const authoritativePersonnel=[];export const personnelAssemblyEligible=()=>false;')))
 .replace(/(['"])(\.\.\/\.\.\/lib\/[^'"\n]+\.mjs)\1/g,(_,q,path)=>JSON.stringify(new URL(path,new URL('app/api/payroll/route.ts',root)).href));
const api=await import(moduleUrl(ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText));
const get=async(scope='leaves')=>api.GET(new Request('http://local.invalid/api/payroll'+(scope?'?scope='+scope:'')));
const post=payload=>api.POST(new Request('http://local.invalid/api/payroll?scope=leaves',{method:'POST',body:JSON.stringify(payload)}));
const leave=(personnelId,date='1405/07/23')=>({action:'save-leave',personnelId,leaveType:'daily',leaveCategory:'annual',leaveDate:date});
async function fixture(id='employee'){
 db?.close();db=new DatabaseSync(':memory:');denied=new Set();beforeWrite=null;
 actor={id:'usr-milad-zamani',roleTitle:'آزمون',displayName:'آزمون'};
 for(const file of readdirSync(new URL('drizzle/',root)).filter(file=>/^\d{4}_.+\.sql$/.test(file)).sort())db.exec(readFileSync(new URL('drizzle/'+file,root),'utf8'));
 assert.equal((await get()).status,200);
 db.exec("INSERT INTO personnel(id,personnel_no,full_name,department,job_title,is_active) VALUES('SELF','101','شخص خود','انبار','اپراتور',1),('OTHER','202','شخص دیگر','انبار','اپراتور',1),('PER-HR-007','303','عضو تیم ساختگی','مونتاژ','اپراتور',1),('PER-HR-008','308','عضو تیم ساختگی دوم','مونتاژ','اپراتور',1),('WORKFORCE','404','نیروی ساختگی','تزریق','تزریق کار',1),('INACTIVE','505','شخص بایگانی','انبار','اپراتور',0),('CLEAN-AS','601','مونتاژ کلین','کلین روم','مونتاژکار',1),('CLEAN-INJ','602','تزریق کلین','کلین روم','تزریق کار',1),('CLEAN-QC','603','کنترل کلین','کلین روم','کنترل کیفیت',1),('CLEAN-LEAD','604','سرپرست کلین','کلین روم','سرپرست',1),('OLD-WORK','605','نیروی بایگانی','مونتاژ','مونتاژکار',0)");
 db.prepare("INSERT INTO daily_report_penalty_links(user_id,personnel_id,source) VALUES(?,'SELF','synthetic-local-test')").run(id);
 db.exec(`INSERT INTO personnel_leaves(id,personnel_id,personnel_name,leave_type,leave_category,leave_date,leave_end_date,covered_dates,created_by_user_id,created_by_name)
 VALUES('LEGACY-SELF','SELF','شخص خود','daily','annual','1405/07/20','1405/07/20','["1405/07/20"]','usr-milad-zamani','مدیر'),
 ('LEGACY-TEAM','PER-HR-007','عضو تیم ساختگی','daily','annual','1405/07/20','1405/07/20','["1405/07/20"]','usr-milad-zamani','مدیر')`);
 actor={id,roleTitle:'مدیر تولید',displayName:'فاطمه رستمی'};
 db.exec(`INSERT OR IGNORE INTO factory_users(id,username,display_name,role_title,is_active) VALUES
  ('usr-abdoli','abdoli','عبدلی','آزمون',1),
  ('usr-karimi','karimi','کریمی','آزمون',1),
  ('usr-azizi','azizi','عزیزی','کمک‌سرپرست تولید',1),
  ('usr-yazdan','yazdan','یزدان','آزمون',1)`);
 await backfillHrOrgDefaults(adapter);
 // Real sessions read their role from the stored account.
 actor.roleTitle=db.prepare('SELECT role_title AS roleTitle FROM factory_users WHERE id=? AND is_active=1')
  .get(id)?.roleTitle??actor.roleTitle;
}
const snapshot=()=>JSON.stringify(['personnel_leaves','personnel_leave_allocations','audit_events','user_notifications'].map(table=>db.prepare('SELECT * FROM '+table+' ORDER BY rowid').all()));

async function registeredTeamAbsence(){
 await fixture('usr-karimi');
 actor={...actor,roleTitle:'آزمون'};
 const manager=factoryManager(db);
 db.prepare("INSERT INTO personnel_supervision_overrides(personnel_id,direct_supervisor_user_id,revision,updated_by_user_id) VALUES('CLEAN-AS','usr-karimi',1,'usr-karimi')").run();
 const response=await post({...leave('CLEAN-AS','1405/09/07'),leaveCategory:'absence'});
 assert.equal(response.status,200,await response.clone().text());
 return {manager,row:(await response.json()).leaves.find(row=>row.personnelId==='CLEAN-AS'&&row.leaveCategory==='absence')};
}

test('a current team supervisor can correct the same full-day absence into leave with a reason and final review',async()=>{
 const {row,manager}=await registeredTeamAbsence();
 assert.equal(row.canCorrectAbsence,true);
 assert.equal((await post({action:'cancel-leave',id:row.id,expectedRevision:row.revision,reason:'برای آزمون'})).status,403);
 const correction={action:'correct-absence-to-leave',id:row.id,expectedRevision:row.revision,leaveCategory:'annual',reason:'طبقه‌بندی ابتدا اشتباه ثبت شد'};
 const before=snapshot(),supervisor=actor;
 actor={id:'usr-abdoli',roleTitle:'آزمون',displayName:'کاربر آزمایشی دیگر'};
 assert.equal((await post(correction)).status,403);
 actor=supervisor;
 denied.add('leave:record');denied.add('payroll:record');
 assert.equal((await post(correction)).status,403);
 denied.clear();
 assert.equal((await post({...correction,reason:''})).status,400);
 assert.equal((await post({...correction,personnelId:'OTHER'})).status,400);
 assert.equal((await post({...correction,expectedRevision:'stale'})).status,409);
 assert.equal(snapshot(),before);
 const response=await post(correction);
 assert.equal(response.status,200,await response.clone().text());
 const corrected=(await response.json()).leaves.find(item=>item.id===row.id);
 assert.equal(corrected.status,'pending_manager');
 assert.equal(corrected.canCorrectAbsence,false);
 assert.equal(corrected.personnelId,row.personnelId);
 assert.equal(corrected.leaveDate,row.leaveDate);
 assert.equal(corrected.leaveCategory,'annual');
 const audit=db.prepare("SELECT before_data,after_data FROM audit_events WHERE action='correct_absence_to_leave' AND entity_id=?").get(row.id);
 assert.equal(JSON.parse(audit.before_data).leaveCategory,'absence');
 assert.equal(JSON.parse(audit.after_data).reason,correction.reason);
 assert.deepEqual(db.prepare('SELECT supervisor_user_id FROM personnel_leave_approvals WHERE leave_id=?').get(row.id).supervisor_user_id,'usr-karimi');
 assert.equal(db.prepare("SELECT COUNT(*) AS n FROM personnel_leaves WHERE personnel_id=? AND leave_date=?").get(row.personnelId,row.leaveDate).n,1);
 const completed=snapshot();
 assert.equal((await post(correction)).status,409);
 assert.equal(snapshot(),completed);
 actor=manager;
 assert.equal((await post({action:'approve-leave',id:row.id,expectedRevision:corrected.revision})).status,200);
 assert.equal(db.prepare('SELECT status FROM personnel_leaves WHERE id=?').get(row.id).status,'registered');
 assert.equal(db.prepare('SELECT COUNT(*) AS n FROM personnel_leave_allocations WHERE leave_id=?').get(row.id).n,1);
});

test('absence correction preserves the registered original on overlapping request or a concurrent reassignment',async()=>{
 const {row}=await registeredTeamAbsence();
 const correction={action:'correct-absence-to-leave',id:row.id,expectedRevision:row.revision,leaveCategory:'sick',reason:'اصلاح مجاز آزمایشی'};
 db.exec(`INSERT INTO personnel_leaves(id,personnel_id,personnel_name,leave_type,leave_category,leave_date,leave_end_date,covered_dates,created_by_user_id,created_by_name,status)
 VALUES('OTHER-PENDING','CLEAN-AS','پروندهٔ آزمون','daily','annual','1405/09/07','1405/09/07','["1405/09/07"]','usr-abdoli','کاربر دیگر','pending_manager')`);
 const overlap=snapshot();
 assert.equal((await post(correction)).status,409);
 assert.equal(snapshot(),overlap);
 db.prepare("DELETE FROM personnel_leaves WHERE id='OTHER-PENDING'").run();
 beforeWrite=()=>db.prepare("UPDATE personnel_supervision_overrides SET direct_supervisor_user_id='usr-abdoli',revision=2 WHERE personnel_id='CLEAN-AS'").run();
 const before=snapshot();
 assert.equal((await post(correction)).status,409);
 assert.equal(snapshot(),before);
});

test('FIN17 Azizi and Yazdan create edit and cancel only active assembly injection workforce and preserve self',async()=>{
 for(const id of ['usr-azizi','usr-yazdan']){
  await fixture(id);const data=await(await get()).json(),allowed=['SELF','PER-HR-007','PER-HR-008','WORKFORCE','CLEAN-AS','CLEAN-INJ'];
  assert.deepEqual([...data.leaveWriteScope.personnelIds].sort(),[...allowed].sort());assert.equal(data.leaveWriteScope.all,false);assert.equal(data.canManageLeaveEntitlements,false);
  assert.ok(allowed.every(person=>data.leavePersonnel.some(row=>row.id===person)));
   for(const person of ['PER-HR-007','WORKFORCE','CLEAN-AS','CLEAN-INJ']){
   let response=await post(leave(person));assert.equal(response.status,200,await response.clone().text());let row=(await response.json()).leaves.find(row=>row.personnelId===person&&row.leaveDate==='1405/07/23');
   response=await post({...leave(person),action:'update-leave',id:row.id,expectedRevision:row.revision,notes:'اصلاح مجاز تولید'});assert.equal(response.status,200,await response.clone().text());
   row=(await response.json()).leaves.find(item=>item.id===row.id);assert.equal((await post({action:'cancel-leave',id:row.id,expectedRevision:row.revision,reason:'اصلاح تولید'})).status,200);
   assert.equal(db.prepare('SELECT COUNT(*) n FROM audit_events WHERE entity_id=?').get(row.id).n,3);
  }
  for(const person of ['OTHER','CLEAN-QC','CLEAN-LEAD','OLD-WORK','INACTIVE']){const before=snapshot();assert.equal((await post(leave(person))).status,403,person);assert.equal(snapshot(),before);}
  const user=actor;actor={id:'usr-milad-zamani',displayName:'آزمون مدیر'};const outsideRows=[];
  for(const person of ['OTHER','CLEAN-QC']){const response=await post(leave(person));assert.equal(response.status,200);outsideRows.push((await response.json()).leaves.find(row=>row.personnelId===person));}
  actor=user;const inside=(await(await get()).json()).leaves.find(row=>row.personnelId==='PER-HR-007'&&row.status==='registered');
  for(const outside of outsideRows){const before=snapshot();for(const payload of [
   {...leave(outside.personnelId),action:'update-leave',id:outside.id,expectedRevision:outside.revision},
   {action:'cancel-leave',id:outside.id,expectedRevision:outside.revision,reason:'ممنوع'},
   {...leave('WORKFORCE'),action:'update-leave',id:outside.id,expectedRevision:outside.revision},
   {...leave(outside.personnelId),action:'update-leave',id:inside.id,expectedRevision:inside.revision}
  ])assert.equal((await post(payload)).status,403);assert.equal(snapshot(),before);}
  assert.equal((await post(leave('SELF'))).status,200);
 }
});

test('FIN17 workforce recorders edit their own pending request with a current account role',async()=>{
 for(const id of ['usr-azizi','usr-yazdan']){
  await fixture(id);
  const created=await post(leave('WORKFORCE'));
  assert.equal(created.status,200,await created.clone().text());
  const row=(await created.json()).leaves.find(item=>item.personnelId==='WORKFORCE');
  assert.equal(row.canEditRequest,true);
  const data=await(await get()).json();
  assert.equal(data.leaves.find(item=>item.id===row.id).revision,row.revision);
  const edit={action:'edit-leave-request',id:row.id,expectedRevision:row.revision,
   leaveType:row.leaveType,leaveDate:row.leaveDate,leaveEndDate:row.leaveEndDate,notes:'ویرایش آزمایشی'};
  const before=snapshot();
  const roleTitle=db.prepare('SELECT role_title AS roleTitle FROM factory_users WHERE id=?').get(id).roleTitle;
  beforeWrite=()=>db.prepare('UPDATE factory_users SET role_title=? WHERE id=?').run('نقش تغییریافته',id);
  assert.equal((await post(edit)).status,409);
  assert.equal(snapshot(),before);
  db.prepare('UPDATE factory_users SET role_title=? WHERE id=?').run(roleTitle,id);
  const saved=await post(edit);
  assert.equal(saved.status,200,await saved.clone().text());
  const updated=(await saved.json()).leaves.find(item=>item.id===row.id);
  assert.equal(updated.notes,edit.notes);
  assert.equal(updated.status,row.status);
  assert.equal(updated.personnelId,row.personnelId);
  assert.equal(db.prepare("SELECT created_by_user_id AS creator FROM audit_events WHERE action='edit_leave_request' AND entity_id=?").get(row.id).creator,id);
 }
});

test('leave edits preserve the existing sick or incentive category omitted by the request form',async()=>{
 for(const [id,leaveCategory] of [['usr-azizi','sick'],['usr-yazdan','incentive']]){
  await fixture(id);
  const recorder=actor,manager=factoryManager(db);
  const result=await post({...leave('WORKFORCE'),leaveCategory});
  assert.equal(result.status,200,await result.clone().text());
  let row=(await result.json()).leaves.find(item=>item.personnelId==='WORKFORCE');
  const edit={action:'edit-leave-request',id:row.id,leaveType:row.leaveType,leaveDate:row.leaveDate,leaveEndDate:row.leaveEndDate};
  const pending=await post({...edit,expectedRevision:row.revision,notes:'توضیح ویرایش درخواست'});
  assert.equal(pending.status,200,await pending.clone().text());
  row=(await pending.json()).leaves.find(item=>item.id===row.id);
  assert.equal(row.leaveCategory,leaveCategory);
  actor=manager;
  const approved=await post({action:'approve-leave',id:row.id,expectedRevision:row.revision});
  assert.equal(approved.status,200,await approved.clone().text());
  row=(await approved.json()).leaves.find(item=>item.id===row.id);
  assert.equal(row.status,'registered');
  actor=recorder;
  const amendment=await post({...edit,expectedRevision:row.revision,notes:'توضیح اصلاحیه',reason:'تکمیل توضیح ثبت'});
  assert.equal(amendment.status,200,await amendment.clone().text());
  row=(await amendment.json()).leaves.find(item=>item.id===row.id);
  assert.equal(row.leaveCategory,leaveCategory);
  assert.equal(row.amendment.fields.leaveCategory,leaveCategory);
  actor=manager;
  const settled=await post({action:'approve-leave-amendment',id:row.id,amendmentId:row.amendment.id,expectedRevision:row.amendment.revision});
  assert.equal(settled.status,200,await settled.clone().text());
  assert.equal(db.prepare('SELECT leave_category FROM personnel_leaves WHERE id=?').get(row.id).leave_category,leaveCategory);
  assert.equal(db.prepare('SELECT annual_minutes FROM personnel_leave_allocations WHERE leave_id=?').get(row.id)?.annual_minutes??0,0);
 }
});

test('FIN17 workforce write eligibility is rechecked atomically for create edit cancel and retarget',async()=>{
 for(const id of ['usr-azizi','usr-yazdan'])for(const action of ['save-leave','update-leave','cancel-leave','retarget-source','retarget-destination']){
  await fixture(id);let response=await post(leave('WORKFORCE'));assert.equal(response.status,200,await response.clone().text());
  const row=(await response.json()).leaves.find(row=>row.personnelId==='WORKFORCE'),before=snapshot();
  beforeWrite=()=>db.exec(action==='save-leave'||action==='retarget-destination'?"UPDATE personnel SET job_title='کنترل کیفیت' WHERE id='CLEAN-AS'":"UPDATE personnel SET is_active=0 WHERE id='WORKFORCE'");
  const payload=action==='save-leave'?leave('CLEAN-AS'):{...leave(action.startsWith('retarget')?'CLEAN-AS':'WORKFORCE'),action:action.startsWith('retarget')?'update-leave':action,id:row.id,expectedRevision:row.revision,notes:'تغییر',reason:'آزمون'};
  response=await post(payload);assert.equal(response.status,409,await response.clone().text());assert.equal(snapshot(),before);
 }
});

test('FIN17 Yazdan leave-registration visibility does not widen default overtime attendance payroll or quota access',async()=>{
 await fixture('usr-yazdan');const defaultRead=await resolveLeaveAccess(adapter,actor,true);assert.deepEqual(defaultRead.personnelIds,['SELF']);
 for(const purpose of ['overtime','mission'])assert.deepEqual((await resolveLeaveAccess(adapter,actor,true,purpose)).personnelIds,['SELF']);
 const payload={reportedLeaveDays:99,reportedLeaveMinutes:99,totalLeaveUsedText:'changed'},before={reported_leave_days:2,reported_leave_minutes:3,total_leave_used_text:'old'};
 assert.deepEqual(payrollLeaveWriteValues(defaultRead,'WORKFORCE',payload,before),{reportedLeaveDays:2,reportedLeaveMinutes:3,totalLeaveUsedText:'old'});
 assert.deepEqual(attendanceLeaveWriteValues(defaultRead,'WORKFORCE',{hourlyLeaveMinutes:99,status:'مرخصی تغییر'},{hourly_leave_minutes:12,status:'حاضر'}),{hourlyLeaveMinutes:12,status:'حاضر'});
 const data=await(await get('')).json(),person=data.leavePersonnel.find(person=>person.id==='WORKFORCE');
 assert.ok(person);assert.deepEqual(Object.keys(person).sort(),['fullName','id','isActive','personnelNo']);
 const leaveOnly=await(await get()).json();assert.deepEqual(Object.keys(leaveOnly.personnel.find(person=>person.id==='WORKFORCE')).sort(),['fullName','id','isActive','personnelNo']);
 const projected=scopeLeaveResponse({personnel:[{id:'WORKFORCE',personnelNo:'404',fullName:'آزمون',isActive:1,leaveUsedDaysTo14050601:8,iban:'PRIVATE',agreedSalary:100}]},{...defaultRead,write:{canEdit:true,...data.leaveWriteScope}},true);
 assert.deepEqual(Object.keys(projected.personnel[0]).sort(),['fullName','id','isActive','personnelNo']);
 assert.equal(data.canManageLeaveEntitlements,false);assert.ok(data.leaveBalances.every(row=>row.personnelId==='SELF'));assert.equal('leaveUsedDaysTo14050601' in data.personnel.find(row=>row.id==='WORKFORCE'),false);
});

test('FIN17 fixed manager and Rostami record others, while all response shapes expose the same explicit write scope',async()=>{
 for(const id of ['usr-milad-zamani','usr-0a582200-0']){
  await fixture(id);for(const scope of ['leaves','']){const data=await(await get(scope)).json();assert.equal(data.leaveWriteScope.all,true);assert.equal(data.permissions.canEditLeaves,true);}
  const response=await post(leave('OTHER'));assert.equal(response.status,200,await response.clone().text());assert.equal((await response.json()).leaveWriteScope.all,true);
  denied.add('leave:record');denied.add('payroll:record');assert.equal((await post(leave('OTHER','1405/07/24'))).status,403);
 }
});

test('FIN17 other supervisor teams remain readable but only own linked person is writable',async()=>{
 for(const [id,visible] of [['usr-abdoli','PER-HR-007'],['usr-karimi','PER-HR-008']]){
  await fixture(id);const data=await(await get()).json();assert.ok(data.leavePersonnel.some(row=>row.id===visible));
  assert.deepEqual(data.leaveWriteScope,{all:false,personnelIds:['SELF']});
  const before=snapshot();assert.equal((await post(leave(visible))).status,403);assert.equal(snapshot(),before);
  const own=await post(leave('SELF'));assert.equal(own.status,200,await own.clone().text());assert.deepEqual((await own.json()).leaveWriteScope,{all:false,personnelIds:['SELF']});
 }
});

test('FIN17 team leave update, cancel and retarget cannot bypass own-only writes, and own revision/audit still work',async()=>{
 await fixture('usr-abdoli');let data=await(await get()).json(),own=data.leaves.find(row=>row.personnelId==='SELF'),other=data.leaves.find(row=>row.personnelId==='PER-HR-007');
 const before=snapshot();
 for(const payload of [{...leave('PER-HR-007'),action:'update-leave',id:other.id,expectedRevision:other.revision},{...leave('SELF'),action:'update-leave',id:other.id,expectedRevision:other.revision},{action:'cancel-leave',id:other.id,expectedRevision:other.revision,reason:'آزمون'},{...leave('PER-HR-007'),action:'update-leave',id:own.id,expectedRevision:own.revision}])assert.equal((await post(payload)).status,403);
 assert.equal(snapshot(),before);
 const payload={...leave('SELF'),action:'update-leave',id:own.id,expectedRevision:own.revision,notes:'اصلاح مجاز خود'};
 let response=await post(payload);assert.equal(response.status,200,await response.clone().text());assert.equal((await post(payload)).status,409);
 own=(await response.json()).leaves.find(row=>row.id===own.id);
 response=await post({action:'cancel-leave',id:own.id,expectedRevision:own.revision,reason:'اصلاح مجاز'});assert.equal(response.status,200);
 const audit=db.prepare("SELECT action,before_data,after_data FROM audit_events WHERE entity_id=? ORDER BY rowid").all(own.id);assert.deepEqual(audit.map(row=>row.action),['update_leave','cancel_leave']);assert.equal(JSON.parse(audit[0].before_data).notes,'');assert.equal(JSON.parse(audit[0].after_data).notes,'اصلاح مجاز خود');
});

test('FIN17 forged managerial titles and legacy Rostami alias never grant write access to others',async()=>{
 for(const id of ['employee','usr-rostami']){await fixture(id);const before=snapshot();assert.equal((await post(leave('OTHER'))).status,403);assert.equal(snapshot(),before);assert.equal((await(await get()).json()).leaveWriteScope.all,false);}
});

test('FIN17 unlinked and nonunique mappings fail closed even with record grants',async()=>{
 for(const mode of ['unlinked','duplicateUser','sharedPerson']){
  await fixture('usr-abdoli');
  if(mode==='unlinked')db.exec('DELETE FROM daily_report_penalty_links');
  else{db.exec('DROP TABLE daily_report_penalty_links;CREATE TABLE daily_report_penalty_links(user_id TEXT,personnel_id TEXT,source TEXT)');db.exec("INSERT INTO daily_report_penalty_links VALUES('usr-abdoli','SELF','test')");db.prepare('INSERT INTO daily_report_penalty_links VALUES(?,?,?)').run(mode==='duplicateUser'?'usr-abdoli':'other',mode==='duplicateUser'?'OTHER':'SELF','test');}
  const data=await(await get()).json();assert.equal(data.permissions.canEditLeaves,false);assert.deepEqual(data.leaveWriteScope,{all:false,personnelIds:[]});const before=snapshot();assert.equal((await post(leave('SELF'))).status,403);assert.equal(snapshot(),before);
 }
});

test('FIN17 create update and cancel recheck own identity at commit and roll leave allocation audit and notifications back',async()=>{
 for(const action of ['save-leave','update-leave','cancel-leave']){
  await fixture('usr-abdoli');const row=(await(await get()).json()).leaves.find(row=>row.personnelId==='SELF'),before=snapshot();
  beforeWrite=()=>db.exec("UPDATE daily_report_penalty_links SET personnel_id='OTHER' WHERE user_id='usr-abdoli'");
  const response=await post(action==='save-leave'?leave('SELF'):{...leave('SELF'),action,id:row.id,expectedRevision:row.revision,reason:'آزمون'});
  assert.equal(response.status,409,await response.clone().text());assert.equal(snapshot(),before);
 }
});

test('FIN17 new and retargeted archived leaves fail but authorized historical edit and cancel remain available',async()=>{
 await fixture('usr-abdoli');db.exec("UPDATE personnel SET is_active=0 WHERE id='SELF'");
 assert.equal((await post(leave('SELF'))).status,400);
 let row=(await(await get('')).json()).leaves.find(row=>row.personnelId==='SELF');
 let response=await post({...leave('SELF','1405/07/20'),action:'update-leave',id:row.id,expectedRevision:row.revision,notes:'حفظ تاریخی'});assert.equal(response.status,200,await response.clone().text());
 row=(await response.json()).leaves.find(item=>item.id===row.id);assert.equal((await post({action:'cancel-leave',id:row.id,expectedRevision:row.revision,reason:'تاریخی'})).status,200);
 actor.id='usr-milad-zamani';row=(await(await get('')).json()).leaves.find(row=>row.personnelId==='PER-HR-007');assert.equal((await post({...leave('INACTIVE'),action:'update-leave',id:row.id,expectedRevision:row.revision})).status,400);
});

test('FIN17 edit-only grant retains own update and cancel but does not permit creation or another person',async()=>{
 await fixture('usr-abdoli');denied.add('leave:record');denied.add('payroll:record');
 const data=await(await get('')).json();assert.equal(data.permissions.canEditLeaves,true);assert.equal(data.permissions.canCreateLeaves,false);
 let row=data.leaves.find(item=>item.personnelId==='SELF');
 assert.equal((await post(leave('SELF'))).status,403);
 assert.equal((await post({...leave('PER-HR-007'),action:'update-leave',id:row.id,expectedRevision:row.revision})).status,403);
 let response=await post({...leave('SELF'),action:'update-leave',id:row.id,expectedRevision:row.revision,notes:'ویرایش با مجوز قبلی'});assert.equal(response.status,200,await response.clone().text());
 row=(await response.json()).leaves.find(item=>item.id===row.id);assert.equal((await post({action:'cancel-leave',id:row.id,expectedRevision:row.revision,reason:'اصلاح'})).status,200);
});

test('legacy first-stage leave waits for the assigned supervisor and the designated manager; no allocation or private leak before final',async()=>{
 await fixture('employee');
 db.exec(`INSERT INTO factory_users(id,username,display_name,role_title)
 VALUES('employee','employee','کارمند','آزمون'),('supervisor','supervisor','سرپرست','آزمون'),('manager','manager','مدیر کارخانه','مدیر کارخانه'),
 ('outsider','outsider','دیگری','آزمون'),('usr-milad-zamani','owner','مالک','ممیز جامع سامانه')`);
 const user=(id,roleTitle='آزمون',grants=[])=>({id,roleTitle,displayName:id,permissions:grants.map(([viewId,canApprove=0])=>({viewId,canView:1,canApprove}))});
 const manager=factoryManager(db);
 actor=user('employee');
 denied.add('payroll:edit');
 const setSupervisor={action:'set-leave-supervisor',personnelId:'SELF',supervisorUserId:'supervisor',expectedSupervisorUserId:''};
 assert.equal((await post(setSupervisor)).status,403);
 const create=await post({...leave('SELF','1405/07/23'),notes:'شرح محرمانهٔ درخواست'});
 assert.equal(create.status,200,await create.clone().text());
 let row=(await create.json()).leaves.find(r=>r.personnelId==='SELF'&&r.leaveDate==='1405/07/23');
 db.prepare("UPDATE personnel_leaves SET status='pending_supervisor' WHERE id=?").run(row.id);
 row=(await(await get()).json()).leaves.find(r=>r.id===row.id);
 const decide=(action='approve-leave',reason)=>post({action,id:row.id,expectedRevision:row.revision,reason});
 const allocations=()=>db.prepare('SELECT COUNT(*) n FROM personnel_leave_allocations WHERE leave_id=?').get(row.id).n;
 assert.equal(row.status,'pending_supervisor');
 assert.equal(row.hasSupervisor,0);
 assert.equal(allocations(),0);
 assert.equal((await decide()).status,403);
 actor=manager;
 assert.equal((await decide()).status,403);
 actor=user('usr-milad-zamani','ممیز جامع سامانه',[['admin:system-owner'],['factory-manager'],['leave',1]]);
 denied.delete('payroll:edit');
 assert.equal((await post({...setSupervisor,supervisorUserId:'employee'})).status,400);
 assert.equal((await post(setSupervisor)).status,200);
 assert.equal((await post(setSupervisor)).status,409);
 denied.add('payroll:edit');
 actor=user('outsider');
 let body=await(await get()).json();
 assert.equal(body.leaves.some(r=>r.id===row.id),false);
 assert.equal('supervisors' in body,false);
 assert.equal((await decide()).status,403);
 actor=user('supervisor','آزمون',[['factory-manager'],['leave',1]]);
 body=await(await get()).json();
 row=body.leaves.find(r=>r.id===row.id);
 assert.equal(row.canReview,true);
 assert.equal('supervisorUserId' in row,false);
 const first=await decide();
 assert.equal(first.status,200,await first.clone().text());
 assert.equal((await first.json()).operationSummary.status,'pending_manager');
 assert.equal(allocations(),0);
 actor=manager;
 body=await(await get()).json();
 row=body.leaves.find(r=>r.id===row.id);
 assert.equal(row.canReview,true);
 actor=user('supervisor','آزمون',[['factory-manager'],['leave',1]]);
 assert.equal((await decide()).status,403);
 actor=manager;
 const final=await decide();
 assert.equal(final.status,200,await final.clone().text());
 assert.equal((await final.json()).operationSummary.status,'registered');
 assert.equal(allocations(),1);
 assert.equal((await decide()).status,409);
 actor=user('employee');
 assert.equal((await(await get()).json()).leaves.find(r=>r.id===row.id).status,'registered');
 assert.equal(db.prepare("SELECT COUNT(*) n FROM user_notifications WHERE user_id='employee' AND dedupe_key LIKE 'leave-result:%'").get().n,1);
});
test('stage-one rejection and concurrent supervisor revocation leave the balance and final state untouched',async()=>{
 await fixture('employee');
 db.exec(`INSERT INTO factory_users(id,username,display_name,role_title) VALUES
 ('employee','employee','کارمند','آزمون'),('supervisor','supervisor','سرپرست','آزمون');
 INSERT INTO personnel_leave_supervisors(personnel_id,supervisor_user_id,updated_by_user_id) VALUES('SELF','supervisor','test');`);
 actor={id:'employee',displayName:'کارمند',roleTitle:'آزمون'};
 const response=await post(leave('SELF'));
 let row=(await response.json()).leaves.find(r=>r.leaveDate==='1405/07/23');
 db.prepare("UPDATE personnel_leaves SET status='pending_supervisor' WHERE id=?").run(row.id);
 row=(await(await get()).json()).leaves.find(r=>r.id===row.id);
 const payload={id:row.id,expectedRevision:row.revision,action:'reject-leave',reason:'درخواست ناقص است'};
 actor={id:'supervisor',displayName:'سرپرست',roleTitle:'آزمون'};
 const before=snapshot();
 beforeWrite=()=>db.exec("UPDATE factory_users SET is_active=0 WHERE id='supervisor'");
 assert.equal((await post(payload)).status,409);
 assert.equal(snapshot(),before);
 db.exec("UPDATE factory_users SET is_active=1 WHERE id='supervisor'");
 assert.equal((await post({...payload,reason:''})).status,400);
 assert.equal((await post(payload)).status,200);
 actor={id:'employee',displayName:'کارمند',roleTitle:'آزمون'};
 const rejected=(await(await get()).json()).leaves.find(r=>r.id===row.id);
 assert.equal(rejected.status,'rejected');
 assert.equal(rejected.rejectionReason,payload.reason);
 assert.equal(db.prepare('SELECT COUNT(*) n FROM personnel_leave_allocations WHERE leave_id=?').get(row.id).n,0);
});
