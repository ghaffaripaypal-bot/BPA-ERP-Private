import test from 'node:test';import assert from 'node:assert/strict';import {setup} from './helpers/production-supply-db.mjs';
const projection=await import('../app/lib/production-plan-shortages.mjs').catch(()=>null);
function plan(sql,extra=''){sql.exec(`INSERT INTO production_plans(id,plan_code,plan_month,product_name,product_id,bom_revision_id,bom_revision_no,target_count,start_date,due_date,created_by_user_id,created_by_name) VALUES('PLAN','AP-TEST','آبان 1405','تروکار 10 دوقلو','P','R1',1,80,'1405/08/01','1405/08/02','test','test');${extra}`);}
test('exact pinned monthly BOM without instructions supports a read-only all-warehouse need',async()=>{assert.ok(projection);const {sql,db}=setup();try{plan(sql,"DELETE FROM production_orders;UPDATE inventory_items SET current_qty=0 WHERE id='S';INSERT INTO warehouses(id,code,name) VALUES('raw','WH-RAW','مواد آزمایشی');INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,unit,current_qty) VALUES('RAW','raw','C','قطعه واقعی','عدد',80);");const before=sql.prepare('SELECT total_changes() n').get().n;const d=await projection.readProductionPlanShortages(db);const p=d.plans[0];assert.equal(p.complete,true);assert.equal(p.lines[0].required,80,'uses pinnedR1, not activeR2');assert.equal(p.lines[0].shortage,0);assert.equal(sql.prepare('SELECT total_changes() n').get().n,before);}finally{sql.close();}});
test('unissued plan estimates from its single active BOM without pinning a revision or reserving stock',async()=>{
 const {sql,db}=setup();
 try{
  plan(sql,"DELETE FROM production_orders; UPDATE production_plans SET bom_revision_id='',bom_revision_no=0; UPDATE inventory_items SET current_qty=0");
  sql.exec("INSERT INTO bom_revisions(id,product_id,revision_no,status) VALUES('ALT','P',3,'available')");
  const before=sql.prepare('SELECT total_changes() n').get().n;
  const [p]=(await projection.readProductionPlanShortages(db)).plans;
  assert.equal(p.estimatedBomRevisionNo,2);
  assert.equal(p.complete,true);
  assert.equal(p.lines.length,1);
  assert.equal(p.lines[0].required,160);
  assert.equal(p.lines[0].stock,0);
  assert.equal(p.lines[0].shortage,160);
  assert.equal(p.lines[0].estimatedShortage,160);
  assert.deepEqual([p.lines[0].shortageMin,p.lines[0].shortageMax],[160,160]);
  assert.equal(p.issues.some(issue=>/پوشش مشترک/.test(issue.reason)),false);
  assert.equal(sql.prepare('SELECT total_changes() n').get().n,before);
 }finally{sql.close();}
});
test('a contradictory pin, missing product identity or ambiguous active revisions cannot be guessed',async()=>{
 for(const update of [
  "UPDATE production_plans SET bom_revision_no=9",
  "UPDATE production_plans SET bom_revision_id='',bom_revision_no=0,product_id=NULL",
  "UPDATE production_plans SET bom_revision_id='',bom_revision_no=0;UPDATE bom_revisions SET status='active' WHERE id='R1'",
  "UPDATE production_plans SET bom_revision_id='',bom_revision_no=0;UPDATE products SET is_active=0",
 ]){
  const {sql,db}=setup();
  try{
   plan(sql,'DELETE FROM production_orders;'+update);
   const p=(await projection.readProductionPlanShortages(db)).plans[0];
   assert.equal(p.complete,false);assert.ok(p.issues.length);assert.equal(p.lines.length,0);
  }finally{sql.close();}
 }
});
test('late deadline alone never makes sufficient stock a material shortage',async()=>{assert.ok(projection);const {sql,db}=setup();try{plan(sql,"DELETE FROM production_orders WHERE id='O2'");const p=(await projection.readProductionPlanShortages(db)).plans[0];assert.equal(p.complete,true);assert.equal(p.lines[0].shortage,0);assert.equal(projection.planDeadline('1405/08/02','1405/08/12').overdue,true);assert.equal(projection.planDeadline('1405/08/12','1405/08/12').overdue,false);}finally{sql.close();}});
test('monthly demand shares inventory once across two plans and does not count cancelled output',async()=>{assert.ok(projection);const {sql,db}=setup();try{plan(sql,`DELETE FROM production_orders;INSERT INTO production_plans(id,plan_code,plan_month,product_name,product_id,bom_revision_id,bom_revision_no,target_count,start_date,due_date,created_by_user_id,created_by_name) SELECT 'PLAN2','AP-TEST2',plan_month,product_name,product_id,bom_revision_id,bom_revision_no,50,start_date,due_date,created_by_user_id,created_by_name FROM production_plans WHERE id='PLAN';`);const d=await projection.readProductionPlanShortages(db);assert.deepEqual(d.plans.map(p=>p.lines[0].shortage),[0,30]);}finally{sql.close();}});
test('orphan output or a closed instruction with unproduced balance prevents a false known-zero plan',async()=>{assert.ok(projection);for(const variant of ['closed','orphan']){const {sql,db}=setup();try{plan(sql,"DELETE FROM production_orders WHERE id='O2'");if(variant==='closed')sql.exec("UPDATE production_orders SET status='closed' WHERE id='O1'");else sql.exec("INSERT INTO workflow_records(id,form_type,plan_id,plan_code,work_order_code,product_name,work_date,total_count,created_by_user_id,created_by_name) VALUES('ORPHAN','production','PLAN','AP-TEST','','تروکار 10 دوقلو','1405/08/02',1,'test','test')");const p=(await projection.readProductionPlanShortages(db)).plans[0];assert.equal(p.complete,false);}finally{sql.close();}}});
test('deadline follows business Jalali day, supports Gregorian/Persian digits and rejects impossible dates',()=>{assert.ok(projection);assert.deepEqual(projection.planDeadline('۲۰۲۶-۱۱-۰۳','1405/08/12'),{date:'1405/08/12',overdue:false});assert.equal(projection.planDeadline('1405/08/30','1405/09/01').overdue,true);assert.equal(projection.planDeadline('1400/12/30','1401/01/01').date,'');assert.equal(projection.planDeadline('not a date','1405/08/12').overdue,null);});
test('deadline accepts only complete business date values, never suffix junk or an invalid current day',()=>{assert.ok(projection);for(const value of ['1405/08/12garbage','2026-11-03T12:00:00Z'])assert.deepEqual(projection.planDeadline(value,'1405/08/12'),{date:'',overdue:null});assert.deepEqual(projection.planDeadline('1405/08/02','1405/08/12garbage'),{date:'1405/08/02',overdue:null});});
test('an invalid competing instruction outside active plans makes shared stock coverage unknown',async()=>{const {sql,db}=setup();try{plan(sql,"UPDATE production_orders SET plan_id='OUTSIDE-ACTIVE',bom_revision_id='MISSING' WHERE id='O2'");const p=(await projection.readProductionPlanShortages(db)).plans[0];assert.equal(p.complete,false);assert.ok(p.issues.some(i=>/تقاضای رقیب|پوشش مشترک/.test(i.reason)));assert.doesNotMatch(JSON.stringify(p.issues),/OUTSIDE-ACTIVE|MISSING/);}finally{sql.close();}});
test('legacy issued targets exceeding monthly target are unknown, never silently treated as zero remainder',async()=>{const {sql,db}=setup();try{plan(sql);const p=(await projection.readProductionPlanShortages(db)).plans[0];assert.equal(p.complete,false);assert.ok(p.issues.some(i=>/هدف برنامه/.test(i.reason)));}finally{sql.close();}});
test('an unpinned single active BOM is a real shared demand and does not hide the later plan shortage',async()=>{const {sql,db}=setup();try{plan(sql,`DELETE FROM production_orders;INSERT INTO production_plans(id,plan_code,plan_month,product_name,product_id,bom_revision_id,bom_revision_no,target_count,start_date,due_date,created_by_user_id,created_by_name) SELECT 'PLAN2','AP-TEST2',plan_month,product_name,product_id,bom_revision_id,bom_revision_no,target_count,start_date,due_date,created_by_user_id,created_by_name FROM production_plans WHERE id='PLAN';UPDATE production_plans SET bom_revision_id='',bom_revision_no=0 WHERE id='PLAN';`);const plans=(await projection.readProductionPlanShortages(db)).plans;const first=plans.find(p=>p.planId==='PLAN'),second=plans.find(p=>p.planId==='PLAN2');assert.equal(first.lines.length,1);assert.equal(second.lines.length,1);assert.equal(first.estimatedBomRevisionNo,2);assert.equal(first.lines[0].shortage,60);assert.equal(second.complete,true);assert.equal(second.lines[0].stock,100);assert.equal(second.lines[0].shortage,80);assert.equal(second.issues.some(i=>/پوشش مشترک/.test(i.reason)),false);}finally{sql.close();}});

test('unknown competitor produces documented bounds without presenting optimistic allocation as exact',async()=>{
 const {sql,db}=setup();
 try{
  plan(sql,"UPDATE production_orders SET plan_id='OTHER',bom_revision_id='INVALID' WHERE id='O2';UPDATE inventory_items SET current_qty=61 WHERE id='S'");
  const p=(await projection.readProductionPlanShortages(db)).plans[0];
  assert.equal(p.complete,false);
  assert.equal(p.documentedOnly,false);
  assert.deepEqual([p.lines[0].required,p.lines[0].stock,p.lines[0].shortage,p.lines[0].shortageMin,p.lines[0].shortageMax],[80,61,null,19,80]);
  sql.exec("UPDATE inventory_items SET current_qty=0 WHERE id='S'");
  const exact=(await projection.readProductionPlanShortages(db)).plans[0];
  assert.deepEqual([exact.lines[0].shortage,exact.lines[0].shortageMin,exact.lines[0].shortageMax],[80,80,80]);
 }finally{sql.close();}
});

test('an exact selected revision calculates only the new quantity and cannot exceed the unissued remainder',async()=>{
 const {sql,db}=setup();
 try{
  plan(sql,"DELETE FROM production_orders WHERE id='O2';UPDATE production_plans SET target_count=90,bom_revision_id='',bom_revision_no=0 WHERE id='PLAN';UPDATE inventory_items SET current_qty=12 WHERE id='S'");
  const read=()=>sql.prepare('SELECT total_changes() changes').get().changes;
  const before=read();
  const result=await projection.readProductionOrderShortagePreview(db,{planId:'PLAN',bomRevisionId:'R2',targetCount:10});
  assert.deepEqual([result.bomRevisionId,result.bomRevisionNo,result.targetCount],['R2',2,10]);
  assert.equal(result.complete,true);
  assert.equal(result.lines.length,1);
  assert.equal(result.lines[0].stock,12);
  assert.deepEqual([result.lines[0].required,result.lines[0].shortage,result.lines[0].shortageMin,result.lines[0].shortageMax],[20,20,20,20]);
  assert.equal(read(),before);
  await assert.rejects(projection.readProductionOrderShortagePreview(db,{planId:'PLAN',bomRevisionId:'R2',targetCount:11}),e=>e.status===409);
  await assert.rejects(projection.readProductionOrderShortagePreview(db,{planId:'PLAN',bomRevisionId:'R1',targetCount:1}),e=>e.status===400);
 }finally{sql.close();}
});

test('announcement preview of a covered count is an exact zero on the same stock and does not pin or reserve',async()=>{
 const {sql,db}=setup();
 try{
  plan(sql,"DELETE FROM production_orders;UPDATE production_plans SET target_count=90,bom_revision_id='',bom_revision_no=0 WHERE id='PLAN';UPDATE inventory_items SET current_qty=100 WHERE id='S'");
  const before=sql.prepare('SELECT total_changes() changes').get().changes;
  const result=await projection.readProductionOrderShortagePreview(db,{planId:'PLAN',bomRevisionId:'R2',targetCount:10});
  assert.equal(result.complete,true);
  assert.equal(result.lines.length,1);
  assert.equal(result.lines[0].stock,100);
  assert.deepEqual([result.lines[0].required,result.lines[0].shortage,result.lines[0].shortageMin,result.lines[0].shortageMax],[20,0,0,0]);
  assert.equal(sql.prepare("SELECT bom_revision_id id,bom_revision_no no FROM production_plans WHERE id='PLAN'").get().id,'');
  assert.equal(sql.prepare('SELECT total_changes() changes').get().changes,before);
 }finally{sql.close();}
});

test('concurrent stock or selected BOM change rejects an inconsistent preview',async()=>{
 for(const change of ["UPDATE inventory_items SET current_qty=1 WHERE id='S'","UPDATE bom_lines SET quantity='5' WHERE id='L2'"]){
  const {sql,db}=setup();
  try{
   plan(sql,"DELETE FROM production_orders;UPDATE production_plans SET bom_revision_id='',bom_revision_no=0 WHERE id='PLAN'");
   const prepare=db.prepare.bind(db);
   db.prepare=query=>{
    const statement=prepare(query);
    if(query.includes('SELECT i.*,w.code warehouse_code')){
     const all=statement.all.bind(statement);
     statement.all=async()=>{const result=await all();sql.exec(change);return result;};
    }
    return statement;
   };
   await assert.rejects(projection.readProductionOrderShortagePreview(db,{planId:'PLAN',bomRevisionId:'R2',targetCount:10}),e=>e.status===409);
  }finally{sql.close();}
 }
});

test('unresolved stock identity, unit, warehouse or Lot suppresses the affected line only',async()=>{
 const stockCases=[
  "UPDATE inventory_items SET unit='wrong-unit' WHERE id='S'",
  "UPDATE inventory_items SET catalog_item_id='' WHERE id='S'",
  "PRAGMA foreign_keys=OFF;UPDATE inventory_items SET warehouse_id='MISSING' WHERE id='S'",
  "UPDATE inventory_items SET lot_number='نامشخص' WHERE id='S'",
  "UPDATE inventory_items SET lot_number='L1' WHERE id='S';INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,unit,current_qty,lot_number) SELECT 'COPY',warehouse_id,catalog_item_id,item_name,unit,current_qty,lot_number FROM inventory_items WHERE id='S'",
 ];
 for(const variant of stockCases){
  const {sql,db}=setup();
  try{
   plan(sql,`DELETE FROM production_orders;
    INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES('SAFE','E-SAFE','قطعه بدون ابهام','عدد');
    INSERT INTO bom_lines(id,bom_revision_id,item_name,item_code,unit,quantity) VALUES('SAFE','R2','قطعه بدون ابهام','E-SAFE','عدد','2');
    ${variant}`);
   const preview=await projection.readProductionOrderShortagePreview(db,{planId:'PLAN',bomRevisionId:'R2',targetCount:10});
   assert.equal(preview.complete,false,variant);
   const bounds=code=>{const line=preview.lines.find(l=>l.catalogItemId===code);return [line.shortage,line.shortageMin,line.shortageMax];};
   assert.deepEqual(bounds('C'),[null,null,null],variant);
   assert.equal(preview.lines.find(l=>l.catalogItemId==='C').stock,null,variant);
   assert.deepEqual(bounds('SAFE'),[20,20,20],variant);
  }finally{sql.close();}
 }
});

test('monthly exact shortages use the issued queue deadline and manual priority, without adding issued demand twice',async()=>{
 const {sql,db}=setup();
 try{
  plan(sql,`UPDATE production_plans SET due_date='1405/08/28' WHERE id='PLAN';
   INSERT INTO production_plans(id,plan_code,plan_month,product_name,product_id,bom_revision_id,bom_revision_no,target_count,start_date,due_date,created_by_user_id,created_by_name)
   VALUES('EARLY','AP-EARLY','آبان 1405','تروکار 10 دوقلو','P','R1',1,50,'1405/08/01','1405/08/02','test','test');
   UPDATE production_orders SET plan_id='EARLY' WHERE id='O2';`);
  const {setProductionSupplyPriority}=await import('../app/lib/production-supply-priority.mjs');
  const {productionSupplyProjection}=await import('../app/lib/production-supply.mjs');
  const assertShortage=async(late,early)=>{
   const p=(await projection.readProductionPlanShortages(db)).plans;
   assert.deepEqual(p.map(row=>[row.planId,row.lines[0].required,row.lines[0].shortage]).sort(),[['EARLY',50,early],['PLAN',80,late]]);
   const onlyEarly=await productionSupplyProjection(db,{planId:'EARLY',stockScope:'all-active'});
   assert.deepEqual(onlyEarly.orders.map(order=>order.lines[0].shortage),[early]);
  };
  await assertShortage(30,0);
  await setProductionSupplyPriority(db,{id:'u',displayName:'test'},{orderId:'O1',priority:1,expectedRevision:0});
  await assertShortage(0,30);
 }finally{sql.close();}
});

test('a shared named Lot in physically distinct active warehouses retains both exact quantities',async()=>{
 const {sql,db}=setup();
 try{
  plan(sql,`DELETE FROM production_orders;UPDATE inventory_items SET lot_number='L1' WHERE id='S';
   INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,unit,current_qty,lot_number)
   VALUES('SECOND','assembly','C','قطعه واقعی','عدد',50,'L1');`);
  const p=await projection.readProductionOrderShortagePreview(db,{planId:'PLAN',bomRevisionId:'R2',targetCount:80});
  assert.equal(p.complete,true);
  assert.deepEqual([p.lines[0].stock,p.lines[0].shortage,p.lines[0].shortageMin,p.lines[0].shortageMax],[150,10,10,10]);
  assert.deepEqual(p.issues,[]);
 }finally{sql.close();}
});

function multilevelPlan(sql,{rootSize=10,deferred=false,independent=false}={}){
 plan(sql,`DELETE FROM production_orders;
  UPDATE bom_lines SET quantity='17' WHERE id='L2';
  ${deferred?`INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES('LABEL','FIXTURE-LABEL','برچسب آزمایشی','عدد');
  INSERT INTO bom_lines(id,bom_revision_id,item_name,item_code,unit,quantity)
  VALUES('LABEL-LINE','R2','برچسب آزمایشی','FIXTURE-LABEL','عدد','1');`:''}
  ${independent?`INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES('SAFE','FIXTURE-SAFE','قطعه مستقل آزمایشی','عدد');
  INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,unit,current_qty)
  VALUES('SAFE-STOCK','assembly','SAFE','قطعه مستقل آزمایشی','عدد',4);
  INSERT INTO bom_lines(id,bom_revision_id,item_name,item_code,unit,quantity)
  VALUES('SAFE-LINE','R2','قطعه مستقل آزمایشی','FIXTURE-SAFE','عدد','1');`:''}
  UPDATE production_plans SET target_count=3,bom_revision_id='R2',bom_revision_no=2 WHERE id='PLAN';
  UPDATE inventory_items SET current_qty=4 WHERE id='S';
  INSERT INTO assembly_flow_versions(id,manifest_hash,cutoff,reason,actor_id,actor_name)
  VALUES('TREE','TREE-HASH','1405/07/29','آزمون','test','آزمون');
  INSERT INTO assembly_flow_entities(version_id,entity_key,family,name,kind,catalog_id,catalog_code,unit,stock_status) VALUES
  ('TREE','root','trocar','بسته بندی سایز ${rootSize} دوقلو','ready','','','عدد','linked'),
  ('TREE','parent-a','trocar','ماژول اول سایز 10','module','','','عدد','linked'),
  ('TREE','parent-b','trocar','ماژول دوم سایز 10','module','','','عدد','linked'),
  ('TREE','sub','trocar','پیش تولید مشترک سایز 10','module','','','عدد','linked'),
  ('TREE','raw','trocar','قطعه واقعی','raw','C','ET-REAL','عدد','linked');
  INSERT INTO assembly_flow_inputs(version_id,parent_key,component_key,quantity,source_row) VALUES
  ('TREE','root','parent-a',2,1),('TREE','root','parent-b',1,2),('TREE','root','raw',1,3),
  ('TREE','parent-a','sub',3,4),('TREE','parent-b','sub',2,5),('TREE','sub','raw',2,6);
  INSERT INTO inventory_items(id,warehouse_id,item_name,item_category,unit,current_qty,lot_number) VALUES
  ('TREE-A','assembly','ماژول اول سایز 10','assembly_module','عدد',10,'TREE-LOT-A'),
  ('TREE-SUB','assembly','پیش تولید مشترک سایز 10','assembly_module','عدد',2,'TREE-LOT-SUB');
  INSERT INTO assembly_flow_stock_entities(item_id,version_id,entity_key) VALUES
  ('TREE-A','TREE','parent-a'),('TREE-SUB','TREE','sub');
  ${deferred?`INSERT INTO assembly_flow_entities(version_id,entity_key,family,name,kind,catalog_id,catalog_code,unit,stock_status)
   VALUES('TREE','label','trocar','برچسب آزمایشی','raw','LABEL','FIXTURE-LABEL','عدد','linked');
   INSERT INTO assembly_flow_inputs(version_id,parent_key,component_key,quantity,source_row)
   VALUES('TREE','root','label',1,7);`:''}`);
}

test('stage stock covers its own branch before multiplying the remainder, including in announcement preview',async()=>{
 const {sql,db}=setup();
 try{
  multilevelPlan(sql);
  const quantities=result=>result.lines.map(line=>[line.required,line.moduleOffset,line.allocated,line.shortage]);
  const month=async()=>(await projection.readProductionPlanShortages(db)).plans[0];
  const preview=()=>projection.readProductionOrderShortagePreview(db,{planId:'PLAN',bomRevisionId:'R2',targetCount:3});
  const before=sql.prepare('SELECT total_changes() n').get().n;
  assert.deepEqual(quantities(await month()),[[51,40,4,7]]);
  assert.deepEqual(quantities(await preview()),[[51,40,4,7]]);
  assert.equal(sql.prepare('SELECT total_changes() n').get().n,before);
  sql.exec("UPDATE inventory_items SET current_qty=2 WHERE id='TREE-A'");
  assert.deepEqual(quantities(await month()),[[51,16,4,31]]);
  assert.deepEqual(quantities(await preview()),[[51,16,4,31]]);
 }finally{sql.close();}
});

test('one preproduction Lot feeds both branches and each plan at most once after reservations',async()=>{
 const {sql,db}=setup();
 try{
  multilevelPlan(sql);
  sql.exec(`UPDATE production_plans SET created_at='2026-01-01' WHERE id='PLAN';
   UPDATE inventory_items SET current_qty=12 WHERE id='TREE-SUB';
   INSERT INTO stock_reservations(id,warehouse_id,item_name,source_type,source_id,source_line_id,quantity,created_by_user_id,created_by_name)
   VALUES('hold','assembly','پیش تولید مشترک سایز 10','production_order','other-order','hold',10,'test','آزمون');
   INSERT INTO production_stock_allocations(reservation_id,item_id,bom_revision_id,kind,entity_key,unit)
   VALUES('hold','TREE-SUB','R2','module','sub','عدد');
   INSERT INTO products(id,code,name) VALUES('P2','BPD-10-FIXTURE','تروکار 10 دوقلو آزمایشی');
   INSERT INTO bom_revisions(id,product_id,revision_no,status) VALUES('R-SECOND','P2',1,'active');
   INSERT INTO bom_lines(id,bom_revision_id,item_name,item_code,unit,quantity) VALUES('SECOND-RAW','R-SECOND','قطعه واقعی','ET-REAL','عدد','17');
   INSERT INTO production_plans(id,plan_code,plan_month,product_name,product_id,bom_revision_id,bom_revision_no,target_count,
    start_date,due_date,created_by_user_id,created_by_name,created_at)
   VALUES('PLAN-2','SECOND','آبان 1405','تروکار 10 دوقلو آزمایشی','P2','R-SECOND',1,3,'1405/08/01','1405/08/02','test','آزمون','2026-01-02');`);
  const before=sql.prepare('SELECT total_changes() n').get().n;
  const plans=(await projection.readProductionPlanShortages(db)).plans;
  assert.deepEqual(plans.map(({planId,lines:[line]})=>[planId,line.moduleOffset,line.allocated,line.shortage]),
   [['PLAN',40,4,7],['PLAN-2',24,0,27]]);
  const preview=await projection.readProductionOrderShortagePreview(db,{planId:'PLAN-2',bomRevisionId:'R-SECOND',targetCount:3});
  assert.deepEqual(preview.lines.map(line=>[line.moduleOffset,line.allocated,line.shortage]),[[24,0,27]]);
  assert.equal(sql.prepare('SELECT total_changes() n').get().n,before);
  assert.equal(sql.prepare("SELECT quantity-fulfilled_qty n FROM stock_reservations WHERE id='hold'").get().n,10);
 }finally{sql.close();}
});

test('stage rows in the wrong warehouse are ineligible and ambiguous units or duplicate Lots cannot prove a shortage',async()=>{
 const {sql,db}=setup();
 try{
  multilevelPlan(sql);
  const preview=()=>projection.readProductionOrderShortagePreview(db,{planId:'PLAN',bomRevisionId:'R2',targetCount:3});
  sql.exec("UPDATE inventory_items SET warehouse_id='clean' WHERE id='TREE-A'");
  assert.deepEqual((await preview()).lines.map(line=>[line.moduleOffset,line.shortage]),[[4,43]]);
  sql.exec("UPDATE inventory_items SET warehouse_id='assembly',unit='رول' WHERE id='TREE-A'");
  const wrongUnit=await preview();
  assert.equal(wrongUnit.complete,false);
  assert.deepEqual(wrongUnit.lines.map(line=>line.shortage),[null]);
  sql.exec(`UPDATE inventory_items SET unit='عدد' WHERE id='TREE-A';
   INSERT INTO inventory_items(id,warehouse_id,item_name,item_category,unit,current_qty,lot_number)
   SELECT 'DUPLICATE',warehouse_id,item_name,item_category,unit,current_qty,lot_number FROM inventory_items WHERE id='TREE-A';
   INSERT INTO assembly_flow_stock_entities(item_id,version_id,entity_key) VALUES('DUPLICATE','TREE','parent-a');`);
  const duplicate=await preview();
  assert.equal(duplicate.complete,false);
  assert.deepEqual(duplicate.lines.map(line=>line.shortage),[null]);
 }finally{sql.close();}
});

test('a nested branch without an authorized product root reports unknown coverage',async()=>{
 const {sql,db}=setup();
 try{
  multilevelPlan(sql,{rootSize:12});
  const preview=await projection.readProductionOrderShortagePreview(db,{planId:'PLAN',bomRevisionId:'R2',targetCount:3});
  assert.equal(preview.complete,false);
  assert.equal(preview.documentedOnly,true);
  assert.deepEqual(preview.lines.map(line=>line.shortage),[null]);
  assert.ok(preview.issues.some(issue=>/درخت تولید/.test(issue.reason)));
 }finally{sql.close();}
});

test('an order-linked ready batch only offsets items already consumed before the later packaging handoff',async()=>{
 const {sql,db}=setup();
 try{
  multilevelPlan(sql,{deferred:true});
  sql.exec(`INSERT INTO production_orders(id,order_code,plan_id,plan_code,product_name,bom_revision_id,bom_revision_no,work_date,
    target_count,responsible_name,created_by_user_id,created_by_name)
   VALUES('O-READY','READY','PLAN','AP-TEST','تروکار 10 دوقلو','R2',2,'1405/08/01',3,'آزمون','test','آزمون');
   INSERT INTO module_records(id,work_date,operator_name,module_name,product_name,work_order,total_count,healthy_count,start_time,end_time,actual_minutes)
   VALUES('READY-BATCH','1405/08/01','آزمون','بسته بندی سایز 10 دوقلو','تروکار 10 دوقلو','READY',3,3,'08:00','09:00',60);
   INSERT INTO inventory_items(id,warehouse_id,item_name,item_category,unit,current_qty,lot_number)
   VALUES('ASMOUT-READY-BATCH','assembly','بسته بندی سایز 10 دوقلو','assembly_module','عدد',3,'ASM-READY-BATCH');
   INSERT INTO assembly_flow_stock_entities(item_id,version_id,entity_key) VALUES('ASMOUT-READY-BATCH','TREE','root');`);
  const result=(await projection.readProductionPlanShortages(db)).plans[0];
  assert.equal(result.complete,true,JSON.stringify(result.issues));
  assert.deepEqual(result.lines.map(line=>[line.catalogItemId,line.required,line.moduleOffset,line.shortage]),
   [['C',51,51,0],['LABEL',3,0,3]]);
 }finally{sql.close();}
});

test('a later independent recipe and active BOM do not change the same work-order recipe for a pinned plan',async()=>{
 const {sql,db}=setup();
 try{
  sql.exec(`DELETE FROM production_orders;
   UPDATE bom_revisions SET status='available' WHERE id='R2';
   INSERT INTO bom_revisions(id,product_id,revision_no,status) VALUES('NEXT','P',3,'active');
   INSERT INTO bom_lines(id,bom_revision_id,item_name,item_code,unit,quantity) VALUES('NEXT-C','NEXT','قطعه واقعی','ET-REAL','عدد','8');
   INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES('CANNULA','FIXTURE-CAN','کانولا سایز 10','عدد');
   INSERT INTO bom_lines(id,bom_revision_id,item_name,item_code,unit,quantity)
   VALUES('CAN-LINE','R2','کانولا سایز 10','FIXTURE-CAN','عدد','1');
   UPDATE inventory_items SET current_qty=0 WHERE id='S';
   INSERT INTO assembly_flow_versions(id,manifest_hash,cutoff,reason,actor_id,actor_name)
   VALUES('TREE','TREE-HASH','1405/07/29','آزمون','test','آزمون');
   INSERT INTO assembly_flow_entities(version_id,entity_key,family,name,kind,catalog_id,catalog_code,unit,stock_status) VALUES
   ('TREE','root','trocar','بسته بندی سایز 10 دوقلو','ready','','','عدد','linked'),
   ('TREE','trocar:کانولا شیرخورده سایز 10','trocar','کانولا شیرخورده سایز 10','module','','','عدد','linked'),
   ('TREE','trocar:شیر','trocar','شیر','raw','C','ET-REAL','عدد','linked'),
   ('TREE','trocar:کانولا سایز 10','trocar','کانولا سایز 10','raw','CANNULA','FIXTURE-CAN','عدد','linked');
   INSERT INTO assembly_flow_inputs(version_id,parent_key,component_key,quantity,source_row) VALUES
   ('TREE','root','trocar:کانولا شیرخورده سایز 10',1,1),('TREE','root','trocar:شیر',1,2),
   ('TREE','trocar:کانولا شیرخورده سایز 10','trocar:شیر',1,3),
   ('TREE','trocar:کانولا شیرخورده سایز 10','trocar:کانولا سایز 10',1,4);`);
  plan(sql,"UPDATE production_plans SET target_count=3,bom_revision_id='R2',bom_revision_no=2 WHERE id='PLAN'");
  const {saveOperationalRecipes}=await import('../app/lib/assembly-operational-recipes.mjs');
  const {readAssemblyOperationalDefinitionTree}=await import('../app/lib/assembly-flow.mjs');
  const stage='trocar:کانولا شیرخورده سایز 10';
  await saveOperationalRecipes(db,{id:'test',displayName:'آزمون'},{
   flowVersionId:'TREE',baseRevisionId:'',reason:'آزمون نسخهٔ جدید',
   changes:[{parentKey:stage,inputs:[{componentKey:'trocar:شیر',quantity:2},{componentKey:'trocar:کانولا سایز 10',quantity:1}]}],
  },'TREE',[stage]);
  const tree=await readAssemblyOperationalDefinitionTree(db,'تروکار 10 دوقلو');
  assert.equal(tree.stages.find(row=>row.id===stage).inputs.find(input=>input.id==='trocar:شیر').quantity,2);
  const monthly=(await projection.readProductionPlanShortages(db)).plans[0];
  assert.equal(monthly.complete,true,JSON.stringify(monthly.issues));
  assert.equal(monthly.lines.find(line=>line.catalogItemId==='C').shortage,6);
  const preview=await projection.readProductionOrderShortagePreview(db,{planId:'PLAN',bomRevisionId:'R2',targetCount:3});
  assert.equal(preview.complete,true,JSON.stringify(preview.issues));
  assert.equal(preview.lines.find(line=>line.catalogItemId==='C').shortage,6);
 }finally{sql.close();}
});

test('reviewed assembly count identities supply their approved stage without admitting an unapproved alias',async()=>{
 const {sql,db}=setup();
 try{
  multilevelPlan(sql);
  sql.exec(`UPDATE inventory_items SET current_qty=0 WHERE id='TREE-A';
   INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES
   ('COUNT-CAT','COUNT-APPROVED','شمارش آزمایشی ماژول','عدد');
   INSERT INTO assembly_flow_entities(version_id,entity_key,family,name,kind,catalog_id,catalog_code,unit,stock_status)
   VALUES('TREE','count-baseline:approved','trocar','ماژول اول سایز 10','module','COUNT-CAT','COUNT-APPROVED','عدد','approved_count_baseline'),
   ('TREE','count-addendum:wrong-category','trocar','ماژول دوم سایز 10','module','COUNT-CAT','COUNT-APPROVED','عدد','approved_count_addendum');
   INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,item_category,unit,current_qty)
   VALUES('APPROVED','assembly','COUNT-CAT','شمارش آزمایشی ماژول','assembly_count_baseline','عدد',10),
   ('UNAPPROVED','assembly','COUNT-CAT','شمارش آزمایشی ماژول','assembly_module','عدد',99);
   INSERT INTO assembly_flow_stock_entities(item_id,version_id,entity_key)
   VALUES('APPROVED','TREE','count-baseline:approved'),('UNAPPROVED','TREE','count-addendum:wrong-category');`);
  const preview=await projection.readProductionOrderShortagePreview(db,{planId:'PLAN',bomRevisionId:'R2',targetCount:3});
  assert.equal(preview.complete,true,JSON.stringify(preview.issues));
  assert.deepEqual(preview.lines.map(line=>[line.moduleOffset,line.allocated,line.shortage]),[[40,4,7]]);
 }finally{sql.close();}
});

test('the documented twin trocar cannula stages net both stock levels against the pinned work-order recipe',async()=>{
 const {sql,db}=setup();
 const productName='تروکار 10 دوقلو';
 const valved='کانولا شیرخورده سایز 10',preproduction='پیش تولید کانولا سایز 10';
 const key=name=>'trocar:'+name;
 try{
  sql.exec(`DELETE FROM production_orders;
   DELETE FROM bom_lines WHERE id='L2';
   UPDATE bom_revisions SET status='available' WHERE id='R2';
   INSERT INTO bom_revisions(id,product_id,revision_no,status) VALUES('NEXT','P',3,'active');
   INSERT INTO assembly_flow_versions(id,manifest_hash,cutoff,reason,actor_id,actor_name)
   VALUES('TWIN-FIXTURE','TWIN-HASH','1405/07/29','آزمون','test','آزمون');`);
  const entity=sql.prepare(`INSERT INTO assembly_flow_entities(version_id,entity_key,family,name,kind,catalog_id,catalog_code,unit,stock_status)
   VALUES('TWIN-FIXTURE',?,'trocar',?,?,?,?,'عدد','linked')`);
  const ready='بسته بندی 10 دوقلو - ولو یک تکه';
  for(const [name,kind] of [[ready,'ready'],[preproduction,'module'],[valved,'module']])entity.run(key(name),name,kind,'','');
  for(const [id,name,quantity] of [['CAN','کانولا سایز 10',1],['VALVE','شیر',0],['CORE','مغزی',2]]){
   const code='FIXTURE-'+id;
   sql.prepare("INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES(?,?,?,'عدد')").run(id,code,name);
   sql.prepare("INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,unit,current_qty) VALUES(?,'assembly',?,?,'عدد',?)")
    .run('RAW-'+id,id,name,quantity);
   sql.prepare("INSERT INTO bom_lines(id,bom_revision_id,item_name,item_code,catalog_item_id,unit,quantity) VALUES(?,'R2',?,?,?,'عدد','2')")
    .run('BASE-'+id,name,code,id);
   sql.prepare("INSERT INTO bom_lines(id,bom_revision_id,item_name,item_code,catalog_item_id,unit,quantity) VALUES(?,'NEXT',?,?,?,'عدد',?)")
    .run('NEXT-'+id,name,code,id,id==='VALVE'?'4':'2');
   entity.run(key(name),name,'raw',id,code);
  }
  const edge=sql.prepare(`INSERT INTO assembly_flow_inputs(version_id,parent_key,component_key,quantity,source_row)
   VALUES('TWIN-FIXTURE',?,?,?,?)`);
  // The fixture isolates the documented cannula branch and its packing input.
  // All stock balances are synthetic.
  for(const [i,[parent,child,quantity]] of [[ready,preproduction,2],[preproduction,valved,1],[preproduction,'مغزی',1],
   [valved,'کانولا سایز 10',1],[valved,'شیر',1]].entries())edge.run(key(parent),key(child),quantity,i+1);
  sql.exec(`INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES('POUCH','ET057','تایوک چاپدار تروکار سایز 10','عدد');
   INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,unit,current_qty)
    VALUES('RAW-POUCH','assembly','POUCH','تایوک چاپدار تروکار سایز 10','عدد',4);
   INSERT INTO bom_lines(id,bom_revision_id,item_name,item_code,catalog_item_id,unit,quantity) VALUES
    ('BASE-POUCH','R2','تایوک چاپدار تروکار سایز 10','ET057','POUCH','عدد','1'),
    ('NEXT-POUCH','NEXT','تایوک چاپدار تروکار سایز 10','ET057','POUCH','عدد','1');
   INSERT INTO assembly_flow_entities(version_id,entity_key,family,name,kind,stock_status)
    VALUES('TWIN-FIXTURE','trocar:تایوک 10','trocar','تایوک 10','raw','unit_or_code_missing');`);
  edge.run(key(ready),key('تایوک 10'),0.04,175);
  for(const [id,name,quantity] of [['PREP',preproduction,2],['VALVED',valved,3]]){
   sql.prepare("INSERT INTO inventory_items(id,warehouse_id,item_name,item_category,unit,current_qty) VALUES(?,'assembly',?,'assembly_module','عدد',?)")
    .run(id,name,quantity);
   sql.prepare("INSERT INTO assembly_flow_stock_entities(item_id,version_id,entity_key) VALUES(?,'TWIN-FIXTURE',?)")
    .run(id,key(name));
  }
  plan(sql,"UPDATE production_plans SET target_count=4,bom_revision_id='R2',bom_revision_no=2 WHERE id='PLAN'");
  const {saveOperationalRecipes}=await import('../app/lib/assembly-operational-recipes.mjs');
  const {assemblyConversionStatements,readAssemblyOperationalDefinitionTree}=await import('../app/lib/assembly-flow.mjs');
  const {supplyForOrder}=await import('../app/lib/production-supply.mjs');
  const expected={CAN:[8,5,1,2],VALVE:[8,5,0,3],CORE:[8,2,2,4],POUCH:[4,0,4,0]};
  function assertLines(result){
   assert.equal(result.complete,true,JSON.stringify(result.issues));
   assert.deepEqual(Object.fromEntries(result.lines.map(line=>[line.catalogItemId,
    [line.required,line.moduleOffset,line.allocated,line.shortage]])),expected);
  }
  async function assertPlanning(){
   const before=sql.prepare('SELECT total_changes() n').get().n;
   const monthly=(await projection.readProductionPlanShortages(db)).plans[0];
   const preview=await projection.readProductionOrderShortagePreview(db,{planId:'PLAN',bomRevisionId:'R2',targetCount:4});
   assertLines(monthly);
   assertLines(preview);
   const supply=await supplyForOrder(db,{id:'PLAN',planId:'PLAN',orderCode:'AP-TEST',productName,bomRevisionId:'R2',bomRevisionNo:2,targetCount:4},
    {stockScope:'all-active',monthlyDemand:true,planSourceReview:true});
   assert.deepEqual(Object.fromEntries(supply.allocations.filter(row=>row.kind==='module').map(row=>[row.itemId,row.quantity])),
    {PREP:2,VALVED:3});
   assert.equal(sql.prepare('SELECT total_changes() n').get().n,before);
  }
  await assertPlanning();
  const published=await saveOperationalRecipes(db,{id:'test',displayName:'آزمون'},{
   flowVersionId:'TWIN-FIXTURE',baseRevisionId:'',reason:'آزمون نسخهٔ جدید',
   changes:[{parentKey:key(valved),inputs:[{componentKey:key('شیر'),quantity:2},{componentKey:key('کانولا سایز 10'),quantity:1}]}],
  },'TWIN-FIXTURE',[key(valved)]);
  const tree=await readAssemblyOperationalDefinitionTree(db,productName);
  assert.equal(tree.stages.find(stage=>stage.id===key(valved)).inputs.find(input=>input.id===key('شیر')).quantity,2);
  await assertPlanning();
  sql.exec(`INSERT INTO production_orders(id,order_code,plan_id,plan_code,product_name,bom_revision_id,bom_revision_no,work_date,
   target_count,responsible_name,created_by_user_id,created_by_name)
   VALUES('ISSUED','ORDER-FIXTURE','PLAN','AP-TEST','تروکار 10 دوقلو','R2',2,'1405/08/01',4,'آزمون','test','آزمون')`);
  for(const [workOrder,valveQty] of [['',2],['ORDER-FIXTURE',1]]){
   const preview={inputs:[],issues:[]};
   await assemblyConversionStatements(db,{productName,moduleName:valved,totalCount:1,healthyCount:1,workOrder,operationalRecipe:true,preview});
   assert.equal(preview.inputs.find(input=>input.name==='شیر').requiredQty,valveQty);
   if(!workOrder)assert.equal(preview.operationalRecipeRevisionId,published.revisionId);
  }
  assertLines((await projection.readProductionPlanShortages(db)).plans[0]);
 }finally{sql.close();}
});

function alternatePackagingRoot(sql,sameCoverage){
 sql.exec(`INSERT INTO assembly_flow_entities(version_id,entity_key,family,name,kind,unit,stock_status)
  VALUES('TREE','other-root','trocar','بسته بندی سایز 10 دوقلو دیگر','ready','عدد','linked');`);
 if(sameCoverage){
  sql.exec(`INSERT INTO assembly_flow_inputs(version_id,parent_key,component_key,quantity,source_row)
   SELECT version_id,'other-root',component_key,quantity,source_row FROM assembly_flow_inputs WHERE parent_key='root';`);
 }else{
  sql.exec("INSERT INTO assembly_flow_inputs(version_id,parent_key,component_key,quantity,source_row) VALUES('TREE','other-root','raw',17,8)");
 }
}

test('compatible packaging roots with the same physical allocation have one exact shortage',async()=>{
 const {sql,db}=setup();
 try{
  multilevelPlan(sql);
  alternatePackagingRoot(sql,true);
  const [monthly]=(await projection.readProductionPlanShortages(db)).plans;
  const preview=await projection.readProductionOrderShortagePreview(db,{planId:'PLAN',bomRevisionId:'R2',targetCount:3});
  for(const result of [monthly,preview]){
   assert.equal(result.complete,true,JSON.stringify(result.issues));
   assert.deepEqual(result.lines.map(line=>[line.moduleOffset,line.allocated,line.shortage]),[[40,4,7]]);
  }
 }finally{sql.close();}
});

for(const root of ['multiple','unanchored']){
 test(`${root} packaging leaves independent BOM parts and plans exact`,async()=>{
  const {sql,db}=setup();
  try{
   multilevelPlan(sql,{rootSize:root==='unanchored'?12:10,independent:true});
   if(root==='multiple')alternatePackagingRoot(sql,false);
   sql.exec(`UPDATE production_plans SET created_at='2026-01-01' WHERE id='PLAN';
    INSERT INTO products(id,code,name) VALUES('P-SAFE','P-SAFE','محصول مستقل آزمایشی'),('P-SHARED','P-SHARED','محصول مشترک آزمایشی');
    INSERT INTO bom_revisions(id,product_id,revision_no,status) VALUES('R-SAFE','P-SAFE',1,'active'),('R-SHARED','P-SHARED',1,'active');
    INSERT INTO bom_lines(id,bom_revision_id,item_name,item_code,unit,quantity) VALUES
    ('OTHER-SAFE','R-SAFE','قطعه مستقل آزمایشی','FIXTURE-SAFE','عدد','2'),
    ('OTHER-SHARED','R-SHARED','قطعه واقعی','ET-REAL','عدد','1');
    INSERT INTO production_plans(id,plan_code,plan_month,product_name,product_id,bom_revision_id,bom_revision_no,target_count,
     start_date,due_date,created_by_user_id,created_by_name,created_at) VALUES
    ('PLAN-SAFE','PLAN-SAFE','آبان 1405','محصول مستقل آزمایشی','P-SAFE','R-SAFE',1,1,'1405/08/01','1405/08/02','test','آزمون','2026-01-02'),
    ('PLAN-SHARED','PLAN-SHARED','آبان 1405','محصول مشترک آزمایشی','P-SHARED','R-SHARED',1,1,'1405/08/01','1405/08/02','test','آزمون','2026-01-03');`);
   const [affected,independent,shared]=(await projection.readProductionPlanShortages(db)).plans;
   const shortages=({lines})=>Object.fromEntries(lines.map(line=>[line.catalogItemId,line.shortage]));
   assert.equal(affected.complete,false,root);
   assert.deepEqual(shortages(affected),{C:null,SAFE:0},root);
   assert.equal(independent.complete,true,root);
   assert.deepEqual(shortages(independent),{SAFE:1},root);
   assert.equal(shared.complete,false,root);
   assert.deepEqual(shortages(shared),{C:null},root);
   const independentPreview=await projection.readProductionOrderShortagePreview(db,{planId:'PLAN-SAFE',bomRevisionId:'R-SAFE',targetCount:1});
   assert.equal(independentPreview.complete,true,root);
   assert.deepEqual(shortages(independentPreview),{SAFE:1},root);
  }finally{sql.close();}
 });
}

test('equal packaging totals do not select between different physical module Lots',async()=>{
 const {sql,db}=setup();
 try{
  multilevelPlan(sql,{independent:true});
  sql.exec(`INSERT INTO assembly_flow_entities(version_id,entity_key,family,name,kind,unit,stock_status) VALUES
   ('TREE','other-root','trocar','بسته بندی سایز 10 دوقلو دیگر','ready','عدد','linked'),
   ('TREE','other-parent-a','trocar','ماژول جایگزین سایز 10','module','عدد','linked');
   INSERT INTO assembly_flow_inputs(version_id,parent_key,component_key,quantity,source_row) VALUES
   ('TREE','other-root','other-parent-a',2,8),('TREE','other-root','parent-b',1,9),('TREE','other-root','raw',1,10),
   ('TREE','other-parent-a','sub',3,11);
   INSERT INTO inventory_items(id,warehouse_id,item_name,item_category,unit,current_qty,lot_number)
   VALUES('OTHER-TREE-A','assembly','ماژول جایگزین سایز 10','assembly_module','عدد',10,'OTHER-TREE-LOT-A');
   INSERT INTO assembly_flow_stock_entities(item_id,version_id,entity_key) VALUES('OTHER-TREE-A','TREE','other-parent-a');`);
  const [monthly]=(await projection.readProductionPlanShortages(db)).plans;
  assert.equal(monthly.complete,false);
  assert.deepEqual(Object.fromEntries(monthly.lines.map(line=>[line.catalogItemId,line.shortage])),{C:null,SAFE:0});
  const {supplyForOrder}=await import('../app/lib/production-supply.mjs');
  const part=await supplyForOrder(db,{id:'PLAN',planId:'PLAN',orderCode:'AP-TEST',productName:'تروکار 10 دوقلو',
   bomRevisionId:'R2',bomRevisionNo:2,targetCount:3},
   {stockScope:'all-active',monthlyDemand:true,planSourceReview:true});
  assert.deepEqual(part.allocations.filter(row=>row.kind==='module').map(row=>[row.itemId,row.quantity]),[['TREE-SUB',2]]);
 }finally{sql.close();}
});

test('optical 12 BOM2 deduplicates direct cannula rows and offsets press, cap, and ultrasonic WIP cleanly',async()=>{
 const {sql,db}=setup();
 try{
  sql.exec(`DELETE FROM production_orders;
   DELETE FROM inventory_items;
   UPDATE bom_revisions SET status='archived' WHERE id='R2';
   INSERT INTO products(id,code,name) VALUES('OPT12','BPO-12','تروکار 12 اپتیک');
   INSERT INTO bom_revisions(id,product_id,revision_no,status) VALUES('OPT-BOM2','OPT12',2,'active'),('OPT-BOM2-FULL','OPT12',3,'available');
   INSERT INTO assembly_flow_versions(id,manifest_hash,cutoff,reason,actor_id,actor_name)
   VALUES('OPT-TREE','OPT-HASH','1405/07/29','آزمون اپتیکال ۱۲','test','آزمون');`);
  const cat=sql.prepare("INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES(?,?,?,?)");
  const ent=sql.prepare("INSERT INTO assembly_flow_entities(version_id,entity_key,family,name,kind,catalog_id,catalog_code,unit,stock_status) VALUES('OPT-TREE',?,'trocar',?,?,?,?,?,?)");
  const bom=sql.prepare("INSERT INTO bom_lines(id,bom_revision_id,item_name,item_code,catalog_item_id,unit,quantity) VALUES(?,?,?,?,?,?,?)");
  const edge=sql.prepare("INSERT INTO assembly_flow_inputs(version_id,parent_key,component_key,quantity,source_row) VALUES('OPT-TREE',?,?,?,?)");
  const rawList=[
   ['EOT001','U اپتیکال','عدد',1],['EOT002','کانولا اپتیکال','عدد',1],['EOT003','آپرکپ اپتیکال','عدد',1],
   ['ET025','کانولا سایز 12','عدد',1],['ET026','شیر','عدد',1],['ET027','مغزی','عدد',1],
   ['ET029','در کانولا سایز 10/12','عدد',1],['ET030','فنر در کانولا سایز 10/12','عدد',4],['ET031','قفل کانولا سایز 10/12','عدد',2],
   ['ET044','التراسونیک بالا سایز 12','عدد',1],['ET045','التراسونیک کف سایز 12','عدد',1],
   ['ET036','سیلیکون 4تکه','عدد',4],['ET037','سیلیکون ساپورت','عدد',1],['ET038','سیلیکون کف','عدد',1],
   ['ET035','سیلیکون ناخنی','عدد',4],['ET048','هولدر نگهدارنده سایز 12','عدد',1],
  ];
  for(const [code,name,unit,qty] of rawList){
   cat.run(code,code,name,unit);
   ent.run('trocar:'+name,name,'raw',code,code,unit,'linked');
   for(const rev of ['OPT-BOM2','OPT-BOM2-FULL'])bom.run(`${rev}-${code}`,rev,name,code,code,unit,String(qty));
  }
  for(const [code,name] of [['ET039','هولدر میانی سایز 10/12'],['ET040','هولدر نهایی سایز 10/12'],['ET041','هولدر کف سایز 10/12']]){
   cat.run(code,code,name,'عدد');
   ent.run('trocar:'+name,name,'raw',code,code,'عدد','linked');
   bom.run('OPT-BOM2-FULL-'+code,'OPT-BOM2-FULL',name,code,code,'عدد','1');
  }
  cat.run('CAT-ET034','ET034','سیلیکون سایز 10-12(ولو 1)','عدد');
  ent.run('trocar:سیلیکون کانولا','سیلیکون کانولا','raw','','','','unit_or_code_missing');
  cat.run('CAT-CA5D08DE-E','ET054','تایوک تروکار عرض ۱۵','رول');
  ent.run('trocar:تایوک رولی سایز 5','تایوک رولی سایز 5','raw','','','','unit_or_code_missing');
  for(const rev of ['OPT-BOM2','OPT-BOM2-FULL']){
   bom.run(rev+'-ET034',rev,'سیلیکون سایز 10-12(ولو 1)','ET034','CAT-ET034','عدد','1');
   bom.run(rev+'-ET054',rev,'تایوک تروکار عرض ۱۵','ET054','CAT-CA5D08DE-E','رول','0.28/70');
  }
  cat.run('CAT-353BFB88-F','ET078','سیلیکون یک تکه','عدد');
  cat.run('CAT-9E546C6B-8','ET049','سیلیکون یک تکه کامل مشکی سایز 10-12','عدد');
  ent.run('trocar:سیلیکون یک تکه','سیلیکون یک تکه','raw','CAT-353BFB88-F','ET078','عدد','linked');

  for(const [name,kind] of [
   ['بسته بندی تروکار اپتیکال - ولو 4 تکه','ready'],['بسته بندی تروکار اپتیکال - ولو یک تکه','ready'],
   ['ماژول 1 اپتیکال','module'],['پرس کانولا سایز 12','module'],['پیش تولید کانولا سایز 12','module'],
   ['کانولا شیرخورده سایز 12','module'],['پیش تولید در کانولا','module'],
   ['پرس التراسونیک سایز 12 - ولو 4 تکه','module'],['پرس التراسونیک سایز 12 - ولو یک تکه','module'],
   ['پیش تولید ولو 4 تکه','module'],['پیش تولید ولو یک تکه','module'],
  ])ent.run('trocar:'+name,name,kind,'','','عدد','linked');

  const k=name=>'trocar:'+name;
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
   ['پرس التراسونیک سایز 12 - ولو یک تکه','پیش تولید ولو یک تکه',1,248],
   ['پرس التراسونیک سایز 12 - ولو یک تکه','التراسونیک کف سایز 12',1,249],
   ['پرس التراسونیک سایز 12 - ولو یک تکه','التراسونیک بالا سایز 12',1,250],
   ['پرس التراسونیک سایز 12 - ولو 4 تکه','پیش تولید ولو 4 تکه',1,251],
   ['پرس التراسونیک سایز 12 - ولو 4 تکه','التراسونیک کف سایز 12',1,252],
   ['پرس التراسونیک سایز 12 - ولو 4 تکه','التراسونیک بالا سایز 12',1,253],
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
  ])edge.run(k(parent),k(child),qty,row);

  sql.exec(`
   INSERT INTO production_plans(id,plan_code,plan_month,product_name,product_id,bom_revision_id,bom_revision_no,target_count,start_date,due_date,created_by_user_id,created_by_name)
   VALUES('OPT-PLAN','AP-OPT','آبان 1405','تروکار 12 اپتیک','OPT12','OPT-BOM2',2,10,'1405/08/01','1405/08/02','test','test');
   INSERT INTO inventory_items(id,warehouse_id,item_name,item_category,unit,current_qty,lot_number) VALUES
    ('OPT-PRESS','assembly','پرس کانولا سایز 12','assembly_module','عدد',2,'LOT-OPT-PRESS'),
    ('OPT-CAP','assembly','پیش تولید در کانولا','assembly_module','عدد',3,'LOT-OPT-CAP');
   INSERT INTO assembly_flow_stock_entities(item_id,version_id,entity_key) VALUES
    ('OPT-PRESS','OPT-TREE','trocar:پرس کانولا سایز 12'),
    ('OPT-CAP','OPT-TREE','trocar:پیش تولید در کانولا');
  `);

  const [partial]=(await projection.readProductionPlanShortages(db)).plans;
  assert.equal(partial.complete,false);
  assert.equal(partial.documentedOnly,true);
  assert.equal(partial.issues.some(i=>/ضریب/.test(i.reason)),false,JSON.stringify(partial.issues));
  assert.ok(partial.lines.every(line=>line.shortage!==null));
  const byCat=result=>Object.fromEntries(result.lines.map(l=>[l.catalogItemId,l]));
  const partialMap=byCat(partial);
  for(const [id,offset,shortage] of [
   ['ET025',2,8],['ET026',2,8],['ET027',2,8],['CAT-ET034',2,8],['ET031',4,16],['ET029',5,5],['ET030',20,20],
  ]){
   assert.equal(partialMap[id].moduleOffset,offset,id);
   assert.equal(partialMap[id].shortage,shortage,id);
  }
  assert.ok(Math.abs(partialMap['CAT-CA5D08DE-E'].shortage-0.04)<1e-7);

  sql.exec(`
   UPDATE production_plans SET bom_revision_id='OPT-BOM2-FULL',bom_revision_no=3 WHERE id='OPT-PLAN';
   INSERT INTO inventory_items(id,warehouse_id,item_name,item_category,unit,current_qty,lot_number)
   VALUES('OPT-ULTRA','assembly','پرس التراسونیک سایز 12 - ولو 4 تکه','assembly_module','عدد',2,'LOT-OPT-ULTRA');
   INSERT INTO assembly_flow_stock_entities(item_id,version_id,entity_key)
   VALUES('OPT-ULTRA','OPT-TREE','trocar:پرس التراسونیک سایز 12 - ولو 4 تکه');
  `);
  const [full]=(await projection.readProductionPlanShortages(db)).plans;
  const preview=await projection.readProductionOrderShortagePreview(db,{planId:'OPT-PLAN',bomRevisionId:'OPT-BOM2-FULL',targetCount:10});
  for(const result of [full,preview]){
   assert.equal(result.complete,true,JSON.stringify(result.issues));
   assert.equal(result.documentedOnly,false);
   const map=byCat(result);
   for(const [id,offset,shortage] of [
    ['ET045',2,8],['ET044',2,8],['ET036',8,32],['ET037',2,8],['ET038',2,8],
    ['ET035',8,32],['ET039',2,8],['ET040',2,8],['ET041',2,8],
   ]){
    assert.equal(map[id].moduleOffset,offset,id);
    assert.equal(map[id].shortage,shortage,id);
   }
  }
 }finally{sql.close();}
});

test('BPD-10 coexists across PC BOM10 and steel BOM9 with variant-root narrowing and WIP offsets',async()=>{
 const {sql,db}=setup();
 try{
  sql.exec(`DELETE FROM production_orders;
   DELETE FROM inventory_items;
   UPDATE bom_revisions SET status='archived' WHERE id='R2';
   INSERT INTO bom_revisions(id,product_id,revision_no,status) VALUES('BOM9','P',9,'available'),('BOM9-FULL','P',11,'available'),('BOM10','P',10,'active');
   INSERT INTO assembly_flow_versions(id,manifest_hash,cutoff,reason,actor_id,actor_name)
   VALUES('BPD10-TREE','BPD10-HASH','1405/07/29','آزمون دوقلو ۱۰ استیل و پی‌سی','test','آزمون');`);
  const cat=sql.prepare("INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES(?,?,?,'عدد')");
  const ent=sql.prepare("INSERT INTO assembly_flow_entities(version_id,entity_key,family,name,kind,catalog_id,catalog_code,unit,stock_status) VALUES('BPD10-TREE',?,'trocar',?,?,?,?,?,?)");
  const edge=sql.prepare("INSERT INTO assembly_flow_inputs(version_id,parent_key,component_key,quantity,source_row) VALUES('BPD10-TREE',?,?,?,?)");
  const bom=sql.prepare("INSERT INTO bom_lines(id,bom_revision_id,item_name,item_code,catalog_item_id,unit,quantity) VALUES(?,?,?,?,?,'عدد',?)");

  for(const [id,code,name] of [
   ['ET005','ET005','شفت استیل 10/12'],['ET051','ET051','شفت پلی کربنات 10/12'],
   ['ET010','ET010','تیغ سایز 10'],['ET020','ET020','فنر کف کوتاه'],
   ['ET026','ET026','شیر'],['ET027','ET027','مغزی'],
   ['CAT-9E546C6B-8','ET049','سیلیکون یک تکه کامل مشکی سایز 10-12'],
   ['ET036','ET036','سیلیکون 4تکه'],['ET039','ET039','هولدر میانی سایز 10/12'],
   ['ET040','ET040','هولدر نهایی سایز 10/12'],['ET041','ET041','هولدر کف سایز 10/12'],
   ['ET057','ET057','تایوک چاپدار تروکار سایز 10'],
  ]){
   cat.run(id,code,name);
   if(id!=='ET057')ent.run('trocar:'+name,name,'raw',id,code,'عدد','linked');
  }
  ent.run('trocar:تایوک 10','تایوک 10','raw','','','','unit_or_code_missing');
  for(const [name,kind] of [
   ['بسته بندی 10 دوقلو - ولو یک تکه','ready'],['بسته بندی 10 دوقلو - ولو 4 تکه','ready'],['بسته بندی 10 دوقلو استیل - ولو یک تکه','ready'],
   ['ماندرن سایز 10','module'],['پیش تولید ماژول 1 سایز 10','module'],
   ['ماندرن استیل سایز 10','module'],['پیش تولید ماژول 1 استیل سایز 10','module'],
   ['پرس کانولا سایز 10','module'],['پیش تولید کانولا سایز 10','module'],['کانولا شیرخورده سایز 10','module'],
   ['پرس التراسونیک سایز 10 - ولو یک تکه','module'],['پیش تولید ولو یک تکه','module'],
   ['پرس التراسونیک سایز 10 - ولو 4 تکه','module'],['پیش تولید ولو 4 تکه','module'],
  ])ent.run('trocar:'+name,name,kind,'','','عدد','linked');

  const k=n=>'trocar:'+n;
  for(const [parent,child,qty,row] of [
   ['پیش تولید ماژول 1 استیل سایز 10','شفت استیل 10/12',1,83],['پیش تولید ماژول 1 استیل سایز 10','تیغ سایز 10',1,82],
   ['ماندرن استیل سایز 10','پیش تولید ماژول 1 استیل سایز 10',1,94],['ماندرن استیل سایز 10','فنر کف کوتاه',1,99],
   ['پیش تولید ماژول 1 سایز 10','شفت پلی کربنات 10/12',1,66],['پیش تولید ماژول 1 سایز 10','تیغ سایز 10',1,65],
   ['ماندرن سایز 10','پیش تولید ماژول 1 سایز 10',1,73],['ماندرن سایز 10','فنر کف کوتاه',1,78],
   ['کانولا شیرخورده سایز 10','شیر',1,50],['کانولا شیرخورده سایز 10','مغزی',1,51],
   ['پیش تولید کانولا سایز 10','کانولا شیرخورده سایز 10',1,52],['پرس کانولا سایز 10','پیش تولید کانولا سایز 10',1,53],
   ['پیش تولید ولو یک تکه','سیلیکون یک تکه کامل مشکی سایز 10-12',1,120],['پیش تولید ولو یک تکه','هولدر میانی سایز 10/12',1,124],
   ['پیش تولید ولو یک تکه','هولدر نهایی سایز 10/12',1,123],['پیش تولید ولو یک تکه','هولدر کف سایز 10/12',1,122],
   ['پرس التراسونیک سایز 10 - ولو یک تکه','پیش تولید ولو یک تکه',1,130],
   ['پیش تولید ولو 4 تکه','سیلیکون 4تکه',4,113],['پیش تولید ولو 4 تکه','هولدر میانی سایز 10/12',1,117],
   ['پیش تولید ولو 4 تکه','هولدر نهایی سایز 10/12',1,116],['پیش تولید ولو 4 تکه','هولدر کف سایز 10/12',1,115],
   ['پرس التراسونیک سایز 10 - ولو 4 تکه','پیش تولید ولو 4 تکه',1,131],
   ['بسته بندی 10 دوقلو - ولو یک تکه','ماندرن سایز 10',1,174],['بسته بندی 10 دوقلو - ولو یک تکه','پرس کانولا سایز 10',2,173],
   ['بسته بندی 10 دوقلو - ولو یک تکه','پرس التراسونیک سایز 10 - ولو یک تکه',2,172],['بسته بندی 10 دوقلو - ولو یک تکه','تایوک 10',0.04,175],
   ['بسته بندی 10 دوقلو - ولو 4 تکه','ماندرن سایز 10',1,184],['بسته بندی 10 دوقلو - ولو 4 تکه','پرس کانولا سایز 10',2,183],
   ['بسته بندی 10 دوقلو - ولو 4 تکه','پرس التراسونیک سایز 10 - ولو 4 تکه',2,182],['بسته بندی 10 دوقلو - ولو 4 تکه','تایوک 10',0.04,185],
   ['بسته بندی 10 دوقلو استیل - ولو یک تکه','ماندرن استیل سایز 10',1,194],['بسته بندی 10 دوقلو استیل - ولو یک تکه','پرس کانولا سایز 10',2,193],
   ['بسته بندی 10 دوقلو استیل - ولو یک تکه','پرس التراسونیک سایز 10 - ولو یک تکه',2,192],['بسته بندی 10 دوقلو استیل - ولو یک تکه','تایوک 10',0.04,195],
  ])edge.run(k(parent),k(child),qty,row);

  for(const [rev,shaftId,shaftCode,shaftName,withHolders] of [
   ['BOM10','ET051','ET051','شفت پلی کربنات 10/12',false],
   ['BOM9','ET005','ET005','شفت استیل 10/12',false],
   ['BOM9-FULL','ET005','ET005','شفت استیل 10/12',true],
  ]){
   for(const [id,code,name,qty] of [
    [shaftId,shaftCode,shaftName,'1'],['ET010','ET010','تیغ سایز 10','1'],['ET020','ET020','فنر کف کوتاه','1'],
    ['ET026','ET026','شیر','2'],['ET027','ET027','مغزی','2'],
    ['CAT-9E546C6B-8','ET049','سیلیکون یک تکه کامل مشکی سایز 10-12','2'],
    ['ET057','ET057','تایوک چاپدار تروکار سایز 10','1'],
    ...(withHolders?[['ET039','ET039','هولدر میانی سایز 10/12','2'],['ET040','ET040','هولدر نهایی سایز 10/12','2'],['ET041','ET041','هولدر کف سایز 10/12','2']]:[]),
   ])bom.run(`${rev}-${code}`,rev,name,code,id,qty);
  }
  sql.exec(`
   INSERT INTO inventory_items(id,warehouse_id,item_name,item_category,unit,current_qty,lot_number) VALUES
    ('PC-MAN','assembly','ماندرن سایز 10','assembly_module','عدد',1,'LOT-PC-MAN'),
    ('ST-MAN','assembly','ماندرن استیل سایز 10','assembly_module','عدد',1,'LOT-ST-MAN'),
    ('ST-PRE1','assembly','پیش تولید ماژول 1 استیل سایز 10','assembly_module','عدد',2,'LOT-ST-PRE1');
   INSERT INTO assembly_flow_stock_entities(item_id,version_id,entity_key) VALUES
    ('PC-MAN','BPD10-TREE','trocar:ماندرن سایز 10'),
    ('ST-MAN','BPD10-TREE','trocar:ماندرن استیل سایز 10'),
    ('ST-PRE1','BPD10-TREE','trocar:پیش تولید ماژول 1 استیل سایز 10');
   INSERT INTO production_plans(id,plan_code,plan_month,product_name,product_id,bom_revision_id,bom_revision_no,target_count,start_date,due_date,created_by_user_id,created_by_name,created_at)
   VALUES
    ('PLAN-PC','AP-PC','آبان 1405','تروکار 10 دوقلو','P','BOM10',10,3,'1405/08/01','1405/08/02','test','test','2026-01-01'),
    ('PLAN-ST','AP-ST','آبان 1405','تروکار 10 دوقلو','P','BOM9',9,4,'1405/08/01','1405/08/02','test','test','2026-01-02');
  `);

  const plans=(await projection.readProductionPlanShortages(db)).plans;
  const pc=plans.find(p=>p.planId==='PLAN-PC'),steel=plans.find(p=>p.planId==='PLAN-ST');
  for(const [planResult,shaftId,offset,shortage] of [[pc,'ET051',1,2],[steel,'ET005',3,1]]){
   assert.equal(planResult.complete,false);
   assert.equal(planResult.documentedOnly,true);
   assert.equal(planResult.lines.filter(l=>l.shortage===null).length,0);
   const line=planResult.lines.find(l=>l.catalogItemId===shaftId);
   assert.equal(line.moduleOffset,offset,shaftId);
   assert.equal(line.shortage,shortage,shaftId);
  }

  sql.exec("UPDATE production_plans SET bom_revision_id='BOM9-FULL',bom_revision_no=11 WHERE id='PLAN-ST'");
  const steelFull=(await projection.readProductionPlanShortages(db)).plans.find(p=>p.planId==='PLAN-ST');
  assert.equal(steelFull.complete,true,JSON.stringify(steelFull.issues));
  assert.equal(steelFull.documentedOnly,false);
  const stShaft=steelFull.lines.find(l=>l.catalogItemId==='ET005');
  assert.equal(stShaft.moduleOffset,3);
  assert.equal(stShaft.shortage,1);
 }finally{sql.close();}
});
