import test from 'node:test';
import assert from 'node:assert/strict';
import {readModuleDefinitions} from '../app/lib/assembly-module-store.mjs';
import {planModuleExecution,readModuleReceipt} from '../app/lib/assembly-module-execution.mjs';
import {moduleFixFixture} from './fixtures/operational-modules-api.mjs';

const endpoint='/api/module-records';
const optical='تروکار 12 اپتیک';
const silicone='سیلیکون کانولا';
const upper='التراسونیک بالا اپتیکال';
const press='پرس کانولا سایز 12';
const opticalPress=['پرس التراسونیک اپتیکال - ولو یک تکه','پرس التراسونیک اپتیکال - ولو 4 تکه'];
const cases=[['تروکار 12',press,silicone,'ET034'],[optical,press,silicone,'ET034'],
 ...opticalPress.map(stage=>[optical,stage,upper,'ET045'])];

async function fixture(t){
 const f=await moduleFixFixture({synthetic:true});
 t.after(()=>f.sql.close());
 const {sql}=f;
 f.state.user={...f.state.user,id:'usr-yazdan',roleTitle:'سرپرست تولید'};
 sql.exec(`
   INSERT INTO products(id,code,name,family,variant,is_active)
     VALUES('TEST-OPT','BPO-12','تروکار 12 اپتیک','تروکار','اپتیک',1);
   INSERT INTO inventory_catalog(id,code,name,base_unit,is_active)
     VALUES ('TEST-SIL','ET034','سیلیکون سایز 10-12(ولو 1)','عدد',1);
   UPDATE inventory_catalog SET name='التراسونیک بالا سایز 12' WHERE id='SYN-CAT-ET045';
   INSERT INTO bom_revisions(id,product_id,revision_no,status)
     VALUES('TEST-BOM','TEST-OPT',2,'active');
   INSERT INTO bom_lines(id,bom_revision_id,item_name,item_code,catalog_item_id,quantity,unit)
     VALUES('TEST-BOM-UPPER','TEST-BOM','التراسونیک بالا سایز 12','ET045','SYN-CAT-ET045','1','عدد');
   INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,unit,current_qty,lot_number)
     VALUES ('STOCK-ET034','SYN-WH-ASSEMBLY','TEST-SIL','سیلیکون سایز 10-12(ولو 1)','عدد',20,'ET034-LOT'),
      ('STOCK-ET045','SYN-WH-ASSEMBLY','SYN-CAT-ET045','التراسونیک بالا سایز 12','عدد',20,'ET045-LOT'),
      ('DECOY-ET034','SYN-WH-ASSEMBLY','','سیلیکون کانولا','عدد',100,'NOT-ET034'),
      ('DECOY-ET045','SYN-WH-ASSEMBLY','','التراسونیک بالا اپتیکال','عدد',100,'NOT-ET045'),
      ('OUTSIDE-ET034','SYN-WH-CLEAN','TEST-SIL','سیلیکون سایز 10-12(ولو 1)','عدد',100,'NOT-ASSEMBLY'),
      ('OUTSIDE-ET045','SYN-WH-CLEAN','SYN-CAT-ET045','التراسونیک بالا سایز 12','عدد',100,'NOT-ASSEMBLY');
   INSERT INTO assembly_flow_versions(id,manifest_hash,cutoff,reason,actor_id,actor_name)
     VALUES('TEST-FLOW','test-hash','1405/07/29','تعریف آزمایشی','usr-yazdan','آزمون');
 `);
 const wip=['پیش تولید کانولا سایز 12','پیش تولید در کانولا','پیش تولید ولو یک تکه','پیش تولید ولو 4 تکه'];
 for(const [index,name] of [...wip,'قفل کانولا سایز 10/12','التراسونیک کف سایز 12'].entries()){
  const id='TEST-PART-'+index;
  sql.prepare("INSERT INTO inventory_items(id,warehouse_id,item_name,unit,current_qty,lot_number) VALUES(?,'SYN-WH-ASSEMBLY',?,'عدد',100,?)").run(id,name,id);
  if(!wip.includes(name))continue;
  sql.prepare("INSERT INTO assembly_flow_entities(version_id,entity_key,family,name,kind,unit,stock_status) VALUES('TEST-FLOW',?,'trocar',?,'module','عدد','linked')").run('trocar:'+name,name);
  sql.prepare("INSERT INTO assembly_flow_stock_entities(item_id,version_id,entity_key) VALUES(?,'TEST-FLOW',?)").run(id,'trocar:'+name);
 }
 const definitions=await readModuleDefinitions(f.d1);
 const payload=(productName,moduleName,count=2)=>({...f.payload(productName,moduleName),
  definitionRevisionId:definitions.revisionId,totalCount:count,healthyCount:count});
 return {...f,payload,qty:id=>sql.prepare('SELECT current_qty FROM inventory_items WHERE id=?').get(id).current_qty};
}

test('direct statistics press routes use the approved count masters and assembly lots through preview, save, replay and correction',async t=>{
 const f=await fixture(t);
 const saved=[];
 for(const [product,stage,material,code] of cases){
  const payload=f.payload(product,stage);
  const prior=f.qty('STOCK-'+code),before=f.snapshot();
  const response=await f.dispatch(endpoint,'POST',{...payload,action:'preview-inventory'});
  assert.equal(response.status,200,await response.clone().text());
  const {preview,ready}=await response.json();
  assert.equal(ready,true);
  const row=preview.inputs.find(x=>x.name===material);
  assert.deepEqual(row,{name:material,unit:'عدد',requiredQty:2,availableQty:prior,shortage:0,reusable:false,catalogCode:code});
  assert.deepEqual(f.snapshot(),before);

  const key=crypto.randomUUID();
  const create=await f.dispatch(endpoint,'POST',payload,key);
  assert.equal(create.status,201,await create.clone().text());
  const id=(await create.json()).record.id;
  const {receipt}=await readModuleReceipt(f.d1,id);
  const allocation=receipt.allocations.find(x=>x.name===material);
  assert.equal(allocation.itemId,'STOCK-'+code);
  assert.equal(allocation.warehouseId,'SYN-WH-ASSEMBLY');
  assert.equal(allocation.lot,code+'-LOT');
  assert.equal(allocation.quantity,2);
  assert.equal(allocation.unit,'عدد');
  assert.deepEqual(receipt.approvedRawIdentities.find(x=>x.name===material),
   {name:material,catalogId:allocation.catalogItemId,code,unit:'عدد'});
  assert.equal(f.qty('STOCK-'+code),prior-2);
  const after=f.snapshot();
  const replay=await f.dispatch(endpoint,'POST',payload,key);
  assert.equal(replay.status,200,await replay.clone().text());
  assert.equal((await replay.json()).record.id,id);
  assert.deepEqual(f.snapshot(),after);
  saved.push({id,payload,material,code});
 }

 // Existing receipts remain bound to the identity that was approved when saved.
 f.sql.exec("UPDATE bom_lines SET quantity='2' WHERE id='TEST-BOM-UPPER'");
 for(const {id,payload,material,code} of saved){
  const prior=f.qty('STOCK-'+code);
  const revised=await f.dispatch(endpoint,'POST',{...payload,action:'update',id,expectedRevision:0,totalCount:3,healthyCount:3,reason:'اصلاح تعداد رسید آزمون'});
  assert.equal(revised.status,200,await revised.clone().text());
  const {receipt}=await readModuleReceipt(f.d1,id);
  assert.equal(receipt.allocations.find(x=>x.name===material).lot,code+'-LOT');
  assert.equal(f.qty('STOCK-'+code),prior-1);
  assert.equal(f.qty('DECOY-'+code),100);
  assert.equal(f.qty('OUTSIDE-'+code),100);
 }
});

test('direct statistics press mapping fails closed when the master or active optical BOM does not support the named input',async t=>{
 const f=await fixture(t);
 const mutations=[
  [f.payload('تروکار 12',press),"UPDATE inventory_catalog SET is_active=0 WHERE id='TEST-SIL'","UPDATE inventory_catalog SET is_active=1 WHERE id='TEST-SIL'",/ET034/],
  [f.payload(optical,press),"UPDATE inventory_catalog SET base_unit='بسته' WHERE id='TEST-SIL'","UPDATE inventory_catalog SET base_unit='عدد' WHERE id='TEST-SIL'",/ET034/],
  [f.payload(optical,opticalPress[0]),"UPDATE bom_lines SET quantity='2' WHERE id='TEST-BOM-UPPER'","UPDATE bom_lines SET quantity='1' WHERE id='TEST-BOM-UPPER'",/ET045/],
  [f.payload(optical,opticalPress[1]),"UPDATE bom_lines SET catalog_item_id='' WHERE id='TEST-BOM-UPPER'","UPDATE bom_lines SET catalog_item_id='SYN-CAT-ET045' WHERE id='TEST-BOM-UPPER'",/ET045/],
 ];
 for(const [payload,mutate,restore,message] of mutations){
  f.sql.exec(mutate);
  const before=f.snapshot();
  const response=await f.dispatch(endpoint,'POST',payload);
  assert.equal(response.status,409,await response.clone().text());
  assert.match((await response.json()).error,message);
  assert.deepEqual(f.snapshot(),before);
  f.sql.exec(restore);
 }
});

test('a same-name stock row and stock in another warehouse cannot cover shortage of an approved input',async t=>{
 const f=await fixture(t);
 f.sql.exec("UPDATE inventory_items SET current_qty=1 WHERE id IN ('STOCK-ET034','STOCK-ET045')");
 for(const [product,stage,material,code] of cases){
  const payload=f.payload(product,stage),before=f.snapshot();
  const response=await f.dispatch(endpoint,'POST',{...payload,action:'preview-inventory'});
  assert.equal(response.status,200,await response.clone().text());
  const {preview,ready}=await response.json();
  assert.equal(ready,false);
  assert.deepEqual(preview.inputs.find(row=>row.name===material),
   {name:material,unit:'عدد',requiredQty:2,availableQty:1,shortage:1,reusable:false,catalogCode:code});
  const create=await f.dispatch(endpoint,'POST',payload);
  assert.equal(create.status,422,await create.clone().text());
  assert.equal((await create.json()).code,'INSUFFICIENT_STOCK');
  assert.deepEqual(f.snapshot(),before);
 }
});

test('optical active BOM link is guarded through commit and a valid explicit flow identity remains authoritative',async t=>{
 const f=await fixture(t);
 const input=f.payload(optical,opticalPress[0]);
 const plan=await planModuleExecution(f.d1,f.state.user,{...input,recordId:'STALE-BOM'});
 f.sql.exec("UPDATE bom_lines SET unit='کیلوگرم' WHERE id='TEST-BOM-UPPER'");
 const before=f.snapshot();
 await assert.rejects(()=>f.d1.batch(plan.statements));
 assert.deepEqual(f.snapshot(),before);

 // An already linked source takes precedence over the new implicit mapping.
 f.sql.exec(`
  INSERT INTO inventory_catalog(id,code,name,base_unit,is_active)
    VALUES('EXPLICIT-TOP','TEST-EXPLICIT','التراسونیک بالا اپتیکال','عدد',1);
  UPDATE inventory_items SET catalog_item_id='EXPLICIT-TOP' WHERE id='DECOY-ET045';
  INSERT INTO assembly_flow_entities(version_id,entity_key,family,name,kind,catalog_id,catalog_code,unit,stock_status)
    VALUES('TEST-FLOW','trocar:التراسونیک بالا اپتیکال','trocar','التراسونیک بالا اپتیکال','raw','EXPLICIT-TOP','TEST-EXPLICIT','عدد','linked');
 `);
 const explicit=await planModuleExecution(f.d1,f.state.user,{...input,recordId:'EXPLICIT-STILL-USED'});
 assert.equal(explicit.receipt.allocations.find(x=>x.name===upper).catalogItemId,'EXPLICIT-TOP');
});
