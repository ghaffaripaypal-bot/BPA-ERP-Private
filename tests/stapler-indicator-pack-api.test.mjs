import test from 'node:test';
import assert from 'node:assert/strict';
import {assemblyRuntimeFixture} from './fixtures/assembly-module-runtime-api.mjs';
import {todayInTehran} from '../app/lib/factory-integrity.mjs';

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
