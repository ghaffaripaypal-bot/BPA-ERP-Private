import test from 'node:test';
import assert from 'node:assert/strict';
import {setup} from './helpers/production-supply-db.mjs';
import {readProductionPlanShortages,readProductionOrderShortagePreview} from '../app/lib/production-plan-shortages.mjs';
import {supplyForOrder,productionSupplyProjection} from '../app/lib/production-supply.mjs';
test('card6 independent component mass balance',async t=>{
 const {db,sql}=setup({itemCode:'ET014'});
 sql.exec("INSERT INTO production_plans(id,plan_code,plan_month,product_name,target_count,start_date,due_date,created_by_user_id,created_by_name) VALUES('PLAN','PLAN','1405/08','تروکار 10 دوقلو',3,'1405/08/01','1405/08/30','usr-milad-zamani','مدیر')");
 sql.exec(`DELETE FROM production_orders WHERE id='O2';
  UPDATE inventory_items SET current_qty=1 WHERE id='S';
  INSERT INTO master_definitions(id,category,code,name) VALUES('TM01','mold','TM01','آپرکپ');
  INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES
   ('BOUGHT','ET057','تایوک چاپدار تروکار سایز 10','عدد'),('COUNT','SYN-COUNT','شمارش ماژول','عدد');
  INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,unit,current_qty,item_category) VALUES
   ('RAW-BOUGHT','clean','BOUGHT','تایوک چاپدار تروکار سایز 10','عدد',1,''),
   ('COUNTED','assembly','COUNT','شمارش ماژول','عدد',2,'assembly_count_baseline');
  INSERT INTO bom_lines(id,bom_revision_id,item_name,item_code,unit,quantity)
   VALUES('BUY-LINE','R2','تایوک چاپدار تروکار سایز 10','ET057','عدد','2');

  INSERT INTO assembly_flow_versions(id,manifest_hash,cutoff,reason,actor_id,actor_name)
   VALUES('TREE','HASH','1405/08/01','آزمون','test','آزمون');
  INSERT INTO assembly_flow_entities(version_id,entity_key,family,name,kind,catalog_id,catalog_code,unit,stock_status) VALUES
   ('TREE','root','trocar','بسته بندی سایز 10 دوقلو','ready','','','عدد','linked'),
   ('TREE','stage','trocar','ماژول اول سایز 10','module','','','عدد','linked'),
   ('TREE','count-baseline:stage','trocar','ماژول اول سایز 10','module','COUNT','SYN-COUNT','عدد','approved_count_baseline'),
   ('TREE','injection','trocar','قطعه واقعی','raw','C','ET014','عدد','linked'),
   ('TREE','bought','trocar','تایوک چاپدار تروکار سایز 10','raw','BOUGHT','ET057','عدد','linked');
  INSERT INTO assembly_flow_inputs(version_id,parent_key,component_key,quantity,source_row) VALUES
   ('TREE','root','stage',2,1),('TREE','stage','injection',1,2),('TREE','stage','bought',1,3);
  INSERT INTO assembly_flow_stock_entities(item_id,version_id,entity_key)
   VALUES('COUNTED','TREE','count-baseline:stage');`);
 sql.exec("UPDATE inventory_items SET lot_number='LOT-A' WHERE id='COUNTED'");
 const read=async()=> (await readProductionPlanShortages(db)).plans[0];
 const preview=async()=>readProductionOrderShortagePreview(db,{planId:'PLAN',bomRevisionId:'R2',targetCount:3});
 const snap=x=>['ET014','ET057'].map(c=>{const r=x.lines.find(l=>l.itemCode===c);return r?[r.required,r.moduleOffset,r.allocated,r.shortage]:null});
 const count=()=>sql.prepare('SELECT total_changes() n').get().n;
 const hold=who=>`INSERT INTO stock_reservations(id,warehouse_id,catalog_item_id,item_name,source_type,source_id,source_line_id,quantity,needed_date,created_by_user_id,created_by_name) VALUES('H','assembly','COUNT','شمارش ماژول','production_order','${who}','H',1,'','usr-abdoli','آزمون');
 INSERT INTO production_stock_allocations(reservation_id,item_id,bom_revision_id,kind,entity_key,unit) VALUES('H','COUNTED','R2','module','count-baseline:stage','عدد');`;
 await t.test('independent direct inputs remain exact beside an empty counted lot in the same preview',async()=>{
  sql.exec('SAVEPOINT independent');
  try{
   sql.exec(`UPDATE inventory_items SET lot_number='' WHERE id='COUNTED';
    UPDATE production_orders SET status='cancelled' WHERE id='O1';
 INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES
 ('OUT-B','EO065','کارتن تروکار سایز 10/12 قدیم','عدد'),('OUT-I','ET009','محافظ تیغ سایز 10','عدد');
 INSERT INTO bom_lines(id,bom_revision_id,item_name,item_code,unit,quantity) VALUES
 ('OUT-B-LINE','R2','کارتن تروکار سایز 10/12 قدیم','EO065','عدد','1'),
 ('OUT-I-LINE','R2','محافظ تیغ سایز 10','ET009','عدد','1');
 INSERT INTO assembly_flow_entities(version_id,entity_key,family,name,kind,catalog_id,catalog_code,unit,stock_status) VALUES
 ('TREE','out-b','trocar','کارتن تروکار سایز 10/12 قدیم','raw','OUT-B','EO065','عدد','linked'),
 ('TREE','out-i','trocar','محافظ تیغ سایز 10','raw','OUT-I','ET009','عدد','linked');
 INSERT INTO assembly_flow_inputs(version_id,parent_key,component_key,quantity,source_row) VALUES
 ('TREE','root','out-b',1,4),('TREE','root','out-i',1,5);`);

   sql.exec("UPDATE production_plans SET bom_revision_id='R2',bom_revision_no=2 WHERE id='PLAN'");
   const before=count();
   for(const result of [await read(),await preview()]){
    const values=Object.fromEntries(result.lines.map(l=>[l.itemCode,l.shortage]));
    assert.deepEqual(values,{ET014:null,ET057:null,ET009:3,EO065:3});
    assert.equal(result.complete,false);
   }
   assert.equal(count(),before);
  }finally{sql.exec('ROLLBACK TO independent; RELEASE independent')}
 });
 const cases=[
 ['normal',''],
 ['empty',"UPDATE inventory_items SET lot_number='' WHERE id='COUNTED'"],
 ['empty-rival',`UPDATE inventory_items SET lot_number='' WHERE id='COUNTED';
 INSERT INTO production_orders(id,order_code,plan_id,plan_code,product_name,bom_revision_id,bom_revision_no,work_date,target_count,responsible_name,created_by_user_id,created_by_name) VALUES('O3','DT3','PLAN','PLAN','تروکار 10 دوقلو','R2',2,'1405/08/01',3,'یزدان','usr-abdoli','عبدلی'); UPDATE production_plans SET target_count=6;`],
 ['reserved-other',hold('OTHER')],
 ['reserved-self',hold('O1')],
 ['unapproved',"UPDATE inventory_items SET item_category='' WHERE id='COUNTED'"],
 ['wrong-unit',"UPDATE inventory_items SET unit='کیلو' WHERE id='COUNTED'"],
 ['shared-lot',`UPDATE inventory_items SET lot_number='SAME' WHERE id='COUNTED';
 INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,unit,current_qty,item_category,lot_number) VALUES('COUNT2','assembly','COUNT','شمارش ماژول','عدد',1,'assembly_count_baseline','SAME');
 INSERT INTO assembly_flow_stock_entities(item_id,version_id,entity_key) VALUES('COUNT2','TREE','count-baseline:stage')`],
 ['direct',`INSERT INTO assembly_flow_inputs(version_id,parent_key,component_key,quantity,source_row) VALUES('TREE','root','injection',1,4);
 UPDATE bom_lines SET quantity='3' WHERE id='L2'; UPDATE inventory_items SET current_qty=9 WHERE id='COUNTED'`],
 ['multistage',`INSERT INTO assembly_flow_entities(version_id,entity_key,family,name,kind,catalog_id,catalog_code,unit,stock_status) VALUES('TREE','parent','trocar','ماژول دوم سایز 10','module','','','عدد','linked');
 INSERT INTO assembly_flow_inputs(version_id,parent_key,component_key,quantity,source_row) VALUES('TREE','root','parent',2,4),('TREE','parent','stage',3,5);
 UPDATE bom_lines SET quantity='8' WHERE bom_revision_id='R2'; UPDATE inventory_items SET current_qty=8 WHERE id='COUNTED'`],
 ['revision',`UPDATE bom_revisions SET status='archived' WHERE id='R2'; UPDATE bom_revisions SET status='active' WHERE id='R1'`],
 ['two-orders',`INSERT INTO production_orders(id,order_code,plan_id,plan_code,product_name,bom_revision_id,bom_revision_no,work_date,target_count,responsible_name,created_by_user_id,created_by_name) VALUES('O3','DT3','PLAN','PLAN','تروکار 10 دوقلو','R2',2,'1405/08/01',3,'یزدان','usr-abdoli','عبدلی'); UPDATE production_plans SET target_count=6; UPDATE inventory_items SET current_qty=8 WHERE id='COUNTED'`],
 ];
 for(const [name,prep] of cases)await t.test(name,async()=>{
  sql.exec('SAVEPOINT checkcase');
  try{
   if(name!=='revision'&&prep)sql.exec(prep);
   sql.exec("UPDATE production_plans SET bom_revision_id='R2',bom_revision_no=2 WHERE id='PLAN'; UPDATE production_orders SET bom_revision_id='R2',bom_revision_no=2,target_count=3 WHERE id='O1';");
   if(name==='revision')sql.exec(prep);
   const before=count(),m=await read(), o=await supplyForOrder(db,'O1',{stockScope:'all-active',planSourceReview:true});
   const projected=(await productionSupplyProjection(db,{stockScope:'all-active'})).orders;
   console.log(name,'projected',JSON.stringify(projected.map(snap)));
   assert.equal(count(),before);
   let p;
   if(name!=='revision'){
    sql.exec("UPDATE production_orders SET status='cancelled' WHERE id='"+(['empty-rival','two-orders'].includes(name)?'O3':'O1')+"'");
    if(name==='reserved-self'){
     assert.deepEqual(snap(await preview()),[[6,1,1,4],[6,1,1,4]],'active stale hold belongs to an earlier order');
     sql.exec("UPDATE stock_reservations SET status='cancelled' WHERE source_id='O1'");
    }
    const old=count();p=await preview();assert.equal(count(),old);
   }else {
    sql.exec("UPDATE production_orders SET status='cancelled' WHERE id='O1'");
    await assert.rejects(preview,/BOM/);
   }
   const pair=v=>[v,v], normal=pair([6,2,1,3]), invalid=pair([6,0,1,5]);
   const expected={
    normal,empty:pair([6,null,null,null]),'empty-rival':pair([12,null,null,null]), 'reserved-self':pair([6,1,1,4]), 'reserved-other':pair([6,1,1,4]),
    unapproved:invalid,'wrong-unit':invalid,'shared-lot':pair([6,null,null,null]),
    direct:[[9,6,1,2],[6,6,0,0]],multistage:pair([24,8,1,15]),revision:normal,
    'two-orders':pair([12,8,1,3])
   }[name];
   assert.deepEqual(snap(m),expected);
   if(name==='two-orders')assert.deepEqual(projected.map(snap),[pair([6,6,0,0]),normal]);
   else if(['shared-lot','empty','empty-rival'].includes(name)){
    for(const order of projected)assert.ok(order.lines.every(l=>l.stockUncertain));
   }else assert.deepEqual(snap(projected[0]),expected);
   assert.equal(m.complete,!['shared-lot','empty','empty-rival'].includes(name));
   if(p)assert.deepEqual(snap(p),name==='empty-rival'?pair([6,null,null,null]):['two-orders','reserved-self'].includes(name)?normal:expected);
   if(name==='two-orders')assert.deepEqual(snap(o),pair([6,6,0,0]));
   else if(!['shared-lot','empty','empty-rival'].includes(name))assert.deepEqual(snap(o),expected);
   console.log(name,JSON.stringify({order:snap(o),month:snap(m),preview:p&&snap(p),complete:m.complete,issues:m.issues.map(i=>i.reason)}));
  }finally{sql.exec('ROLLBACK TO checkcase; RELEASE checkcase')}
 });
 sql.close();
});

test('empty counted lot with no packaging root never enables a linked request',async()=>{
 const {db,sql}=setup({itemCode:'ET014'});
 sql.exec("INSERT INTO production_plans(id,plan_code,plan_month,product_name,target_count,start_date,due_date,created_by_user_id,created_by_name) VALUES('PLAN','PLAN','1405/08','تروکار 10 دوقلو',3,'1405/08/01','1405/08/30','usr-milad-zamani','مدیر')");
 sql.exec(`DELETE FROM production_orders WHERE id='O2';
  UPDATE inventory_items SET current_qty=1 WHERE id='S';
  INSERT INTO master_definitions(id,category,code,name) VALUES('TM01','mold','TM01','آپرکپ');
  INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES
   ('BOUGHT','ET057','تایوک چاپدار تروکار سایز 10','عدد'),('COUNT','SYN-COUNT','شمارش ماژول','عدد');
  INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,unit,current_qty,item_category) VALUES
   ('RAW-BOUGHT','clean','BOUGHT','تایوک چاپدار تروکار سایز 10','عدد',1,''),
   ('COUNTED','assembly','COUNT','شمارش ماژول','عدد',2,'assembly_count_baseline');
  INSERT INTO bom_lines(id,bom_revision_id,item_name,item_code,unit,quantity)
   VALUES('BUY-LINE','R2','تایوک چاپدار تروکار سایز 10','ET057','عدد','2');

  INSERT INTO assembly_flow_versions(id,manifest_hash,cutoff,reason,actor_id,actor_name)
   VALUES('TREE','HASH','1405/08/01','آزمون','test','آزمون');
  INSERT INTO assembly_flow_entities(version_id,entity_key,family,name,kind,catalog_id,catalog_code,unit,stock_status) VALUES
   ('TREE','root','trocar','بسته بندی سایز 10 دوقلو','ready','','','عدد','linked'),
   ('TREE','stage','trocar','ماژول اول سایز 10','module','','','عدد','linked'),
   ('TREE','count-baseline:stage','trocar','ماژول اول سایز 10','module','COUNT','SYN-COUNT','عدد','approved_count_baseline'),
   ('TREE','injection','trocar','قطعه واقعی','raw','C','ET014','عدد','linked'),
   ('TREE','bought','trocar','تایوک چاپدار تروکار سایز 10','raw','BOUGHT','ET057','عدد','linked');
  INSERT INTO assembly_flow_inputs(version_id,parent_key,component_key,quantity,source_row) VALUES
   ('TREE','stage','injection',1,2),('TREE','stage','bought',1,3);
  INSERT INTO assembly_flow_stock_entities(item_id,version_id,entity_key)
   VALUES('COUNTED','TREE','count-baseline:stage');`);
 sql.exec("UPDATE inventory_items SET lot_number='' WHERE id='COUNTED'");
 const read=async()=> (await readProductionPlanShortages(db)).plans[0];
 const preview=async()=>readProductionOrderShortagePreview(db,{planId:'PLAN',bomRevisionId:'R2',targetCount:3});
 const snap=x=>['ET014','ET057'].map(c=>{const r=x.lines.find(l=>l.itemCode===c);return r?[r.required,r.moduleOffset,r.allocated,r.shortage]:null});
 const count=()=>sql.prepare('SELECT total_changes() n').get().n;

 try{
  sql.exec("UPDATE production_plans SET bom_revision_id='R2',bom_revision_no=2 WHERE id='PLAN';UPDATE production_orders SET bom_revision_id='R2',bom_revision_no=2,target_count=3 WHERE id='O1'");
  const [o]=(await productionSupplyProjection(db,{stockScope:'all-active'})).orders;
  assert.ok(o.lines.every(l=>l.stockUncertain));
  assert.ok((await read()).lines.every(l=>l.shortage===null));
  sql.exec("UPDATE production_orders SET status='cancelled' WHERE id='O1'");
  assert.ok((await preview()).lines.every(l=>l.shortage===null));
 }finally{sql.close()}
});
