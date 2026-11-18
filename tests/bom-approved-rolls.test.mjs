import test from 'node:test';
import assert from 'node:assert/strict';
import {setup} from './helpers/production-supply-db.mjs';
import {safeBomAmount} from '../app/lib/bom-amount.mjs';
import {supplyForOrder,reserveOrderStatements} from '../app/lib/production-supply.mjs';
import {assemblyConversionStatements} from '../app/lib/assembly-flow.mjs';
import {resolveApprovedAssemblyIdentity} from '../app/lib/assembly-source-approvals.mjs';
const near=(actual,expected)=>assert.ok(Math.abs(actual-expected)<1e-10,`${actual} != ${expected}`);
const owner={id:'usr-abdoli',displayName:'عبدلی'};
function fixture(code,module=false){
 const f=setup({itemCode:code,bomQuantity:'1.1 عدد'});
 f.sql.exec(`UPDATE inventory_catalog SET base_unit='رول' WHERE id='C';UPDATE inventory_items SET unit='رول',warehouse_id='assembly',current_qty=1 WHERE id='S';
 UPDATE production_orders SET product_name='هموکلیپس XLarge';
 INSERT INTO assembly_flow_versions(id,manifest_hash,cutoff,reason,actor_id,actor_name) VALUES('V','H','1405/07/29','مرجع آزمون','manager','مدیر');
 INSERT INTO assembly_flow_entities(version_id,entity_key,family,name,kind,catalog_id,catalog_code,unit,stock_status) VALUES
 ('V','raw','clips','لیبل محصول ایکس لارج','raw','C','${code}','','unit_or_code_missing'),('V','mod','clips','${module?'ماژول مونتاژ ایکس لارج':'بسته بندی ایکس لارج'}','${module?'module':'ready'}','','','عدد','linked');
 INSERT INTO assembly_flow_inputs(version_id,parent_key,component_key,quantity,source_row) VALUES('V','mod','raw',1.1,1);`);
 return f;
}
test('approved label and adhesive count-to-roll factors preserve source quantity and unknown packs stay invalid',()=>{
 for(const [code,perRoll]of [['EL022',5000],['ec013',10000]]){
  const row={catalogItemId:'C',quantity:'۱٫۱ عدد',unit:'رول'},before=JSON.stringify(row);
  const r=safeBomAmount(row,[{id:'C',code,baseUnit:'رول'}]);assert.equal(r.valid,true);near(r.amount,1.1/perRoll);near(r.conversion.factor,1/perRoll);assert.equal(JSON.stringify(row),before);
 }
 for(const code of ['EL023','unknown'])assert.equal(safeBomAmount({catalogItemId:'C',quantity:'1 عدد',unit:''},[{id:'C',code,baseUnit:'رول'}]).valid,false,code);
 near(safeBomAmount({catalogItemId:'C',quantity:'1 عدد',unit:''},[{id:'C',code:'EO864',baseUnit:'بسته'}]).amount,0.001);
});
test('roll-based planning and completed-module offsets use the same approved factor',async()=>{
 for(const [code,perRoll]of [['EL022',5000],['ec013',10000]]){
  const {sql,db}=fixture(code,true);
  sql.exec("INSERT INTO inventory_items(id,warehouse_id,item_name,unit,current_qty) VALUES('MOD','assembly','ماژول مونتاژ ایکس لارج','عدد',30);INSERT INTO assembly_flow_stock_entities(item_id,version_id,entity_key) VALUES('MOD','V','mod');");
  const p=await supplyForOrder(db,'O1');assert.equal(p.issues.length,0);near(p.lines[0].required,88/perRoll);near(p.lines[0].moduleOffset,33/perRoll);near(p.lines[0].rawRequired,55/perRoll);
  await db.batch((await reserveOrderStatements(db,'O1',owner)).statements);near(sql.prepare("SELECT SUM(r.quantity) n FROM stock_reservations r JOIN production_stock_allocations a ON a.reservation_id=r.id WHERE a.item_id='S' AND r.status='active'").get().n,55/perRoll);
  assert.equal(sql.prepare("SELECT current_qty FROM inventory_items WHERE id='S'").get().current_qty,1);sql.close();
 }
});
test('historical assembly converts standard consumption and individual waste once with audit and atomic duplicate rejection',async()=>{
 for(const [code,perRoll]of [['EL022',5000],['ec013',10000]]){
  const {sql,db}=fixture(code),p={recordId:'COUNT-ROLL',productName:'هموکلیپس XLarge',moduleName:'بسته بندی ایکس لارج',workOrder:'',workDate:'1405/08/01',totalCount:10,healthyCount:10,userId:'usr-azizi',userName:'عزیزی',restored:new Map(),wasteRows:[{part:'لیبل محصول ایکس لارج',count:2}]};
  const frozen=JSON.stringify(sql.prepare('SELECT * FROM assembly_flow_inputs').all());
  await db.batch(await assemblyConversionStatements(db,p));near(sql.prepare("SELECT current_qty FROM inventory_items WHERE id='S'").get().current_qty,1-13/perRoll);
  const movement=sql.prepare("SELECT quantity,notes FROM inventory_movements WHERE item_id='S' AND movement_type='production_consume'").get();near(movement.quantity,-13/perRoll);assert.match(movement.notes,/۱۴۰۵\/۰۸\/۰۱/);
  await assert.rejects(async()=>db.batch(await assemblyConversionStatements(db,p)));near(sql.prepare("SELECT current_qty FROM inventory_items WHERE id='S'").get().current_qty,1-13/perRoll);assert.equal(JSON.stringify(sql.prepare('SELECT * FROM assembly_flow_inputs').all()),frozen);sql.close();
 }
});
test('EO864 packages use thousand pieces in the existing assembly stock only',async()=>{
 const {sql,db}=fixture('EO864');
 sql.exec("UPDATE inventory_catalog SET base_unit='بسته' WHERE id='C'; UPDATE inventory_items SET unit='بسته',current_qty=1 WHERE id='S';");
 const frozen=JSON.stringify(sql.prepare('SELECT * FROM assembly_flow_inputs').all());
 const p={recordId:'PACK-APPROVAL',productName:'هموکلیپس XLarge',moduleName:'بسته بندی ایکس لارج',workOrder:'',workDate:'1405/08/19',totalCount:10,healthyCount:10,userId:'usr-azizi',userName:'عزیزی',restored:new Map(),wasteRows:[]};
 await db.batch(await assemblyConversionStatements(db,p));
 near(sql.prepare("SELECT current_qty FROM inventory_items WHERE id='S'").get().current_qty,0.989);
 const movement=sql.prepare("SELECT quantity,unit,notes FROM inventory_movements WHERE item_id='S' AND movement_type='production_consume'").get();
 near(movement.quantity,-0.011);assert.equal(movement.unit,'بسته');assert.match(movement.notes,/۱۴۰۵\/۰۸\/۱۹/);
 await assert.rejects(async()=>db.batch(await assemblyConversionStatements(db,p)));
 near(sql.prepare("SELECT current_qty FROM inventory_items WHERE id='S'").get().current_qty,0.989);
 assert.equal(JSON.stringify(sql.prepare('SELECT * FROM assembly_flow_inputs').all()),frozen);sql.close();
});
test('new stapler packing consumes EO864 from assembly and preserves approved historic packing source',async()=>{
 const {sql,db}=fixture('EO864');
 sql.exec("UPDATE production_orders SET product_name='استپلر 60P'; UPDATE inventory_catalog SET base_unit='بسته' WHERE id='C'; UPDATE inventory_items SET unit='بسته',current_qty=1 WHERE id='S'; INSERT INTO warehouses(id,code,name) VALUES('pack','WH-PACK','بسته بندی'); INSERT INTO inventory_items(id,warehouse_id,item_name,unit,catalog_item_id,current_qty) VALUES('PCK','pack','لیبل محصول ایکس لارج','بسته','C',1); INSERT INTO assembly_flow_entities(version_id,entity_key,family,name,kind,catalog_id,catalog_code,unit,stock_status) VALUES('V','stp-raw','stapler','اندیکاتور','raw','C','EO864','','unit_or_code_missing'),('V','stp-pack','stapler','بسته بندی استپلر','ready','','','عدد','linked'); INSERT INTO assembly_flow_inputs(version_id,parent_key,component_key,quantity,source_row) VALUES('V','stp-pack','stp-raw',1.1,1);");
 const p={recordId:'PACK-NEW',productName:'استپلر 60P',moduleName:'بسته بندی استپلر',workOrder:'',workDate:'1405/08/19',totalCount:10,healthyCount:10,userId:'usr-azizi',userName:'عزیزی',wasteRows:[]};
 await db.batch(await assemblyConversionStatements(db,p));near(sql.prepare("SELECT current_qty FROM inventory_items WHERE id='PCK'").get().current_qty,1);near(sql.prepare("SELECT current_qty FROM inventory_items WHERE id='S'").get().current_qty,0.989);
 const movement=sql.prepare("SELECT warehouse_id,quantity FROM inventory_movements WHERE item_id='S' AND movement_type='production_consume'").get();assert.equal(movement.warehouse_id,'assembly');near(movement.quantity,-0.011);
 const detail=sql.prepare("SELECT details_json FROM record_operation_details WHERE record_id='PACK-NEW'").get();assert.ok(!detail||!JSON.parse(detail.details_json).indicatorWarehouseApproval);
 const revision={inputs:[],issues:[]};await assemblyConversionStatements(db,{...p,preview:revision,restored:new Map()});near(revision.inputs[0].availableQty,0.989);const capture=await assemblyConversionStatements(db,{...p,captureInputs:true,restored:new Map()});assert.equal(capture.allocations[0].warehouseId,'assembly');
 await assert.rejects(async()=>db.batch(await assemblyConversionStatements(db,p)));near(sql.prepare("SELECT current_qty FROM inventory_items WHERE id='S'").get().current_qty,0.989);
 sql.exec("INSERT INTO record_operation_details(record_id,record_type,details_json) VALUES('HIST','module','{\"indicatorWarehouseApproval\":\"EO864-WH-PACK-14050819\"}')");
 const historical={...p,recordId:'HIST',restored:new Map()};const oldCapture=await assemblyConversionStatements(db,{...historical,captureInputs:true});assert.equal(oldCapture.allocations[0].warehouseId,'pack');
 const stale=await assemblyConversionStatements(db,historical);sql.exec("UPDATE warehouses SET is_active=0 WHERE id='pack'");await assert.rejects(()=>db.batch(stale));near(sql.prepare("SELECT current_qty FROM inventory_items WHERE id='PCK'").get().current_qty,1);sql.exec("UPDATE warehouses SET is_active=1 WHERE id='pack'");
 sql.exec("UPDATE inventory_items SET current_qty=0 WHERE id='PCK'");await assert.rejects(assemblyConversionStatements(db,historical),/بسته‌بندی/);near(sql.prepare("SELECT current_qty FROM inventory_items WHERE id='S'").get().current_qty,0.989);sql.close();
});
test('a changed catalog unit rejects prepared roll consumption without output or deduction',async()=>{
 const {sql,db}=fixture('EL022'),p={recordId:'RACE',productName:'هموکلیپس XLarge',moduleName:'بسته بندی ایکس لارج',workOrder:'',workDate:'1405/08/01',totalCount:10,healthyCount:10,userId:'usr-azizi',userName:'عزیزی',restored:new Map(),wasteRows:[]};
 const statements=await assemblyConversionStatements(db,p);sql.exec("UPDATE inventory_catalog SET base_unit='بسته' WHERE id='C'");await assert.rejects(()=>db.batch(statements));assert.equal(sql.prepare("SELECT current_qty FROM inventory_items WHERE id='S'").get().current_qty,1);assert.equal(sql.prepare("SELECT COUNT(*) n FROM inventory_items WHERE id='ASMOUT-RACE'").get().n,0);sql.close();
});

test('approved original clip raw identities resolve missing catalog links without rewriting frozen entities',async()=>{
 for(const [code,name,perRoll]of [['EL022','لیبل محصول',5000],['ec013','چسب',10000]]){
  const {sql,db}=setup({itemCode:code,bomQuantity:'1.1 عدد'});
  sql.exec(`UPDATE inventory_catalog SET base_unit='رول' WHERE id='C';UPDATE inventory_items SET unit='رول',warehouse_id='assembly',current_qty=1 WHERE id='S';
  INSERT INTO assembly_flow_versions(id,manifest_hash,cutoff,reason,actor_id,actor_name) VALUES('V','H','1405/07/29','مرجع آزمون','manager','مدیر');
  INSERT INTO assembly_flow_entities(version_id,entity_key,family,name,kind,catalog_id,catalog_code,unit,stock_status) VALUES
  ('V','clips:${name}','clips','${name}','raw','','','','unit_or_code_missing'),('V','mod','clips','بسته بندی ایکس لارج','ready','','','عدد','linked');
  INSERT INTO assembly_flow_inputs(version_id,parent_key,component_key,quantity,source_row) VALUES('V','mod','clips:${name}',1.1,1);`);
  const before=JSON.stringify(sql.prepare('SELECT * FROM assembly_flow_entities ORDER BY entity_key').all()),p={recordId:'RAW-LINK',productName:'هموکلیپس XLarge',moduleName:'بسته بندی ایکس لارج',workOrder:'',workDate:'1405/08/01',totalCount:10,healthyCount:10,userId:'usr-azizi',userName:'عزیزی',restored:new Map(),wasteRows:[{part:name,count:2}]};
  await db.batch(await assemblyConversionStatements(db,p));near(sql.prepare("SELECT current_qty FROM inventory_items WHERE id='S'").get().current_qty,1-13/perRoll);assert.equal(JSON.stringify(sql.prepare('SELECT * FROM assembly_flow_entities ORDER BY entity_key').all()),before);sql.close();
 }
});

test('an active case-variant duplicate appearing after preparation rolls back all roll consumption',async()=>{
 const {sql,db}=fixture('EL022'),p={recordId:'DUPLICATE',productName:'هموکلیپس XLarge',moduleName:'بسته بندی ایکس لارج',workOrder:'',workDate:'1405/08/01',totalCount:10,healthyCount:10,userId:'usr-azizi',userName:'عزیزی',restored:new Map(),wasteRows:[]};
 const statements=await assemblyConversionStatements(db,p);sql.exec("INSERT INTO inventory_catalog(id,code,name,base_unit,is_active) VALUES('DUP','el022','کد تکراری','رول',1)");await assert.rejects(()=>db.batch(statements));assert.equal(sql.prepare("SELECT current_qty FROM inventory_items WHERE id='S'").get().current_qty,1);assert.equal(sql.prepare("SELECT COUNT(*) n FROM inventory_items WHERE id='ASMOUT-DUPLICATE'").get().n,0);sql.close();
});
test('new ready assembly defers standard labels to Danesh and keeps their real stock for that later stage',async()=>{
 const {sql,db}=fixture('EL022'),before=JSON.stringify(sql.prepare('SELECT * FROM assembly_flow_inputs').all());
 try{await db.batch(await assemblyConversionStatements(db,{recordId:'DEFER-LABEL',productName:'هموکلیپس XLarge',moduleName:'بسته بندی ایکس لارج',workOrder:'',workDate:'1405/08/03',totalCount:10,healthyCount:10,userId:'usr-azizi',userName:'عزیزی',wasteRows:[]}));
  assert.equal(sql.prepare("SELECT current_qty FROM inventory_items WHERE id='S'").get().current_qty,1);
  const details=JSON.parse(sql.prepare("SELECT details_json FROM record_operation_details WHERE record_id='DEFER-LABEL'").get().details_json);assert.equal(details.labelsDeferred.deferredInputs[0].catalogCode,'EL022');
  assert.equal(JSON.stringify(sql.prepare('SELECT * FROM assembly_flow_inputs').all()),before);
 }finally{sql.close();}
});
test('raw identity approval does not replace missing inactive duplicate foreign or conflicting identities',()=>{
 const entity={entity_key:'clips:لیبل محصول',family:'clips',kind:'raw',name:'لیبل محصول',catalog_id:'',catalog_code:'',unit:'',stock_status:'unit_or_code_missing'},c={id:'C',code:'EL022',base_unit:'رول',is_active:1};
 for(const catalog of [[],[{...c,is_active:0}],[c,{...c,id:'DUP',code:'el022'}],[{...c,base_unit:'کیلوگرم'}]])assert.notEqual(resolveApprovedAssemblyIdentity(entity,catalog).stock_status,'linked');
 for(const changed of [{entity_key:'clips:نام مشابه'},{family:'trocar'},{kind:'module'},{name:'نام مشابه'},{catalog_id:'OTHER',catalog_code:'OTHER'}])assert.equal(resolveApprovedAssemblyIdentity({...entity,...changed},[c]).catalog_id,changed.catalog_id||'');
});
