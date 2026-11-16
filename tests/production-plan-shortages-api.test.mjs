import test from 'node:test';import assert from 'node:assert/strict';import {shortageFixture} from './fixtures/production-plan-shortages-api.mjs';
test('actual authenticated GET reads copied SQLite without any DDL/DML or lazy bootstrap',async()=>{const f=shortageFixture();try{const before=f.sql.prepare('SELECT total_changes() n').get().n,schema=JSON.stringify(f.sql.prepare('SELECT type,name,sql FROM sqlite_master ORDER BY type,name').all());const r=await f.get();assert.equal(r.status,200);const d=await r.json();assert.equal(d.scopeComplete,true);assert.equal(d.plans[0].complete,true);assert.equal(d.plans[0].lines[0].shortage,0);assert.equal(r.headers.get('cache-control'),'private, no-store');assert.equal(f.sql.prepare('SELECT total_changes() n').get().n,before);assert.equal(JSON.stringify(f.sql.prepare('SELECT type,name,sql FROM sqlite_master ORDER BY type,name').all()),schema);assert.equal(f.route.POST,undefined);}finally{f.close();}});
test('Abdoli reads actual plan shortages with all warehouse grants and revocation fails closed',async()=>{const f=shortageFixture();try{f.sql.exec("UPDATE warehouses SET keeper_user_id='usr-abdoli'");const before=f.sql.prepare('SELECT total_changes() n').get().n;const r=await f.get('SYN-planner'),d=await r.json();assert.equal(r.status,200);assert.equal(d.scopeComplete,true);assert.equal(d.plans[0].planId,'PLAN');assert.equal(d.plans[0].complete,true);assert.ok(d.plans[0].lines.length>0);assert.equal(f.sql.prepare('SELECT total_changes() n').get().n,before);f.sql.prepare("UPDATE role_permissions SET can_view=0 WHERE role_title='مسئول برنامه‌ریزی' AND view_id='material-needs'").run();f.queries.length=0;assert.equal((await f.get('SYN-planner')).status,403);assert.equal(f.queries.some(q=>/FROM\s+(?:production_plans|inventory_items|warehouses)/i.test(q)),false);}finally{f.close();}});
test('missing session, disallowed monthly identity and denied plan/material permission fail before planning or stock data',async()=>{const f=shortageFixture();try{for(const [session,want] of [['',401],['SYN-other',403]]){f.queries.length=0;assert.equal((await f.get(session)).status,want);assert.equal(f.queries.some(q=>/FROM\s+(?:production_plans|inventory_items|warehouses)/i.test(q)),false);}for(const view of ['plan','material-needs']){f.sql.prepare("UPDATE role_permissions SET can_view=0 WHERE view_id=? AND role_title='مدیر کارخانه'").run(view);f.queries.length=0;assert.equal((await f.get()).status,403);assert.equal(f.queries.some(q=>/FROM\s+(?:production_plans|inventory_items|warehouses)/i.test(q)),false);f.sql.prepare("UPDATE role_permissions SET can_view=1 WHERE view_id=? AND role_title='مدیر کارخانه'").run(view);}}finally{f.close();}});
test('losing any warehouse grant returns overall unknown without exposing private warehouse identities or quantities',async()=>{const f=shortageFixture();try{f.sql.exec("UPDATE warehouses SET keeper_user_id='usr-abdoli';INSERT INTO warehouses(id,code,name,keeper_user_id) VALUES('SECRET-WH','PRIVATE-CODE','نام انبار خصوصی','other');INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,unit,current_qty) VALUES('PRIVATE-STOCK','SECRET-WH','C','نام قطعه خصوصی','عدد',987654321)");const r=await f.get('SYN-planner'),d=await r.json();assert.equal(r.status,200);assert.equal(d.scopeComplete,false);assert.equal(d.plans[0].complete,false);assert.deepEqual(d.plans[0].lines,[]);assert.doesNotMatch(JSON.stringify(d),/SECRET-WH|PRIVATE|نام انبار خصوصی|نام قطعه خصوصی|987654321/);f.sql.exec("INSERT INTO warehouse_user_access(id,warehouse_id,user_id,can_view,updated_by_user_id) VALUES('SYN-GRANT','SECRET-WH','usr-abdoli',1,'test')");assert.equal((await(await f.get('SYN-planner')).json()).scopeComplete,true);f.sql.exec("DELETE FROM warehouse_user_access WHERE id='SYN-GRANT'");assert.equal((await(await f.get('SYN-planner')).json()).scopeComplete,false);}finally{f.close();}});
test('missing schema fails closed with readiness error and no initialization writes',async()=>{const f=shortageFixture();try{f.sql.exec('DROP TABLE production_plans');const before=f.sql.prepare('SELECT total_changes() n').get().n,r=await f.get();assert.equal(r.status,503);assert.match((await r.json()).error,/RUNTIME_SCHEMA_MISSING/);assert.equal(f.sql.prepare('SELECT total_changes() n').get().n,before);assert.equal(f.sql.prepare("SELECT name FROM sqlite_master WHERE name='production_plans'").get(),undefined);}finally{f.close();}});

test('selected-BOM preview is scoped to authorized planners and rejects stale form inputs without writes',async()=>{
 const f=shortageFixture();
 try{
  f.sql.exec(`UPDATE production_plans SET target_count=90 WHERE id='PLAN';
   INSERT INTO role_permissions(id,role_title,view_id,can_view,can_record,can_edit,can_approve)
   VALUES('SCENARIO','مسئول برنامه‌ریزی','work-orders',1,1,0,0)
   ON CONFLICT(role_title,view_id) DO UPDATE SET can_record=1;`);
  const preview='previewPlanId=PLAN&previewBomRevisionId=R2&previewTargetCount=10';
  const req=(query=preview,session='SYN-planner')=>f.route.GET(new Request('http://synthetic.invalid/api/production-plan-shortages?'+query,{headers:{Cookie:'bpa_session='+session}}));
  assert.equal((await req()).status,403,'all active warehouses require authorization');
  f.sql.exec("UPDATE warehouses SET keeper_user_id='usr-abdoli'");
  const before=f.sql.prepare('SELECT total_changes() n').get().n;
  const r=await req(),d=await r.json();
  assert.equal(r.status,200,JSON.stringify(d));
  assert.equal(d.scopeComplete,true);
  assert.equal(d.plans,undefined);
  assert.deepEqual([d.scenario.targetCount,d.scenario.lines[0].required,d.scenario.lines[0].shortage,d.scenario.lines[0].shortageMax],[10,20,null,20]);
  assert.equal((await req(preview.replace(/10$/,'11'))).status,409);
  assert.equal((await req(preview+'&previewTargetCount=1')).status,400);
  assert.equal((await req(preview,'SYN-other')).status,403);
  assert.equal(f.sql.prepare('SELECT total_changes() n').get().n,before);
 }finally{f.close();}
});
