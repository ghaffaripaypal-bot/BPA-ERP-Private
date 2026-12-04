import assert from 'node:assert/strict';
import test from 'node:test';
import {assemblyRuntimeFixture} from './fixtures/assembly-module-runtime-api.mjs';

const stage='پیش تولید ولو یک تکه';
const material='سیلیکون یک تکه';
const group12='تروکار 12';
const optical='تروکار 12 اپتیک';
const legacyId='CAT-353BFB88-F';
const approvedId='CAT-9E546C6B-8';

const result=async(response,status)=>{
 assert.equal(response.status,status,await response.clone().text());
 return response.json();
};

async function setup(t,{sourceRow=120,installRoute=true}={}){
 const f=assemblyRuntimeFixture();
 t.after(()=>f.close());
 const {sql}=f;
 const state=await result(await f.definitions(),200);
 const definition=state.modules.find(module=>module.name===stage);
 sql.exec(`INSERT INTO products(id,code,name,family,variant,is_active) VALUES
  ('VALVE-TRO10','BPD-10','تروکار 10 دوقلو','تروکار','دوقلو',1),
  ('VALVE-TRO12','BPD-12','تروکار 12 دوقلو','تروکار','دوقلو',1),
  ('VALVE-OPT','BPO-12','تروکار 12 اپتیک','تروکار','اپتیک',1);
  INSERT INTO warehouses(id,code,name) VALUES('VALVE-DECOY-WH','WH-RAW','انبار دیگر');`);
 const installVersion=()=>{
  sql.exec(`INSERT INTO assembly_flow_versions(id,manifest_hash,cutoff,reason,actor_id,actor_name)
    VALUES('VALVE-FIXTURE','fixture','1405/07/29','fixture','test','test');
   INSERT INTO assembly_flow_entities(version_id,entity_key,family,name,kind,unit,stock_status)
    VALUES('VALVE-FIXTURE','trocar:پیش تولید ولو یک تکه','trocar','پیش تولید ولو یک تکه','module','عدد','linked');`);
 };
 const installSource=({includeEdge=true}={})=>{
  sql.exec(`
   INSERT INTO assembly_flow_entities(version_id,entity_key,family,name,kind,catalog_id,catalog_code,unit,stock_status)
    VALUES('VALVE-FIXTURE','trocar:سیلیکون یک تکه','trocar','سیلیکون یک تکه','raw','CAT-353BFB88-F','ET078','عدد','linked');`);
  if(includeEdge)sql.prepare("INSERT INTO assembly_flow_inputs(version_id,parent_key,component_key,quantity,source_row) VALUES('VALVE-FIXTURE',?,'trocar:سیلیکون یک تکه',1,?)").run(definition.id,sourceRow);
 };
 const install=()=>{installVersion();installSource();};
 if(installRoute)install();
 const catalogs=sql.prepare("INSERT INTO inventory_catalog(id,code,name,base_unit,is_active) VALUES(?,?,?,'عدد',1)");
 const stocks=sql.prepare("INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,unit,lot_number,current_qty,item_category) VALUES(?,?,?,?,'عدد',?,50,'raw')");
 for(const [id,code,name] of [[legacyId,'ET078',material],[approvedId,'ET049','سیلیکون یک تکه کامل مشکی سایز 10-12']]){
  catalogs.run(id,code,name);
  stocks.run(code,'TEST-AM',id,name,'LOT-'+code);
 }
 stocks.run('TEST-VALVE-DECOY','TEST-AM','',material,'LOT-DECOY');
 stocks.run('VALVE-OUTSIDE','VALVE-DECOY-WH',approvedId,'سیلیکون یک تکه کامل مشکی سایز 10-12','LOT-OUTSIDE');
 for(const [index,input] of definition.inputs.entries()){
  if(input.name===material)continue;
  const id='TEST-VALVE-'+index;
  catalogs.run(id,id,input.name);
  stocks.run(id,'TEST-AM',id,input.name,'LOT-'+id);
 }
 const payload=(productName,count=2)=>f.payload({productName,moduleName:stage,workDate:'1405/09/05',totalCount:count,healthyCount:count});
 const quantity=id=>sql.prepare('SELECT current_qty AS n FROM inventory_items WHERE id=?').get(id).n;
 return {...f,payload,quantity,install,installVersion,installSource};
}

const plannedMaterial=(response)=>response.preview.inputs.find(input=>input.name===material);

test('only the two approved direct valve product choices consume ET049 from the assembly lot',async t=>{
 const f=await setup(t);
 for(const [product,code] of [[group12,'ET049'],[optical,'ET049'],['تروکار 10','ET078'],['تروکار 12 دوقلو','ET078']]){
  const body=await f.payload(product);
  const before=f.snapshot();
  const preview=await result(await f.post({...body,action:'preview-inventory'}),200);
  assert.equal(preview.ready,true);
  const line=plannedMaterial(preview);
  assert.deepEqual([line.catalogCode,line.unit,line.requiredQty],[code,'عدد',2]);
  assert.equal(f.snapshot(),before);

  const opening=f.quantity(code),key=crypto.randomUUID();
  const {record}=await result(await f.post(body,{key}),201);
  const allocation=record.consumption.allocations.find(row=>row.name===material);
  assert.deepEqual([allocation.itemId,allocation.quantity,allocation.lot],[code,2,'LOT-'+code]);
  assert.equal(f.quantity(code),opening-2);
  const after=f.snapshot();
  assert.equal((await result(await f.post(body,{key}),200)).record.id,record.id);
  assert.equal(f.snapshot(),after);
 }
 assert.equal(f.quantity('TEST-VALVE-DECOY'),50);
 assert.equal(f.quantity('VALVE-OUTSIDE'),50);
});

test('direct valve rejects corrupt reference or unavailable ET049 without using other stock',async t=>{
 const invalid=await setup(t,{sourceRow:121});
 const original=invalid.snapshot();
 await result(await invalid.post({...await invalid.payload(group12),action:'preview-inventory'}),409);
 assert.equal(invalid.snapshot(),original);

 const f=await setup(t);
 const body=await f.payload(optical);
 f.sql.exec("UPDATE inventory_items SET current_qty=1 WHERE id='ET049'");
 const before=f.snapshot();
 const preview=await result(await f.post({...body,action:'preview-inventory'}),200);
 assert.equal(preview.ready,false);
 assert.deepEqual([plannedMaterial(preview).catalogCode,plannedMaterial(preview).shortage],['ET049',1]);
 assert.equal(f.snapshot(),before);
 assert.equal((await result(await f.post(body),422)).code,'INSUFFICIENT_STOCK');
 assert.equal(f.quantity('ET078'),50);
 assert.equal(f.quantity('VALVE-OUTSIDE'),50);
 assert.equal(f.sql.prepare('SELECT count(*) AS n FROM module_records').get().n,0);
});

test('approved direct valve rows reject missing flow or source without withdrawing by name',async t=>{
 const f=await setup(t,{installRoute:false});
 const reject=async()=>{
  for(const product of [group12,optical]){
   const body=await f.payload(product);
   const before=f.snapshot();
   for(const action of ['preview-inventory','create']){
    const response=await result(await f.post({...body,action}),409);
    assert.equal(response.code,'MODULE_SOURCE_IDENTITY_REQUIRED');
    assert.equal(f.snapshot(),before);
   }
  }
 };
 await reject();
 f.installVersion();
 await reject();
 f.installSource({includeEdge:false});
 await reject();
 assert.equal(f.quantity('TEST-VALVE-DECOY'),50);
 assert.equal(f.quantity('ET078'),50);
 assert.equal(f.quantity('ET049'),50);
 const control=await result(await f.post(await f.payload('تروکار 10')),201);
 assert.equal(control.record.consumption.allocations.find(row=>row.name===material).itemId,'ET078');
});

test('direct valve preserves explicit ET078 and rolls back if the new ET049 master changes during commit',async t=>{
 const explicit=await setup(t,{installRoute:false});
 const state=await result(await explicit.definitions(),200);
 state.modules.find(module=>module.name===stage).inputs.find(row=>row.name===material).catalogItemId=legacyId;
 await result(await explicit.saveDefinitions({baseRevisionId:state.revisionId,modules:state.modules,reason:'آزمون هویت صریح ولو'}),200);
 const payload=await explicit.payload(optical);
 const {record}=await result(await explicit.post(payload),201);
 assert.equal(explicit.quantity('ET078'),48);
 await result(await explicit.post({...payload,action:'update',id:record.id,expectedRevision:0,totalCount:3,healthyCount:3,reason:'آزمون اصلاح رسید ولو'}),200);
 assert.equal(explicit.quantity('ET078'),47);
 assert.equal(explicit.quantity('ET049'),50);

 const f=await setup(t);
 f.raceNextWrite(()=>f.sql.prepare('UPDATE inventory_catalog SET is_active=0 WHERE id=?').run(approvedId),query=>query.includes('INSERT INTO module_records'));
 await result(await f.post(await f.payload(group12)),409);
 assert.equal(f.quantity('ET078'),50);
 assert.equal(f.quantity('ET049'),50);
 assert.equal(f.sql.prepare('SELECT count(*) AS n FROM module_records').get().n,0);
});

test('editing old and new direct valve receipts preserves each original item and lot',async t=>{
 const f=await setup(t,{installRoute:false});
 const body=await f.payload(group12);
 const old=await result(await f.post(await f.payload('تروکار 10')),201);
 // The unchanged size-ten path writes the same ET078 receipt as the old size-twelve policy.
 const trigger=f.sql.prepare("SELECT sql FROM sqlite_master WHERE name='assembly_module_receipt_immutable_update'").get().sql;
 f.sql.exec('DROP TRIGGER assembly_module_receipt_immutable_update');
 f.sql.prepare('UPDATE module_records SET product_name=? WHERE id=?').run(group12,old.record.id);
 f.sql.prepare("UPDATE assembly_module_receipts SET receipt_json=json_set(receipt_json,'$.productName',?) WHERE record_id=?").run(group12,old.record.id);
 f.sql.exec(trigger);
 assert.equal(old.record.consumption.allocations.find(row=>row.name===material).lot,'LOT-ET078');
 f.install();
 const latest=await result(await f.post(body),201);
 assert.equal(latest.record.consumption.allocations.find(row=>row.name===material).lot,'LOT-ET049');

 const earlierLot=f.sql.prepare(`INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,unit,
   lot_number,current_qty,item_category,created_at)
   SELECT ?,warehouse_id,catalog_item_id,item_name,unit,?,50,item_category,'2025-01-01' FROM inventory_items WHERE id=?`);
 for(const code of ['ET078','ET049'])earlierLot.run('EARLIER-'+code,'EARLIER-LOT-'+code,code);
 for(const [saved,code] of [[old,'ET078'],[latest,'ET049']]){
  const {id}=saved.record;
  await result(await f.post({...body,action:'update',id,expectedRevision:0,totalCount:3,healthyCount:3,reason:'آزمون حفظ لات ولو'}),200);
  const receipt=f.sql.prepare('SELECT receipt_json FROM assembly_module_receipts WHERE record_id=? ORDER BY revision_no DESC LIMIT 1').get(id);
  const allocation=JSON.parse(receipt.receipt_json).allocations.find(row=>row.name===material);
  assert.deepEqual([allocation.itemId,allocation.lot,allocation.quantity],[code,'LOT-'+code,3]);
  assert.equal(f.quantity(code),47);
  assert.equal(f.quantity('EARLIER-'+code),50);
 }
});
