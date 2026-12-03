import {factoryManager} from './fixtures/factory-hr-manager.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import ts from 'typescript';
import {chartSource} from '../app/lib/org-chart-publication.mjs';
import {backfillHrOrgDefaults,LEGACY_OVERTIME_TEAMS} from '../app/lib/hr-org.mjs';

const root=new URL('../',import.meta.url),moduleUrl=text=>'data:text/javascript;base64,'+Buffer.from(text).toString('base64');
let db,actor,denied,beforeWrite;
const adapter={prepare(sql){let args=[];return {sql,bind(...values){args=values;return this;},async first(){return db.prepare(sql).get(...args)??null;},async all(){return {results:db.prepare(sql).all(...args)};},async run(){return {meta:{changes:db.prepare(sql).run(...args).changes}};}};},async batch(statements){
 if(beforeWrite&&statements.some(row=>/INSERT INTO personnel_leaves|UPDATE personnel_leaves|INSERT INTO personnel_work_records|UPDATE personnel_work_records|UPDATE personnel_work_approvals/.test(row.sql))){const hook=beforeWrite;beforeWrite=null;hook();}
 db.exec('BEGIN');try{const results=[];for(const row of statements)results.push(/^\s*(SELECT|PRAGMA)/i.test(row.sql)?await row.all():await row.run());db.exec('COMMIT');return results;}catch(error){db.exec('ROLLBACK');throw error;}
}};
globalThis.__org47={adapter,get user(){return actor;},can:(view,action)=>!denied.has(view+':'+action)};
let source=readFileSync(new URL('app/api/payroll/route.ts',root),'utf8')
 .replace('"../../../db"',JSON.stringify(moduleUrl('export const getD1=()=>globalThis.__org47.adapter;')))
 .replace('"../../../db/auth"',JSON.stringify(moduleUrl("export const requireSessionUser=async()=>globalThis.__org47.user;export const hasRolePermission=async(u,v,a='view')=>globalThis.__org47.can(v,a);export const requireRolePermission=async(u,v,a)=>{if(!await hasRolePermission(u,v,a))throw Error('ROLE_PERMISSION_DENIED');};")))
 .replace('"../../../db/audit"',JSON.stringify(moduleUrl('export const writeAudit=async()=>{};')))
 .replace('"../../../db/personnel-source.mjs"',JSON.stringify(moduleUrl('export const authoritativePersonnel=[];export const personnelAssemblyEligible=()=>false;')))
 .replace(/(['"])(\.\.\/\.\.\/lib\/[^'"\n]+\.mjs)\1/g,(_,q,path)=>JSON.stringify(new URL(path,new URL('app/api/payroll/route.ts',root)).href));
const api=await import(moduleUrl(ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText));
const get=(scope='leaves')=>api.GET(new Request('http://local.invalid/api/payroll'+(scope?'?scope='+scope:'')));
const post=(payload,scope='leaves')=>api.POST(new Request('http://local.invalid/api/payroll?scope='+scope,{method:'POST',body:JSON.stringify(payload)}));
const leave=(personnelId,extra={})=>({action:'save-leave',personnelId,leaveType:'daily',leaveCategory:'annual',leaveDate:'1405/08/01',...extra});
const work=(personnelId,extra={})=>({action:'save-work',personnelId,workType:'overtime',workDate:'1405/08/01',startTime:'16:00',endTime:'18:00',notes:'شرح واقعی اضافه‌کار',requestKey:crypto.randomUUID(),...extra});
const user=(id,roleTitle='آزمون',extra={})=>({id,roleTitle,displayName:id,...extra});

function schema(){
 db?.close();db=new DatabaseSync(':memory:');denied=new Set();beforeWrite=null;
 actor=user('usr-milad-zamani','ممیز جامع سامانه');
 for(const file of readdirSync(new URL('drizzle/',root)).filter(file=>/^\d{4}_.+\.sql$/.test(file)).sort())db.exec(readFileSync(new URL('drizzle/'+file,root),'utf8'));
}
function seedPeople(){
 db.exec(`INSERT INTO factory_users(id,username,display_name,role_title,is_active)
  VALUES('usr-milad-zamani','owner','میلاد زمانی','مدیر کارخانه',1),
        ('usr-abdoli','abdoli','سکینه عبدلی','آزمون',1),
        ('usr-karimi','karimi','خاطره کریمی','آزمون',1),
        ('usr-azizi','azizi','عزیزی','کمک‌سرپرست تولید',1),
        ('employee','employee','کارمند','آزمون',1);
  INSERT INTO personnel(id,personnel_no,full_name,department,job_title,is_active)
  VALUES('PER-HR-002','102','سکینه عبدلی','اداری','سرپرست',1),
        ('PER-HR-007','107','خاطره کریمی','اداری','سرپرست',1),
        ('PER-HR-008','108','عضو تیم کریمی','مونتاژ','اپراتور',1),
        ('PER-HR-011','111','زهرا منصوری','مونتاژ','اپراتور',1),
        ('PER-HR-015','115','عضو دیگر','مونتاژ','اپراتور',1),
        ('PER-SRC-045','145','منبع تیم','مونتاژ','اپراتور',1),
        ('PER-PAHLAVAN','130','احسان پهلوان زاده','مونتاژ','اپراتور',1),
        ('ASSEMBLY','201','نیروی مونتاژ','مونتاژ','مونتاژکار',1),
        ('AZIZI','205','عزیزی','مونتاژ','اپراتور',1),
        ('FOREIGN','999','خارج از تیم','اداری','اپراتور',1);
  INSERT INTO daily_report_penalty_links(user_id,personnel_id,source) VALUES
   ('usr-abdoli','PER-HR-002','test'),('usr-karimi','PER-HR-007','test'),
   ('usr-azizi','AZIZI','test'),('employee','PER-HR-008','test'),
   ('usr-milad-zamani','FOREIGN','test');`);
}

test('source-linked chart preview and publishing require the owner with independent view and edit grants',async()=>{
 schema();seedPeople();
 for(const action of ['preview-approved-chart','publish-approved-chart']){
  actor=user('editor');assert.equal((await post({action},'org-chart')).status,403);
  actor=user('usr-milad-zamani');
  for(const grant of ['org-chart:edit','org-chart:view']){
   denied.add(grant);assert.equal((await post({action},'org-chart')).status,403);denied.delete(grant);
  }
  const missing=await post({action},'org-chart');assert.equal(missing.status,409);
 }
 assert.equal(db.prepare('SELECT count(*) n FROM org_chart_publications').get().n,0);
 actor=user('editor');
 for(const grant of ['org-chart:edit','org-chart:view']){
   denied.add(grant);assert.equal((await post({action:'edit-published-chart-slot'},'org-chart')).status,403);denied.delete(grant);
 }
 assert.equal((await post({action:'edit-published-chart-slot'},'org-chart')).status,409);
});

test('workforce leave, group overtime and mission reach the designated manager with a published chart',async()=>{
 schema();seedPeople();const manager=factoryManager(db);
 db.prepare("INSERT INTO org_chart_publications(source_hash,revision,holders_json,created_by_user_id) VALUES('SYN-PUBLISHED','synthetic','{}','usr-milad-zamani')").run();
 actor=user('usr-azizi');
 const created=await post(leave('ASSEMBLY'));
 assert.equal(created.status,200,await created.clone().text());
 const row=(await created.json()).leaves.find(item=>item.personnelId==='ASSEMBLY');
 assert.equal(row.status,'pending_manager');
 assert.equal(db.prepare('SELECT count(*) n FROM personnel_leave_allocations WHERE leave_id=?').get(row.id).n,0);
 const payload={...work('ASSEMBLY'),action:'save-work-group',personnelIds:['ASSEMBLY','PER-HR-011']};
 for(let times=0;times<2;times++)assert.equal((await post(payload,'work')).status,200);
 assert.equal(db.prepare("SELECT count(*) n FROM personnel_work_approvals WHERE status='pending_manager' AND supervisor_user_id=''").get().n,2);
 const mission=await post(work('ASSEMBLY',{workType:'mission'}),'work');
 assert.equal(mission.status,200,await mission.clone().text());
 const missionRow=(await mission.json()).rows.find(item=>item.workType==='mission');
 assert.equal(missionRow.status,'pending_manager');
 const reviewers=db.prepare("SELECT DISTINCT user_id FROM user_notifications WHERE dedupe_key LIKE 'leave-final:%' OR dedupe_key LIKE 'work-final:%'").all();
 assert.deepEqual(reviewers.map(item=>item.user_id),[manager.id]);
 assert.equal(db.prepare("SELECT COUNT(*) AS n FROM user_notifications WHERE dedupe_key LIKE 'leave-final:%' OR dedupe_key LIKE 'work-final:%'").get().n,4);
 actor=user('usr-milad-zamani','مدیر کارخانه');
 assert.equal((await post({action:'approve-leave',id:row.id,expectedRevision:row.revision})).status,403);
 actor=manager;
 assert.equal((await(await get()).json()).leaves.find(item=>item.id===row.id).canReview,true);
 const items=(await(await get('work')).json()).rows;
 assert.equal(items.filter(item=>item.canReview).length,3);
 for(const item of items.filter(item=>item.canReview)){
  const action=item.workType==='mission'?'approve-work':'reject-work';
  assert.equal((await post({action,id:item.id,expectedRevision:item.revision,reason:'دلیل بررسی'},'work')).status,200);
  assert.equal(db.prepare('SELECT final_user_id FROM personnel_work_approvals WHERE work_id=?').get(item.id).final_user_id,manager.id);
 }
 const approved=await post({action:'approve-leave',id:row.id,expectedRevision:row.revision});
 assert.equal(approved.status,200,await approved.clone().text());
 assert.equal(db.prepare('SELECT status FROM personnel_leaves WHERE id=?').get(row.id).status,'registered');
 assert.equal(db.prepare('SELECT final_user_id FROM personnel_leave_approvals WHERE leave_id=?').get(row.id).final_user_id,manager.id);
 assert.ok([403,409].includes((await post({action:'approve-leave',id:row.id,expectedRevision:row.revision})).status));
 assert.equal(db.prepare("SELECT count(*) n FROM audit_events WHERE action='approve_leave' AND entity_id=?").get(row.id).n,1);
});
test('manager beneficiary is routed to Milad even in a mixed group or when filed by a colleague',async()=>{
 schema();seedPeople();const manager=factoryManager(db), selfId='PER-75fb7cb1-b';
 const owner=user('usr-milad-zamani','مدیر کارخانه');
 db.prepare("INSERT OR REPLACE INTO role_permissions(id,role_title,view_id,can_view,can_approve) VALUES('test-owner','مدیر کارخانه','leave',1,1)").run();
 actor=owner;
 const leaveResult=await post(leave(selfId));
 assert.equal(leaveResult.status,200,await leaveResult.clone().text());
 const row=(await leaveResult.json()).leaves.find(item=>item.personnelId===selfId);
 actor=manager;
 assert.equal((await post({action:'approve-leave',id:row.id,expectedRevision:row.revision})).status,403);
 const payload={...work(selfId),action:'save-work-group',personnelIds:[selfId,'ASSEMBLY']};
 for(let attempt=0;attempt<2;attempt++)assert.equal((await post(payload,'work')).status,200);
 const records=(await(await get('work')).json()).rows;
 const own=records.find(r=>r.personnelId===selfId),staff=records.find(r=>r.personnelId==='ASSEMBLY');
 assert.equal(own.canReview,false);assert.equal(staff.canReview,true);
 const routes=db.prepare("SELECT w.personnel_id AS person,n.user_id AS reviewer FROM personnel_work_records w JOIN user_notifications n ON n.dedupe_key='work-final:'||w.id||':'||n.user_id ORDER BY person").all();
 assert.deepEqual(routes.map(x=>[x.person,x.reviewer]),[['ASSEMBLY',manager.id],[selfId,owner.id]]);
 const approve=r=>post({action:'approve-work',id:r.id,expectedRevision:r.revision},'work');
 actor=owner;
 assert.equal((await approve(staff)).status,403);assert.equal((await approve(own)).status,200);
 const rejected=await post({action:'reject-leave',id:row.id,expectedRevision:row.revision,reason:'دلیل آزمون'});
 assert.equal(rejected.status,200,await rejected.clone().text());
 assert.equal(db.prepare('SELECT final_user_id FROM personnel_leave_approvals WHERE leave_id=?').get(row.id).final_user_id,owner.id);
 assert.equal(db.prepare("SELECT COUNT(*) n FROM user_notifications WHERE dedupe_key LIKE 'leave-result:%' AND user_id=?").get(manager.id).n,1);
 assert.equal(db.prepare("SELECT COUNT(*) n FROM personnel_work_approvals WHERE status='registered'").get().n,1);
 assert.equal(db.prepare("SELECT json_extract(after_data,'$.approvalPolicy') AS policy FROM audit_events WHERE entity_id=? AND action='approve_work'").get(own.id).policy,'factory-manager-v1');
});

test('pending requests survive missing manager; edit, role revocation and stale decisions cannot finalize them in a race',async()=>{
 schema();seedPeople();actor=user('usr-azizi');
 const created=await post(leave('ASSEMBLY'));assert.equal(created.status,200);
 let row=(await created.json()).leaves.find(r=>r.personnelId==='ASSEMBLY');
 assert.equal(row.status,'pending_manager');
 const duplicate=await post(leave('ASSEMBLY'));assert.equal(duplicate.status,409);
 assert.equal(db.prepare("SELECT count(*) n FROM personnel_leaves WHERE personnel_id='ASSEMBLY'").get().n,1);
 const ot=await post(work('ASSEMBLY'),'work');assert.equal(ot.status,200);
 const manager=factoryManager(db);actor=manager;
 const item=(await(await get('work')).json()).rows.find(r=>r.personnelId==='ASSEMBLY');
 assert.equal(item.canReview,true);
 beforeWrite=()=>db.prepare('UPDATE role_permissions SET can_approve=0 WHERE role_title=?').run(manager.roleTitle);
 assert.equal((await post({action:'approve-work',id:item.id,expectedRevision:item.revision},'work')).status,409);
 assert.equal(db.prepare('SELECT status FROM personnel_work_approvals WHERE work_id=?').get(item.id).status,'pending_manager');
 db.prepare('UPDATE role_permissions SET can_approve=1 WHERE role_title=?').run(manager.roleTitle);
 beforeWrite=()=>db.prepare("UPDATE personnel_work_records SET end_time='20:00',minutes=240 WHERE id=?").run(item.id);
 assert.equal((await post({action:'approve-work',id:item.id,expectedRevision:item.revision},'work')).status,409);
 beforeWrite=()=>db.prepare("UPDATE hr_position_assignments SET ends_at=CURRENT_TIMESTAMP WHERE id='test-manager'").run();
 assert.equal((await post({action:'approve-leave',id:row.id,expectedRevision:row.revision})).status,409);
 assert.equal(db.prepare("SELECT count(*) n FROM personnel_leave_allocations WHERE leave_id=?").get(row.id).n,0);
 assert.equal(db.prepare("SELECT count(*) n FROM audit_events WHERE action IN ('approve_leave','approve_work')").get().n,0);
});

test('real overtime approval calculates payroll once and a general editor cannot reopen the decided request',async()=>{
 schema();seedPeople();const manager=factoryManager(db);
 db.prepare(`INSERT INTO payroll_entries(id,period_label,personnel_id,personnel_name,work_days,base_salary,overtime_minutes,overtime_amount,gross_pay,net_pay,created_by_user_id,created_by_name)
   VALUES('test-salary','1405/08','ASSEMBLY','آزمون',30,19200000,120,9000,19209000,19209000,'test','test')`).run();
 const salary=()=>db.prepare("SELECT overtime_minutes AS minutes,overtime_amount AS amount,net_pay AS net FROM payroll_entries WHERE id='test-salary'").get();
 actor=user('usr-azizi');const created=await post(work('ASSEMBLY'),'work');
 assert.equal(created.status,200,await created.clone().text());
 const row=(await created.json()).rows.find(r=>r.personnelId==='ASSEMBLY');
 assert.equal(row.status,'pending_manager');
 assert.deepEqual({...salary()},{minutes:120,amount:9000,net:19209000});
 actor=manager;
 const decision={action:'approve-work',id:row.id,expectedRevision:row.revision};
 const decided=await post(decision,'work');assert.equal(decided.status,200,await decided.clone().text());
 assert.deepEqual({...salary()},{minutes:120,amount:280000,net:19480000});
 assert.notEqual((await post(decision,'work')).status,200);
 assert.equal(db.prepare("SELECT count(*) n FROM audit_events WHERE action='approve_work' AND entity_id=?").get(row.id).n,1);
 actor=user('usr-milad-zamani','مدیر کارخانه');
 let approved=(await(await get('work')).json()).rows.find(r=>r.id===row.id);
 const edit={...work('ASSEMBLY'),action:'update-work',id:row.id,endTime:'17:00',expectedRevision:approved.revision,reason:'تصحیح ساعت پایان'};
 assert.equal((await post(edit,'work')).status,409);
 assert.equal(db.prepare('SELECT status FROM personnel_work_approvals WHERE work_id=?').get(row.id).status,'registered');
 assert.equal(db.prepare('SELECT end_time AS end FROM personnel_work_records WHERE id=?').get(row.id).end,'18:00');
 assert.deepEqual({...salary()},{minutes:120,amount:280000,net:19480000});
});

test('final overtime decisions reject exact and partial overlap across different request keys, including a competing final decision',async()=>{
 schema();seedPeople();const manager=factoryManager(db);
 const record=async(startTime,endTime)=>{
   actor=user('usr-azizi');
   const res=await post(work('ASSEMBLY',{startTime,endTime}),'work');
   assert.equal(res.status,200,await res.clone().text());
   const id=db.prepare('SELECT id FROM personnel_work_records ORDER BY rowid DESC LIMIT 1').get().id;
   return (await res.json()).rows.find(r=>r.id===id);
 };
 const approve=async row=>{actor=manager;return post({action:'approve-work',id:row.id,expectedRevision:row.revision},'work');};
 const a=await record('16:00','17:00'), same=await record('16:00','17:00'), partial=await record('16:30','18:00'), following=await record('17:00','18:00');
 assert.equal((await approve(a)).status,200);
 for(const other of [same,partial]){
   const res=await approve(other);assert.equal(res.status,409);assert.match((await res.json()).error,/هم‌پوشانی/);
 }
 assert.equal((await approve(following)).status,200);
 const later=await record('18:00','19:00'), racing=await record('18:30','19:30');
 beforeWrite=()=>{
    db.prepare("UPDATE personnel_work_approvals SET status='registered',final_user_id=?,final_reviewed_at=CURRENT_TIMESTAMP WHERE work_id=?").run(manager.id,racing.id);
    db.prepare(`INSERT INTO audit_events(id,area,action,entity_type,entity_id,summary,after_data,created_by_user_id,created_by_name)
      VALUES('test-racing','personnel','approve_work','personnel_work',?,'test','{"approvalPolicy":"factory-manager-v1"}',?,'test')`).run(racing.id,manager.id);
 };
 assert.equal((await approve(later)).status,409);
 assert.equal(db.prepare("SELECT count(*) n FROM personnel_work_approvals WHERE status='registered'").get().n,3);
 assert.equal(db.prepare("SELECT count(*) n FROM audit_events WHERE action='approve_work' AND entity_id IN (?,?,?)").get(same.id,partial.id,later.id).n,0);
});

test('0139 migration creates grant and work-approval tables and can run twice',()=>{
 schema();
 assert.equal(db.prepare("SELECT name FROM sqlite_schema WHERE name='hr_register_grants'").get()?.name,'hr_register_grants');
 assert.equal(db.prepare("SELECT name FROM sqlite_schema WHERE name='personnel_work_approvals'").get()?.name,'personnel_work_approvals');
 const again=readFileSync(new URL('drizzle/0139_hr_org_tree.sql',root),'utf8');
 assert.doesNotMatch(again,/\bINSERT\b/i);
 assert.doesNotMatch(again,/personnel_leave_supervisors/);
 db.exec(again);
 assert.equal(db.prepare("SELECT COUNT(*) n FROM hr_register_grants").get().n,0);
});

test('empty grants keep overtime registrars on self only and the org tree stays usable',async()=>{
 schema();seedPeople();
 assert.equal(db.prepare("SELECT COUNT(*) n FROM hr_register_grants").get().n,0);
 assert.equal(db.prepare("SELECT COUNT(*) n FROM personnel_leave_supervisors").get().n,0);
 const tree=await (await get('org-chart')).json();
 assert.ok(Array.isArray(tree.people)&&tree.people.length>0);
 assert.ok(Array.isArray(tree.positions)&&tree.positions.some(row=>row.id==='POS-FACTORY-MANAGER'&&row.isFinalApprover));
 assert.ok(tree.people.every(person=>Array.isArray(person.grants)&&person.grants.length===0&&!person.supervisorUserId));
 assert.equal(tree.unassigned.length,0);
 actor=user('usr-abdoli');
 assert.equal((await post(work('PER-HR-007'),'work')).status,403);
 assert.equal((await post(leave('PER-HR-002'))).status,200);
 actor=user('usr-milad-zamani','ممیز جامع سامانه');
 const globalLeave=await post(leave('FOREIGN'));
 assert.equal(globalLeave.status,200,await globalLeave.clone().text());
});

test('legacy overtime team ids become overtime grants only, never a hard-coded runtime list, and leave stays own-only until granted',async()=>{
 schema();seedPeople();
 assert.equal('usr-abdoli' in (LEGACY_OVERTIME_TEAMS||{}),true);
 await backfillHrOrgDefaults(adapter);
 const grants=db.prepare('SELECT registrar_user_id AS u,personnel_id AS p,can_register_leave AS leave,can_register_overtime AS ot FROM hr_register_grants ORDER BY u,p').all();
 const overtime=grants.filter(row=>row.ot && row.p!=='PER-PAHLAVAN');
 assert.deepEqual(overtime.map(row=>row.u+':'+row.p).sort(),[
  'usr-abdoli:PER-HR-007','usr-abdoli:PER-HR-011','usr-abdoli:PER-HR-015',
  'usr-karimi:PER-HR-008','usr-karimi:PER-HR-011','usr-karimi:PER-HR-015','usr-karimi:PER-SRC-045',
 ].sort());
 assert.ok(overtime.every(row=>row.leave===0));
 actor=user('usr-abdoli');denied=new Set();
 assert.equal((await post(work('PER-HR-007'),'work')).status,200);
 assert.equal((await post(work('FOREIGN'),'work')).status,403);
 assert.equal((await post(leave('PER-HR-007'))).status,403);
 assert.equal((await post(leave('PER-HR-002'))).status,200);
 const access=readFileSync(new URL('app/lib/leave-access.mjs',root),'utf8');
 assert.doesNotMatch(access,/directTeams/);
 assert.doesNotMatch(access,/PER-SRC-045/);
});
test('a uniquely named Pahlevanzadeh is assigned Abdoli as supervisor and both may register, without hard-coding a live id',async()=>{
 schema();seedPeople();
 await backfillHrOrgDefaults(adapter);
 const person=db.prepare("SELECT id FROM personnel WHERE replace(replace(full_name,'‌',''),' ','') LIKE '%پهلوانزاده%'").get();
 assert.equal(person.id,'PER-PAHLAVAN');
 assert.equal(db.prepare('SELECT supervisor_user_id AS id FROM personnel_leave_supervisors WHERE personnel_id=?').get(person.id)?.id,'usr-abdoli');
 const grants=db.prepare('SELECT registrar_user_id AS u,can_register_leave AS leave,can_register_overtime AS ot FROM hr_register_grants WHERE personnel_id=? ORDER BY u').all(person.id);
 assert.deepEqual(grants.map(row=>({u:row.u,leave:row.leave,ot:row.ot})),[{u:'usr-abdoli',leave:1,ot:1},{u:'usr-karimi',leave:1,ot:1}]);
 assert.doesNotMatch(readFileSync(new URL('drizzle/0139_hr_org_tree.sql',root),'utf8'),/PER-PAHLAVAN/);
 assert.doesNotMatch(readFileSync(new URL('app/lib/hr-org.mjs',root),'utf8'),/PER-PAHLAVAN/);
});

test('Pahlevanzadeh seed is a no-op when the name is ambiguous or a supervisor already exists',async()=>{
 schema();seedPeople();
 db.exec("INSERT INTO personnel(id,personnel_no,full_name,is_active) VALUES('PER-PAHLAVAN-2','131','علی پهلوان‌زاده',1)");
 await backfillHrOrgDefaults(adapter);
 assert.equal(db.prepare("SELECT COUNT(*) n FROM personnel_leave_supervisors WHERE personnel_id LIKE 'PER-PAHLAVAN%'").get().n,0);
 db.exec("DELETE FROM personnel WHERE id='PER-PAHLAVAN-2'");
 db.prepare('INSERT INTO personnel_leave_supervisors(personnel_id,supervisor_user_id,updated_by_user_id) VALUES(?,?,?)').run('PER-PAHLAVAN','usr-karimi','usr-milad-zamani');
 await backfillHrOrgDefaults(adapter);
 assert.equal(db.prepare('SELECT supervisor_user_id AS id FROM personnel_leave_supervisors WHERE personnel_id=?').get('PER-PAHLAVAN').id,'usr-karimi');
});

test('leave registered by the assigned supervisor skips to the manager and that supervisor cannot finalize it',async()=>{
 schema();seedPeople();const manager=factoryManager(db);
 await backfillHrOrgDefaults(adapter);
 actor=user('usr-abdoli');
 const created=await post(leave('PER-PAHLAVAN'));
 assert.equal(created.status,200,await created.clone().text());
 const row=(await created.json()).leaves.find(item=>item.personnelId==='PER-PAHLAVAN'&&item.leaveDate==='1405/08/01');
 assert.equal(row.status,'pending_manager');
 assert.equal((await post({action:'approve-leave',id:row.id,expectedRevision:row.revision})).status,403);
 actor=manager;
 const approved=await post({action:'approve-leave',id:row.id,expectedRevision:row.revision});
 assert.equal(approved.status,200,await approved.clone().text());
 assert.equal((await approved.json()).leaves.find(item=>item.id===row.id).status,'registered');
});

test('a legacy request still waiting for its first review can progress to the designated manager',async()=>{
 schema();seedPeople();const manager=factoryManager(db);
 await backfillHrOrgDefaults(adapter);
 actor=user('usr-karimi');
 const created=await post(leave('PER-PAHLAVAN'));
 assert.equal(created.status,200,await created.clone().text());
 let row=(await created.json()).leaves.find(item=>item.personnelId==='PER-PAHLAVAN'&&item.leaveDate==='1405/08/01');
 db.prepare("UPDATE personnel_leaves SET status='pending_supervisor' WHERE id=?").run(row.id);
 row=(await(await get()).json()).leaves.find(item=>item.id===row.id);
 assert.equal(row.status,'pending_supervisor');
 actor=user('usr-abdoli');
 const mid=await post({action:'approve-leave',id:row.id,expectedRevision:row.revision});
 assert.equal(mid.status,200,await mid.clone().text());
 row=(await mid.json()).leaves.find(item=>item.id===row.id);
 assert.equal(row.status,'pending_manager');
 actor=manager;
 const done=await post({action:'approve-leave',id:row.id,expectedRevision:row.revision});
 assert.equal(done.status,200,await done.clone().text());
 assert.equal((await done.json()).leaves.find(item=>item.id===row.id).status,'registered');
});
test('legacy pending overtime can complete its first review; new overtime goes direct and new missions also require final review',async()=>{
 schema();seedPeople();const manager=factoryManager(db);
 await backfillHrOrgDefaults(adapter);
 actor=user('usr-karimi');
 const waiting=await post(work('PER-PAHLAVAN'),'work');
 assert.equal(waiting.status,200,await waiting.clone().text());
 let row=(await waiting.json()).rows.find(item=>item.personnelId==='PER-PAHLAVAN');
 db.prepare("UPDATE personnel_work_approvals SET status='pending_supervisor' WHERE work_id=?").run(row.id);
 row=(await(await get('work')).json()).rows.find(item=>item.id===row.id);
 assert.equal(row.status,'pending_supervisor');
 actor=user('usr-abdoli');
 const mid=await post({action:'approve-work',id:row.id,expectedRevision:row.revision},'work');
 assert.equal(mid.status,200,await mid.clone().text());
 row=(await mid.json()).rows.find(item=>item.id===row.id);
 assert.equal(row.status,'pending_manager');
 actor=manager;
 const done=await post({action:'approve-work',id:row.id,expectedRevision:row.revision},'work');
 assert.equal(done.status,200,await done.clone().text());
 assert.equal((await done.json()).rows.find(item=>item.id===row.id).status,'registered');
 actor=user('usr-abdoli');
 const skipped=await post(work('PER-PAHLAVAN'),'work');
 assert.equal(skipped.status,200,await skipped.clone().text());
 assert.equal((await skipped.json()).rows.find(item=>item.personnelId==='PER-PAHLAVAN'&&item.status==='pending_manager').status,'pending_manager');
 actor=user('usr-azizi');
 const beforeSources=db.prepare('SELECT count(*) n FROM payroll_overtime_sources').get().n;
 const mission=await post({...work('ASSEMBLY'),workType:'mission'},'work');
 assert.equal(mission.status,200,await mission.clone().text());
 const missionRow=(await mission.json()).rows.find(item=>item.personnelId==='ASSEMBLY'&&item.workType==='mission');
 assert.equal(missionRow.status,'pending_manager');
 actor=manager;
 const missionAccepted=await post({action:'approve-work',id:missionRow.id,expectedRevision:missionRow.revision},'work');
 assert.equal(missionAccepted.status,200,await missionAccepted.clone().text());
 assert.equal(db.prepare('SELECT status FROM personnel_work_approvals WHERE work_id=?').get(missionRow.id).status,'registered');
 assert.equal(db.prepare('SELECT count(*) n FROM payroll_overtime_sources').get().n,beforeSources);
});

test('mission for the manager is decided only by Milad and a rejected mission has no payroll effect',async()=>{
 schema();seedPeople();const manager=factoryManager(db),owner=user('usr-milad-zamani','مدیر کارخانه');
 db.prepare("INSERT OR REPLACE INTO role_permissions(id,role_title,view_id,can_view,can_approve) VALUES('test-mission-owner','مدیر کارخانه','leave',1,1)").run();
 actor=owner;
 const created=await post({...work('PER-75fb7cb1-b'),workType:'mission'},'work');
 assert.equal(created.status,200,await created.clone().text());
 const row=(await created.json()).rows.find(item=>item.workType==='mission');
 assert.equal(row.status,'pending_manager');
 assert.equal(db.prepare("SELECT user_id FROM user_notifications WHERE dedupe_key LIKE 'work-final:%'").get().user_id,owner.id);
 const decision={action:'reject-work',id:row.id,expectedRevision:row.revision,reason:'رد درخواست آزمایشی'};
 actor=manager;
 assert.equal((await post(decision,'work')).status,403);
 actor=owner;
 assert.equal((await post(decision,'work')).status,200);
 assert.equal(db.prepare('SELECT status FROM personnel_work_approvals WHERE work_id=?').get(row.id).status,'rejected');
 assert.equal(db.prepare('SELECT count(*) n FROM payroll_overtime_sources').get().n,0);
});

test('absence still registers immediately without a supervisor',async()=>{
 schema();seedPeople();
 actor=user('usr-abdoli');
 const response=await post(leave('PER-HR-002',{leaveCategory:'absence'}));
 assert.equal(response.status,200,await response.clone().text());
 assert.equal((await response.json()).leaves.find(item=>item.personnelId==='PER-HR-002'&&item.leaveCategory==='absence').status,'registered');
});

test('Azizi can still register workforce leave without an org grant',async()=>{
 schema();seedPeople();
 actor=user('usr-azizi');
 const response=await post(leave('ASSEMBLY'));
 assert.equal(response.status,200,await response.clone().text());
});

test('managers can move a person, change the supervisor, and set who may register, and the tree API exposes the result',async()=>{
 schema();seedPeople();
 await backfillHrOrgDefaults(adapter);
 actor=user('usr-milad-zamani','مدیر کارخانه');
 const tree=await(await get('org-chart')).json();
 assert.equal(tree.permissions.canEdit,true);
 const pahlavan=tree.people.find(row=>row.fullName.includes('پهلوان'));
 assert.equal(pahlavan.supervisorUserId,'usr-abdoli');
 const moved=await post({action:'save-org-node',personnelId:pahlavan.id,supervisorUserId:'usr-karimi',expectedSupervisorUserId:'usr-abdoli',grants:[
  {registrarUserId:'usr-karimi',canRegisterLeave:true,canRegisterOvertime:true},
  {registrarUserId:'usr-abdoli',canRegisterLeave:true,canRegisterOvertime:false},
 ]},'org-chart');
 assert.equal(moved.status,200,await moved.clone().text());
 const after=await(await get('org-chart')).json();
 const row=after.people.find(item=>item.id===pahlavan.id);
 assert.equal(row.supervisorUserId,'usr-karimi');
 assert.deepEqual(row.grants.map(item=>({u:item.registrarUserId,leave:Number(item.canRegisterLeave),ot:Number(item.canRegisterOvertime)})).sort((a,b)=>a.u.localeCompare(b.u)),[
  {u:'usr-abdoli',leave:1,ot:0},{u:'usr-karimi',leave:1,ot:1},
 ]);
 actor=user('usr-abdoli');
 assert.equal((await post(work('PER-PAHLAVAN'),'work')).status,403);
 assert.equal((await post(leave('PER-PAHLAVAN'))).status,200);
});

test('a supervisor cannot be assigned to themselves and stale tree writes conflict',async()=>{
 schema();seedPeople();
 await backfillHrOrgDefaults(adapter);
 actor=user('usr-milad-zamani','مدیر کارخانه');
 assert.equal((await post({action:'save-org-node',personnelId:'PER-HR-002',supervisorUserId:'usr-abdoli',expectedSupervisorUserId:'',grants:[]},'org-chart')).status,400);
 const first=await post({action:'save-org-node',personnelId:'FOREIGN',supervisorUserId:'usr-abdoli',expectedSupervisorUserId:'',grants:[]},'org-chart');
 assert.equal(first.status,200,await first.clone().text());
 assert.equal((await post({action:'save-org-node',personnelId:'FOREIGN',supervisorUserId:'usr-karimi',expectedSupervisorUserId:'',grants:[]},'org-chart')).status,409);
});
test('org chart screens and all writes use the dedicated grant even when payroll edits remain available',async()=>{
 schema();seedPeople();denied.add('org-chart:view');denied.add('org-chart:edit');
 assert.equal((await get('org-chart')).status,403);
 for(const action of ['save-org-node','save-org-position','archive-org-position']){
  assert.equal((await post({action},'org-chart')).status,403);
 }
 denied.delete('org-chart:view');
 db.exec(`INSERT INTO factory_users(id,username,display_name,role_title,is_active) VALUES('REGISTER-QA','REGISTER-QA','ثبت‌کننده ساختگی','نقش ساختگی',1),('CANDIDATE-QA','CANDIDATE-QA','نامزد ویرایش ساختگی','نقش ساختگی',1);
   INSERT INTO hr_register_grants(personnel_id,registrar_user_id,can_register_leave,can_register_overtime,updated_by_user_id) VALUES('FOREIGN','REGISTER-QA',1,0,'employee')`);
 const read=await get('org-chart');assert.equal(read.status,200);const observer=await read.json();assert.equal(observer.permissions.canEdit,false);
 assert.deepEqual(observer.accounts,[]);assert.ok(observer.positions.length);
 const person=observer.people.find(p=>p.id==='FOREIGN');assert.equal(person.fullName,'خارج از تیم');
 assert.ok(person.grants.some(g=>g.name==='ثبت‌کننده ساختگی'&&g.canRegisterLeave===1&&!g.registrarUserId));
 assert.ok(!JSON.stringify(observer).includes('CANDIDATE-QA'));
 denied.add('payroll:edit');denied.add('leave:view');denied.delete('org-chart:edit');
 const editor=await(await get('org-chart')).json();assert.equal(editor.permissions.canEdit,true);
 assert.ok(editor.accounts.some(a=>a.id==='CANDIDATE-QA'));
 assert.ok(editor.people.find(p=>p.id==='FOREIGN').grants.some(g=>g.registrarUserId==='REGISTER-QA'));
 assert.equal((await post({action:'save-org-position',title:'جایگاه آزمایشی',holderIds:[]},'org-chart')).status,200);
});

test('shift definition grants control viewing, creation, editing and deactivation independently of payroll',async()=>{
 schema();
 actor=user('test-shift-role');
 denied=new Set(['payroll:view','payroll:record','module:view','forms:view',
  'shift-definitions:view','shift-definitions:record','shift-definitions:edit','shift-definitions:delete']);
 const shift={action:'save-shift',code:'TEST',name:'شیفت نمونه',startTime:'08:00',endTime:'16:00',breakMinutes:30,isActive:true};
 assert.equal((await get('shifts')).status,403);
 assert.equal((await post(shift,'shifts')).status,403);
 denied.delete('shift-definitions:view');
 const read=await get('shifts');assert.equal(read.status,200);
 const minimal=response=>assert.deepEqual(Object.keys(response).sort(),['shiftPermissions','shifts']);
 const data=await read.json();minimal(data);
 assert.deepEqual(data.shiftPermissions,{canRecord:false,canEdit:false,canDelete:false});
 assert.equal((await post(shift,'shifts')).status,403);
 assert.equal((await get('')).status,403);
 assert.equal((await post({action:'save-personnel'},'shifts')).status,400);
 denied.delete('shift-definitions:record');
 const created=await post(shift,'shifts');assert.equal(created.status,200);
 const after=await created.json();minimal(after);
 const row=after.shifts.find(s=>s.code==='TEST');assert.ok(row?.id);
 assert.deepEqual(Object.keys(row).sort(),['id','code','name','startTime','endTime','breakMinutes','isActive'].sort());
 const edit={...shift,id:row.id,name:'نام اصلاح شده'};
 assert.equal((await post(edit,'shifts')).status,403);
 denied.add('shift-definitions:record');denied.delete('shift-definitions:edit');
 assert.equal((await post({...shift,code:'NEW'},'shifts')).status,403);
 assert.equal((await post({...edit,id:'missing'},'shifts')).status,404);
 assert.equal((await post(edit,'shifts')).status,200);
 assert.equal((await post({...edit,isActive:false},'shifts')).status,403);
 denied.delete('shift-definitions:delete');
 const archived=await post({...edit,isActive:false},'shifts');assert.equal(archived.status,200);
 assert.equal((await archived.json()).shifts.find(s=>s.id===row.id).isActive,0);
 denied.add('shift-definitions:edit');
 assert.equal((await post(edit,'')).status,403);
 assert.equal(db.prepare("SELECT COUNT(*) n FROM work_shifts WHERE code IN ('TEST','NEW')").get().n,1);
});

test('legacy payroll callers retain their authorized response; shift-only callers receive only shifts',async()=>{
 schema();
 const shift={action:'save-shift',code:'LEGACY',name:'شیفت تست',startTime:'08:00',endTime:'16:00'};
 const first=await post(shift,'');assert.equal(first.status,200);
 const full=await first.json();assert.ok(Array.isArray(full.payrollEntries));assert.ok(Array.isArray(full.personnel));
 const id=full.shifts.find(row=>row.code==='LEGACY').id;
 denied.add('payroll:view');
 const restricted=await post({...shift,id},'');assert.equal(restricted.status,200);
 assert.deepEqual(Object.keys(await restricted.json()).sort(),['shiftPermissions','shifts']);
});

test('standalone shift bootstrap preserves the established default on older local schemas',async()=>{
 schema();
 db.exec('DROP TABLE work_shifts');
 const first=await get('shifts');assert.equal(first.status,200);
 const {shifts}=await first.json();assert.equal(shifts.length,1);assert.equal(shifts[0].id,'SHIFT-1');
 db.prepare("UPDATE work_shifts SET name='عنوان قبلی' WHERE id='SHIFT-1'").run();
 const again=await(await get('shifts')).json();assert.equal(again.shifts[0].name,'عنوان قبلی');
});

test('account chart titles require both existing view grants but no chart editing grant',async()=>{
 schema();seedPeople();
 const slots=[
  {id:11,parentId:0,title:'معاونت تولید',holders:[{type:'account',id:'usr-milad-zamani',name:'حساب مالک'}],vacancy:null},
  {id:98,parentId:11,title:'مسئول خرید',holders:[{type:'person',id:'PER-HR-002',name:'متصدی نمونه'}],vacancy:null},
  {id:164,parentId:11,title:'مسئول اداری و منابع انسانی',holders:[{type:'person',id:'PER-HR-002',name:'متصدی نمونه'}],vacancy:null}
 ];
 db.prepare('INSERT INTO org_chart_publications(source_hash,revision,holders_json,created_by_user_id) VALUES(?,?,?,?)')
   .run(chartSource,'fixture',JSON.stringify({positions:slots}),'usr-milad-zamani');
 for(const permission of ['admin:users:view','org-chart:view']){
  denied.add(permission);
  const response=await get('account-chart-titles');
  assert.equal(response.status,403);
  assert.equal((await response.json()).titles,undefined);
  denied.delete(permission);
 }
 denied.add('org-chart:edit');
 const before=db.prepare('SELECT total_changes() n').get().n;
 const response=await get('account-chart-titles');
 assert.equal(response.status,200);
 assert.equal(response.headers.get('cache-control'),'private, no-store');
 const {titles}=await response.json();
 assert.deepEqual(titles['usr-milad-zamani'],['معاونت تولید']);
 assert.deepEqual(titles['usr-abdoli'],['مسئول خرید','مسئول اداری و منابع انسانی']);
 assert.deepEqual(titles.employee,[]);
 assert.equal(db.prepare('SELECT total_changes() n').get().n,before);
});

test('only the final factory manager can adjust pending staff hours, and only the approved minutes reach payroll',async()=>{
 schema();seedPeople();const manager=factoryManager(db);
 db.prepare("INSERT INTO payroll_entries(id,period_label,personnel_id,personnel_name,work_days,base_salary,created_by_user_id,created_by_name) VALUES('hours-salary','1405/08','ASSEMBLY','آزمون',30,19200000,'test','test')").run();
 actor=user('usr-azizi');
 const hours={startTime:'10:00',endTime:'12:00'};
 const leaves=await post(leave('ASSEMBLY',{leaveType:'hourly',...hours}));
 const leaveRow=(await leaves.json()).leaves.find(r=>r.personnelId==='ASSEMBLY');
 const workRows=await post(work('ASSEMBLY'),'work');
 const overtime=(await workRows.json()).rows.find(r=>r.personnelId==='ASSEMBLY');
 const minuteTotal=()=>db.prepare("SELECT overtime_minutes n FROM payroll_entries WHERE id='hours-salary'").get().n;
 for(const [kind,row,scope] of [['leave',leaveRow,'leaves'],['work',overtime,'work']]){
  const fields={action:'adjust-'+kind+'-time',id:row.id,expectedRevision:row.revision,startTime:'11:15',endTime:'12:00'};
  actor=user('usr-azizi');
  assert.equal((await post(fields,scope)).status,403);
  actor=manager;
  const rowsFrom=body=>kind==='leave'?body.leaves:body.rows;
  const pending=rowsFrom(await(await get(scope)).json()).find(r=>r.id===row.id);
  assert.equal(pending.canAdjustTime,true);
  assert.equal((await post({...fields,endTime:'11:14'},scope)).status,400);
  assert.equal((await post({...fields,personnelId:'FOREIGN'},scope)).status,400);
  beforeWrite=()=>db.prepare("UPDATE role_permissions SET can_approve=0 WHERE role_title=?").run(manager.roleTitle);
  assert.equal((await post(fields,scope)).status,409);
  db.prepare("UPDATE role_permissions SET can_approve=1 WHERE role_title=?").run(manager.roleTitle);
  const saved=await post(fields,scope);assert.equal(saved.status,200,await saved.clone().text());
  const revised=rowsFrom(await saved.json()).find(r=>r.id===row.id);
  assert.equal(revised.minutes,45);assert.equal(revised.status,'pending_manager');assert.notEqual(revised.revision,row.revision);
  assert.equal(minuteTotal(),0);
  assert.equal(db.prepare("SELECT count(*) n FROM personnel_leave_allocations WHERE leave_id=?").get(leaveRow.id).n,kind==='leave'?0:1);
  const log=db.prepare("SELECT before_data,after_data,created_by_user_id FROM audit_events WHERE entity_id=? AND action=?").get(row.id,'adjust_'+kind+'_time');
  assert.equal(log.created_by_user_id,manager.id);assert.equal(JSON.parse(log.before_data).minutes,120);assert.equal(JSON.parse(log.after_data).minutes,45);
  assert.equal((await post({action:'approve-'+kind,id:row.id,expectedRevision:row.revision},scope)).status,409);
  const final=await post({action:'approve-'+kind,id:row.id,expectedRevision:revised.revision},scope);
  assert.equal(final.status,200,await final.clone().text());
  const approved=rowsFrom(await final.json()).find(r=>r.id===row.id);
  assert.equal(approved.canAdjustTime,false);assert.equal(approved.minutes,45);
  assert.ok([403,409].includes((await post({...fields,expectedRevision:approved.revision,startTime:'08:00'},scope)).status));
  actor=user('usr-milad-zamani');
  const edit={...(kind==='work'?work('ASSEMBLY'):leave('ASSEMBLY',{leaveType:'hourly'})),action:'update-'+kind,id:approved.id,
    expectedRevision:approved.revision,startTime:'07:00',endTime:'12:00',reason:'آزمون قفل درخواست قطعی'};
  assert.equal((await post(edit,scope)).status,409);
  if(kind==='leave')assert.equal((await post({action:'cancel-leave',id:approved.id,expectedRevision:approved.revision,reason:'آزمون'},scope)).status,409);

 }
 assert.equal(minuteTotal(),45);
});

test('reviewer time corrections exclude whole-day leave, missions, rejected requests and own requests',async()=>{
 schema();seedPeople();const manager=factoryManager(db);actor=user('usr-milad-zamani');
 const daily=(await(await post(leave('ASSEMBLY'))).json()).leaves.find(r=>r.personnelId==='ASSEMBLY');
 const hourly=(await(await post(leave('PER-HR-011',{leaveType:'hourly',startTime:'08:00',endTime:'10:00'}))).json()).leaves.find(r=>r.personnelId==='PER-HR-011');
 for(const [person,workType] of [['PER-75fb7cb1-b','overtime'],['ASSEMBLY','mission']])assert.equal((await post(work(person,{workType}),'work')).status,200);
 actor=manager;
 const adjust=(kind,row)=>post({action:'adjust-'+kind+'-time',id:row.id,expectedRevision:row.revision,startTime:'07:00',endTime:'08:00'},kind==='leave'?'leaves':'work');
 for(const row of (await(await get('work')).json()).rows){
  assert.equal(row.canAdjustTime,false);assert.equal((await adjust('work',row)).status,403);
 }
 assert.equal((await adjust('leave',daily)).status,403);
 const result=await post({action:'reject-leave',id:hourly.id,expectedRevision:hourly.revision,reason:'دلیل آزمایشی'});
 assert.equal(result.status,200);
 const rejected=(await result.json()).leaves.find(row=>row.id===hourly.id);
 assert.ok([403,409].includes((await adjust('leave',rejected)).status));
});

test('adjusting or approving hours cannot overlap a short Persian archive date and payroll retains its minutes',async()=>{
 schema();seedPeople();const manager=factoryManager(db);const person='ASSEMBLY',day='1405/09/03';
 db.prepare("INSERT INTO payroll_entries(id,period_label,personnel_id,personnel_name,work_days,base_salary,created_by_user_id,created_by_name) VALUES('short-day','1405/09','ASSEMBLY','آزمون',30,19200000,'test','test')").run();
 for(const kind of ['work','leave']){
  const scope=kind==='work'?'work':'leaves',lookup=body=>kind==='work'?body.rows:body.leaves;
  const submit=async(startTime,endTime)=>{
   actor=user('usr-azizi');
   const payload=kind==='work'?work(person,{workDate:day,startTime,endTime}):leave(person,{leaveDate:day,leaveType:'hourly',startTime,endTime});
   const response=await post(payload,scope);assert.equal(response.status,200,await response.clone().text());
   return lookup(await response.json()).find(r=>r.personnelId===person&&r.startTime===startTime);
  };
  const existing=await submit('15:00','16:00'),next=await submit('16:00','17:00');
  const decision=row=>post({action:'approve-'+kind,id:row.id,expectedRevision:row.revision},scope);
  actor=manager;assert.equal((await decision(existing)).status,200);
  if(kind==='work')db.prepare('UPDATE personnel_work_records SET work_date=? WHERE id=?').run('۱۴۰۵/۹/۳',existing.id);
  else db.prepare('UPDATE personnel_leaves SET leave_date=?,leave_end_date=? WHERE id=?').run('۱۴۰۵/۹/۳','۱۴۰۵/۹/۳',existing.id);
  const conflict=await post({action:'adjust-'+kind+'-time',id:next.id,expectedRevision:next.revision,startTime:'15:45',endTime:'17:00'},scope);
  assert.equal(conflict.status,409,await conflict.clone().text());
  assert.equal((await decision(next)).status,200);
 }
 assert.equal(db.prepare("SELECT overtime_minutes n FROM payroll_entries WHERE id='short-day'").get().n,120);
});
