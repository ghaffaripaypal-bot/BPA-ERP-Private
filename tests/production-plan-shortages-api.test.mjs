import test from 'node:test';import assert from 'node:assert/strict';import {shortageFixture} from './fixtures/production-plan-shortages-api.mjs';

test('limited planner sees factory aggregate but no hidden warehouse identities or finished goods, in summary and preview',async()=>{
 const f=shortageFixture();try{
  f.sql.exec(`UPDATE production_plans SET target_count=90 WHERE id='PLAN';
   INSERT INTO role_permissions(id,role_title,view_id,can_view,can_record,can_edit,can_approve) VALUES('SCENARIO','مسئول برنامه‌ریزی','work-orders',1,1,0,0) ON CONFLICT(role_title,view_id) DO UPDATE SET can_record=1;
   INSERT INTO warehouses(id,code,name,keeper_user_id) VALUES('HIDDEN-WH','HIDDEN-CODE','انبار محرمانه نمونه','other'),('FIN-WH','WH-FP','محصول نهایی','other');
   INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,unit,current_qty,lot_number) VALUES('HIDDEN-ITEM','HIDDEN-WH','C','نام موجودی محرمانه','عدد',7,'LOT-HIDDEN'),('FIN-ITEM','FIN-WH','C','نام موجودی نهایی','عدد',900,'LOT-FINISHED');
   INSERT INTO warehouse_user_access(id,warehouse_id,user_id,can_view,updated_by_user_id) VALUES('ONLY-FP','FIN-WH','usr-abdoli',1,'test')`);
  const before=f.sql.prepare('SELECT total_changes() n').get().n;
  for(const query of ['', '?previewPlanId=PLAN&previewBomRevisionId=R2&previewTargetCount=10']){
   const response=await f.route.GET(new Request('http://synthetic.invalid/api/production-plan-shortages'+query,{headers:{Cookie:'bpa_session=SYN-planner'}}));
   assert.equal(response.status,200,await response.clone().text());const data=await response.json(),part=query?data.scenario:data.plans[0];
   assert.equal(data.scopeComplete,true);assert.equal(part.lines[0].stock,107);assert.doesNotMatch(JSON.stringify(data),/HIDDEN-WH|HIDDEN-CODE|انبار محرمانه نمونه|HIDDEN-ITEM|نام موجودی محرمانه|LOT-HIDDEN|FIN-WH|FIN-ITEM|LOT-FINISHED|900/);
  }
  assert.equal(f.sql.prepare('SELECT total_changes() n').get().n,before);
 }finally{f.close();}
});

test('monthly and announcement GET net counted stock at its own tree stage before rolling down to parts',async()=>{
 const f=shortageFixture();
 try{
  f.sql.exec(`DELETE FROM production_orders;
   UPDATE bom_lines SET quantity='7' WHERE id='L2';
   UPDATE production_plans SET target_count=10,bom_revision_id='R2',bom_revision_no=2 WHERE id='PLAN';
   UPDATE inventory_items SET current_qty=0 WHERE id='S';
   INSERT INTO role_permissions(id,role_title,view_id,can_view,can_record,can_edit,can_approve)
   VALUES('SCENARIO','مسئول برنامه‌ریزی','work-orders',1,1,0,0)
   ON CONFLICT(role_title,view_id) DO UPDATE SET can_record=1;
   INSERT INTO factory_users(id,username,display_name,role_title,is_active)
   VALUES('synthetic-manager','synthetic-manager','مدیر آزمایشی','مدیر کارخانه',1);
   INSERT INTO app_sessions(id,user_id,expires_at) VALUES('SYN-manager','synthetic-manager','2099-01-01');
   INSERT INTO assembly_flow_versions(id,manifest_hash,cutoff,reason,actor_id,actor_name)
   VALUES('TREE','HASH','1405/08/01','fixture','test','test');
   INSERT INTO assembly_flow_entities(version_id,entity_key,family,name,kind,catalog_id,catalog_code,unit,stock_status) VALUES
    ('TREE','pack','trocar','بسته بندی دوقلو سایز 10','ready','','','عدد','linked'),
    ('TREE','top','trocar','پیش تولید نمونه سایز 10','module','','','عدد','linked'),
    ('TREE','inner','trocar','مونتاژ نمونه سایز 10','module','','','عدد','linked'),
    ('TREE','part','trocar','قطعه واقعی','raw','C','ET-REAL','عدد','linked');
   INSERT INTO assembly_flow_inputs(version_id,parent_key,component_key,quantity,source_row) VALUES
    ('TREE','pack','top',1,1),('TREE','pack','part',1,2),('TREE','top','inner',2,3),('TREE','inner','part',3,4);
   INSERT INTO inventory_items(id,warehouse_id,item_name,item_category,unit,current_qty,lot_number)
   VALUES('TREE-STOCK','assembly','پیش تولید نمونه سایز 10','assembly_module','عدد',12,'TREE-LOT');
   INSERT INTO assembly_flow_stock_entities(item_id,version_id,entity_key) VALUES('TREE-STOCK','TREE','top');`);
  const before=f.sql.prepare('SELECT total_changes() n').get().n;
  const path='/api/production-plan-shortages?previewPlanId=PLAN&previewBomRevisionId=R2&previewTargetCount=10';
  const preview=await f.route.GET(f.request(path,'SYN-planner'));
  const manager=await f.get('SYN-manager');
  const monthly=await f.get('SYN-planner');
  for(const [response,key] of [[monthly,'plans'],[manager,'plans'],[preview,'scenario']]){
   assert.equal(response.status,200,await response.clone().text());
   const data=await response.json(),result=key==='plans'?data.plans[0]:data.scenario;
   assert.equal(result.complete,true,JSON.stringify(result.issues));
   const line=result.lines.find(row=>row.catalogItemId==='C');
   assert.deepEqual([line.required,line.moduleOffset,line.shortage,line.shortageMin,line.shortageMax],[70,60,10,10,10],key);
   assert.doesNotMatch(JSON.stringify(data),/TREE-STOCK|TREE-LOT/);
  }
  assert.equal((await f.route.GET(f.request(path,'SYN-manager'))).status,403);
  assert.equal(f.sql.prepare('SELECT total_changes() n').get().n,before);

  f.sql.exec(`UPDATE inventory_items SET unit='گرم' WHERE id='TREE-STOCK';
   UPDATE inventory_items SET current_qty=15 WHERE id='S';
   INSERT INTO products(id,code,name) VALUES('COMP','SYN-COMP','محصول دوم آزمایشی');
   INSERT INTO bom_revisions(id,product_id,revision_no,status) VALUES('RC','COMP',1,'active');
   INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES('SAFE','SYN-SAFE','قطعه مستقل','عدد');
   INSERT INTO bom_lines(id,bom_revision_id,item_name,item_code,unit,quantity) VALUES
    ('LC','RC','قطعه واقعی','ET-REAL','عدد','1'),('LS','RC','قطعه مستقل','SYN-SAFE','عدد','1');
   INSERT INTO production_plans(id,plan_code,plan_month,product_id,product_name,bom_revision_id,bom_revision_no,target_count,start_date,due_date,created_at,created_by_user_id,created_by_name)
   VALUES('COMP-PLAN','SYN-COMP-PLAN','آبان 1405','COMP','محصول دوم آزمایشی','RC',1,5,'1405/08/01','1405/08/02','2099-01-01','test','test');`);
  const beforeInvalid=f.sql.prepare('SELECT total_changes() n').get().n;
  const invalid=await f.get('SYN-planner');
  assert.equal(invalid.status,200,await invalid.clone().text());
  const invalidData=await invalid.json();
  const [first,second]=['PLAN','COMP-PLAN'].map(id=>invalidData.plans.find(plan=>plan.planId===id));
  assert.equal(first.complete,false);
  assert.equal(first.lines.find(row=>row.catalogItemId==='C').shortage,null);
  assert.equal(second.lines.find(row=>row.catalogItemId==='C').shortage,null);
  assert.equal(second.lines.find(row=>row.catalogItemId==='SAFE').shortage,5);
  assert.equal(f.sql.prepare('SELECT total_changes() n').get().n,beforeInvalid);
 }finally{f.close();}
});
test('stock fully assigned to an earlier order does not widen a later plan’s tree uncertainty',async()=>{
 const f=shortageFixture();
 try{
  f.sql.exec(`DELETE FROM production_orders;
   INSERT INTO role_permissions(id,role_title,view_id,can_view,can_record,can_edit,can_approve)
   VALUES('SCENARIO','مسئول برنامه‌ریزی','work-orders',1,1,0,0)
   ON CONFLICT(role_title,view_id) DO UPDATE SET can_record=1;
   INSERT INTO products(id,code,name) VALUES
   ('PRIOR','SYN-D12','تروکار 12 دوقلو'),('OPTICAL','SYN-O12','تروکار 12 اپتیک');
   INSERT INTO bom_revisions(id,product_id,revision_no,status) VALUES
   ('PRIOR-BOM','PRIOR',1,'active'),('OPTICAL-BOM','OPTICAL',1,'active'),('TARGET-BOM','P',9,'active');
   INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES
   ('SAFE','SYN-SAFE','قطعه مستقل','عدد'),('CONFLICT','SYN-CONFLICT','قطعه دارای تضاد ضریب','عدد');
   INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,unit,current_qty) VALUES
   ('SAFE-STOCK','clean','SAFE','قطعه مستقل','عدد',1),('CONFLICT-STOCK','clean','CONFLICT','قطعه دارای تضاد ضریب','عدد',10);
   INSERT INTO bom_lines(id,bom_revision_id,item_name,item_code,catalog_item_id,unit,quantity) VALUES
   ('PRIOR-PART','PRIOR-BOM','قطعه واقعی','ET-REAL','C','عدد','1'),
   ('OPTICAL-PART','OPTICAL-BOM','قطعه دارای تضاد ضریب','SYN-CONFLICT','CONFLICT','عدد','1'),
   ('OPTICAL-SAFE','OPTICAL-BOM','قطعه مستقل','SYN-SAFE','SAFE','عدد','1'),
   ('TARGET-PART','TARGET-BOM','قطعه دارای تضاد ضریب','SYN-CONFLICT','CONFLICT','عدد','1'),
   ('TARGET-SAFE','TARGET-BOM','قطعه مستقل','SYN-SAFE','SAFE','عدد','1');
   UPDATE production_plans SET target_count=1,bom_revision_id='TARGET-BOM',bom_revision_no=9,created_at='2026-11-02' WHERE id='PLAN';
   INSERT INTO production_plans(id,plan_code,plan_month,product_name,product_id,bom_revision_id,bom_revision_no,target_count,start_date,due_date,created_at,created_by_user_id,created_by_name) VALUES
   ('PRIOR-PLAN','PRIOR-PLAN','آبان 1405','تروکار 12 دوقلو','PRIOR','PRIOR-BOM',1,1,'1405/08/01','1405/08/02','2026-11-01','test','آزمون'),
   ('OPTICAL-PLAN','OPTICAL-PLAN','آبان 1405','تروکار 12 اپتیک','OPTICAL','OPTICAL-BOM',1,1,'1405/08/01','1405/08/02','2026-11-03','test','آزمون');
   INSERT INTO production_orders(id,order_code,plan_id,plan_code,product_name,bom_revision_id,bom_revision_no,work_date,target_count,responsible_name,created_by_user_id,created_by_name) VALUES
   ('PRIOR-ORDER','PRIOR-ORDER','PRIOR-PLAN','PRIOR-PLAN','تروکار 12 دوقلو','PRIOR-BOM',1,'1405/08/01',1,'آزمون','test','آزمون');
   INSERT INTO assembly_flow_versions(id,manifest_hash,cutoff,reason,actor_id,actor_name)
   VALUES('TREE','HASH','1405/08/01','fixture','test','آزمون');
   INSERT INTO assembly_flow_entities(version_id,entity_key,family,name,kind,catalog_id,catalog_code,unit,stock_status) VALUES
   ('TREE','prior-root','trocar','بسته بندی 12 دوقلو','ready','','','عدد','linked'),
   ('TREE','trocar:بسته بندی تروکار اپتیکال - ولو یک تکه','trocar','بسته بندی تروکار اپتیکال - ولو یک تکه','ready','','','عدد','linked'),
   ('TREE','trocar:پرس کانولا سایز 12','trocar','پرس کانولا سایز 12','module','','','عدد','linked'),
   ('TREE','regular-only','trocar','پیش تولید در کانولا','module','','','عدد','linked'),
   ('TREE','part','trocar','قطعه واقعی','raw','C','ET-REAL','عدد','linked'),
   ('TREE','conflicting-part','trocar','قطعه دارای تضاد ضریب','raw','CONFLICT','SYN-CONFLICT','عدد','linked');
   INSERT INTO assembly_flow_inputs(version_id,parent_key,component_key,quantity,source_row) VALUES
   ('TREE','prior-root','trocar:پرس کانولا سایز 12',1,1),
   ('TREE','trocar:بسته بندی تروکار اپتیکال - ولو یک تکه','trocar:پرس کانولا سایز 12',1,2),
   ('TREE','trocar:بسته بندی تروکار اپتیکال - ولو یک تکه','conflicting-part',2,3),
   ('TREE','trocar:پرس کانولا سایز 12','regular-only',1,4),('TREE','regular-only','part',1,5);
   INSERT INTO inventory_items(id,warehouse_id,item_name,item_category,unit,current_qty,lot_number)
   VALUES('PRESS-STOCK','assembly','پرس کانولا سایز 12','assembly_module','عدد',1,'PRESS-LOT');
   INSERT INTO assembly_flow_stock_entities(item_id,version_id,entity_key) VALUES('PRESS-STOCK','TREE','trocar:پرس کانولا سایز 12');`);
  const read=async(path='/api/production-plan-shortages')=>{
   const before=f.sql.prepare('SELECT total_changes() n').get().n;
   const response=await f.route.GET(f.request(path,'SYN-planner'));
   assert.equal(response.status,200,await response.clone().text());
   assert.equal(f.sql.prepare('SELECT total_changes() n').get().n,before);
   return response.json();
  };
  const monthly=await read();
  const byPlan=id=>monthly.plans.find(plan=>plan.planId===id);
  const line=(part,id)=>part.lines.find(value=>value.catalogItemId===id);
  const stockIssue=part=>part.issues.some(issue=>/هویت، واحد، نسخه یا Lot/.test(issue.reason));
  const scenario=async()=>(await read('/api/production-plan-shortages?previewPlanId=PLAN&previewBomRevisionId=TARGET-BOM&previewTargetCount=1')).scenario;
  const prior=byPlan('PRIOR-PLAN'),optical=byPlan('OPTICAL-PLAN');
  assert.equal(line(prior,'C').moduleOffset,1);
  assert.equal(line(byPlan('PLAN'),'SAFE').shortage,0);
  assert.equal(line(optical,'SAFE').shortage,1);
  assert.equal(stockIssue(optical),false);
  assert.ok(optical.issues.some(issue=>/ضریب/.test(issue.reason)));
  const depletedPreview=await scenario();
  assert.equal(line(depletedPreview,'CONFLICT').shortage,0);
  assert.equal(line(depletedPreview,'SAFE').shortage,0);

  f.sql.exec("UPDATE inventory_items SET current_qty=2 WHERE id='PRESS-STOCK'");
  const withRemainder=(await read()).plans.find(plan=>plan.planId==='OPTICAL-PLAN');
  assert.equal(stockIssue(withRemainder),true);
  assert.equal(line(withRemainder,'CONFLICT').shortage,null);
  assert.equal(line(await scenario(),'SAFE').shortage,0);

  const assertInvalidStageStock=async({checkPrior=true}={})=>{
   const snapshot=await read();
   const priorPlan=snapshot.plans.find(plan=>plan.planId==='PRIOR-PLAN');
   const opticalPlan=snapshot.plans.find(plan=>plan.planId==='OPTICAL-PLAN');
   if(checkPrior){
    assert.equal(stockIssue(priorPlan),true);
    assert.equal(line(priorPlan,'C').shortage,null);
   }
   assert.equal(stockIssue(opticalPlan),true);
   assert.equal(line(opticalPlan,'SAFE').shortage,null);
   assert.equal(line(await scenario(),'SAFE').shortage,0);
  };

  f.sql.exec("UPDATE inventory_items SET lot_number='نامشخص' WHERE id='PRESS-STOCK'");
  await assertInvalidStageStock();

  f.sql.exec("UPDATE inventory_items SET lot_number='PRESS-LOT',current_qty=1,unit='گرم' WHERE id='PRESS-STOCK'");
  await assertInvalidStageStock();

  f.sql.exec(`INSERT INTO stock_reservations(id,warehouse_id,item_name,source_type,source_id,source_line_id,quantity,created_by_user_id,created_by_name)
   VALUES('press-hold','assembly','پرس کانولا سایز 12','production_order','other-order','press-hold',1,'test','آزمون');
   INSERT INTO production_stock_allocations(reservation_id,item_id,bom_revision_id,kind,entity_key,unit)
   VALUES('press-hold','PRESS-STOCK','PRIOR-BOM','module','trocar:پرس کانولا سایز 12','گرم');`);
  await assertInvalidStageStock({checkPrior:false});
 }finally{f.close();}
});

test('hidden stock unit problems are reported generically without its name, lot, or warehouse',async()=>{
 const f=shortageFixture();try{
  f.sql.exec("INSERT INTO warehouses(id,code,name,keeper_user_id) VALUES('SECRET-WH','SECRET-CODE','نام محرمانه انبار','other');INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,unit,current_qty,lot_number) VALUES('SECRET-ITEM','SECRET-WH','C','نام محرمانه ردیف','گرم',1,'SECRET-LOT')");
  const response=await f.get('SYN-planner'),body=await response.json();assert.equal(response.status,200);assert.equal(body.scopeComplete,true);assert.equal(body.plans[0].lines[0].shortage,null);assert.ok(body.plans[0].issues.length);assert.doesNotMatch(JSON.stringify(body),/SECRET-|نام محرمانه/);
 }finally{f.close();}
});
test('stock and authority changes during projection prevent a stale aggregate response',async()=>{
 for(const mode of ['stock','material-needs','plan','plan:monthly','work-orders']){
  const f=shortageFixture();try{
   f.sql.exec("UPDATE production_plans SET target_count=90 WHERE id='PLAN';INSERT INTO role_permissions(id,role_title,view_id,can_view,can_record,can_edit,can_approve) VALUES('SCENARIO','مسئول برنامه‌ریزی','work-orders',1,1,0,0) ON CONFLICT(role_title,view_id) DO UPDATE SET can_record=1");
   let injected=false;f.afterStockRead(()=>{injected=true;if(mode==='stock')f.sql.exec("UPDATE inventory_items SET current_qty=1 WHERE id='S'");else f.sql.prepare("UPDATE role_permissions SET can_view=0,can_record=0 WHERE role_title='مسئول برنامه‌ریزی' AND view_id=?").run(mode)});
   const response=await f.route.GET(new Request('http://synthetic.invalid/api/production-plan-shortages?previewPlanId=PLAN&previewBomRevisionId=R2&previewTargetCount=10',{headers:{Cookie:'bpa_session=SYN-planner'}}));
   assert.equal(injected,true,mode);assert.equal(response.status,mode==='stock'?409:403,`${mode}: ${await response.clone().text()}`);assert.equal((await response.json()).scenario,undefined);
  }finally{f.close();}
 }
});
test('stock, BOM, plan priority inputs or receipt details changing during permission recheck reject the response',async()=>{
 for(const sql of [
  "UPDATE inventory_items SET current_qty=1 WHERE id='S'",
  "UPDATE bom_lines SET quantity='5' WHERE id='L2'",
  "UPDATE production_plans SET due_date='1405/08/15' WHERE id='PLAN'",
  "INSERT INTO record_operation_details(record_id,record_type,details_json) VALUES('SYN-MODULE','module','{}')",
 ]){
  const f=shortageFixture();try{
   f.sql.exec("UPDATE production_plans SET target_count=90 WHERE id='PLAN';INSERT INTO role_permissions(id,role_title,view_id,can_view,can_record,can_edit,can_approve) VALUES('SCENARIO','مسئول برنامه‌ریزی','work-orders',1,1,0,0) ON CONFLICT(role_title,view_id) DO UPDATE SET can_record=1");
   let injected=false;f.beforeRecheck(()=>{injected=true;f.sql.exec(sql)});
   const response=await f.route.GET(new Request('http://synthetic.invalid/api/production-plan-shortages?previewPlanId=PLAN&previewBomRevisionId=R2&previewTargetCount=10',{headers:{Cookie:'bpa_session=SYN-planner'}}));
   assert.equal(injected,true);assert.equal(response.status,409,await response.clone().text());assert.equal((await response.json()).scenario,undefined);
  }finally{f.close();}
 }
});
test('actual authenticated GET reads copied SQLite without any DDL/DML or lazy bootstrap',async()=>{const f=shortageFixture();try{const before=f.sql.prepare('SELECT total_changes() n').get().n,schema=JSON.stringify(f.sql.prepare('SELECT type,name,sql FROM sqlite_master ORDER BY type,name').all());const r=await f.get();assert.equal(r.status,200);const d=await r.json();assert.equal(d.scopeComplete,true);assert.equal(d.plans[0].complete,true);assert.equal(d.plans[0].lines[0].shortage,0);assert.equal(r.headers.get('cache-control'),'private, no-store');assert.equal(f.sql.prepare('SELECT total_changes() n').get().n,before);assert.equal(JSON.stringify(f.sql.prepare('SELECT type,name,sql FROM sqlite_master ORDER BY type,name').all()),schema);assert.equal(f.route.POST,undefined);}finally{f.close();}});
test('Abdoli reads actual plan shortages with all warehouse grants and revocation fails closed',async()=>{const f=shortageFixture();try{f.sql.exec("UPDATE warehouses SET keeper_user_id='usr-abdoli'");const before=f.sql.prepare('SELECT total_changes() n').get().n;const r=await f.get('SYN-planner'),d=await r.json();assert.equal(r.status,200);assert.equal(d.scopeComplete,true);assert.equal(d.plans[0].planId,'PLAN');assert.equal(d.plans[0].complete,true);assert.ok(d.plans[0].lines.length>0);assert.equal(f.sql.prepare('SELECT total_changes() n').get().n,before);f.sql.prepare("UPDATE role_permissions SET can_view=0 WHERE role_title='مسئول برنامه‌ریزی' AND view_id='material-needs'").run();f.queries.length=0;assert.equal((await f.get('SYN-planner')).status,403);assert.equal(f.queries.some(q=>/FROM\s+(?:production_plans|inventory_items|warehouses)/i.test(q)),false);}finally{f.close();}});
test('missing session, disallowed monthly identity and denied plan/material permission fail before planning or stock data',async()=>{const f=shortageFixture();try{for(const [session,want] of [['',401],['SYN-other',403]]){f.queries.length=0;assert.equal((await f.get(session)).status,want);assert.equal(f.queries.some(q=>/FROM\s+(?:production_plans|inventory_items|warehouses)/i.test(q)),false);}for(const view of ['plan:monthly','plan','material-needs']){f.sql.prepare("UPDATE role_permissions SET can_view=0 WHERE view_id=? AND role_title='ممیز جامع سامانه'").run(view);f.queries.length=0;assert.equal((await f.get()).status,403);assert.equal(f.queries.some(q=>/FROM\s+(?:production_plans|inventory_items|warehouses)/i.test(q)),false);f.sql.prepare("UPDATE role_permissions SET can_view=1 WHERE view_id=? AND role_title='ممیز جامع سامانه'").run(view);}}finally{f.close();}});
test('warehouse grant changes do not alter authorized aggregate or expose private stock details',async()=>{const f=shortageFixture();try{f.sql.exec("UPDATE warehouses SET keeper_user_id='usr-abdoli';INSERT INTO warehouses(id,code,name,keeper_user_id) VALUES('SECRET-WH','PRIVATE-CODE','نام انبار خصوصی','other');INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,unit,current_qty,lot_number) VALUES('PRIVATE-STOCK','SECRET-WH','C','نام قطعه خصوصی','عدد',987654321,'PRIVATE-LOT')");const read=async()=>{const r=await f.get('SYN-planner'),d=await r.json();assert.equal(r.status,200);assert.equal(d.scopeComplete,true);assert.equal(d.plans[0].complete,true);assert.equal(d.plans[0].lines[0].stock,987654421);assert.doesNotMatch(JSON.stringify(d),/SECRET-WH|PRIVATE|نام انبار خصوصی|نام قطعه خصوصی|987654321/);return d};const initial=await read();f.sql.exec("INSERT INTO warehouse_user_access(id,warehouse_id,user_id,can_view,updated_by_user_id) VALUES('SYN-GRANT','SECRET-WH','usr-abdoli',1,'test')");assert.deepEqual(await read(),initial);f.sql.exec("DELETE FROM warehouse_user_access WHERE id='SYN-GRANT'");assert.deepEqual(await read(),initial);}finally{f.close();}});
test('missing schema fails closed with readiness error and no initialization writes',async()=>{const f=shortageFixture();try{f.sql.exec('DROP TABLE production_plans');const before=f.sql.prepare('SELECT total_changes() n').get().n,r=await f.get();assert.equal(r.status,503);assert.match((await r.json()).error,/RUNTIME_SCHEMA_MISSING/);assert.equal(f.sql.prepare('SELECT total_changes() n').get().n,before);assert.equal(f.sql.prepare("SELECT name FROM sqlite_master WHERE name='production_plans'").get(),undefined);}finally{f.close();}});
test('an absent stock or operation revision fails closed',async()=>{
 for(const table of ['production_supply_revision','operation_revision']){
  const f=shortageFixture();
  try{
   f.sql.exec(`DELETE FROM ${table} WHERE id=1`);
   const r=await f.get('SYN-planner');
   assert.equal(r.status,409);
   assert.equal((await r.json()).plans,undefined);
  }finally{f.close();}
 }
});

test('selected-BOM preview is scoped to authorized planners and rejects stale form inputs without writes',async()=>{
 const f=shortageFixture();
 try{
  f.sql.exec(`UPDATE production_plans SET target_count=90 WHERE id='PLAN';
   INSERT INTO role_permissions(id,role_title,view_id,can_view,can_record,can_edit,can_approve)
   VALUES('SCENARIO','مسئول برنامه‌ریزی','work-orders',1,1,0,0)
   ON CONFLICT(role_title,view_id) DO UPDATE SET can_record=1;`);
  const preview='previewPlanId=PLAN&previewBomRevisionId=R2&previewTargetCount=10';
  const req=(query=preview,session='SYN-planner')=>f.route.GET(new Request('http://synthetic.invalid/api/production-plan-shortages?'+query,{headers:{Cookie:'bpa_session='+session}}));
  f.sql.exec("UPDATE role_permissions SET can_record=0 WHERE role_title='مسئول برنامه‌ریزی' AND view_id='work-orders'");f.queries.length=0;
  assert.equal((await req()).status,403,'preview needs separate work-order record permission');assert.equal(f.queries.some(q=>/FROM\s+(?:production_plans|inventory_items|warehouses)/i.test(q)),false);
  f.sql.exec("UPDATE role_permissions SET can_record=1 WHERE role_title='مسئول برنامه‌ریزی' AND view_id='work-orders'");
  const before=f.sql.prepare('SELECT total_changes() n').get().n;
  const r=await req(),d=await r.json();
  assert.equal(r.status,200,JSON.stringify(d));
  assert.equal(d.scopeComplete,true);
  assert.equal(d.plans,undefined);
  // The issued order already took 80 of the 100 units, so this preview's own 20
  // stay covered: one number, the free share of this plan, and no open range.
  assert.deepEqual([d.scenario.targetCount,d.scenario.lines[0].required,d.scenario.lines[0].shortage,d.scenario.lines[0].shortageMax],[10,20,0,0]);
  assert.equal(d.scenario.lines[0].share,20);
  assert.equal(d.scenario.lines[0].required-d.scenario.lines[0].share,d.scenario.lines[0].shortage);
  assert.equal((await req(preview.replace(/10$/,'11'))).status,409);
  assert.equal((await req(preview+'&previewTargetCount=1')).status,400);
  assert.equal((await req(preview,'SYN-other')).status,403);
  assert.equal(f.sql.prepare('SELECT total_changes() n').get().n,before);
 }finally{f.close();}
});

test('BPD-10 PC/steel coexistence and optical 12 deduplication produce exact monthly and preview shortages end-to-end',async()=>{
 const f=shortageFixture();
 try{
  f.sql.exec(`DELETE FROM production_orders;
   DELETE FROM inventory_items;
   UPDATE bom_revisions SET status='archived' WHERE id='R2';
   INSERT INTO role_permissions(id,role_title,view_id,can_view,can_record,can_edit,can_approve)
   VALUES('SCENARIO','مسئول برنامه‌ریزی','work-orders',1,1,0,0)
   ON CONFLICT(role_title,view_id) DO UPDATE SET can_record=1;
   INSERT INTO products(id,code,name) VALUES
    ('PRIOR','BPD-12','تروکار 12 دوقلو'),
    ('OPTICAL','BPO-12','تروکار 12 اپتیک');
   INSERT INTO bom_revisions(id,product_id,revision_no,status) VALUES
    ('PRIOR-BOM','PRIOR',1,'active'),
    ('BOM10','P',10,'active'),
    ('BOM9','P',9,'available'),
    ('OPT-BOM2','OPTICAL',2,'active');
   INSERT INTO assembly_flow_versions(id,manifest_hash,cutoff,reason,actor_id,actor_name)
   VALUES('TREE','E2E-HASH','1405/07/29','آزمون یکپارچه درخت تولید','test','آزمون');`);

  const cat=f.sql.prepare("INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES(?,?,?,?)");
  const ent=f.sql.prepare("INSERT INTO assembly_flow_entities(version_id,entity_key,family,name,kind,catalog_id,catalog_code,unit,stock_status) VALUES('TREE',?,'trocar',?,?,?,?,?,?)");
  const edge=f.sql.prepare("INSERT INTO assembly_flow_inputs(version_id,parent_key,component_key,quantity,source_row) VALUES('TREE',?,?,?,?)");
  const bom=f.sql.prepare("INSERT INTO bom_lines(id,bom_revision_id,item_name,item_code,catalog_item_id,unit,quantity) VALUES(?,?,?,?,?,?,?)");

  const rawCatalog=[
   ['EOT001','EOT001','U اپتیکال','عدد'],
   ['EOT002','EOT002','کانولا اپتیکال','عدد'],
   ['EOT003','EOT003','آپرکپ اپتیکال','عدد'],
   ['ET005','ET005','شفت استیل 10/12','عدد'],
   ['ET051','ET051','شفت پلی کربنات 10/12','عدد'],
   ['ET010','ET010','تیغ سایز 10','عدد'],
   ['ET020','ET020','فنر کف کوتاه','عدد'],
   ['ET025','ET025','کانولا سایز 12','عدد'],
   ['ET026','ET026','شیر','عدد'],
   ['ET027','ET027','مغزی','عدد'],
   ['ET029','ET029','در کانولا سایز 10/12','عدد'],
   ['ET030','ET030','فنر در کانولا سایز 10/12','عدد'],
   ['ET031','ET031','قفل کانولا سایز 10/12','عدد'],
   ['CAT-ET034','ET034','سیلیکون سایز 10-12(ولو 1)','عدد'],
   ['ET035','ET035','سیلیکون ناخنی','عدد'],
   ['ET036','ET036','سیلیکون 4تکه','عدد'],
   ['ET037','ET037','سیلیکون ساپورت','عدد'],
   ['ET038','ET038','سیلیکون کف','عدد'],
   ['ET039','ET039','هولدر میانی سایز 10/12','عدد'],
   ['ET040','ET040','هولدر نهایی سایز 10/12','عدد'],
   ['ET041','ET041','هولدر کف سایز 10/12','عدد'],
   ['ET044','ET044','التراسونیک بالا سایز 12','عدد'],
   ['ET045','ET045','التراسونیک کف سایز 12','عدد'],
   ['ET048','ET048','هولدر نگهدارنده سایز 12','عدد'],
   ['CAT-9E546C6B-8','ET049','سیلیکون یک تکه کامل مشکی سایز 10-12','عدد'],
   ['ET057','ET057','تایوک چاپدار تروکار سایز 10','عدد'],
   ['CAT-CA5D08DE-E','ET054','تایوک تروکار عرض ۱۵','رول'],
   ['EO065','EO065','کارتن تروکار سایز 10/12 قدیم','عدد'],
   ['EL012','EL012','لیبل 4تکه','عدد'],
  ];
  for(const [id,code,name,unit] of rawCatalog){
   cat.run(id,code,name,unit);
   if(!['ET054','ET057','ET034'].includes(code)){
    ent.run('trocar:'+name,name,'raw',id,code,unit,'linked');
   }
  }
  ent.run('trocar:سیلیکون کانولا','سیلیکون کانولا','raw','','','','unit_or_code_missing');
  ent.run('trocar:تایوک رولی سایز 5','تایوک رولی سایز 5','raw','','','','unit_or_code_missing');
  ent.run('trocar:تایوک 10','تایوک 10','raw','','','','unit_or_code_missing');
  cat.run('CAT-353BFB88-F','ET078','سیلیکون یک تکه','عدد');
  ent.run('trocar:سیلیکون یک تکه','سیلیکون یک تکه','raw','CAT-353BFB88-F','ET078','عدد','linked');

  for(const [name,kind] of [
   ['بسته بندی 12 دوقلو - ولو یک تکه','ready'],
   ['بسته بندی تروکار اپتیکال - ولو 4 تکه','ready'],['بسته بندی تروکار اپتیکال - ولو یک تکه','ready'],
   ['بسته بندی 10 دوقلو - ولو یک تکه','ready'],['بسته بندی 10 دوقلو - ولو 4 تکه','ready'],['بسته بندی 10 دوقلو استیل - ولو یک تکه','ready'],
   ['ماژول 1 اپتیکال','module'],['پرس کانولا سایز 12','module'],['پیش تولید کانولا سایز 12','module'],
   ['کانولا شیرخورده سایز 12','module'],['پیش تولید در کانولا','module'],
   ['پرس التراسونیک سایز 12 - ولو 4 تکه','module'],['پرس التراسونیک سایز 12 - ولو یک تکه','module'],
   ['پیش تولید ولو 4 تکه','module'],['پیش تولید ولو یک تکه','module'],
   ['ماندرن سایز 10','module'],['پیش تولید ماژول 1 سایز 10','module'],
   ['ماندرن استیل سایز 10','module'],['پیش تولید ماژول 1 استیل سایز 10','module'],
   ['پرس کانولا سایز 10','module'],['پیش تولید کانولا سایز 10','module'],['کانولا شیرخورده سایز 10','module'],
   ['پرس التراسونیک سایز 10 - ولو یک تکه','module'],['پرس التراسونیک سایز 10 - ولو 4 تکه','module'],
  ])ent.run('trocar:'+name,name,kind,'','','عدد','linked');

  const k=n=>'trocar:'+n;
  for(const [parent,child,qty,row] of [
   ['ماژول 1 اپتیکال','U اپتیکال',1,334],['ماژول 1 اپتیکال','کانولا اپتیکال',1,335],['ماژول 1 اپتیکال','آپرکپ اپتیکال',1,336],
   ['کانولا شیرخورده سایز 12','شیر',1,240],['کانولا شیرخورده سایز 12','کانولا سایز 12',1,241],
   ['پیش تولید کانولا سایز 12','کانولا شیرخورده سایز 12',1,242],['پیش تولید کانولا سایز 12','مغزی',1,243],
   ['پیش تولید در کانولا','فنر در کانولا سایز 10/12',4,106],['پیش تولید در کانولا','در کانولا سایز 10/12',1,107],
   ['پرس کانولا سایز 12','پیش تولید کانولا سایز 12',1,244],['پرس کانولا سایز 12','پیش تولید در کانولا',1,245],
   ['پرس کانولا سایز 12','سیلیکون کانولا',1,246],['پرس کانولا سایز 12','قفل کانولا سایز 10/12',2,247],
   ['پیش تولید ولو 4 تکه','سیلیکون ناخنی',4,112],['پیش تولید ولو 4 تکه','سیلیکون 4تکه',4,113],['پیش تولید ولو 4 تکه','سیلیکون ساپورت',1,114],
   ['پیش تولید ولو 4 تکه','هولدر کف سایز 10/12',1,115],['پیش تولید ولو 4 تکه','هولدر نهایی سایز 10/12',1,116],
   ['پیش تولید ولو 4 تکه','هولدر میانی سایز 10/12',1,117],['پیش تولید ولو 4 تکه','سیلیکون کف',1,118],
   ['پیش تولید ولو یک تکه','سیلیکون ناخنی',4,119],['پیش تولید ولو یک تکه','سیلیکون یک تکه',1,120],['پیش تولید ولو یک تکه','سیلیکون ساپورت',1,121],
   ['پیش تولید ولو یک تکه','هولدر کف سایز 10/12',1,122],['پیش تولید ولو یک تکه','هولدر نهایی سایز 10/12',1,123],
   ['پیش تولید ولو یک تکه','هولدر میانی سایز 10/12',1,124],['پیش تولید ولو یک تکه','سیلیکون کف',1,125],
   ['پرس التراسونیک سایز 12 - ولو 4 تکه','پیش تولید ولو 4 تکه',1,251],
   ['پرس التراسونیک سایز 12 - ولو 4 تکه','التراسونیک کف سایز 12',1,252],
   ['پرس التراسونیک سایز 12 - ولو 4 تکه','التراسونیک بالا سایز 12',1,253],
   ['پرس التراسونیک سایز 12 - ولو یک تکه','پیش تولید ولو یک تکه',1,248],
   ['پرس التراسونیک سایز 12 - ولو یک تکه','التراسونیک کف سایز 12',1,249],
   ['پرس التراسونیک سایز 12 - ولو یک تکه','التراسونیک بالا سایز 12',1,250],
   ['بسته بندی 12 دوقلو - ولو یک تکه','پرس کانولا سایز 12',1,295],
   ['بسته بندی تروکار اپتیکال - ولو 4 تکه','ماژول 1 اپتیکال',1,337],
   ['بسته بندی تروکار اپتیکال - ولو 4 تکه','پیش تولید در کانولا',1,338],
   ['بسته بندی تروکار اپتیکال - ولو 4 تکه','کانولا شیرخورده سایز 12',1,339],
   ['بسته بندی تروکار اپتیکال - ولو 4 تکه','پیش تولید کانولا سایز 12',1,340],
   ['بسته بندی تروکار اپتیکال - ولو 4 تکه','پرس کانولا سایز 12',1,341],
   ['بسته بندی تروکار اپتیکال - ولو 4 تکه','پرس التراسونیک سایز 12 - ولو 4 تکه',1,342],
   ['بسته بندی تروکار اپتیکال - ولو 4 تکه','هولدر نگهدارنده سایز 12',1,345],
   ['بسته بندی تروکار اپتیکال - ولو 4 تکه','تایوک رولی سایز 5',0.004,346],
   ['بسته بندی تروکار اپتیکال - ولو یک تکه','ماژول 1 اپتیکال',1,349],
   ['بسته بندی تروکار اپتیکال - ولو یک تکه','پیش تولید در کانولا',1,350],
   ['بسته بندی تروکار اپتیکال - ولو یک تکه','کانولا شیرخورده سایز 12',1,351],
   ['بسته بندی تروکار اپتیکال - ولو یک تکه','پیش تولید کانولا سایز 12',1,352],
   ['بسته بندی تروکار اپتیکال - ولو یک تکه','پرس کانولا سایز 12',1,353],
   ['بسته بندی تروکار اپتیکال - ولو یک تکه','پرس التراسونیک سایز 12 - ولو یک تکه',1,354],
   ['بسته بندی تروکار اپتیکال - ولو یک تکه','هولدر نگهدارنده سایز 12',1,357],
   ['بسته بندی تروکار اپتیکال - ولو یک تکه','تایوک رولی سایز 5',0.004,358],
   ['پیش تولید ماژول 1 استیل سایز 10','شفت استیل 10/12',1,83],['پیش تولید ماژول 1 استیل سایز 10','تیغ سایز 10',1,82],
   ['ماندرن استیل سایز 10','پیش تولید ماژول 1 استیل سایز 10',1,94],['ماندرن استیل سایز 10','فنر کف کوتاه',1,99],
   ['پیش تولید ماژول 1 سایز 10','شفت پلی کربنات 10/12',1,66],['پیش تولید ماژول 1 سایز 10','تیغ سایز 10',1,65],
   ['ماندرن سایز 10','پیش تولید ماژول 1 سایز 10',1,73],['ماندرن سایز 10','فنر کف کوتاه',1,78],
   ['کانولا شیرخورده سایز 10','شیر',1,50],['کانولا شیرخورده سایز 10','مغزی',1,51],
   ['پیش تولید کانولا سایز 10','کانولا شیرخورده سایز 10',1,52],
   ['پرس کانولا سایز 10','پیش تولید کانولا سایز 10',1,53],['پرس کانولا سایز 10','پیش تولید در کانولا',1,54],
   ['پرس کانولا سایز 10','سیلیکون کانولا',1,55],['پرس کانولا سایز 10','قفل کانولا سایز 10/12',2,56],
   ['پرس التراسونیک سایز 10 - ولو یک تکه','پیش تولید ولو یک تکه',1,130],
   ['پرس التراسونیک سایز 10 - ولو 4 تکه','پیش تولید ولو 4 تکه',1,131],
   ['بسته بندی 10 دوقلو - ولو یک تکه','ماندرن سایز 10',1,174],['بسته بندی 10 دوقلو - ولو یک تکه','پرس کانولا سایز 10',2,173],
   ['بسته بندی 10 دوقلو - ولو یک تکه','پرس التراسونیک سایز 10 - ولو یک تکه',2,172],['بسته بندی 10 دوقلو - ولو یک تکه','تایوک 10',0.04,175],
   ['بسته بندی 10 دوقلو - ولو 4 تکه','ماندرن سایز 10',1,184],['بسته بندی 10 دوقلو - ولو 4 تکه','پرس کانولا سایز 10',2,183],
   ['بسته بندی 10 دوقلو - ولو 4 تکه','پرس التراسونیک سایز 10 - ولو 4 تکه',2,182],['بسته بندی 10 دوقلو - ولو 4 تکه','تایوک 10',0.04,185],
   ['بسته بندی 10 دوقلو استیل - ولو یک تکه','ماندرن استیل سایز 10',1,194],['بسته بندی 10 دوقلو استیل - ولو یک تکه','پرس کانولا سایز 10',2,193],
   ['بسته بندی 10 دوقلو استیل - ولو یک تکه','پرس التراسونیک سایز 10 - ولو یک تکه',2,192],['بسته بندی 10 دوقلو استیل - ولو یک تکه','تایوک 10',0.04,195],
  ])edge.run(k(parent),k(child),qty,row);

  for(const [code,name,qty] of [
   ['ET025','کانولا سایز 12','1'],['ET026','شیر','1'],['ET027','مغزی','1'],
   ['ET029','در کانولا سایز 10/12','1'],['ET030','فنر در کانولا سایز 10/12','4'],['ET031','قفل کانولا سایز 10/12','2'],
  ])bom.run('PR-'+code,'PRIOR-BOM',name,code,code,'عدد',qty);
  bom.run('PR-ET034','PRIOR-BOM','سیلیکون سایز 10-12(ولو 1)','ET034','CAT-ET034','عدد','1');

  for(const [rev,shaftId,shaftCode,shaftName,withHolders] of [
   ['BOM10','ET051','ET051','شفت پلی کربنات 10/12',false],
   ['BOM9','ET005','ET005','شفت استیل 10/12',true],
  ]){
   for(const [id,code,name,qty] of [
    [shaftId,shaftCode,shaftName,'1'],['ET010','ET010','تیغ سایز 10','1'],['ET020','ET020','فنر کف کوتاه','1'],
    ['ET026','ET026','شیر','2'],['ET027','ET027','مغزی','2'],
    ['ET029','ET029','در کانولا سایز 10/12','2'],['ET030','ET030','فنر در کانولا سایز 10/12','8'],['ET031','ET031','قفل کانولا سایز 10/12','4'],
    ['CAT-ET034','ET034','سیلیکون سایز 10-12(ولو 1)','2'],
    ['ET035','ET035','سیلیکون ناخنی','8'],['ET037','ET037','سیلیکون ساپورت','2'],['ET038','ET038','سیلیکون کف','2'],
    ['CAT-9E546C6B-8','ET049','سیلیکون یک تکه کامل مشکی سایز 10-12','2'],
    ['ET057','ET057','تایوک چاپدار تروکار سایز 10','1'],
    ['EO065','EO065','کارتن تروکار سایز 10/12 قدیم','1'],['EL012','EL012','لیبل 4تکه','1'],
    ...(withHolders?[['ET039','ET039','هولدر میانی سایز 10/12','2'],['ET040','ET040','هولدر نهایی سایز 10/12','2'],['ET041','ET041','هولدر کف سایز 10/12','2']]:[]),
   ])bom.run(`${rev}-${code}`,rev,name,code,id,'عدد',qty);
  }

  for(const [id,code,name,unit,qty] of [
   ['EOT001','EOT001','U اپتیکال','عدد','1'],['EOT002','EOT002','کانولا اپتیکال','عدد','1'],['EOT003','EOT003','آپرکپ اپتیکال','عدد','1'],
   ['ET025','ET025','کانولا سایز 12','عدد','1'],['ET026','ET026','شیر','عدد','1'],['ET027','ET027','مغزی','عدد','1'],
   ['ET029','ET029','در کانولا سایز 10/12','عدد','1'],['ET030','ET030','فنر در کانولا سایز 10/12','عدد','4'],['ET031','ET031','قفل کانولا سایز 10/12','عدد','2'],
   ['CAT-ET034','ET034','سیلیکون سایز 10-12(ولو 1)','عدد','1'],
   ['ET044','ET044','التراسونیک بالا سایز 12','عدد','1'],['ET045','ET045','التراسونیک کف سایز 12','عدد','1'],
   ['ET036','ET036','سیلیکون 4تکه','عدد','4'],['ET037','ET037','سیلیکون ساپورت','عدد','1'],['ET038','ET038','سیلیکون کف','عدد','1'],
   ['ET035','ET035','سیلیکون ناخنی','عدد','4'],['ET048','ET048','هولدر نگهدارنده سایز 12','عدد','1'],
   ['CAT-CA5D08DE-E','ET054','تایوک تروکار عرض ۱۵','رول','0.28/70'],
   ['EO065','EO065','کارتن تروکار سایز 10/12 قدیم','عدد','1'],['EL012','EL012','لیبل 4تکه','عدد','1'],
  ])bom.run('OPT-'+code,'OPT-BOM2',name,code,id,unit,qty);

  f.sql.exec(`
   INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,unit,current_qty) VALUES
    ('RAW-ET026','clean','ET026','شیر','عدد',4),
    ('RAW-ET027','clean','ET027','مغزی','عدد',4),
    ('RAW-ET029','clean','ET029','در کانولا سایز 10/12','عدد',3),
    ('RAW-ET030','clean','ET030','فنر در کانولا سایز 10/12','عدد',12),
    ('RAW-ET031','clean','ET031','قفل کانولا سایز 10/12','عدد',6),
    ('RAW-ET034','clean','CAT-ET034','سیلیکون سایز 10-12(ولو 1)','عدد',3),
    ('RAW-ET035','clean','ET035','سیلیکون ناخنی','عدد',10),
    ('RAW-ET037','clean','ET037','سیلیکون ساپورت','عدد',3),
    ('RAW-ET038','clean','ET038','سیلیکون کف','عدد',3),
    ('RAW-EO065','clean','EO065','کارتن تروکار سایز 10/12 قدیم','عدد',2),
    ('RAW-EL012','clean','EL012','لیبل 4تکه','عدد',2);
   INSERT INTO inventory_items(id,warehouse_id,item_name,item_category,unit,current_qty,lot_number) VALUES
    ('PRESS-STOCK','assembly','پرس کانولا سایز 12','assembly_module','عدد',1,'PRESS-LOT'),
    ('STEEL-WIP','assembly','پیش تولید ماژول 1 استیل سایز 10','assembly_module','عدد',1,'STEEL-LOT');
   INSERT INTO assembly_flow_stock_entities(item_id,version_id,entity_key) VALUES
    ('PRESS-STOCK','TREE','trocar:پرس کانولا سایز 12'),
    ('STEEL-WIP','TREE','trocar:پیش تولید ماژول 1 استیل سایز 10');
   UPDATE production_plans SET target_count=2,bom_revision_id='BOM9',bom_revision_no=9,created_at='2026-11-03' WHERE id='PLAN';
   INSERT INTO production_plans(id,plan_code,plan_month,product_name,product_id,bom_revision_id,bom_revision_no,target_count,start_date,due_date,created_at,created_by_user_id,created_by_name) VALUES
    ('PRIOR-PLAN','PRIOR-PLAN','آبان 1405','تروکار 12 دوقلو','PRIOR','PRIOR-BOM',1,1,'1405/08/01','1405/08/02','2026-11-01','test','آزمون'),
    ('PC-PLAN','PC-PLAN','آبان 1405','تروکار 10 دوقلو','P','BOM10',10,1,'1405/08/01','1405/08/02','2026-11-02','test','آزمون'),
    ('OPTICAL-PLAN','OPTICAL-PLAN','آبان 1405','تروکار 12 اپتیک','OPTICAL','OPT-BOM2',2,2,'1405/08/01','1405/08/02','2026-11-04','test','آزمون');
   INSERT INTO production_orders(id,order_code,plan_id,plan_code,product_name,bom_revision_id,bom_revision_no,work_date,target_count,responsible_name,created_by_user_id,created_by_name) VALUES
    ('PRIOR-ORDER','PRIOR-ORDER','PRIOR-PLAN','PRIOR-PLAN','تروکار 12 دوقلو','PRIOR-BOM',1,'1405/08/01',1,'آزمون','test','آزمون'),
    ('PC-ORDER','PC-ORDER','PC-PLAN','PC-PLAN','تروکار 10 دوقلو','BOM10',10,'1405/08/02',1,'آزمون','test','آزمون');
  `);

  const read=async(path='/api/production-plan-shortages')=>{
   const before=f.sql.prepare('SELECT total_changes() n').get().n;
   const response=await f.route.GET(f.request(path,'SYN-planner'));
   assert.equal(response.status,200,await response.clone().text());
   assert.equal(f.sql.prepare('SELECT total_changes() n').get().n,before);
   return response.json();
  };
  const byCode=(part,code)=>part.lines.find(row=>row.itemCode===code);

  const monthly=await read();
  const steelPlan=monthly.plans.find(p=>p.planId==='PLAN');
  const opticalPlan=monthly.plans.find(p=>p.planId==='OPTICAL-PLAN');
  assert.equal(steelPlan.complete,true,JSON.stringify(steelPlan.issues));
  assert.ok(steelPlan.lines.every(row=>row.shortage!==null));
  for(const code of ['ET029','ET030','ET031','ET034','ET035','ET037','ET038','EO065','EL012','ET026','ET027','ET005']){
   assert.equal(typeof byCode(steelPlan,code)?.shortage,'number',code);
  }
  assert.equal(byCode(steelPlan,'ET005').moduleOffset,1);
  assert.equal(byCode(steelPlan,'ET005').shortage,1);

  assert.equal(opticalPlan.documentedOnly,true);
  assert.equal(opticalPlan.issues.some(i=>/ضریب/.test(i.reason)),false,JSON.stringify(opticalPlan.issues));
  assert.deepEqual([byCode(opticalPlan,'ET025').shortage,byCode(opticalPlan,'ET026').shortage,byCode(opticalPlan,'ET027').shortage],[2,2,2]);

  const preview=(await read('/api/production-plan-shortages?previewPlanId=PLAN&previewBomRevisionId=BOM9&previewTargetCount=1')).scenario;
  assert.equal(preview.complete,true,JSON.stringify(preview.issues));
  assert.ok(preview.lines.every(row=>row.shortage!==null));
  assert.equal(byCode(preview,'ET005').moduleOffset,1);
  assert.equal(byCode(preview,'ET005').shortage,0);

  f.sql.exec("UPDATE inventory_items SET current_qty=2 WHERE id='PRESS-STOCK'");
  const afterPress=(await read()).plans.find(p=>p.planId==='OPTICAL-PLAN');
  assert.equal(byCode(afterPress,'ET025').moduleOffset,1);
  assert.equal(byCode(afterPress,'ET025').shortage,1);
  assert.equal(byCode(afterPress,'ET026').moduleOffset,1);
  assert.equal(byCode(afterPress,'ET027').moduleOffset,1);
 }finally{f.close();}
});

test('BPD-5 monthly and announcement GET expose structured preproduction without leaking raw lot IDs, stock IDs, or hidden item names',async()=>{
 const f=shortageFixture();
 try{
  f.sql.exec(`DELETE FROM production_orders;
   DELETE FROM production_plans;
   DELETE FROM inventory_items;
   UPDATE bom_revisions SET status='archived' WHERE status='active';
   INSERT INTO role_permissions(id,role_title,view_id,can_view,can_record,can_edit,can_approve)
    VALUES('SCENARIO','مسئول برنامه‌ریزی','work-orders',1,1,0,0)
    ON CONFLICT(role_title,view_id) DO UPDATE SET can_record=1;
   INSERT INTO products(id,code,name,family) VALUES('BPD5','BPD-5','تروکار 5 دوقلو','تروکار');
   INSERT INTO bom_revisions(id,product_id,revision_no,status) VALUES('BPD5-BOM1','BPD5',1,'available'),('BPD5-BOM2','BPD5',2,'active');
   INSERT INTO assembly_flow_versions(id,manifest_hash,cutoff,reason,actor_id,actor_name)
    VALUES('BPD5-TREE','BPD5-API-HASH','1405/07/29','آزمون API پیش‌تولید مونتاژ','test','آزمون');`);
  const cat=f.sql.prepare("INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES(?,?,?,'عدد')");
  const ent=f.sql.prepare("INSERT INTO assembly_flow_entities(version_id,entity_key,family,name,kind,catalog_id,catalog_code,unit,stock_status) VALUES('BPD5-TREE',?,'trocar',?,?,?,?,?,?)");
  const edge=f.sql.prepare("INSERT INTO assembly_flow_inputs(version_id,parent_key,component_key,quantity,source_row) VALUES('BPD5-TREE',?,?,?,?)");
  const bom=f.sql.prepare("INSERT INTO bom_lines(id,bom_revision_id,item_name,item_code,catalog_item_id,unit,quantity) VALUES(?,?,?,?,?,'عدد',?)");
  for(const [id,code,name] of [
   ['ET004','ET004','شفت استیل سایز 5'],['ET052','ET052','شفت پلی کربنات 5'],['ET009','ET009','تیغ سایز 5'],
   ['ET026','ET026','شیر'],['ET027','ET027','مغزی'],['ET023','ET023','کانولا سایز 5'],
   ['ET028','ET028','در کانولا سایز 5'],['ET032','ET032','سیلیکون کوچک'],['ET033','ET033','سیلیکون بزرگ'],
   ['CAT-F6DA029B-2','ET058','تایوک چاپدار تروکار سایز 5'],
  ]){
   cat.run(id,code,name);
   if(id!=='CAT-F6DA029B-2')ent.run('trocar:'+name,name,'raw',id,code,'عدد','linked');
  }
  ent.run('trocar:تایوک 5','تایوک 5','raw','','','','unit_or_code_missing');
  for(const [name,kind] of [
   ['بسته بندی سایز 5 دوقلو','ready'],['بسته بندی سایز 5 دوقلو استیل','ready'],
   ['ماندرن پلی کربنات سایز 5','module'],['پیش تولید ماژول 1 سایز 5','module'],
   ['ماندرن استیل سایز 5','module'],['پیش تولید ماژول 1 استیل سایز 5','module'],
   ['پرس کانولا سایز 5','module'],['پیش تولید کانولا سایز 5','module'],['کانولا شیرخورده سایز 5','module'],
  ])ent.run('trocar:'+name,name,kind,'','','عدد','linked');
  const k=n=>'trocar:'+n;
  for(const [p,c,q,r] of [
   ['پیش تولید ماژول 1 سایز 5','شفت پلی کربنات 5',1,5],['پیش تولید ماژول 1 سایز 5','تیغ سایز 5',1,4],
   ['ماندرن پلی کربنات سایز 5','پیش تولید ماژول 1 سایز 5',1,14],
   ['پیش تولید ماژول 1 استیل سایز 5','شفت استیل سایز 5',1,11],['پیش تولید ماژول 1 استیل سایز 5','تیغ سایز 5',1,10],
   ['ماندرن استیل سایز 5','پیش تولید ماژول 1 استیل سایز 5',1,22],
   ['کانولا شیرخورده سایز 5','شیر',1,30],['کانولا شیرخورده سایز 5','کانولا سایز 5',1,31],
   ['پیش تولید کانولا سایز 5','کانولا شیرخورده سایز 5',1,32],['پیش تولید کانولا سایز 5','مغزی',1,33],
   ['پرس کانولا سایز 5','پیش تولید کانولا سایز 5',1,34],['پرس کانولا سایز 5','در کانولا سایز 5',1,35],
   ['پرس کانولا سایز 5','سیلیکون کوچک',1,36],['پرس کانولا سایز 5','سیلیکون بزرگ',1,37],
   ['بسته بندی سایز 5 دوقلو','ماندرن پلی کربنات سایز 5',1,56],['بسته بندی سایز 5 دوقلو','پرس کانولا سایز 5',2,57],
   ['بسته بندی سایز 5 دوقلو','تایوک 5',0.004,61],
   ['بسته بندی سایز 5 دوقلو استیل','ماندرن استیل سایز 5',1,65],['بسته بندی سایز 5 دوقلو استیل','پرس کانولا سایز 5',2,66],
   ['بسته بندی سایز 5 دوقلو استیل','تایوک 5',0.004,69],
  ])edge.run(k(p),k(c),q,r);
  for(const [id,code,name,qty] of [
   ['ET004','ET004','شفت استیل سایز 5','1'],['ET009','ET009','تیغ سایز 5','1'],
   ['ET026','ET026','شیر','2'],['ET027','ET027','مغزی','2'],
   ['ET023','ET023','کانولا سایز 5','2'],['ET028','ET028','در کانولا سایز 5','2'],
   ['ET032','ET032','سیلیکون کوچک','2'],['ET033','ET033','سیلیکون بزرگ','2'],
   ['CAT-F6DA029B-2','ET058','تایوک چاپدار تروکار سایز 5','1'],
  ])bom.run('B1-'+code,'BPD5-BOM1',name,code,id,qty);
  f.sql.exec(`
   INSERT INTO warehouses(id,code,name) VALUES('raw','WH-RAW','مواد آزمون');
   INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,unit,current_qty) VALUES
    ('RAW-ET026','raw','ET026','شیر','عدد',4000),('RAW-ET023','raw','ET023','کانولا سایز 5','عدد',4000),
    ('RAW-ET027','raw','ET027','مغزی','عدد',4000),('RAW-ET028','raw','ET028','در کانولا سایز 5','عدد',4000),
    ('RAW-ET032','raw','ET032','سیلیکون کوچک','عدد',4000),('RAW-ET033','raw','ET033','سیلیکون بزرگ','عدد',4000),
    ('RAW-ET009','raw','ET009','تیغ سایز 5','عدد',500),('RAW-ET004','raw','ET004','شفت استیل سایز 5','عدد',500),
    ('RAW-ET058','raw','CAT-F6DA029B-2','تایوک چاپدار تروکار سایز 5','عدد',2000);
   INSERT INTO inventory_items(id,warehouse_id,item_name,item_category,unit,current_qty,lot_number) VALUES
    ('STK-SECRET-1','assembly','نام-محرمانه-کانولا-۱','assembly_module','عدد',145,'LOT-SECRET-991'),
    ('STK-SECRET-2','assembly','نام-محرمانه-کانولا-۲','assembly_module','عدد',200,'LOT-SECRET-992'),
    ('STK-SECRET-3','assembly','نام-محرمانه-استیل','assembly_module','عدد',950,'LOT-SECRET-993'),
    ('STK-SECRET-BASE','assembly','ماندرن استیل سایز 5','assembly_module','عدد',1419,''),
    ('STK-SECRET-PC','assembly','نام-محرمانه-پلی‌کربنات','assembly_module','عدد',84,'LOT-SECRET-994'),
    ('STK-SECRET-READY','assembly','نام-محرمانه-بسته‌بندی','assembly_module','عدد',66,'LOT-SECRET-995');
   INSERT INTO assembly_flow_stock_entities(item_id,version_id,entity_key) VALUES
    ('STK-SECRET-1','BPD5-TREE','trocar:پیش تولید کانولا سایز 5'),
    ('STK-SECRET-2','BPD5-TREE','trocar:پیش تولید کانولا سایز 5'),
    ('STK-SECRET-3','BPD5-TREE','trocar:ماندرن استیل سایز 5'),
    ('STK-SECRET-BASE','BPD5-TREE','trocar:ماندرن استیل سایز 5'),
    ('STK-SECRET-PC','BPD5-TREE','trocar:ماندرن پلی کربنات سایز 5'),
    ('STK-SECRET-READY','BPD5-TREE','trocar:بسته بندی سایز 5 دوقلو');
   INSERT INTO production_plans(id,plan_code,plan_month,product_name,product_id,bom_revision_id,bom_revision_no,target_count,start_date,due_date,created_by_user_id,created_by_name,created_at)
   VALUES('PLAN-BPD5','AP-1405-09','آذر ۱۴۰۵','تروکار 5 دوقلو','BPD5','BPD5-BOM1',1,2000,'1405/09/01','1405/09/25','test','test','2026-12-01');
  `);
  const before=f.sql.prepare('SELECT total_changes() n').get().n;
  const previewPath='/api/production-plan-shortages?previewPlanId=PLAN-BPD5&previewBomRevisionId=BPD5-BOM1&previewTargetCount=1000';
  const previewRes=await f.route.GET(f.request(previewPath,'SYN-planner'));
  assert.equal(previewRes.status,200,await previewRes.clone().text());
  const previewBody=await previewRes.json();
  const pre=previewBody.scenario.preproduction;
  assert.equal(pre.summary.stageCount,5);
  assert.equal(pre.summary.totalCoveredUnits,1345);
  assert.equal(pre.summary.totalRemainingRawUnits,1655);
  const stage=pre.branches[0].stages[1];
  assert.equal(stage.lotCount,2);
  assert.deepEqual([stage.readyQty,stage.buildableQty,stage.unfilledQty],[345,1655,0]);
  assert.deepEqual(stage.rawParts.find(part=>part.itemCode==='ET027'),
   {itemName:'مغزی',itemCode:'ET027',unit:'عدد',source:'injection',required:1655,usable:1655,shortage:0});
  assert.equal(pre.branches[1].stages[0].baselineQty,1419);
  assert.equal(pre.otherAssemblyStock.length,2);
  assert.doesNotMatch(JSON.stringify(previewBody),/LOT-SECRET|STK-SECRET|نام-محرمانه/);

  for(const session of ['SYN-owner','SYN-planner']){
   const monthlyRes=await f.route.GET(f.request('/api/production-plan-shortages',session));
   assert.equal(monthlyRes.status,200,await monthlyRes.clone().text());
   const monthlyBody=await monthlyRes.json();
   const planPre=monthlyBody.plans.find(p=>p.planId==='PLAN-BPD5').preproduction;
   assert.equal(planPre.summary.stageCount,5);
   assert.deepEqual([planPre.branches[0].stages[1].buildableQty,planPre.branches[0].stages[1].unfilledQty],[3655,0]);
   assert.equal(planPre.otherAssemblyStock.length,2);
   assert.doesNotMatch(JSON.stringify(monthlyBody),/LOT-SECRET|STK-SECRET|نام-محرمانه/);
  }
  // SYN-owner lacks work-orders record permission, so preview fails closed; SYN-other lacks all permissions.
  assert.equal((await f.route.GET(f.request(previewPath,'SYN-owner'))).status,403);
  assert.equal((await f.route.GET(f.request(previewPath,'SYN-other'))).status,403);
  assert.equal((await f.route.GET(f.request('/api/production-plan-shortages','SYN-other'))).status,403);
  assert.equal(f.sql.prepare('SELECT total_changes() n').get().n,before);
 }finally{f.close();}
});

test('announcement preview uses the monthly queue position for full and partial demand, behind every released order',async()=>{
 const f=shortageFixture();
 try{
  f.sql.exec(`UPDATE production_orders SET plan_id='OUTSIDE',target_count=10,created_at='2026-12-10';
   UPDATE bom_lines SET quantity='1' WHERE id='L2';
   UPDATE production_plans SET bom_revision_id='R2',bom_revision_no=2,created_at='2026-12-01' WHERE id='PLAN';
   INSERT INTO production_plans(id,plan_code,plan_month,product_name,product_id,bom_revision_id,bom_revision_no,target_count,start_date,due_date,created_by_user_id,created_by_name,created_at)
   SELECT 'PLAN2','AP-TEST2',plan_month,product_name,product_id,bom_revision_id,bom_revision_no,target_count,start_date,due_date,created_by_user_id,created_by_name,'2026-12-02' FROM production_plans WHERE id='PLAN';
   INSERT INTO role_permissions(id,role_title,view_id,can_view,can_record,can_edit,can_approve)
   VALUES('SCENARIO','مسئول برنامه‌ریزی','work-orders',1,1,0,0)
   ON CONFLICT(role_title,view_id) DO UPDATE SET can_record=1;`);
  const changes=()=>f.sql.prepare('SELECT total_changes() n').get().n;
  const read=async(query='')=>{
   const response=await f.route.GET(f.request('/api/production-plan-shortages'+query,'SYN-planner'));
   const body=await response.json();
   assert.equal(response.status,200,JSON.stringify(body));
   return body;
  };
  const quantity=({lines:[line]})=>[line.required,line.required-line.shortage,line.shortage];
  const preview=async(id,count)=>quantity((await read(`?previewPlanId=${id}&previewBomRevisionId=R2&previewTargetCount=${count}`)).scenario);
  for(const [issued,free] of [[false,20],[true,10]]){
   f.sql.exec(`UPDATE production_orders SET status='${issued?'released':'cancelled'}' WHERE id='O1'`);
   const before=changes();
   const monthly=(await read()).plans;
   assert.deepEqual(monthly.map(quantity),[[80,80,0],[80,free,80-free]]);
   assert.deepEqual(await preview('PLAN',80),[80,80,0]);
   assert.deepEqual(await preview('PLAN2',80),[80,free,80-free]);
   assert.deepEqual(await preview('PLAN',25),[25,25,0]);
   assert.deepEqual(await preview('PLAN2',25),[25,free,25-free]);
   assert.equal(changes(),before);
  }
 }finally{f.close();}
});
