import test from 'node:test';import assert from 'node:assert/strict';
import {setup} from './helpers/production-supply-db.mjs';
import {readProductionPlanShortages,readProductionOrderShortagePreview} from '../app/lib/production-plan-shortages.mjs';
import {supplyForOrder,productionSupplyProjection,reserveOrderStatements} from '../app/lib/production-supply.mjs';
function extraStock(sql){sql.exec(`UPDATE inventory_items SET current_qty=0 WHERE id='S';INSERT INTO warehouses(id,code,name) VALUES('raw','WH-RAW','مواد آزمایشی'),('injection','WH-INJECTION','تزریق آزمایشی');INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,unit,current_qty) VALUES('RAW','raw','C','قطعه واقعی','عدد',30),('INJ','injection','C','قطعه واقعی','عدد',20);`);}
function moduleStock(sql,{rawStatus='linked'}={}){sql.exec(`INSERT INTO assembly_flow_versions(id,manifest_hash,cutoff,reason,actor_id,actor_name) VALUES('V','H','1405/07/29','مرجع آزمون','manager','مدیر');INSERT INTO assembly_flow_entities(version_id,entity_key,family,name,kind,catalog_id,catalog_code,unit,stock_status) VALUES('V','raw','trocar','قطعه واقعی','raw','C','ET-REAL','عدد','${rawStatus}'),('V','mod','trocar','ماژول سایز 10','module','','','عدد','linked');INSERT INTO assembly_flow_inputs(version_id,parent_key,component_key,quantity,source_row) VALUES('V','mod','raw',1,1);INSERT INTO inventory_items(id,warehouse_id,item_name,item_category,unit,current_qty) VALUES('MOD','assembly','ماژول سایز 10','assembly_module','عدد',30);INSERT INTO assembly_flow_stock_entities(item_id,version_id,entity_key) VALUES('MOD','V','mod');`);}
test('all-active read counts exact parts across warehouses and documentary pre-production once, leaving default reservation unchanged',async()=>{const {sql,db}=setup();try{extraStock(sql);moduleStock(sql);const before=sql.prepare('SELECT total_changes() n').get().n;
 const normal=await supplyForOrder(db,'O1'),all=await supplyForOrder(db,'O1',{stockScope:'all-active'});assert.equal(normal.lines[0].shortage,50);assert.equal(all.complete,true);assert.equal(all.lines[0].required,80);assert.equal(all.lines[0].moduleOffset,30);assert.equal(all.lines[0].allocated,50);assert.equal(all.lines[0].shortage,0);assert.equal(sql.prepare('SELECT total_changes() n').get().n,before);
 const prepared=await reserveOrderStatements(db,'O1',{id:'usr-abdoli',displayName:'آزمایشی'});assert.equal(prepared.projection.lines[0].shortage,50,'default write preparation must retain the operational warehouse scope');assert.equal(prepared.projection.allocations.some(a=>['RAW','INJ'].includes(a.itemId)),false);
 }finally{sql.close();}});
test('all-stock projection does not reallocate the same physical stock to two plans',async()=>{const {sql,db}=setup();try{extraStock(sql);sql.exec("UPDATE inventory_items SET current_qty=100 WHERE id='RAW';UPDATE inventory_items SET current_qty=0 WHERE id='INJ';UPDATE production_orders SET plan_id='PLAN2' WHERE id='O2'");const p=await productionSupplyProjection(db,{stockScope:'all-active'});assert.equal(p.orders[0].lines[0].shortage,0);assert.equal(p.orders[1].lines[0].shortage,30);}finally{sql.close();}});
test('same name, Lot or a mismatched stock unit cannot satisfy an exact part requirement',async()=>{const {sql,db}=setup();try{extraStock(sql);sql.exec("UPDATE inventory_items SET unit='کیلوگرم',current_qty=999 WHERE id='RAW';UPDATE inventory_items SET catalog_item_id='',current_qty=999 WHERE id='INJ'");const r=await supplyForOrder(db,'O1',{stockScope:'all-active'});assert.equal(r.complete,false);assert.equal(r.lines[0].allocated,0);assert.ok(r.issues.some(i=>/واحد/.test(i.reason)));}finally{sql.close();}});
test('negative stock and a different QC stage never falsely cover an exact raw requirement',async()=>{
 const {sql,db}=setup();try{
  extraStock(sql);sql.exec(`DROP TRIGGER production_reserved_stock_guard; UPDATE inventory_items SET current_qty=-5 WHERE id='RAW';
   INSERT INTO assembly_flow_versions(id,manifest_hash,cutoff,reason,actor_id,actor_name) VALUES('QC-V','HASH','1405/08/01','آزمون','test','آزمون');
   INSERT INTO assembly_flow_entities(version_id,entity_key,family,name,kind,catalog_id,catalog_code,unit,stock_status) VALUES('QC-V','qc','trocar','کنترل قطعه','qc','C','ET-REAL','عدد','linked');
   INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,unit,current_qty) VALUES('QC-STOCK','assembly','C','قطعه واقعی','عدد',999);
   INSERT INTO assembly_flow_stock_entities(item_id,version_id,entity_key) VALUES('QC-STOCK','QC-V','qc');`);
  const r=await supplyForOrder(db,'O1',{stockScope:'all-active'});
  assert.equal(r.lines[0].allocated,20);assert.equal(r.lines[0].stockUncertain,true);
  assert.equal(r.allocations.some(a=>a.itemId==='QC-STOCK'),false);
  assert.ok(r.issues.some(i=>/منفی/.test(i.reason)));
 }finally{sql.close();}
});
test('finished-goods warehouse is excluded even when catalog identity matches a bulk component',async()=>{
 const {sql,db}=setup();try{
  sql.exec(`UPDATE products SET code='ET-REAL' WHERE id='P';
   INSERT INTO warehouses(id,code,name) VALUES('FIN','WH-FP','محصول نهایی');
   INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,unit,current_qty) VALUES('FINISHED','FIN','C','قطعه واقعی','عدد',1000)`);
  const r=await supplyForOrder(db,'O1',{stockScope:'all-active'});
  assert.equal(r.lines[0].allocated,80);
  assert.equal(r.lines[0].stock,100);
  assert.equal(r.allocations.some(a=>a.itemId==='FINISHED'),false);
  assert.equal(r.lines[0].stockUncertain,undefined);
  assert.equal(r.complete,true);
  sql.exec("UPDATE products SET code='DIFFERENT-PRODUCT' WHERE id='P'");
  const nonProductComponent=await supplyForOrder(db,'O1',{stockScope:'all-active'});
  assert.equal(nonProductComponent.lines[0].stock,100);
  assert.equal(nonProductComponent.allocations.some(a=>a.itemId==='FINISHED'),false);
 }finally{sql.close();}
});
test('documentary pre-production with unresolved contents is unknown rather than an asserted exact shortage',async()=>{const {sql,db}=setup();try{extraStock(sql);moduleStock(sql,{rawStatus:'unmapped'});const r=await supplyForOrder(db,'O1',{stockScope:'all-active'});assert.equal(r.complete,false);assert.ok(r.issues.some(i=>/پیش‌تولید/.test(i.reason)));}finally{sql.close();}});
test('incorrect unit of a recognized module makes coverage unresolved and prevents exact shortage',async()=>{
 const {sql,db}=setup();try{
  extraStock(sql);moduleStock(sql);sql.exec("UPDATE inventory_items SET unit='رول',item_name='نام مخفی 937' WHERE id='MOD'");
  const r=await supplyForOrder(db,'O1',{stockScope:'all-active'});
  assert.equal(r.complete,false);assert.equal(r.unresolvedPreproduction,true);
  assert.ok(!JSON.stringify(r.issues).includes('نام مخفی 937'));
  sql.exec("UPDATE inventory_items SET current_qty=0.5 WHERE id='MOD'");
  const fractional=await supplyForOrder(db,'O1',{stockScope:'all-active'});
  assert.equal(fractional.unresolvedPreproduction,true,'fractional incompatible unit must not round away the ambiguity');
 }finally{sql.close();}
});

test('documented pre-production can lower shortage bounds but unresolved contents never prove an exact shortage',async()=>{
 for(const [rawStatus,lower] of [['linked',20],['unmapped',0]]){
  const {sql,db}=setup();
  try{
   extraStock(sql);
   moduleStock(sql,{rawStatus});
   sql.exec(`UPDATE production_orders SET target_count=100 WHERE id='O1';
    UPDATE production_orders SET plan_id='OUTSIDE',bom_revision_id='MISSING' WHERE id='O2';
    INSERT INTO production_plans(id,plan_code,plan_month,product_name,product_id,bom_revision_id,bom_revision_no,target_count,start_date,due_date,created_by_user_id,created_by_name)
    VALUES('PLAN','PLAN','آبان 1405','تروکار 10 دوقلو','P','R1',1,100,'1405/08/01','1405/08/02','test','test');`);
   const plan=(await readProductionPlanShortages(db)).plans[0];
   assert.equal(plan.complete,false);
   assert.deepEqual([plan.lines[0].shortage,plan.lines[0].shortageMin,plan.lines[0].shortageMax],[null,lower,100]);
  }finally{sql.close();}
 }
});

function twoPlans(sql,{badLine=false,stock=25}={}){
 sql.exec(`DELETE FROM production_orders;
  UPDATE inventory_items SET current_qty=${stock} WHERE id='S';
  UPDATE inventory_items SET current_qty=0 WHERE id IN ('RAW','INJ');
  INSERT INTO products(id,code,name) VALUES('STP','STP-T','استپلر آزمایشی');
  INSERT INTO bom_revisions(id,product_id,revision_no,status) VALUES('RS','STP',1,'active');
  INSERT INTO bom_lines(id,bom_revision_id,item_name,item_code,unit,quantity) VALUES('LS','RS','قطعه واقعی','ET-REAL','عدد','1');
  ${badLine?`INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES('SAFE','E-SAFE','قطعه بدون ابهام','عدد');
   INSERT INTO bom_lines(id,bom_revision_id,item_name,item_code,unit,quantity) VALUES('SAFE','R2','قطعه بدون ابهام','E-SAFE','عدد','1');
   INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,unit,current_qty) VALUES('BAD','clean','SAFE','قطعه بدون ابهام','wrong-unit',9);`:''}
  INSERT INTO production_plans(id,plan_code,plan_month,product_name,product_id,bom_revision_id,bom_revision_no,target_count,start_date,due_date,created_by_user_id,created_by_name,created_at) VALUES
   ('PLAN-A','AP-A','آذر 1405','تروکار 10 دوقلو','P','R2',2,10,'1405/09/01','1405/09/30','test','test','2026-01-01'),
   ('PLAN-B','AP-B','آذر 1405','استپلر آزمایشی','STP','RS',1,10,'1405/09/01','1405/09/30','test','test','2026-01-02');`);
}
const bounds=line=>[line.shortage,line.shortageMin,line.shortageMax];

test('numeric stock and need stay one shortage when another plan only lacks preproduction contents',async()=>{
 const {sql,db}=setup();
 try{
  extraStock(sql);moduleStock(sql,{rawStatus:'unmapped'});twoPlans(sql);
  const before=sql.prepare('SELECT total_changes() n').get().n;
  const plans=(await readProductionPlanShortages(db)).plans;
  const trocar=plans.find(plan=>plan.planId==='PLAN-A'),stapler=plans.find(plan=>plan.planId==='PLAN-B');
  assert.equal(trocar.lines.length,1);
  assert.equal(trocar.lines[0].required,20);
  assert.equal(trocar.lines[0].stock,25);
  assert.deepEqual(bounds(trocar.lines[0]),[0,0,0]);
  assert.equal(trocar.complete,true);
  assert.ok(trocar.issues.some(issue=>/پیش‌تولید/.test(issue.reason)));
  assert.equal(trocar.issues.some(issue=>/پوشش مشترک/.test(issue.reason)),false);
  assert.equal(stapler.lines[0].required,10);
  assert.deepEqual(bounds(stapler.lines[0]),[5,5,5]);
  assert.equal(stapler.complete,true);
  assert.equal(stapler.issues.some(issue=>/پوشش مشترک|پیش‌تولید/.test(issue.reason)),false);
  const preview=await readProductionOrderShortagePreview(db,{planId:'PLAN-B',bomRevisionId:'RS',targetCount:1});
  assert.equal(preview.complete,true);
  assert.deepEqual(bounds(preview.lines[0]),[0,0,0]);
  assert.equal(preview.issues.some(issue=>/پوشش مشترک/.test(issue.reason)),false);
  assert.equal(sql.prepare('SELECT total_changes() n').get().n,before);
 }finally{sql.close();}
});

test('one sourceless row does not turn another plan numeric stock and need into a 0-to-need range',async()=>{
 const {sql,db}=setup();
 try{
  extraStock(sql);moduleStock(sql,{rawStatus:'unmapped'});twoPlans(sql,{badLine:true,stock:100});
  const plans=(await readProductionPlanShortages(db)).plans;
  const trocar=plans.find(plan=>plan.planId==='PLAN-A'),stapler=plans.find(plan=>plan.planId==='PLAN-B');
  const good=trocar.lines.find(line=>line.catalogItemId==='C'),bad=trocar.lines.find(line=>line.catalogItemId==='SAFE');
  assert.deepEqual(bounds(good),[0,0,0]);
  assert.deepEqual(bounds(bad),[null,null,null]);
  assert.equal(trocar.complete,false);
  assert.ok(trocar.issues.some(issue=>/پیش‌تولید/.test(issue.reason)));
  assert.equal(stapler.complete,true);
  assert.equal(stapler.lines[0].required,10);
  assert.deepEqual(bounds(stapler.lines[0]),[0,0,0]);
  assert.equal(stapler.issues.some(issue=>/پوشش مشترک/.test(issue.reason)),false);
 }finally{sql.close();}
});

test('plan share is the shared balance left after issued orders and earlier plans, and need minus share is the row shortage',async()=>{
 const {sql,db}=setup();
 try{
  sql.exec(`DELETE FROM production_orders;UPDATE inventory_items SET current_qty=100 WHERE id='S';
   INSERT INTO production_plans(id,plan_code,plan_month,product_name,product_id,bom_revision_id,bom_revision_no,target_count,start_date,due_date,created_by_user_id,created_by_name,created_at) VALUES
    ('SHARE-A','AP-SA','آذر 1405','تروکار 10 دوقلو','P','R2',2,20,'1405/09/01','1405/09/30','test','test','2026-01-01'),
    ('SHARE-B','AP-SB','آذر 1405','تروکار 10 دوقلو','P','R2',2,40,'1405/09/01','1405/09/30','test','test','2026-01-02');`);
  const plans=(await readProductionPlanShortages(db)).plans;
  const first=plans.find(plan=>plan.planId==='SHARE-A'),second=plans.find(plan=>plan.planId==='SHARE-B');
  // The first plan sees the whole free balance: its need is 20×2 and nobody consumed it yet.
  assert.equal(first.lines[0].required,40);
  assert.equal(first.lines[0].stock,100);
  assert.equal(first.lines[0].share,100);
  assert.equal(first.lines[0].shortage,0);
  // The second plan inherits 60 after the first plan's 40, so its own shortage is 20.
  assert.equal(second.lines[0].required,80);
  assert.equal(second.lines[0].stock,100);
  assert.equal(second.lines[0].share,60);
  assert.equal(second.lines[0].shortage,20);
  assert.equal(second.lines[0].required-second.lines[0].share,second.lines[0].shortage);
  assert.ok(second.lines[0].share<=second.lines[0].stock);
  // The announcement preview draws from the same remainder instead of the full stock.
  const preview=await readProductionOrderShortagePreview(db,{planId:'SHARE-B',bomRevisionId:'R2',targetCount:1});
  assert.equal(preview.complete,true);
  assert.equal(preview.lines[0].required,2);
  assert.equal(preview.lines[0].shortage,0);
 }finally{sql.close();}
});

test('a released order that claims the whole free balance leaves a zero remainder for the next plan while its physical stock stays visible',async()=>{
 const {sql,db}=setup();
 try{
  // 100 physical units, one released order needs 60×2=120 of them. The later plan
  // must not see the same 100 again: its remainder is zero and its whole need is short.
  sql.exec(`DELETE FROM production_orders;UPDATE inventory_items SET current_qty=100 WHERE id='S';
   INSERT INTO production_orders(id,order_code,plan_id,plan_code,product_name,bom_revision_id,bom_revision_no,work_date,target_count,responsible_name,created_by_user_id,created_by_name,status) VALUES
    ('PO-CLAIM','DT-CLAIM','PLAN-CLAIM','PLAN-CLAIM','تروکار 10 دوقلو','R2',2,'1405/09/01',60,'یزدان','usr-abdoli','عبدلی','released');
   INSERT INTO production_plans(id,plan_code,plan_month,product_name,product_id,bom_revision_id,bom_revision_no,target_count,start_date,due_date,created_by_user_id,created_by_name,created_at) VALUES
    ('REMAINDER-A','AP-RA','آذر 1405','تروکار 10 دوقلو','P','R2',2,40,'1405/09/01','1405/09/30','test','test','2026-01-02');`);
  const plan=(await readProductionPlanShortages(db)).plans.find(row=>row.planId==='REMAINDER-A');
  const line=plan.lines[0];
  assert.equal(line.stock,100,'the stock column still reports physical stock');
  assert.equal(line.required,80);
  assert.equal(line.share,0,'nothing of the free balance is left for this plan');
  assert.equal(line.shortage,80);
  assert.equal(line.required-line.share,line.shortage);
  const preview=await readProductionOrderShortagePreview(db,{planId:'REMAINDER-A',bomRevisionId:'R2',targetCount:1});
  assert.equal(preview.lines[0].share,0);
  assert.equal(preview.lines[0].required,2);
  assert.equal(preview.lines[0].shortage,2);
 }finally{sql.close();}
});

test('a row without a stock source keeps its share unknown while the numeric row of another plan keeps one share',async()=>{
 const {sql,db}=setup();
 try{
  extraStock(sql);moduleStock(sql,{rawStatus:'unmapped'});twoPlans(sql,{badLine:true,stock:100});
  const plans=(await readProductionPlanShortages(db)).plans;
  const trocar=plans.find(plan=>plan.planId==='PLAN-A'),stapler=plans.find(plan=>plan.planId==='PLAN-B');
  const good=trocar.lines.find(line=>line.catalogItemId==='C'),bad=trocar.lines.find(line=>line.catalogItemId==='SAFE');
  assert.equal(bad.share,null);
  assert.equal(typeof good.share,'number');
  assert.equal(typeof stapler.lines[0].share,'number');
  const surplus=stapler.lines[0].share-(stapler.lines[0].required-stapler.lines[0].shortage);
  assert.ok(surplus>=0,'a share never hides a shortage the row still reports');
  // A completely covered row keeps the free remainder visible, so the share is
  // not lower than the need minus its zero shortage.
  assert.equal(surplus,80-10);
 }finally{sql.close();}
});
