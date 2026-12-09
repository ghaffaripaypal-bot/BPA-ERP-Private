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
  assert.equal(line(depletedPreview,'CONFLICT').shortage,null);
  assert.equal(line(depletedPreview,'SAFE').shortage,1);

  f.sql.exec("UPDATE inventory_items SET current_qty=2 WHERE id='PRESS-STOCK'");
  const withRemainder=(await read()).plans.find(plan=>plan.planId==='OPTICAL-PLAN');
  assert.equal(stockIssue(withRemainder),true);
  assert.equal(line(withRemainder,'CONFLICT').shortage,null);
  assert.equal(line(await scenario(),'SAFE').shortage,null);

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
   assert.equal(line(await scenario(),'SAFE').shortage,null);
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
