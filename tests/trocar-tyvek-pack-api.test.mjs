import test from 'node:test';
import assert from 'node:assert/strict';
import {packagingHandoffLines,readLabelHandoff} from '../app/lib/assembly-label-handoff.mjs';
import {assemblyRuntimeFixture} from './fixtures/assembly-module-runtime-api.mjs';

const productName='تروکار 5 دوقلو';
const packing='بسته بندی سایز 5 دوقلو';
const press='پرس کانولا سایز 5';
const actor='usr-azizi';
async function setup(t){
 const f=assemblyRuntimeFixture();
 t.after(()=>f.close());
 f.sql.exec(`
  INSERT INTO factory_users(id,username,display_name,role_title,is_active) VALUES('usr-azizi','test-packing','آزمون','کمک‌سرپرست تولید',1);
  INSERT INTO app_sessions(id,user_id,expires_at) VALUES('test-session-usr-azizi','usr-azizi',datetime('now','+1 day'));
  INSERT INTO role_permissions(id,role_title,view_id,can_view,can_record,can_edit)
   VALUES('TEST-PACKING','کمک‌سرپرست تولید','module',1,1,1)
   ON CONFLICT(role_title,view_id) DO UPDATE SET can_view=1,can_record=1,can_edit=1;
  INSERT INTO products(id,code,name,family) VALUES('LOCAL-BPD5','BPD-5','تروکار 5 دوقلو','تروکار');
  INSERT INTO warehouses(id,code,name) VALUES('TEST-PACK','WH-PACK','بسته‌بندی آزمون');
  INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES
   ('CAT-F6DA029B-2','ET058','تایوک چاپدار تروکار سایز 5','عدد'),
   ('LOCAL-DECOY','LOCAL-CODE','تایوک 5','عدد');
  INSERT INTO inventory_items(id,warehouse_id,item_name,unit,catalog_item_id,lot_number,current_qty) VALUES
   ('LOCAL-ET058','TEST-AM','تایوک چاپدار تروکار سایز 5','عدد','CAT-F6DA029B-2','LOT-ET058',5),
   ('LOCAL-DECOY','TEST-AM','تایوک 5','عدد','LOCAL-DECOY','LOT-DECOY',100),
   ('LOCAL-OTHER-WH','TEST-PACK','تایوک چاپدار تروکار سایز 5','عدد','CAT-F6DA029B-2','LOT-OTHER',100);
  INSERT INTO assembly_flow_versions(id,manifest_hash,cutoff,reason,actor_id,actor_name)
   VALUES('LOCAL-TYVEK','local-tyvek-fixture','1405/08/01','آزمون محلی','usr-azizi','آزمون');
  INSERT INTO assembly_flow_entities(version_id,entity_key,family,name,kind,unit,stock_status) VALUES
   ('LOCAL-TYVEK','trocar:بسته بندی سایز 5 دوقلو','trocar','بسته بندی سایز 5 دوقلو','ready','عدد','linked'),
   ('LOCAL-TYVEK','trocar:تایوک 5','trocar','تایوک 5','raw','','unit_or_code_missing'),
   ('LOCAL-TYVEK','trocar:پرس کانولا سایز 5','trocar','پرس کانولا سایز 5','module','عدد','linked'),
   ('LOCAL-TYVEK','trocar:پیش تولید کانولا سایز 5','trocar','پیش تولید کانولا سایز 5','module','عدد','linked');
  INSERT INTO assembly_flow_inputs(version_id,parent_key,component_key,quantity,source_row) VALUES
   ('LOCAL-TYVEK','trocar:بسته بندی سایز 5 دوقلو','trocar:تایوک 5',0.004,61),
   ('LOCAL-TYVEK','trocar:پرس کانولا سایز 5','trocar:پیش تولید کانولا سایز 5',1,34);
 `);
 const entry=await f.payload({recordMode:'operational',productName,moduleName:packing,totalCount:3,healthyCount:3});
 delete entry.definitionRevisionId;
 const qty=id=>f.sql.prepare('SELECT current_qty FROM inventory_items WHERE id=?').get(id).current_qty;
 const preview=(patch={})=>f.post({...entry,...patch,action:'preview-inventory'},{actor});
 const cancel=id=>f.post({action:'cancel-own-registration',id,expectedRevision:1,reason:'ابطال مستند تقاضای آزمون'},{actor});
 return {...f,entry,qty,preview,cancel};
}
async function ok(r,status=200){
 assert.equal(r.status,status,await r.clone().text());
 return r.json();
}

test('Trocar 5 double packs consume one active ET058 each and replay, revise and reverse the pinned lot',async t=>{
 const f=await setup(t),before=f.snapshot();
 const sample=await ok(await f.preview());
 assert.equal(sample.ready,true);
 assert.deepEqual(sample.preview.inputs.map(({catalogCode,requiredQty,availableQty})=>({catalogCode,requiredQty,availableQty})),
  [{catalogCode:'ET058',requiredQty:3,availableQty:5}]);
 assert.equal(f.snapshot(),before);
 const key=crypto.randomUUID(),created=await ok(await f.post(f.entry,{actor,key}),201);
 const id=created.record.id;
 const {details_json}=f.sql.prepare('SELECT details_json FROM record_operation_details WHERE record_id=?').get(id);
 const handoff=readLabelHandoff(details_json);
 assert.ok(handoff);
 const later=packagingHandoffLines({productCode:'BPD-5',labelHandoff:handoff},[
  {itemName:'تایوک چاپدار تروکار سایز 5',itemCode:'ET058'},
  {itemName:'لیبل 4 تکه',itemCode:'EL012'},
 ]);
 assert.deepEqual(later.map(row=>row.itemCode),['EL012']);
 assert.equal(f.qty('LOCAL-ET058'),2);
 assert.equal((await ok(await f.post(f.entry,{actor,key}))).record.id,id);
 assert.equal(f.qty('LOCAL-ET058'),2);
 const edit={...f.entry,action:'update',id,expectedRevision:0,reason:'اصلاح تعداد در آزمون',totalCount:2,healthyCount:2};
 await ok(await f.post(edit,{actor}));
 assert.equal(f.qty('LOCAL-ET058'),3);
 const replacement=await ok(await f.cancel(id));
 assert.equal(replacement.id,id);
 assert.equal(f.qty('LOCAL-ET058'),5);
 assert.equal(f.qty('LOCAL-DECOY'),100);
 assert.equal(f.qty('LOCAL-OTHER-WH'),100);
 assert.equal(f.sql.prepare("SELECT quantity FROM assembly_flow_inputs WHERE source_row=61").get().quantity,0.004);
});

test('shortage identifies the approved raw code and supplying WIP without counting off-warehouse or same-name stock',async t=>{
 const f=await setup(t),before=f.snapshot();
 const raw=await ok(await f.preview({totalCount:6,healthyCount:6}));
 assert.equal(raw.ready,false);
 assert.match(raw.preview.issues[0],/ET058/);
 assert.deepEqual(raw.preview.inputs.map(x=>[x.catalogCode,x.requiredQty,x.availableQty,x.shortage]),[['ET058',6,5,1]]);
 const wip=await ok(await f.preview({productName:'تروکار 5',moduleName:press}));
 assert.equal(wip.ready,false);
 assert.match(wip.preview.issues[0],/مرحلهٔ تأمین.*پیش تولید کانولا سایز 5/);
 assert.deepEqual(wip.preview.inputs.map(x=>[x.catalogCode||'',x.sourceStage,x.requiredQty,x.availableQty]),[['','پیش تولید کانولا سایز 5',3,0]]);
 assert.equal(f.snapshot(),before);
});

test('Tyvek reversal refuses a rebound catalog lot despite a second valid assembly lot',async t=>{
 const f=await setup(t);
 const {record}=await ok(await f.post(f.entry,{actor}),201);
 f.sql.exec(`UPDATE inventory_items SET catalog_item_id='LOCAL-DECOY' WHERE id='LOCAL-ET058';
  INSERT INTO inventory_items(id,warehouse_id,item_name,unit,catalog_item_id,lot_number,current_qty)
    VALUES('LOCAL-NEW-ET058','TEST-AM','تایوک چاپدار تروکار سایز 5','عدد','CAT-F6DA029B-2','LOT-NEW',100)`);
 const receipts=()=>f.sql.prepare('SELECT details_json FROM record_operation_details WHERE record_id=?').get(record.id).details_json;
 const stored=receipts(),movementCount=f.sql.prepare('SELECT COUNT(*) AS n FROM inventory_movements').get().n;
 const change={...f.entry,action:'update',id:record.id,expectedRevision:0,reason:'آزمون تغییر با لات نامعتبر',totalCount:2,healthyCount:2};
 for(const response of [await f.post(change,{actor}),await f.post({action:'cancel-own-registration',id:record.id,
  expectedRevision:0,reason:'آزمون ابطال با لات نامعتبر'},{actor})]){
  assert.equal(response.status,409,await response.clone().text());
  assert.match((await response.json()).error,/ET058/);
 }
 assert.equal(receipts(),stored);
 assert.equal(f.qty('LOCAL-ET058'),2);
 assert.equal(f.qty('LOCAL-NEW-ET058'),100);
 assert.equal(f.sql.prepare('SELECT COUNT(*) AS n FROM inventory_movements').get().n,movementCount);
});

const rollRoutes=[
 ['BPS-5','تروکار 5 سینگل','بسته بندی سایز 5 سینگل',42],
 ['BPS-10','تروکار 10 سینگل','بسته بندی 10 سینگل - ولو یک تکه',135],
 ['BPS-10','تروکار 10 سینگل','بسته بندی 10 سینگل - ولو 4 تکه',145],
 ['BPS-12','تروکار 12 سینگل','بسته بندی 12 سینگل - ولو یک تکه',257],
 ['BPS-12','تروکار 12 سینگل','بسته بندی 12 سینگل - ولو 4 تکه',267],
 ['BPO-12','تروکار 12 اپتیک','بسته بندی تروکار اپتیکال - ولو 4 تکه',346],
 ['BPO-12','تروکار 12 اپتیک','بسته بندی تروکار اپتیکال - ولو یک تکه',358],
];
test('BPD-10 printed Tyvek follows the exact active BOM and is not deducted twice in packaging',async t=>{
 const f=await setup(t);
 f.sql.exec(`
  INSERT INTO products(id,code,name,family) VALUES('DOUBLE10','BPD-10','تروکار 10 دوقلو','تروکار');
  INSERT INTO bom_revisions(id,product_id,revision_no,status) VALUES('REV10','DOUBLE10',1,'active');
  INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES
   ('PRINTED-CATALOG','ET057','تایوک چاپدار تروکار سایز 10','عدد'),
   ('ROLL-CATALOG','ET054','تایوک تروکار عرض ۱۵','رول');
  INSERT INTO bom_lines(id,bom_revision_id,item_name,item_code,catalog_item_id,quantity,unit)
   VALUES('BAG','REV10','پاکت چاپدار سایز 10','ET057','PRINTED-CATALOG','1','عدد');
  INSERT INTO inventory_items(id,warehouse_id,item_name,unit,catalog_item_id,lot_number,current_qty) VALUES
   ('PRINTED10','TEST-AM','تایوک چاپدار تروکار سایز 10','عدد','PRINTED-CATALOG','PRINTED-LOT',5),
   ('ROLL10','TEST-AM','تایوک تروکار عرض ۱۵','رول','ROLL-CATALOG','ROLL-LOT',20),
   ('PACK-PRINTED10','TEST-PACK','تایوک چاپدار تروکار سایز 10','عدد','PRINTED-CATALOG','PACK-LOT',80);
  INSERT INTO assembly_flow_entities(version_id,entity_key,family,name,kind,unit,stock_status) VALUES
   ('LOCAL-TYVEK','trocar:تایوک 10','trocar','تایوک 10','raw','','unit_or_code_missing');
 `);
 for(const [moduleName,sourceRow] of [['بسته بندی 10 دوقلو - ولو یک تکه',175],['بسته بندی 10 دوقلو - ولو 4 تکه',185]]){
  f.sql.prepare("INSERT INTO assembly_flow_entities(version_id,entity_key,family,name,kind,unit,stock_status) VALUES('LOCAL-TYVEK',?,'trocar',?,'ready','عدد','linked')").run('trocar:'+moduleName,moduleName);
  f.sql.prepare("INSERT INTO assembly_flow_inputs(version_id,parent_key,component_key,quantity,source_row) VALUES('LOCAL-TYVEK',?,'trocar:تایوک 10',0.04,?)").run('trocar:'+moduleName,sourceRow);
  const entry={...f.entry,productName:'تروکار 10 دوقلو',moduleName};
  const displayed=await ok(await f.preview({...entry,totalCount:6,healthyCount:6}));
  assert.equal(displayed.ready,false);
  assert.deepEqual(displayed.preview.inputs.map(row=>[row.catalogCode,row.unit,row.requiredQty,row.availableQty,row.shortage]),[['ET057','عدد',6,5,1]]);
  const key=crypto.randomUUID(),id=(await ok(await f.post(entry,{actor,key}),201)).record.id;
  assert.equal((await ok(await f.post(entry,{actor,key}))).record.id,id);
  assert.equal(f.qty('PRINTED10'),2);
  const details=f.sql.prepare('SELECT details_json FROM record_operation_details WHERE record_id=?').get(id).details_json;
  assert.deepEqual(packagingHandoffLines({productCode:'BPD-10',labelHandoff:readLabelHandoff(details)},[
   {itemName:'پاکت چاپدار سایز 10',itemCode:'ET057'},{itemName:'لیبل 4 تکه',itemCode:'EL012'},
  ]).map(row=>row.itemCode),['EL012']);
  f.sql.exec("UPDATE bom_lines SET quantity='2' WHERE id='BAG'");
  const drift=await f.preview(entry);
  assert.match(JSON.stringify(await drift.json()),/ET057/);
  assert.equal(f.qty('PRINTED10'),2);
  await ok(await f.post({...entry,action:'update',id,expectedRevision:0,reason:'اصلاح شمارش',totalCount:2,healthyCount:2},{actor}));
  await ok(await f.cancel(id));
  assert.equal(f.qty('PRINTED10'),5);
  assert.equal(f.qty('ROLL10'),20);
  assert.equal(f.qty('PACK-PRINTED10'),80);
  f.sql.exec("UPDATE bom_lines SET quantity='1' WHERE id='BAG'");
 }
});

test('cannula press 12 debits one ET034 from actual assembly lots and reverses the pinned identity',async t=>{
 const f=await setup(t);
 const moduleName='پرس کانولا سایز 12';
 f.sql.exec(`
  INSERT INTO products(id,code,name,family) VALUES('DOUBLE12','BPD-12','تروکار 12 دوقلو','تروکار');
  INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES
   ('SILICONE-CATALOG','ET034','سیلیکون سایز 10-12(ولو 1)','عدد'),
   ('OTHER-SILICONE-CATALOG','ET049','سیلیکون یک تکه کامل مشکی','عدد');
  INSERT INTO inventory_items(id,warehouse_id,item_name,unit,catalog_item_id,lot_number,current_qty) VALUES
   ('PRESS-SILICONE','TEST-AM','سیلیکون سایز 10-12(ولو 1)','عدد','SILICONE-CATALOG','SILICONE-LOT',5),
   ('OTHER-SILICONE','TEST-AM','سیلیکون یک تکه کامل مشکی','عدد','OTHER-SILICONE-CATALOG','OTHER-LOT',100);
  INSERT INTO assembly_flow_entities(version_id,entity_key,family,name,kind,unit,stock_status) VALUES
   ('LOCAL-TYVEK','trocar:پرس کانولا سایز 12','trocar','پرس کانولا سایز 12','module','عدد','linked'),
   ('LOCAL-TYVEK','trocar:سیلیکون کانولا','trocar','سیلیکون کانولا','raw','','unit_or_code_missing');
  INSERT INTO assembly_flow_inputs(version_id,parent_key,component_key,quantity,source_row)
   VALUES('LOCAL-TYVEK','trocar:پرس کانولا سایز 12','trocar:سیلیکون کانولا',1,246);
 `);
 const entry={...f.entry,productName:'تروکار 12 دوقلو',moduleName};
 const displayed=await ok(await f.preview({...entry,totalCount:6,healthyCount:6}));
 assert.equal(displayed.ready,false);
 assert.deepEqual(displayed.preview.inputs.map(row=>[row.catalogCode,row.unit,row.requiredQty,row.availableQty,row.shortage]),[['ET034','عدد',6,5,1]]);
 assert.equal(f.qty('PRESS-SILICONE'),5);
 const key=crypto.randomUUID(),id=(await ok(await f.post(entry,{actor,key}),201)).record.id;
 assert.equal((await ok(await f.post(entry,{actor,key}))).record.id,id);
 assert.equal(f.qty('PRESS-SILICONE'),2);
 await ok(await f.post({...entry,action:'update',id,expectedRevision:0,reason:'اصلاح شمارش',totalCount:2,healthyCount:2},{actor}));
 assert.equal(f.qty('PRESS-SILICONE'),3);
 f.sql.exec("UPDATE inventory_items SET catalog_item_id='OTHER-SILICONE-CATALOG' WHERE id='PRESS-SILICONE'");
 const conflict=await f.cancel(id);
 assert.equal(conflict.status,409);
 assert.match((await conflict.json()).error,/ET034/);
 f.sql.exec("UPDATE inventory_items SET catalog_item_id='SILICONE-CATALOG' WHERE id='PRESS-SILICONE'");
 await ok(await f.cancel(id));
 assert.equal(f.qty('PRESS-SILICONE'),5);
 assert.equal(f.qty('OTHER-SILICONE'),100);
});

for(const [moduleName,row] of [['بسته بندی 12 دوقلو - ولو یک تکه',297],['بسته بندی 12 دوقلو - ولو 4 تکه',307]]){
 test('BPD-12 '+moduleName+' follows the pinned active BOM and reverses the printed pieces once',async t=>{
  const f=await setup(t);
  f.sql.exec(`
   INSERT INTO products(id,code,name,family) VALUES('DOUBLE12','BPD-12','تروکار 12 دوقلو','تروکار');
   INSERT INTO bom_revisions(id,product_id,revision_no,status) VALUES('REV12','DOUBLE12',5,'active');
   INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES('CAT-EE20C015-6','ET056','تایوک چاپ‌دار تروکار سایز 12','عدد');
   INSERT INTO bom_lines(id,bom_revision_id,item_name,item_code,catalog_item_id,quantity,unit) VALUES('BAG','REV12','تایوک چاپ‌دار تروکار سایز 12','ET056','CAT-EE20C015-6','1','عدد');
   INSERT INTO inventory_items(id,warehouse_id,item_name,unit,catalog_item_id,lot_number,current_qty) VALUES('PRINTED12','TEST-AM','تایوک چاپ‌دار تروکار سایز 12','عدد','CAT-EE20C015-6','TEST-PRINTED-12',5);
  `);
  const entity=f.sql.prepare("INSERT INTO assembly_flow_entities(version_id,entity_key,family,name,kind,unit,stock_status) VALUES('LOCAL-TYVEK',?,'trocar',?,?,?,?)");
  entity.run('trocar:'+moduleName,moduleName,'ready','عدد','linked');
  entity.run('trocar:تایوک 12','تایوک 12','raw','','unit_or_code_missing');
  f.sql.prepare("INSERT INTO assembly_flow_inputs(version_id,parent_key,component_key,quantity,source_row) VALUES('LOCAL-TYVEK',?,'trocar:تایوک 12',0.04,?)").run('trocar:'+moduleName,row);
  const entry={...f.entry,productName:'تروکار 12 دوقلو',moduleName,totalCount:3,healthyCount:3};
  const shortage=await ok(await f.preview({...entry,totalCount:6,healthyCount:6}));
  assert.equal(shortage.ready,false);
  assert.deepEqual(shortage.preview.inputs.map(x=>[x.catalogCode,x.requiredQty,x.availableQty,x.shortage]),[['ET056',6,5,1]]);
  const key=crypto.randomUUID(),id=(await ok(await f.post(entry,{actor,key}),201)).record.id;
  await ok(await f.post(entry,{actor,key}));
  assert.equal(f.qty('PRINTED12'),2);
  f.sql.exec("UPDATE bom_lines SET quantity='2' WHERE id='BAG'");
  const drift=await f.preview(entry);
  assert.match(JSON.stringify(await drift.json()),/ET056/);
  assert.equal(f.qty('PRINTED12'),2);
  await ok(await f.post({...entry,action:'update',id,expectedRevision:0,reason:'اصلاح شمارش',totalCount:2,healthyCount:2},{actor}));
  await ok(await f.cancel(id));
  assert.equal(f.qty('PRINTED12'),5);
  assert.equal(f.qty('LOCAL-ET058'),5);
 });
}
for(const [productCode,productName,moduleName,row] of rollRoutes)test(productCode+' '+moduleName+' consumes, revises and cancels fractional ET054 once',async t=>{
 const f=await setup(t),canonicalName='تایوک تروکار عرض ۱۵';
 f.sql.prepare("INSERT INTO products(id,code,name,family) VALUES('LOCAL-ROLL-PRODUCT',?,?,'تروکار')").run(productCode,productName);
 f.sql.exec(`
  INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES
   ('CAT-CA5D08DE-E','ET054','تایوک تروکار سایز 10-12','رول'),
   ('CAT-1BC9939D-C','ET055','تایوک تروکار سایز 5','رول'),
   ('CAT-EE20C015-6','ET056','تایوک چاپ‌دار تروکار سایز 12','عدد');
  INSERT INTO inventory_items(id,warehouse_id,item_name,unit,catalog_item_id,lot_number,current_qty) VALUES
   ('OLD-ROLL','TEST-AM','تایوک تروکار سایز 5','رول','CAT-1BC9939D-C','LEGACY-LOT',100),
   ('PRINTED','TEST-AM','تایوک چاپ‌دار تروکار سایز 12','عدد','CAT-EE20C015-6','PRINTED-LOT',100);
 `);
 const entity=f.sql.prepare("INSERT INTO assembly_flow_entities(version_id,entity_key,family,name,kind,unit,stock_status) VALUES('LOCAL-TYVEK',?,'trocar',?,?,?,?)");
 const component=productCode==='BPO-12'?'تایوک رولی سایز 5':'تایوک رولی';
 entity.run('trocar:'+moduleName,moduleName,'ready','عدد','linked');entity.run('trocar:'+component,component,'raw','','unit_or_code_missing');
 f.sql.prepare("INSERT INTO assembly_flow_inputs(version_id,parent_key,component_key,quantity,source_row) VALUES('LOCAL-TYVEK',?,?,0.004,?)").run('trocar:'+moduleName,'trocar:'+component,row);
 const entry={...f.entry,productName,moduleName,totalCount:3,healthyCount:3};
 f.sql.prepare("UPDATE inventory_catalog SET base_unit='عدد' WHERE code='ET054'").run();
 const badUnit=await f.preview(entry),badJson=await badUnit.json();assert.match(JSON.stringify(badJson),/ET054/);
 assert.notEqual(badJson.ready,true);
 f.sql.prepare("UPDATE inventory_catalog SET base_unit='رول' WHERE code='ET054'").run();
 const missing=await ok(await f.preview(entry));
 assert.equal(missing.ready,false);
 assert.ok(missing.preview.inputs.length,JSON.stringify(missing));assert.equal(missing.preview.inputs[0].catalogCode,'ET054');assert.equal(missing.preview.inputs[0].shortage,0.012);
 assert.equal(missing.preview.inputs[0].name,canonicalName);assert.match(missing.preview.issues[0],/عرض ۱۵/);
 f.sql.exec("INSERT INTO inventory_items(id,warehouse_id,item_name,unit,catalog_item_id,lot_number,current_qty) VALUES('ROLL','TEST-AM','تایوک تروکار سایز 10-12','رول','CAT-CA5D08DE-E','ROLL-LOT',1)");
 const preview=await ok(await f.preview(entry));
 assert.equal(preview.ready,true);assert.equal(preview.preview.inputs[0].requiredQty,0.012);
 const key=crypto.randomUUID(),id=(await ok(await f.post(entry,{actor,key}),201)).record.id;
 await ok(await f.post(entry,{actor,key}));
 assert.equal(f.qty('ROLL'),0.988);assert.equal(f.qty('LOCAL-ET058'),5);
 const handoff=readLabelHandoff(f.sql.prepare('SELECT details_json FROM record_operation_details WHERE record_id=?').get(id).details_json);
 assert.ok(handoff);assert.deepEqual(packagingHandoffLines({productCode,labelHandoff:handoff},[{itemName:canonicalName,itemCode:'ET054'}]),[]);
 // A master display-name correction preserves the historical physical-row labels.
 f.sql.prepare("UPDATE inventory_catalog SET name=? WHERE code='ET054'").run(canonicalName);
 await ok(await f.post({...entry,action:'update',id,expectedRevision:0,reason:'اصلاح شمارش',totalCount:2,healthyCount:2},{actor}));
 assert.equal(f.qty('ROLL'),0.992);
 await ok(await f.cancel(id));assert.equal(f.qty('ROLL'),1);
 assert.equal(f.qty('OLD-ROLL'),100);assert.equal(f.qty('PRINTED'),100);
});

test('BPD-5 بسته بندی سایز 5 دوقلو استیل (row 69) resolves تایوک 5 to ET058 and consumes, revises, and cancels cleanly',async t=>{
 const f=await setup(t);
 f.sql.exec(`
  INSERT INTO assembly_flow_entities(version_id,entity_key,family,name,kind,unit,stock_status)
   VALUES('LOCAL-TYVEK','trocar:بسته بندی سایز 5 دوقلو استیل','trocar','بسته بندی سایز 5 دوقلو استیل','ready','عدد','linked');
  INSERT INTO assembly_flow_inputs(version_id,parent_key,component_key,quantity,source_row)
   VALUES('LOCAL-TYVEK','trocar:بسته بندی سایز 5 دوقلو استیل','trocar:تایوک 5',0.004,69);
 `);
 const steelPackEntry={...f.entry,productName:'تروکار 5 دوقلو',moduleName:'بسته بندی سایز 5 دوقلو استیل'};
 const before=f.snapshot();
 const sample=await ok(await f.preview(steelPackEntry));
 assert.equal(sample.ready,true);
 assert.deepEqual(sample.preview.inputs.map(({catalogCode,requiredQty,availableQty})=>({catalogCode,requiredQty,availableQty})),
  [{catalogCode:'ET058',requiredQty:3,availableQty:5}]);
 assert.equal(f.snapshot(),before);
 const key=crypto.randomUUID(),created=await ok(await f.post(steelPackEntry,{actor,key}),201);
 assert.equal(f.qty('LOCAL-ET058'),2);
 await ok(await f.post({...steelPackEntry,action:'update',id:created.record.id,expectedRevision:0,reason:'اصلاح بسته استیل',totalCount:2,healthyCount:2},{actor}));
 assert.equal(f.qty('LOCAL-ET058'),3);
 await ok(await f.cancel(created.record.id));
 assert.equal(f.qty('LOCAL-ET058'),5);
 assert.equal(f.qty('LOCAL-DECOY'),100);
 assert.equal(f.qty('LOCAL-OTHER-WH'),100);
 assert.equal(f.sql.prepare("SELECT quantity FROM assembly_flow_inputs WHERE source_row=69").get().quantity,0.004);
});
