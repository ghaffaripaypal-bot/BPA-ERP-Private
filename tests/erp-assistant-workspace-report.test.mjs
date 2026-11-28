import assert from 'node:assert/strict';
import test from 'node:test';
import { erpAssistantFixture } from './fixtures/erp-assistant-data.mjs';
import { chartSource } from '../app/lib/org-chart-publication.mjs';

const role = 'نقش بدون مجوز برنامه';
const owner = 'usr-milad-zamani';
const day = '2026-11-27';

function fixture(t) {
  const f=erpAssistantFixture();
  t.after(f.close);
  const grant=f.sql.prepare(`INSERT INTO role_permissions(id,role_title,view_id,can_view)
    VALUES(?,?,?,1) ON CONFLICT(role_title,view_id) DO UPDATE SET can_view=1`);
  return {...f,grant:(view,actorRole=role)=>grant.run(actorRole+':'+view,actorRole,view),
    loadReports:()=>f.load(new URL('../app/server/erp-assistant-workspace-report.ts',import.meta.url)),
    request:(session='SYN-other')=>f.request('/api/erp-assistant',session),
  };
}

test('workspace tasks and projects obey current membership, and a removed member cannot replay saved report scope',async t=>{
  const f=fixture(t);
  f.grant('dashboard');
  f.grant('dashboard:tasks');
  f.sql.exec(`INSERT INTO task_projects(id,title,description,owner_user_id,created_by_user_id,created_by_name)
    VALUES('P-READ','پروژه نمونه','INTERNAL_DESCRIPTION','${owner}','${owner}','مالک');
    INSERT INTO task_projects(id,title,owner_user_id,created_by_user_id,created_by_name)
    VALUES('P-DENIED','NOT_VISIBLE_PROJECT','${owner}','${owner}','مالک');
    INSERT INTO task_project_members(project_id,user_id,added_by_user_id) VALUES('P-READ','other','${owner}');
    INSERT INTO tasks(id,project_id,title,description,created_by_user_id,created_by_name)
    VALUES('TASK-READ','P-READ','وظیفه نمونه','INTERNAL_TASK_BODY','${owner}','مالک'),
      ('TASK-DENIED','P-DENIED','NOT_VISIBLE_TASK','','${owner}','مالک');`);
  const service=f.loadReports();
  const [tasks,projects]=await Promise.all([
    service.readWorkspaceReport(f.request(),{resource:'tasks',filters:{scope:'accessible'}}),
    service.readWorkspaceReport(f.request(),{resource:'projects'}),
  ]);
  assert.equal(tasks.preview.rows[0].title,'وظیفه نمونه');
  assert.equal(projects.preview.rows[0].title,'پروژه نمونه');
  assert.doesNotMatch(JSON.stringify([tasks.preview,projects.preview]),/INTERNAL_|NOT_VISIBLE|TASK-READ|P-READ/);
  assert.equal(tasks.canExport,false);
  assert.equal(projects.canPrint,false);
  f.sql.exec("DELETE FROM task_project_members WHERE project_id='P-READ' AND user_id='other'");
  await assert.rejects(service.authorizeWorkspaceReport(f.request(),tasks.accessSpec,'view'),{code:'ACCESS_DENIED'});
  await assert.rejects(service.authorizeWorkspaceReport(f.request(),projects.accessSpec,'view'),{code:'ACCESS_DENIED'});
});

test('daily reports share personal/inbox and date boundaries without reading attachments or other owners',async t=>{
  const f=fixture(t);
  f.grant('daily-reports');
  f.grant('daily-reports','ممیز جامع سامانه');
  f.sql.prepare(`INSERT INTO daily_work_reports(id,user_id,report_date,author_name,author_role,recipient_user_id,title,body,
      attachments,status,last_request_id,request_hash,created_at,updated_at)
    VALUES('DR-OWN','other',?,'آزمایشی','نمونه',?,'گزارش نمونه','PRIVATE_REPORT_BODY','["PRIVATE_ATTACHMENT"]','submitted',
      'REQ-FIXTURE','HASH-FIXTURE',CURRENT_TIMESTAMP,CURRENT_TIMESTAMP),
    ('DR-HIDDEN','usr-abdoli',?,'آزمایشی دوم','نمونه',?,'NOT_VISIBLE_DAILY','','[]','submitted',
      'REQ-FIXTURE-HIDDEN','HASH-FIXTURE',CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)`).run(day,owner,day,owner);
  const service=f.loadReports();
  const filters={from:day,to:day};
  const result=await service.readWorkspaceReport(f.request(),{resource:'daily-reports',filters});
  assert.equal(result.preview.rows[0].title,'گزارش نمونه');
  assert.doesNotMatch(JSON.stringify(result.preview),/PRIVATE_|NOT_VISIBLE|DR-OWN/);
  await assert.rejects(service.readWorkspaceReport(f.request(),{resource:'daily-reports',filters:{...filters,mode:'inbox'}}),{code:'ACCESS_DENIED'});
  const inbox=await service.readWorkspaceReport(f.request('SYN-owner'),{resource:'daily-reports',filters:{...filters,mode:'inbox'}});
  assert.equal(inbox.preview.rows.length,2);
  await assert.rejects(service.readWorkspaceReport(f.request(),{resource:'daily-reports',filters:{from:'2026-02-31',to:day}}),{code:'INVALID_ARGUMENTS'});
});

test('the org chart reads only public slot values for its authorized viewers and never exports draft IDs',async t=>{
  const f=fixture(t);
  f.grant('org-chart');
  f.sql.prepare(`INSERT INTO org_chart_publications(source_hash,revision,holders_json,created_by_user_id)
    VALUES(?,?,?,'FIXTURE')`).run(chartSource,'SYN-CHART-REV',JSON.stringify({positions:[
    {id:1,parentId:0,title:'مدیر نمونه',holders:[{type:'account',id:'PRIVATE-ACCOUNT-ID',name:'نام چاپی'}],vacancy:null},
    {id:2,parentId:1,title:'سمت خالی',holders:[],vacancy:'explicit'},
  ]}));
  const service=f.loadReports(), result=await service.readWorkspaceReport(f.request(),{resource:'org-chart'});
  assert.equal(result.preview.rows[0].holder,'نام چاپی');
  assert.equal(result.preview.rows[1].parent,'مدیر نمونه');
  assert.doesNotMatch(JSON.stringify(result.preview),/PRIVATE-ACCOUNT-ID/);
  assert.equal(result.canExport,false);
  await assert.rejects(service.authorizeWorkspaceReport(f.request('SYN-planner'),result.accessSpec,'view'),{code:'ACCESS_DENIED'});
});

test('a closed month keeps its frozen summary and a broken snapshot cannot be replaced by live rows',async t=>{
  const f=fixture(t);
  f.grant('monthly-closing','ممیز جامع سامانه');
  const report={rows:[{productName:'محصول بسته‌شده',target:9}],materials:[],totals:{target:9},blockers:{},warnings:[]};
  f.sql.prepare("INSERT INTO monthly_closings(id,close_no,plan_month,status,snapshot_json,closed_by_user_id,closed_by_name) VALUES('MC-SYN','MC-SYN','آبان 1405','closed',?,'fixture','نمونه')").run(JSON.stringify(report));
  const service=f.loadReports(), request=f.request('SYN-owner');
  const value=await service.readWorkspaceReport(request,{resource:'monthly-closing',filters:{month:'۱۴۰۵/۰۸'}});
  assert.equal(value.preview.rows[0].product,'محصول بسته‌شده');
  f.sql.exec("UPDATE monthly_closings SET snapshot_json='{}' WHERE id='MC-SYN'");
  await assert.rejects(service.readWorkspaceReport(request,{resource:'monthly-closing',filters:{month:'آبان ۱۴۰۵'}}),{code:'REPORT_UNAVAILABLE'});
  await assert.rejects(service.readWorkspaceReport(f.request(),{resource:'monthly-closing',filters:{month:'آبان ۱۴۰۵'}}),{code:'ACCESS_DENIED'});
});

test('personal notifications and system metadata expose only the current authorized summaries',async t=>{
  const f=fixture(t);
  f.grant('dashboard');
  f.sql.exec(`INSERT INTO user_notifications(id,dedupe_key,user_id,title,detail,target_view) VALUES
    ('N-OWN','fixture-own','other','اعلان نمونه','PRIVATE_DETAIL','dashboard'),
    ('N-HIDDEN','fixture-other','usr-abdoli','NOT_VISIBLE_NOTICE','','dashboard');`);
  const service=f.loadReports();
  const alerts=await service.readWorkspaceReport(f.request(),{resource:'notifications',filters:{unread:true}});
  assert.equal(alerts.preview.rows[0].title,'اعلان نمونه');
  assert.doesNotMatch(JSON.stringify(alerts.preview),/PRIVATE_DETAIL|NOT_VISIBLE_NOTICE|fixture-own/);
  await assert.rejects(service.readWorkspaceReport(f.request(),{resource:'owner-dashboard'}),{code:'ACCESS_DENIED'});
  for(const [resource,scope] of [['backup-health','backup'],['admin-users','admin:users'],['admin-roles','admin:roles']]){
    f.sql.prepare(`INSERT INTO role_permissions(id,role_title,view_id,can_view) VALUES(?,?,?,0)
      ON CONFLICT(role_title,view_id) DO UPDATE SET can_view=0`).run(role+':'+scope,role,scope);
    await assert.rejects(service.readWorkspaceReport(f.request(),{resource}),{code:'ACCESS_DENIED'});
    if(resource.startsWith('admin-'))f.grant('admin');
    f.grant(scope);
    const reported=await service.readWorkspaceReport(f.request(),{resource});
    assert.ok(reported.preview.rows.length>0);
    assert.doesNotMatch(JSON.stringify(reported.preview),/password|token|credential|archiveKey|hasher|email|mobile/i);
    await assert.rejects(service.authorizeWorkspaceReport(f.request(),reported.accessSpec,'export'),{code:'ACCESS_DENIED'});
  }
});
