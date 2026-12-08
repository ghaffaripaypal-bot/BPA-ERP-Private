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
