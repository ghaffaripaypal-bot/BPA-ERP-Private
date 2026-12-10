import test from 'node:test';
import assert from 'node:assert/strict';
import {assemblyRuntimeFixture} from './fixtures/assembly-module-runtime-api.mjs';
import {todayInTehran} from '../app/lib/factory-integrity.mjs';
import {STAPLER_STAGES,STAPLER_WIP_ITEMS} from '../app/lib/stapler-pilot.mjs';

async function exactIndicatorPackingFixture(t){
 const f=assemblyRuntimeFixture();t.after(()=>f.close());
 f.sql.exec(`UPDATE products SET code='STP-60P' WHERE id='TEST-STP';
  INSERT INTO warehouses(id,code,name) VALUES('TEST-PK','WH-PACK','انبار بسته‌بندی آزمون');
  INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES
   ('ADHESIVE','EO863','اندیکاتور چسب دار طرح جدید','عدد'),('LEGACY','EO864','اندیکاتور غیرچسب دار طرح جدید','بسته');
  INSERT INTO inventory_items(id,warehouse_id,item_name,unit,catalog_item_id,current_qty) VALUES
   ('ADH-AM','TEST-AM','اندیکاتور چسب دار طرح جدید','عدد','ADHESIVE',0),
   ('ADH-PK','TEST-PK','اندیکاتور چسب دار طرح جدید','عدد','ADHESIVE',500),
   ('IND-OLD-AM','TEST-AM','اندیکاتور غیرچسب دار طرح جدید','بسته','LEGACY',5),
   ('IND-OLD-PK','TEST-PK','اندیکاتور غیرچسب دار طرح جدید','بسته','LEGACY',5);
  INSERT INTO assembly_flow_versions(id,manifest_hash,cutoff,reason,actor_id,actor_name)
   VALUES('V','H','1405/07/29','مرجع آزمون','manager','مدیر');
  INSERT INTO assembly_flow_entities(version_id,entity_key,family,name,kind,catalog_id,catalog_code,unit,stock_status) VALUES
   ('V','stapler:اندیکاتور','stapler','اندیکاتور','raw','LEGACY','EO864','','unit_or_code_missing'),
   ('V','stapler:بسته بندی','stapler','بسته بندی','ready','','','عدد','linked'),
   ('V','stapler:بسته بندی 03001','stapler','بسته بندی 03001','ready','','','عدد','linked'),
   ('V','stapler:ربات پوشر','stapler','ربات پوشر','module','','','عدد','linked');
  INSERT INTO assembly_flow_inputs(version_id,parent_key,component_key,quantity,source_row) VALUES
   ('V','stapler:بسته بندی','stapler:اندیکاتور',1,46),('V','stapler:بسته بندی 03001','stapler:اندیکاتور',1,55),
   ('V','stapler:ربات پوشر','stapler:اندیکاتور',1,999);`);
 const body=await f.payload({moduleName:'بسته بندی',workDate:todayInTehran(),totalCount:10,healthyCount:8,repairPendingCount:2});
 delete body.definitionRevisionId;delete body.recordMode;
 const qty=id=>f.sql.prepare('SELECT current_qty FROM inventory_items WHERE id=?').get(id).current_qty;
 const detail=id=>JSON.parse(f.sql.prepare('SELECT details_json FROM record_operation_details WHERE record_id=?').get(id).details_json);
 return {f,body,qty,detail};
}

test('exact Stapler 60P packing requires one adhesive EO863 per worked unit from assembly, and pins it through revisions',async t=>{
 const {f,body,qty,detail}=await exactIndicatorPackingFixture(t);
 const key='exact-adhesive-indicator-01';
 let response=await f.post({...body,action:'preview-inventory'}),preview=await response.json();
 assert.equal(response.status,200);
 assert.equal(preview.ready,false);
 assert.deepEqual(preview.preview.inputs.map(row=>[row.unit,row.requiredQty,row.availableQty]),[['عدد',10,0]]);
 const snapshot=f.snapshot();
 response=await f.post(body,{key});assert.equal(response.status,400);
 assert.match(await response.text(),/EO863/);assert.equal(f.snapshot(),snapshot);
 assert.equal(qty('ADH-PK'),500);assert.equal(qty('IND-OLD-AM'),5);
 f.sql.exec("UPDATE inventory_items SET current_qty=20 WHERE id='ADH-AM'");
 response=await f.post(body,{key});assert.equal(response.status,201,await response.clone().text());
 const {record}=await response.json();
 assert.equal(qty('ADH-AM'),10);assert.equal(qty('IND-OLD-AM'),5);
 assert.equal(detail(record.id).staplerIndicatorApproval.catalogId,'ADHESIVE');
 const beforeRetired=f.snapshot();
 response=await f.post({...body,moduleName:'بسته بندی 03001'});assert.equal(response.status,422);assert.equal(f.snapshot(),beforeRetired);
 response=await f.post({...body,action:'update',id:record.id,expectedRevision:0,moduleName:'ربات پوشر',reason:'تغییر هویت آزمون'});
 assert.equal(response.status,409,await response.clone().text());assert.equal(f.snapshot(),beforeRetired);
 assert.match(await response.text(),/EO863/);
 const saved=f.snapshot();
 response=await f.post(body,{key});assert.equal(response.status,200);assert.equal(f.snapshot(),saved);
 response=await f.post({...body,action:'update',id:record.id,expectedRevision:0,totalCount:13,healthyCount:9,repairPendingCount:4,reason:'اصلاح تعداد آزمون'});
 assert.equal(response.status,200,await response.clone().text());assert.equal(qty('ADH-AM'),7);
 assert.equal(detail(record.id).staplerIndicatorApproval.catalogId,'ADHESIVE');
 f.sql.exec("UPDATE inventory_catalog SET code='EO863-OLD' WHERE id='ADHESIVE'; INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES('ADH-REPLACED','EO863','شاخص آزمون','عدد')");
 const afterReplacement=f.snapshot();
 response=await f.post({...body,action:'update',id:record.id,expectedRevision:1,totalCount:12,healthyCount:9,repairPendingCount:3,reason:'اصلاح دوباره آزمون'});
 assert.equal(response.status,409,await response.clone().text());assert.equal(f.snapshot(),afterReplacement);
});

test('concurrent catalog deactivation rolls back the new EO863 posting atomically',async t=>{
 const {f,body,qty}=await exactIndicatorPackingFixture(t);
 f.sql.exec("UPDATE inventory_items SET current_qty=20 WHERE id='ADH-AM'");
 const before=f.snapshot();
 f.raceNextWrite(()=>f.sql.exec("UPDATE inventory_catalog SET is_active=0 WHERE id='ADHESIVE'"),query=>query.startsWith('UPDATE inventory_items SET current_qty=current_qty-?'));
 const response=await f.post(body);
 assert.equal(response.status,409,await response.clone().text());
 assert.equal(f.snapshot(),before);
 assert.equal(qty('ADH-AM'),20);assert.equal(qty('IND-OLD-AM'),5);
});

test('historical Stapler packaging without an EO863 marker retains its original EO864 assembly consumption',async t=>{
 const {f,body,qty,detail}=await exactIndicatorPackingFixture(t);
 f.sql.exec("UPDATE products SET code='HISTORIC-TEST' WHERE id='TEST-STP'; UPDATE inventory_items SET current_qty=20 WHERE id='ADH-AM'");
 let response=await f.post({...body,totalCount:100,healthyCount:100,repairPendingCount:0});
 assert.equal(response.status,201,await response.clone().text());
 const {record}=await response.json();
 assert.equal(detail(record.id).staplerIndicatorApproval,undefined);
 assert.ok(Math.abs(qty('IND-OLD-AM')-4.9)<1e-8);assert.equal(qty('ADH-AM'),20);
 f.sql.exec("UPDATE products SET code='STP-60P' WHERE id='TEST-STP'");
 response=await f.post({...body,action:'update',id:record.id,expectedRevision:0,totalCount:120,healthyCount:120,repairPendingCount:0,reason:'اصلاح سند تاریخی آزمون'});
 assert.equal(response.status,200,await response.clone().text());
 assert.ok(Math.abs(qty('IND-OLD-AM')-4.88)<1e-8);assert.equal(qty('ADH-AM'),20);
 assert.equal(detail(record.id).staplerIndicatorApproval,undefined);
});

test('Stapler packaging fallback also takes exact EO863 and ignores available similarly named or off-warehouse items',async t=>{
 const f=assemblyRuntimeFixture();t.after(()=>f.close());
 f.sql.exec("UPDATE products SET code='STP-60P' WHERE id='TEST-STP'; INSERT INTO warehouses(id,code,name) VALUES('TEST-PK','WH-PACK','بسته بندی')");
 const stage=STAPLER_STAGES.find(candidate=>candidate.id==='packaging');
 const item=f.sql.prepare('INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES(?,?,?,?)');
 const stock=f.sql.prepare('INSERT INTO inventory_items(id,warehouse_id,item_name,unit,catalog_item_id,current_qty) VALUES(?,?,?,?,?,?)');
 for(const [index,input] of stage.inputs.entries()){
  if(input.name==='اندیکاتور')continue;
  const code=STAPLER_WIP_ITEMS.find(([,name])=>name===input.name)?.[0]||'SYN-PART-'+index;
  item.run(code,code,input.name,'عدد');stock.run(code,'TEST-AM',input.name,'عدد',code,input.name==='برچسب اصالت'?0:20);
 }
 item.run('ADHESIVE','EO863','اندیکاتور چسب دار طرح جدید','عدد');
 item.run('LEGACY','EO864','اندیکاتور غیرچسب دار طرح جدید','بسته');
 stock.run('ADH-AM','TEST-AM','اندیکاتور چسب دار طرح جدید','عدد','ADHESIVE',0);
 stock.run('ADH-PK','TEST-PK','اندیکاتور چسب دار طرح جدید','عدد','ADHESIVE',50);
 stock.run('IND-OLD','TEST-AM','اندیکاتور غیرچسب دار طرح جدید','بسته','LEGACY',50);
 stock.run('IND-NAME','TEST-AM','اندیکاتور','عدد','',50);
 const body=await f.payload({moduleName:'بسته بندی',workDate:todayInTehran(),totalCount:4,healthyCount:4});
 delete body.definitionRevisionId;delete body.recordMode;
 const before=f.snapshot();let response=await f.post(body);assert.equal(response.status,400,await response.clone().text());
 assert.match(await response.text(),/EO863/);assert.equal(f.snapshot(),before);
 f.sql.exec("UPDATE inventory_items SET current_qty=10 WHERE id='ADH-AM'");
 response=await f.post(body);assert.equal(response.status,201,await response.clone().text());
 const {record}=await response.json();
 assert.equal(f.sql.prepare("SELECT current_qty FROM inventory_items WHERE id='ADH-AM'").get().current_qty,6);
 assert.deepEqual(f.sql.prepare("SELECT item_id AS itemId,warehouse_id AS warehouseId,quantity FROM inventory_movements WHERE reference_no=? AND item_id LIKE 'ADH-%'").all(record.id).map(row=>({...row})),[{itemId:'ADH-AM',warehouseId:'TEST-AM',quantity:-4}]);
});

test('fallback Stapler corrections retain their recorded standard and explicit waste after a graph is installed',async t=>{
 const f=assemblyRuntimeFixture();t.after(()=>f.close());
 const stage=STAPLER_STAGES.find(candidate=>candidate.id==='packaging');
 const authenticity='برچسب اصالت';
 for(const [index,input] of stage.inputs.entries()){
  const code=input.name===authenticity?'EL004':STAPLER_WIP_ITEMS.find(([,name])=>name===input.name)?.[0]||'TEST-PACK-PART-'+index;
  f.sql.prepare('INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES(?,?,?,?)').run(code,code,input.name,'عدد');
  f.sql.prepare("INSERT INTO inventory_items(id,warehouse_id,item_name,unit,catalog_item_id,current_qty,lot_number) VALUES(?,'TEST-AM',?,'عدد',?,100,'TEST-LOT-'||?)").run(code,input.name,code,code);
 }
 const create=await f.payload({moduleName:'بسته بندی',workDate:todayInTehran(),totalCount:4,healthyCount:4});
 delete create.definitionRevisionId;delete create.recordMode;
 const net=id=>f.sql.prepare("SELECT COALESCE(SUM(quantity),0) qty FROM inventory_movements WHERE reference_no=? AND item_id='EL004'").get(id).qty;
 const ordinary=await f.post(create);
 assert.equal(ordinary.status,201,await ordinary.clone().text());
 const current=(await ordinary.json()).record.id;
 assert.equal(net(current),0);
 const detail=id=>JSON.parse(f.sql.prepare('SELECT details_json FROM record_operation_details WHERE record_id=?').get(id).details_json);
 assert.equal(detail(current).staplerFallbackAuthenticityOmitted,true);
 const explicit=[{part:authenticity,count:4,reason:'ضایعات ثبت‌شده',detail:''}];
 const waste=await f.post({...create,wasteRows:explicit});
 assert.equal(waste.status,201,await waste.clone().text());
 const historic=(await waste.json()).record.id;
 assert.equal(net(historic),-4);
 // Convert the exact synthetic movement into a receipt from the preceding policy.
 f.sql.prepare("UPDATE record_operation_details SET details_json=json_remove(details_json,'$.staplerFallbackAuthenticityOmitted') WHERE record_id=?").run(historic);
 f.sql.prepare("UPDATE module_records SET scrap_details='[]',scrap_count=0 WHERE id=?").run(historic);
 f.sql.exec(`INSERT INTO assembly_flow_versions(id,manifest_hash,cutoff,reason,actor_id,actor_name)
  VALUES('AUTH-NEW-V','HASH','1405/07/29','مرجع تازه آزمون','manager','مدیر');
  INSERT INTO assembly_flow_entities(version_id,entity_key,family,name,kind,catalog_id,catalog_code,unit,stock_status) VALUES
   ('AUTH-NEW-V','stapler:بسته بندی','stapler','بسته بندی','ready','','','عدد','linked'),
   ('AUTH-NEW-V','stapler:ربات پوشر','stapler','ربات پوشر','module','','','عدد','linked'),
   ('AUTH-NEW-V','stapler:اندیکاتور','stapler','اندیکاتور','raw','','','عدد','unlinked'),
   ('AUTH-NEW-V','stapler:برچسب اصالت 10001','stapler','برچسب اصالت 10001','raw','EL004','EL004','عدد','linked');
  INSERT INTO assembly_flow_inputs(version_id,parent_key,component_key,quantity,source_row) VALUES
   ('AUTH-NEW-V','stapler:بسته بندی','stapler:برچسب اصالت 10001',1,48),
   ('AUTH-NEW-V','stapler:ربات پوشر','stapler:اندیکاتور',1,1);`);
 for(const [id,qty] of [[current,0],[historic,-7]]){
  const response=await f.post({...create,action:'update',id,expectedRevision:0,totalCount:7,healthyCount:7,reason:'اصلاح شمارش آزمایشی'});
  assert.equal(response.status,200,await response.clone().text());
  assert.equal(net(id),qty);
 }
 const before=f.snapshot();
 const changed=await f.post({...create,action:'update',id:historic,expectedRevision:1,moduleName:'ربات پوشر',reason:'تغییر هویت آزمایشی',totalCount:7,healthyCount:7});
 assert.equal(changed.status,409,await changed.clone().text());
 assert.equal(f.snapshot(),before);
});

test('stapler fallback preview excludes cleanroom stock and failed registration leaves it intact',async t=>{
 const f=assemblyRuntimeFixture();t.after(()=>f.close());
 f.sql.exec("INSERT INTO warehouses(id,code,name) VALUES('TEST-CL','WH-CLEAN','کلین روم آزمون'); INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES('LEFT','ET015','پوشر سه دندانه چپ','عدد'),('CAR','CAR','کارتریج استپلر','عدد'),('RIGHT','RIGHT','پوشر سه دندانه راست','عدد'); INSERT INTO inventory_items(id,warehouse_id,item_name,unit,catalog_item_id,current_qty) VALUES('LEFT-CL','TEST-CL','پوشر سه دندانه چپ','عدد','LEFT',1925),('CAR-AM','TEST-AM','کارتریج استپلر','عدد','CAR',100),('RIGHT-AM','TEST-AM','پوشر سه دندانه راست','عدد','RIGHT',2000)");
 const body=await f.payload({workDate:todayInTehran()});delete body.definitionRevisionId;delete body.recordMode;
 let response=await f.post({...body,action:'preview-inventory'});const result=await response.json();assert.equal(response.status,200);assert.equal(result.ready,false);const row=result.preview.inputs.find(x=>x.name==='پوشر سه دندانه چپ');assert.equal(row.availableQty,0);assert.equal(row.shortage,150);assert.equal('cleanroomQty' in row,false);assert.match(result.preview.issues.join(' '),/تحویل/);assert.doesNotMatch(result.preview.issues.join(' '),/۱۹۲۵|1925/);
 const before=f.snapshot();response=await f.post(body);assert.equal(response.status,400);assert.equal(f.snapshot(),before);assert.equal(f.sql.prepare("SELECT current_qty FROM inventory_items WHERE id='LEFT-CL'").get().current_qty,1925);
});

test('new operational packing requires assembly stock and keeps the same source on correction',async t=>{
 const f=assemblyRuntimeFixture();t.after(()=>f.close());
 f.sql.exec("INSERT INTO warehouses(id,code,name) VALUES('TEST-PK','WH-PACK','بسته بندی'); INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES('TEST-IND','EO864','اندیکاتور','بسته'); INSERT INTO inventory_items(id,warehouse_id,item_name,unit,catalog_item_id,current_qty) VALUES('TEST-IND-PK','TEST-PK','اندیکاتور','بسته','TEST-IND',3),('TEST-IND-AM','TEST-AM','اندیکاتور','بسته','TEST-IND',2); INSERT INTO assembly_flow_versions(id,manifest_hash,cutoff,reason,actor_id,actor_name) VALUES('V','H','1405/07/29','مرجع آزمون','manager','مدیر'); INSERT INTO assembly_flow_entities(version_id,entity_key,family,name,kind,catalog_id,catalog_code,unit,stock_status) VALUES('V','raw','stapler','اندیکاتور','raw','TEST-IND','EO864','','unit_or_code_missing'),('V','pack','stapler','بسته بندی','ready','','','عدد','linked'); INSERT INTO assembly_flow_inputs(version_id,parent_key,component_key,quantity,source_row) VALUES('V','pack','raw',1,1);");
 const body=await f.payload({moduleName:'بسته بندی',workDate:todayInTehran(),totalCount:100,healthyCount:100});delete body.definitionRevisionId;delete body.recordMode;
 f.sql.exec("UPDATE inventory_items SET current_qty=130 WHERE id='TEST-IND-PK'; UPDATE inventory_items SET current_qty=0 WHERE id='TEST-IND-AM'");
 let response=await f.post({...body,action:'preview-inventory'});const preview=await response.json();assert.equal(response.status,200);assert.ok(preview.preview.issues.some(x=>x.includes('اندیکاتور')));assert.equal(preview.ready,false);
 const beforeShortage=f.snapshot();response=await f.post(body);assert.equal(response.status,400);assert.match(await response.text(),/EO864/);assert.equal(f.snapshot(),beforeShortage);assert.equal(f.sql.prepare("SELECT current_qty FROM inventory_items WHERE id='TEST-IND-PK'").get().current_qty,130);
 f.sql.exec("UPDATE inventory_items SET current_qty=2 WHERE id='TEST-IND-AM'");
 response=await f.post({...body,action:'preview-inventory'});const available=await response.json();assert.equal(available.ready,true);
 response=await f.post(body);assert.equal(response.status,201,await response.clone().text());const record=(await response.json()).record;assert.equal(f.sql.prepare("SELECT warehouse_id FROM inventory_movements WHERE item_id='TEST-IND-AM' AND movement_type='production_consume'").get().warehouse_id,'TEST-AM');
 response=await f.post({...body,action:'update',id:record.id,expectedRevision:0,totalCount:120,healthyCount:120,reason:'اصلاح تعداد آزمایشی'});assert.equal(response.status,200,await response.clone().text());
 assert.ok(Math.abs(f.sql.prepare("SELECT current_qty FROM inventory_items WHERE id='TEST-IND-AM'").get().current_qty-1.88)<1e-8);assert.equal(f.sql.prepare("SELECT current_qty FROM inventory_items WHERE id='TEST-IND-PK'").get().current_qty,130);
 const before=f.snapshot();response=await f.post({action:'cancel-duplicate',id:record.id,duplicateOfId:'OTHER',expectedRevision:1,reason:'ابطال آزمایشی'});assert.ok([400,403].includes(response.status),await response.clone().text());assert.equal(f.snapshot(),before);
});

test('actual operational API preserves historic packing source on correction',async t=>{
 const f=assemblyRuntimeFixture();t.after(()=>f.close());
 f.sql.exec("INSERT INTO warehouses(id,code,name) VALUES('TEST-PK','WH-PACK','بسته بندی'); INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES('TEST-IND','EO864','اندیکاتور','بسته'); INSERT INTO inventory_items(id,warehouse_id,item_name,unit,catalog_item_id,current_qty) VALUES('TEST-IND-PK','TEST-PK','اندیکاتور','بسته','TEST-IND',3),('TEST-IND-AM','TEST-AM','اندیکاتور','بسته','TEST-IND',2); INSERT INTO assembly_flow_versions(id,manifest_hash,cutoff,reason,actor_id,actor_name) VALUES('V','H','1405/07/29','مرجع آزمون','manager','مدیر'); INSERT INTO assembly_flow_entities(version_id,entity_key,family,name,kind,catalog_id,catalog_code,unit,stock_status) VALUES('V','raw','stapler','اندیکاتور','raw','TEST-IND','EO864','','unit_or_code_missing'),('V','pack','stapler','بسته بندی','ready','','','عدد','linked'); INSERT INTO assembly_flow_inputs(version_id,parent_key,component_key,quantity,source_row) VALUES('V','pack','raw',1,1);");
 const body=await f.payload({moduleName:'بسته بندی',workDate:todayInTehran(),totalCount:100,healthyCount:100});delete body.definitionRevisionId;delete body.recordMode;
 let response=await f.post(body);assert.equal(response.status,201,await response.clone().text());const record=(await response.json()).record;
 f.sql.prepare("UPDATE inventory_movements SET warehouse_id='TEST-PK',item_id='TEST-IND-PK' WHERE reference_no=? AND item_id='TEST-IND-AM'").run(record.id);f.sql.exec("UPDATE inventory_items SET current_qty=2.9 WHERE id='TEST-IND-PK'; UPDATE inventory_items SET current_qty=2 WHERE id='TEST-IND-AM'");f.sql.prepare("UPDATE record_operation_details SET details_json=json_set(details_json,'$.indicatorWarehouseApproval','EO864-WH-PACK-14050819') WHERE record_id=?").run(record.id);
 response=await f.post({...body,action:'update',id:record.id,expectedRevision:0,totalCount:120,healthyCount:120,reason:'اصلاح تعداد آزمایشی'});assert.equal(response.status,200,await response.clone().text());
 assert.ok(Math.abs(f.sql.prepare("SELECT current_qty FROM inventory_items WHERE id='TEST-IND-PK'").get().current_qty-2.88)<1e-8);assert.equal(f.sql.prepare("SELECT current_qty FROM inventory_items WHERE id='TEST-IND-AM'").get().current_qty,2);
});

async function createExactPackingAsAzizi(t){
 const context=await exactIndicatorPackingFixture(t);
 const {f,body}=context,actor='usr-azizi',role='کمک سرپرست تولید آزمون';
 f.sql.prepare('INSERT OR REPLACE INTO factory_users(id,username,display_name,role_title,is_active) VALUES(?,?,?,?,1)')
   .run(actor,actor,'عزیزی آزمون',role);
 f.sql.prepare("INSERT INTO role_permissions(id,role_title,view_id,can_view,can_record,can_edit,can_approve) VALUES(?,?,'module',1,1,0,0)")
   .run('TEST-AZIZI-PACK-MODULE',role);
 f.sql.prepare("INSERT OR REPLACE INTO app_sessions(id,user_id,expires_at) VALUES(?,?,datetime('now','+1 day'))")
   .run('test-session-'+actor,actor);
 f.sql.exec("UPDATE inventory_items SET current_qty=25 WHERE id='ADH-AM'");
 const createKey=crypto.randomUUID(),created=await f.post(body,{actor,key:createKey});
 assert.equal(created.status,201,await created.clone().text());
 const {record}=await created.json();
 const cancellation={action:'cancel-own-registration',id:record.id,expectedRevision:0,reason:'اصلاح ثبت آزمایشی بسته‌بندی'};
 return {...context,actor,createKey,record,cancellation};
}

test('exact EO863 packaging cancellation returns its own assembly lot once while both requests replay safely',async t=>{
 const {f,actor,body,createKey,record,cancellation,qty,detail}=await createExactPackingAsAzizi(t);
 assert.equal(qty('ADH-AM'),15);
 assert.equal(qty('ASMOUT-'+record.id),8);
 const cancelKey=crypto.randomUUID(),response=await f.post(cancellation,{actor,key:cancelKey});
 assert.equal(response.status,200,await response.clone().text());
 assert.equal(qty('ADH-AM'),25);
 assert.equal(qty('ASMOUT-'+record.id),0);
 assert.equal(qty('ADH-PK'),500);
 assert.equal(qty('IND-OLD-AM'),5);
 assert.equal(detail(record.id).staplerIndicatorApproval.catalogId,'ADHESIVE');
 assert.equal(detail(record.id).moduleCancellation.status,'cancelled');
 const settled=f.snapshot();
 assert.equal((await f.post(cancellation,{actor,key:cancelKey})).headers.get('Idempotency-Status'),'replayed');
 assert.equal((await f.post(body,{actor,key:createKey})).headers.get('Idempotency-Status'),'replayed');
 assert.equal(f.snapshot(),settled);
});

test('cancellation fails closed if an EO863 input lot was rebound after original consumption',async t=>{
 const {f,actor,record,cancellation,qty,detail}=await createExactPackingAsAzizi(t);
 f.sql.exec(`INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES('REBOUND','SYN-REBOUND','ماده جایگزین آزمایشی','عدد');
   UPDATE inventory_items SET catalog_item_id='REBOUND' WHERE id='ADH-AM'`);
 const before=f.snapshot(),response=await f.post(cancellation,{actor});
 assert.equal(response.status,409,await response.clone().text());
 assert.match(await response.text(),/EO863/);
 assert.equal(f.snapshot(),before);
 assert.equal(qty('ADH-AM'),15);
 assert.equal(qty('ASMOUT-'+record.id),8);
 assert.equal(detail(record.id).moduleCancellation,undefined);
});

test('EO863 cancellation nets an earlier correction and returns the final consumed count including recorded waste',async t=>{
 const {f,actor,body,record,cancellation,qty}=await createExactPackingAsAzizi(t);
 const updated=await f.post({...body,action:'update',id:record.id,expectedRevision:0,totalCount:12,healthyCount:9,
   repairPendingCount:3,wasteRows:[{part:'اندیکاتور',count:1,reason:'آزمون ضایعات',detail:''}],reason:'اصلاح شمارش آزمون'});
 assert.equal(updated.status,200,await updated.clone().text());
 assert.equal(qty('ADH-AM'),12);
 const response=await f.post({...cancellation,expectedRevision:1},{actor});
 assert.equal(response.status,200,await response.clone().text());
 assert.equal(qty('ADH-AM'),25);
 assert.equal(qty('ASMOUT-'+record.id),0);
});

test('EO863 revision cannot refund a rebound lot even when another correct lot can cover the edit',async t=>{
 const {f,body,record,qty,detail}=await createExactPackingAsAzizi(t);
 f.sql.exec(`INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES('REBOUND','SYN-REBOUND','ماده جایگزین آزمایشی','عدد');
   UPDATE inventory_items SET catalog_item_id='REBOUND' WHERE id='ADH-AM';
   INSERT INTO inventory_items(id,warehouse_id,item_name,unit,catalog_item_id,current_qty)
     VALUES('ADH-OTHER','TEST-AM','اندیکاتور چسب دار طرح جدید','عدد','ADHESIVE',30)`);
 const before=f.snapshot(),originalDetail=detail(record.id);
 const response=await f.post({...body,action:'update',id:record.id,expectedRevision:0,totalCount:12,healthyCount:9,
   repairPendingCount:3,reason:'اصلاح ثبت آزمون'});
 assert.equal(response.status,409,await response.clone().text());
 assert.match(await response.text(),/EO863/);
 assert.equal(f.snapshot(),before);
 assert.deepEqual(detail(record.id),originalDetail);
 assert.equal(qty('ADH-AM'),15);
 assert.equal(qty('ADH-OTHER'),30);
});
