import test from 'node:test';
import assert from 'node:assert/strict';
import {setup} from './helpers/production-supply-db.mjs';
import {assemblyConversionStatements} from '../app/lib/assembly-flow.mjs';
const engine=await import('../app/lib/production-supply.mjs').catch(()=>null);
const owner={id:'usr-abdoli',displayName:'عبدلی'};
test('an issued archived BOM omits future authenticity demand and preserves its previous hold when ordinary demand is reserved again',async t=>{
 const {sql,db}=setup();t.after(()=>sql.close());
 sql.exec(`INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES('AUTH-C','EL002','نام انبار برچسب','عدد'),('LABEL-C','EL022','لیبل عادی','عدد');
  INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,unit,lot_number,current_qty) VALUES
   ('AUTH-S','clean','AUTH-C','نام انبار برچسب','عدد','AUTH-LOT',10),('LABEL-S','clean','LABEL-C','لیبل عادی','عدد','LABEL-LOT',100);
  INSERT INTO bom_revisions(id,product_id,revision_no,status) VALUES('R3','P',3,'archived');
  INSERT INTO bom_lines(id,bom_revision_id,item_name,item_code,catalog_item_id,unit,quantity) VALUES
   ('A','R3','شرح قدیمی','/','AUTH-C','عدد','1'),('U','R3','ليبل اصالت کالا','/','','','1 عدد'),('N','R3','لیبل عادی','EL022','LABEL-C','عدد','1');
  INSERT INTO production_orders(id,order_code,plan_id,plan_code,product_name,bom_revision_id,bom_revision_no,work_date,target_count,responsible_name,created_by_user_id,created_by_name)
   VALUES('O3','DT3','PLAN','PLAN','تروکار 10 دوقلو','R3',3,'1405/08/01',30,'یزدان','usr-abdoli','عبدلی');
  INSERT INTO stock_reservations(id,warehouse_id,catalog_item_id,item_name,source_type,source_id,source_line_id,quantity,fulfilled_qty,created_by_user_id,created_by_name)
   VALUES('AUTH-HOLD','clean','AUTH-C','نام انبار برچسب','production_order','O3','AUTH-HOLD',8,3,'usr-abdoli','عبدلی');
  INSERT INTO production_stock_allocations(reservation_id,item_id,bom_revision_id,kind,entity_key,created_record_id,unit)
   VALUES('AUTH-HOLD','AUTH-S','R3','raw','','','عدد');`);
 const source=sql.prepare("SELECT * FROM bom_lines WHERE bom_revision_id='R3' ORDER BY id").all();
 const old=sql.prepare("SELECT * FROM stock_reservations WHERE id='AUTH-HOLD'").get();
 const result=await engine.reserveOrderStatements(db,'O3',owner);
 assert.equal(result.projection.bomRevisionId,'R3');
 assert.deepEqual(result.projection.lines.map(line=>[line.itemCode,line.required]),[['EL022',30]]);
 assert.deepEqual(result.projection.issues,[]);
 await db.batch(result.statements);
 assert.deepEqual(sql.prepare("SELECT * FROM stock_reservations WHERE id='AUTH-HOLD'").get(),old);
 assert.deepEqual(sql.prepare("SELECT * FROM bom_lines WHERE bom_revision_id='R3' ORDER BY id").all(),source);
 assert.equal(sql.prepare("SELECT current_qty FROM inventory_items WHERE id='AUTH-S'").get().current_qty,10);
 assert.equal(sql.prepare("SELECT quantity FROM stock_reservations WHERE source_id='O3' AND catalog_item_id='LABEL-C'").get().quantity,30);
});
test('issued exact BOM reserves stock once without physical deduction; a second order only gets free balance',async()=>{
 assert.ok(engine,'Production supply engine must exist');const{sql,db}=setup();
 const p=await engine.reserveOrderStatements(db,'O1',owner);await db.batch(p.statements);
 assert.equal(sql.prepare("SELECT current_qty FROM inventory_items WHERE id='S'").get().current_qty,100);
 assert.equal(sql.prepare("SELECT SUM(quantity-fulfilled_qty) qty FROM stock_reservations WHERE source_id='O1' AND status='active'").get().qty,80);
 const other=await engine.supplyForOrder(db,'O2');assert.equal(other.lines[0].required,50);assert.equal(other.lines[0].allocated,20);assert.equal(other.lines[0].shortage,30);
 await db.batch((await engine.reserveOrderStatements(db,'O1',owner)).statements);
 assert.equal(sql.prepare("SELECT SUM(quantity-fulfilled_qty) qty FROM stock_reservations WHERE source_id='O1' AND status='active'").get().qty,80);
 sql.close();
});
test('race between projection and commit rolls back all holds and audit',async()=>{
 assert.ok(engine);const{sql,db}=setup();const a=await engine.reserveOrderStatements(db,'O1',owner),b=await engine.reserveOrderStatements(db,'O2',owner);await db.batch(a.statements);
 await assert.rejects(()=>db.batch(b.statements),/RESERVATION|JSON|malformed/i);
 assert.equal(sql.prepare("SELECT COUNT(*) n FROM stock_reservations WHERE source_id='O2'").get().n,0);sql.close();
});
test('reserved quantity is protected; actual consumption and compensation keep own reservation trace',async()=>{
 assert.ok(engine);const{sql,db}=setup();await db.batch((await engine.reserveOrderStatements(db,'O1',owner)).statements);
 assert.throws(()=>sql.prepare("UPDATE inventory_items SET current_qty=10 WHERE id='S'").run(),/RESERVATION/);
 const take=await engine.takeReservedStockStatements(db,{itemId:'S',orderId:'O1',quantity:30,recordId:'M1',user:owner});
 await db.batch([...take,db.prepare("UPDATE inventory_items SET current_qty=current_qty-30 WHERE id='S'")]);
 assert.equal(sql.prepare("SELECT current_qty FROM inventory_items WHERE id='S'").get().current_qty,70);
 await db.batch([db.prepare("UPDATE inventory_items SET current_qty=current_qty+30 WHERE id='S'"),...await engine.undoReservationUsageStatements(db,'M1',owner)]);
 assert.equal(sql.prepare("SELECT SUM(quantity-fulfilled_qty) q FROM stock_reservations WHERE source_id='O1' AND status='active'").get().q,80);
 await db.batch(await engine.releaseOrderStatements(db,'O1',owner,'لغو دستور آزمایشی'));
 assert.equal(sql.prepare("SELECT COUNT(*) n FROM stock_reservations WHERE source_id='O1' AND status='active'").get().n,0);assert.ok(sql.prepare('SELECT COUNT(*) n FROM audit_events').get().n>=2);sql.close();
});
test('module content offsets exact raw needs once; remaining production uses issued revision not current active BOM',async()=>{
 assert.ok(engine);const{sql,db}=setup();sql.exec(`INSERT INTO assembly_flow_versions(id,manifest_hash,cutoff,reason,actor_id,actor_name) VALUES('V','H','1405/07/29','مرجع آزمون','manager','مدیر');
 INSERT INTO assembly_flow_entities(version_id,entity_key,family,name,kind,catalog_id,catalog_code,unit,stock_status) VALUES
 ('V','raw','trocar','قطعه واقعی','raw','C','ET-REAL','عدد','linked'),('V','mod','trocar','ماژول سایز 10','module','','','عدد','linked');
 INSERT INTO assembly_flow_inputs(version_id,parent_key,component_key,quantity,source_row) VALUES('V','mod','raw',1,1);
 INSERT INTO inventory_items(id,warehouse_id,item_name,item_category,unit,current_qty) VALUES('MOD','assembly','ماژول سایز 10','assembly_module','عدد',30);
 INSERT INTO assembly_flow_stock_entities(item_id,version_id,entity_key) VALUES('MOD','V','mod');
 INSERT INTO workflow_records(id,form_type,plan_id,plan_code,work_order_code,product_name,bom_revision_id,work_date,total_count,created_by_user_id,created_by_name) VALUES('W','production','PLAN','PLAN','DT1','تروکار 10 دوقلو','R1','1405/07/30',10,'x','x');`);
 const r=await engine.supplyForOrder(db,'O1');assert.equal(r.remainingTarget,70);assert.equal(r.bomRevisionId,'R1');assert.equal(r.lines[0].required,70);assert.equal(r.lines[0].moduleOffset,30);assert.equal(r.lines[0].rawRequired,40);assert.equal(r.allocations.find(x=>x.itemId==='MOD').quantity,30);sql.close();
});
test('bad units are visible issues, and unrelated stock or uncertain module content never removes a shortage',async()=>{
 assert.ok(engine);const{sql,db}=setup({badUnit:true});const r=await engine.supplyForOrder(db,'O1');assert.equal(r.lines.length,0);assert.equal(r.issues.length,1);assert.equal(r.complete,false);sql.close();
});

test('approved label units offset and reserve completed module contents in the same stock unit',async()=>{
 const{sql,db}=setup({itemCode:'EL012',bomQuantity:'1 عدد'});
 sql.exec(`UPDATE inventory_catalog SET base_unit='رول' WHERE id='C';UPDATE inventory_items SET unit='رول' WHERE id='S';
 INSERT INTO assembly_flow_versions(id,manifest_hash,cutoff,reason,actor_id,actor_name) VALUES('V','H','1405/07/29','مرجع آزمون','manager','مدیر');
 INSERT INTO assembly_flow_entities(version_id,entity_key,family,name,kind,catalog_id,catalog_code,unit,stock_status) VALUES
 ('V','raw','trocar','لیبل چهار تکه','raw','C','EL012','رول','unit_or_code_missing'),('V','mod','trocar','ماژول سایز 10','module','','','عدد','linked');
 INSERT INTO assembly_flow_inputs(version_id,parent_key,component_key,quantity,source_row) VALUES('V','mod','raw',1,1);
 INSERT INTO inventory_items(id,warehouse_id,item_name,item_category,unit,current_qty) VALUES('MOD','assembly','ماژول سایز 10','assembly_module','عدد',30);
 INSERT INTO assembly_flow_stock_entities(item_id,version_id,entity_key) VALUES('MOD','V','mod');`);
 const r=await engine.reserveOrderStatements(db,'O1',owner);await db.batch(r.statements);
 assert.equal(r.projection.lines[0].unit,'رول');assert.equal(r.projection.lines[0].required,80);assert.equal(r.projection.lines[0].moduleOffset,30);assert.equal(r.projection.lines[0].rawRequired,50);
 assert.equal(sql.prepare("SELECT SUM(r.quantity-r.fulfilled_qty) n FROM stock_reservations r JOIN production_stock_allocations a ON a.reservation_id=r.id WHERE a.item_id='S' AND r.status='active'").get().n,50);
 assert.equal(sql.prepare("SELECT current_qty FROM inventory_items WHERE id='S'").get().current_qty,100);
 sql.close();
});
test('an ambiguous duplicate BOM line prevents a partial quantity being represented as the full need',async()=>{
 const{sql,db}=setup({badUnit:true,ambiguousDuplicate:true});const r=await engine.supplyForOrder(db,'O1');assert.equal(r.complete,false);assert.equal(r.lines.length,0);sql.close();
});
test('catalogue unit changes invalidate a prepared reservation',async()=>{
 const{sql,db}=setup(),prepared=await engine.reserveOrderStatements(db,'O1',owner);sql.exec("UPDATE inventory_catalog SET base_unit='رول' WHERE id='C'");await assert.rejects(()=>db.batch(prepared.statements));assert.equal(sql.prepare('SELECT COUNT(*) n FROM stock_reservations').get().n,0);sql.close();
});
test('actual cleanroom delivery moves own hold to assembly, without allowing delivery of another order reservation',async()=>{
 assert.ok(engine);const{sql,db}=setup();await db.batch((await engine.reserveOrderStatements(db,'O1',owner)).statements);
 sql.exec("INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,unit,current_qty) VALUES('DEST','assembly','C','قطعه واقعی','عدد',30)");
 const moved=await engine.transferReservedStockStatements(db,{orderId:'O1',itemId:'S',destinationId:'DEST',quantity:30,recordId:'CR1',user:owner,warehouseId:'assembly',itemName:'قطعه واقعی',catalogItemId:'C',unit:'عدد'});
 await db.batch([...moved,db.prepare("UPDATE inventory_items SET current_qty=current_qty-30 WHERE id='S'")]);
 const r=await engine.supplyForOrder(db,'O2');assert.equal(r.lines[0].allocated,20);assert.equal(r.lines[0].shortage,30);
 assert.throws(()=>sql.exec("UPDATE inventory_items SET current_qty=0 WHERE id='DEST'"),/RESERVATION/);sql.close();
});
test('raw assembly opening rows remain consumable even with explicit flow identity',async()=>{
 assert.ok(engine);const{sql,db}=setup();sql.exec(`INSERT INTO assembly_flow_versions(id,manifest_hash,cutoff,reason,actor_id,actor_name) VALUES('V','H','1405/07/29','مرجع آزمون','manager','مدیر');INSERT INTO assembly_flow_entities(version_id,entity_key,family,name,kind,catalog_id,catalog_code,unit,stock_status) VALUES('V','raw','trocar','قطعه واقعی','raw','C','ET-REAL','عدد','linked');UPDATE inventory_items SET warehouse_id='assembly' WHERE id='S';INSERT INTO assembly_flow_stock_entities(item_id,version_id,entity_key) VALUES('S','V','raw');`);
 const r=await engine.supplyForOrder(db,'O1');assert.equal(r.lines[0].allocated,80);sql.close();
});
test('module conversion consumes physical stock once without reserving its output',async()=>{
 assert.ok(engine);const{sql,db}=setup();sql.exec(`UPDATE inventory_items SET warehouse_id='assembly' WHERE id='S';INSERT INTO assembly_flow_versions(id,manifest_hash,cutoff,reason,actor_id,actor_name) VALUES('V','H','1405/07/29','مرجع آزمون','manager','مدیر');INSERT INTO assembly_flow_entities(version_id,entity_key,family,name,kind,catalog_id,catalog_code,unit,stock_status) VALUES('V','raw','trocar','قطعه واقعی','raw','C','ET-REAL','عدد','linked'),('V','mod','trocar','ماژول سایز 10','module','','','عدد','linked');INSERT INTO assembly_flow_inputs(version_id,parent_key,component_key,quantity,source_row) VALUES('V','mod','raw',1,1);`);
 const p={recordId:'M1',moduleName:'ماژول سایز 10',productName:'تروکار 10 دوقلو',workOrder:'DT1',workDate:'1405/07/30',totalCount:10,healthyCount:10,userId:owner.id,userName:owner.displayName,wasteRows:[]};
 await db.batch(await assemblyConversionStatements(db,p));
 assert.equal(sql.prepare("SELECT current_qty FROM inventory_items WHERE id='S'").get().current_qty,90);assert.equal(sql.prepare("SELECT current_qty FROM inventory_items WHERE id='ASMOUT-M1'").get().current_qty,10);
 assert.equal(sql.prepare("SELECT COUNT(*) n FROM stock_reservations").get().n,0);
 await assert.rejects(()=>assemblyConversionStatements(db,{...p,recordId:'M2',workOrder:'DT2',totalCount:91,healthyCount:91}),/موجودی|رزرو/);sql.close();
});
test('net projection allocates free inventory across unreserved orders once, and a filter cannot reassign earlier demand',async()=>{
 assert.ok(engine?.productionSupplyProjection,'Issued-order net projection is required');const{sql,db}=setup();
 const r=await engine.productionSupplyProjection(db);assert.equal(r.orders[0].lines[0].shortage,0);assert.equal(r.orders[1].lines[0].shortage,30);assert.equal(r.rows[0].required,130);assert.equal(r.rows[0].shortage,30);assert.equal(r.rows[0].stock,100);
 const selected=await engine.productionSupplyProjection(db,{orderId:'O2'});assert.equal(selected.rows[0].shortage,30);sql.close();
});
test('editing a module consumes only the revised total from physical stock and leaves the retired history unchanged',async()=>{
 const{sql,db}=setup();sql.exec(`UPDATE inventory_items SET warehouse_id='assembly' WHERE id='S';INSERT INTO assembly_flow_versions(id,manifest_hash,cutoff,reason,actor_id,actor_name) VALUES('V','H','1405/07/29','مرجع آزمون','manager','مدیر');INSERT INTO assembly_flow_entities(version_id,entity_key,family,name,kind,catalog_id,catalog_code,unit,stock_status) VALUES('V','raw','trocar','قطعه واقعی','raw','C','ET-REAL','عدد','linked'),('V','mod','trocar','ماژول سایز 10','module','','','عدد','linked');INSERT INTO assembly_flow_inputs(version_id,parent_key,component_key,quantity,source_row) VALUES('V','mod','raw',1,1);`);
 await db.batch((await engine.reserveOrderStatements(db,'O1',owner)).statements);
 sql.exec("UPDATE stock_reservations SET status='cancelled' WHERE source_id='O1'");
 const before=sql.prepare('SELECT * FROM stock_reservations ORDER BY id').all();
 const p={recordId:'M1',moduleName:'ماژول سایز 10',productName:'تروکار 10 دوقلو',workOrder:'DT1',workDate:'1405/07/30',totalCount:10,healthyCount:10,userId:owner.id,userName:owner.displayName,wasteRows:[]};await db.batch(await assemblyConversionStatements(db,p));
 const next=await assemblyConversionStatements(db,{...p,totalCount:80,healthyCount:80,restored:new Map([['S',10],['ASMOUT-M1',-10]])});
 await db.batch([db.prepare("UPDATE inventory_items SET current_qty=0 WHERE id='ASMOUT-M1'"),db.prepare("UPDATE inventory_items SET current_qty=current_qty+10 WHERE id='S'"),...next]);
 assert.equal(sql.prepare("SELECT current_qty FROM inventory_items WHERE id='S'").get().current_qty,20);assert.deepEqual(sql.prepare('SELECT * FROM stock_reservations ORDER BY id').all(),before);sql.close();
});
