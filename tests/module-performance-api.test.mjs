import test from 'node:test';
import assert from 'node:assert/strict';
import {assemblyRuntimeFixture} from './fixtures/assembly-module-runtime-api.mjs';
import {modulePerformance} from '../app/lib/module-performance.mjs';
import {moduleStandard,performanceStandards} from '../app/lib/production-standards.mjs';
import {productionMonthForDate} from '../app/lib/production-period.mjs';

const supervisor='usr-yazdan';
const manager='usr-milad-zamani';
const setup=t=>{
  const f=assemblyRuntimeFixture();
  t.after(()=>f.close());
  for(const [role,view,approve] of [['سرپرست تولید','performance',1],['ممیز جامع سامانه','reports',0]]){
    f.sql.prepare(`INSERT INTO role_permissions(id,role_title,view_id,can_view,can_approve) VALUES(?,?,?,1,?)
      ON CONFLICT(role_title,view_id) DO UPDATE SET can_view=1,can_approve=excluded.can_approve`)
      .run('TEST-'+view,role,view,approve);
  }
  return f;
};
const ok=async(response,status=200)=>{
  assert.equal(response.status,status,await response.clone().text());
  return response.json();
};
const review=(recordId,expectedRevision=0,performanceState='approved')=>({action:'review-performance',recordId,expectedRevision,performanceState});
const current=async(f,actor=manager,query='?report=1')=>(await ok(await f.recordList(actor,query))).records;
const rating=r=>[r.performance_min_per_hour,r.performance_max_per_hour,r.performance_state];
const inventory=f=>JSON.stringify(f.sql.prepare('SELECT * FROM inventory_movements ORDER BY rowid').all());

test('resolve approved route labels only, including the Stapler-specific final QC alias',()=>{
  for(const standard of performanceStandards) {
    assert.equal(moduleStandard('محصول آزمون',{label:standard.moduleName}),standard);
  }
  assert.equal(moduleStandard('تروکار 12',{label:'QC مرحلهٔ نهایی'}),undefined);
  assert.equal(moduleStandard('تروکار 12',{label:'ماندرن 2'}).minPerHour,42);
  assert.equal(moduleStandard('استپلر 60P',{label:'QC فایر'}),undefined);
  assert.equal(moduleStandard('استپلر 60P',{label:'ربات پوشر',title:'پرچ بغل'}),undefined);
});

test('module create resolves the selected standard server-side, review preserves quantities and appears in management report',async t=>{
  const f=setup(t);
  f.pushers(20);
  f.sql.exec("UPDATE work_shifts SET start_time='07:00',end_time='17:00',break_minutes=90 WHERE code='1'");
  const input=await f.payload({performanceMinPerHour:1,performanceMaxPerHour:9999});
  const createKey=crypto.randomUUID();
  const {record}=await ok(await f.post(input,{key:createKey}),201);
  const baseline=inventory(f);
  assert.deepEqual(rating(record),[64,68,'pending_supervisor']);
  assert.equal((await ok(await f.post(input,{key:createKey}))).record.id,record.id);
  for (const [actor,query] of [[supervisor,''],['test-denied','?performance=1'],[supervisor,'?report=1&performance=1']]) {
    const [regular]=await current(f,actor,query);
    assert.ok(!Object.hasOwn(regular,'operatorPersonnelId'));
    assert.ok(!Object.hasOwn(regular,'operatorPersonnelNumber'));
  }
  const [pending]=await current(f,supervisor,'?performance=1');
  assert.equal(pending.operatorPersonnelId,input.operatorPersonnelId);
  assert.equal(modulePerformance([pending]).months[0].efficiency,null);
  assert.ok(!Object.hasOwn(pending,'operatorPersonnelNumber'));
  const [unauthorized]=await current(f,'test-denied','?report=1');
  assert.ok(!Object.hasOwn(unauthorized,'operatorPersonnelNumber'));
  assert.ok(!Object.hasOwn(unauthorized,'operatorPersonnelId'));
  const decision=review(record.id,pending.revision),key=crypto.randomUUID();
  assert.equal((await f.post(decision,{actor:'test-denied'})).status,403);
  assert.equal((await f.post({...decision,expectedRevision:undefined})).status,409);
  assert.equal((await f.post(review(record.id,33))).status,409);
  assert.equal((await f.post(review('missing'))).status,404);
  assert.equal((await ok(await f.post(decision,{key}))).ok,true);
  assert.equal((await ok(await f.post(decision,{key}))).replayed,true);
  assert.equal((await f.post(review(record.id,1,'returned'))).status,409);
  const rows=await current(f);
  assert.equal(rows.length,1);
  const [approved]=rows;
  assert.equal(approved.operatorPersonnelNumber,'TEST-PERSON');
  assert.equal(approved.performanceState,'approved');
  assert.deepEqual([approved.performanceMinPerHour,approved.performanceMaxPerHour,approved.healthyCount,approved.actualMinutes],[64,68,10,60]);
  assert.ok(approved.supervisorReviewAt&&approved.supervisorReviewName);
  assert.equal(approved.revision,1);
  const measured=modulePerformance(rows);
  assert.equal(measured.rows[0].eligibleMinutes,51);
  assert.equal(measured.months[0].negativeMinutes,51-10*60/64);
  assert.equal(measured.months[0].positiveMinutes,0);
  assert.equal(modulePerformance(await current(f,supervisor,'?performance=1')).months[0].efficiency,measured.months[0].efficiency);
  const [event]=JSON.parse(approved.editHistory);
  assert.equal(event.before.performance_state,'pending_supervisor');
  assert.equal(event.after.performance_state,'approved');
  assert.equal(inventory(f),baseline);
  const {record:second}=await ok(await f.post(await f.payload({startTime:'09:00',endTime:'10:00'})),201);
  assert.deepEqual(rating(second),[64,68,'pending_supervisor']);
});

test('return, edit and approve respect vintage rates, contested revisions, cancellation and closed month',async t=>{
  const f=setup(t);
  const original=await f.payload({moduleName:'QC مرحلهٔ نهایی',jawCondition:'new'});
  const {record}=await ok(await f.post(original),201);
  assert.deepEqual(rating(record),[56,62,'pending_supervisor']);
  const id=record.id;
  f.sql.prepare('UPDATE module_records SET performance_min_per_hour=37,performance_max_per_hour=43 WHERE id=?').run(id);
  const update={...original,action:'update',id,expectedRevision:0,reason:'اصلاح شرح آزمایشی',notes:'شرح اصلاح شده',performanceMaxPerHour:888};
  await ok(await f.post(review(id,0,'returned')));
  assert.equal((await current(f))[0].performanceState,'returned');
  assert.equal((await f.post(update)).status,409);
  await ok(await f.post({...update,expectedRevision:1}));
  const [edited]=await current(f);
  assert.deepEqual([edited.performanceState,edited.performanceMinPerHour,edited.performanceMaxPerHour,edited.revision],['pending_supervisor',37,43,2]);
  assert.equal((await f.post(review(id,1))).status,409);
  const decisions=await Promise.all([f.post(review(id,2)),f.post(review(id,2,'returned'))]);
  assert.deepEqual(decisions.map(r=>r.status).sort(),[200,409]);
  assert.equal((await current(f))[0].revision,3);
  const {record:legacy}=await ok(await f.post(original),201);
  f.sql.prepare("UPDATE module_records SET performance_min_per_hour=0,performance_max_per_hour=0,performance_state='not_applicable' WHERE id=?").run(legacy.id);
  await ok(await f.post({...update,id:legacy.id}));
  const unscored=(await current(f)).find(r=>r.id===legacy.id);
  assert.deepEqual([unscored.performanceMinPerHour,unscored.performanceMaxPerHour,unscored.performanceState],[0,0,'not_applicable']);
  assert.equal((await f.post(review(legacy.id,1))).status,409);
  const {record:cancelled}=await ok(await f.post(original),201);
  f.sql.prepare("UPDATE record_operation_details SET details_json=json_set(details_json,'$.moduleCancellation.status','cancelled') WHERE record_id=?").run(cancelled.id);
  assert.equal((await f.post(review(cancelled.id))).status,409);
  assert.ok(!(await current(f)).some(r=>r.id===cancelled.id));
  assert.ok(!modulePerformance(await current(f,supervisor,'?performance=1')).rows.some(r=>r.row.id===cancelled.id));
  const {record:closed}=await ok(await f.post(original),201);
  f.sql.prepare(`INSERT INTO monthly_closings(id,close_no,plan_month,status,closed_by_user_id,closed_by_name)
    VALUES('TEST-CLOSE','TEST-CLOSE',?,'closed','usr-milad-zamani','مدیر')`).run(productionMonthForDate(closed.work_date));
  const before=f.snapshot();
  const blocked=await f.post(review(closed.id));
  assert.equal(blocked.status,409);
  assert.match((await blocked.json()).error,/ماه بسته/);
  assert.equal((await f.post({...update,id:closed.id})).status,409);
  assert.equal(f.snapshot(),before);
});

test('team, invalid range, missing identity and unlisted stage do not gain individual approval',async t=>{
  const f=setup(t);
  f.sql.exec("INSERT INTO personnel(id,personnel_no,full_name,is_active) VALUES('TEST-HELPER','0002','همکار آزمون',1)");
  const input=await f.payload({moduleName:'QC مرحلهٔ نهایی',jawCondition:'new',performanceMinPerHour:7,performanceMaxPerHour:10});
  const {record}=await ok(await f.post({...input,helpers:[{personnelId:'TEST-HELPER',startTime:'08:15',endTime:'09:00'}]}),201);
  assert.deepEqual(rating(record),[0,0,'not_applicable']);
  const [team]=await current(f,supervisor,'?performance=1');
  assert.equal(team.helpers[0].verifiedPersonnelId,'TEST-HELPER');
  assert.ok(!Object.hasOwn(team.helpers[0],'verifiedPersonnelNumber'));
  f.sql.prepare("UPDATE module_records SET performance_min_per_hour=5,performance_max_per_hour=10,performance_state='pending_supervisor' WHERE id=?").run(record.id);
  assert.equal((await f.post(review(record.id))).status,409);
  const {record:solo}=await ok(await f.post(input),201);
  for(const [min,max,person] of [[0,10,'TEST-PERSON'],[12,10,'TEST-PERSON'],[7,10,'unlinked']]){
    f.sql.prepare('UPDATE module_records SET performance_min_per_hour=?,performance_max_per_hour=?,operator_user_id=? WHERE id=?').run(min,max,person,solo.id);
    assert.equal((await f.post(review(solo.id))).status,409);
  }
  const {record:unknown}=await ok(await f.post({...input,moduleName:'تمیزکاری',jawCondition:undefined}),201);
  assert.deepEqual(rating(unknown),[0,0,'not_applicable']);
});
