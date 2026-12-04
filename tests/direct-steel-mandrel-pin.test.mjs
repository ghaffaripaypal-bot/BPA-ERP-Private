import assert from 'node:assert/strict';
import test from 'node:test';
import {steelMandrelFlow} from '../app/lib/steel-mandrel-pin.mjs';
import {assemblyRuntimeFixture} from './fixtures/assembly-module-runtime-api.mjs';

const steelPin = {id:'CAT-DF80AFC5-3',code:'ET018',name:'پین استیل'};
const polycarbonatePin = {id:'CAT-0109F158-2',code:'ET053',name:'پین پلی کربنات'};
const rows = new Map([[5,29],[10,101],[12,239]]);

async function setup(t, version=steelMandrelFlow, invalidSource=false) {
 const fixture=assemblyRuntimeFixture();
 t.after(()=>fixture.close());
 const {sql}=fixture;
 const response=await fixture.definitions();
 assert.equal(response.status,200);
 const state=await response.json();
 sql.prepare("INSERT INTO assembly_flow_versions(id,manifest_hash,cutoff,reason,actor_id,actor_name) VALUES(?,'fixture','1405/07/29','fixture','test','test')").run(version);
 for(const size of [5,10])sql.prepare("INSERT INTO products(id,code,name,family,is_active) VALUES(?,?,?,'تروکار',1)").run('TEST-'+size,'TEST-'+size,'تروکار '+size);
 const entity=sql.prepare("INSERT OR IGNORE INTO assembly_flow_entities(version_id,entity_key,family,name,kind,catalog_id,catalog_code,unit,stock_status) VALUES(?,?,'trocar',?,?,?,?,'عدد','linked')");
 const catalog=sql.prepare("INSERT OR IGNORE INTO inventory_catalog(id,code,name,base_unit,is_active) VALUES(?,?,?,'عدد',1)");
 const stock=sql.prepare("INSERT OR IGNORE INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,unit,lot_number,current_qty,item_category) VALUES(?,'TEST-AM',?,?,'عدد',?,50,'raw')");
 for(const part of [steelPin,polycarbonatePin]) {
  catalog.run(part.id,part.code,part.name);
  stock.run(part.code,part.id,part.name,'LOT-'+part.code);
  entity.run(version,'trocar:'+part.name,part.name,'raw',part.id,part.code);
 }
 const codesByName=new Map();
 for(const [size,row] of rows) {
  const definition=state.modules.find(item=>item.name==='ماندرن استیل سایز '+size);
  entity.run(version,definition.id,definition.name,'module','','');
  sql.prepare('INSERT INTO assembly_flow_inputs(version_id,parent_key,component_key,quantity,source_row) VALUES(?,?,?,2,?)').run(version,definition.id,'trocar:'+steelPin.name,invalidSource?row-1:row);
  for(const input of definition.inputs) {
   if(input.name===steelPin.name)continue;
   const predecessor=state.modules.find(item=>item.family==='trocar'&&item.name===input.name);
   if(predecessor){
    const itemId='WIP-'+size;
    entity.run(version,predecessor.id,predecessor.name,'module','','');
    sql.prepare("INSERT INTO inventory_items(id,warehouse_id,item_name,unit,current_qty,item_category) VALUES(?,'TEST-AM',?,'عدد',50,'assembly_module')").run(itemId,predecessor.name);
    sql.prepare('INSERT INTO assembly_flow_stock_entities(item_id,version_id,entity_key) VALUES(?,?,?)').run(itemId,version,predecessor.id);
    continue;
   }
   const code=input.name==='فنر کلید'?'ET022':/فنر کف/.test(input.name)?'ET020':codesByName.get(input.name)||'OTHER-'+codesByName.size;
   codesByName.set(input.name,code);
   const id='TEST-'+code;
   catalog.run(id,code,input.name);
   stock.run(code,id,input.name,'LOT-'+code);
  }
 }
 return fixture;
}

const pinBalance=(fixture,part)=>fixture.sql.prepare('SELECT current_qty AS quantity FROM inventory_items WHERE id=?').get(part.code).quantity;
const body=(fixture,size,count=2)=>fixture.payload({productName:'تروکار '+size,moduleName:'ماندرن استیل سایز '+size,workDate:'1405/09/05',totalCount:count,healthyCount:count});
const expect=async(response,status)=>{
 assert.equal(response.status,status,await response.clone().text());
 return response.json();
};

test('direct statistics for all three steel mandrels consumes exactly two approved PC pins per unit',async t=>{
 const fixture=await setup(t);
 for(const size of rows.keys()) {
  const payload=await body(fixture,size);
  const before=fixture.snapshot();
  const preview=await expect(await fixture.post({...payload,action:'preview-inventory'}),200);
  assert.equal(preview.ready,true,JSON.stringify(preview.preview.issues));
  assert.deepEqual(preview.preview.inputs.filter(input=>[steelPin.code,polycarbonatePin.code].includes(input.catalogCode)).map(input=>[input.catalogCode,input.unit,input.requiredQty]),[[polycarbonatePin.code,'عدد',4]]);
  assert.equal(fixture.snapshot(),before);

  const opening=pinBalance(fixture,polycarbonatePin);
  const key=crypto.randomUUID();
  const {record}=await expect(await fixture.post(payload,{key}),201);
  assert.equal(pinBalance(fixture,polycarbonatePin),opening-4);
  assert.equal(pinBalance(fixture,steelPin),50);
  const after=fixture.snapshot();
  const replay=await expect(await fixture.post(payload,{key}),200);
  assert.equal(replay.record.id,record.id);
  assert.equal(fixture.snapshot(),after);

  await expect(await fixture.post({...payload,action:'update',id:record.id,expectedRevision:0,totalCount:3,healthyCount:3,reason:'اصلاح تعداد آزمون'}),200);
  const receipt=fixture.sql.prepare('SELECT receipt_json FROM assembly_module_receipts WHERE record_id=? ORDER BY revision_no DESC LIMIT 1').get(record.id);
  const saved=JSON.parse(receipt.receipt_json).allocations.find(part=>part.catalogItemId===polycarbonatePin.id);
  assert.deepEqual([saved.quantity,saved.lot,saved.warehouseId],[6,'LOT-ET053','TEST-AM']);
  assert.equal(pinBalance(fixture,polycarbonatePin),opening-6);
  assert.equal(pinBalance(fixture,steelPin),50);
 }
});

test('direct steel statistics rejects a changed source or inactive approved code without consuming the old pin',async t=>{
 const invalid=await setup(t,steelMandrelFlow,true);
 await expect(await invalid.post(await body(invalid,10)),409);
 assert.equal(pinBalance(invalid,steelPin),50);
 const fixture=await setup(t);
 const payload=await body(fixture,10);
 fixture.sql.prepare('UPDATE inventory_catalog SET is_active=0 WHERE id=?').run(polycarbonatePin.id);
 await expect(await fixture.post(payload),409);
 assert.equal(pinBalance(fixture,steelPin),50);
 assert.equal(pinBalance(fixture,polycarbonatePin),50);
 assert.equal(fixture.sql.prepare('SELECT count(*) AS n FROM module_records').get().n,0);
});

test('steel direct edits keep the original receipt pin when the later source policy switches to PC',async t=>{
 const fixture=await setup(t,'LEGACY');
 const payload=await body(fixture,5);
 const {record}=await expect(await fixture.post(payload),201);
 assert.equal(pinBalance(fixture,steelPin),46);
 const {sql}=fixture;
 sql.exec('DROP TRIGGER assembly_flow_version_no_update; DROP TRIGGER assembly_flow_entity_no_update; DROP TRIGGER assembly_flow_input_no_update');
 sql.exec('BEGIN; PRAGMA defer_foreign_keys=ON');
 sql.prepare("UPDATE assembly_flow_versions SET id=? WHERE id='LEGACY'").run(steelMandrelFlow);
 sql.prepare("UPDATE assembly_flow_entities SET version_id=? WHERE version_id='LEGACY'").run(steelMandrelFlow);
 sql.prepare("UPDATE assembly_flow_inputs SET version_id=? WHERE version_id='LEGACY'").run(steelMandrelFlow);
 sql.prepare("UPDATE assembly_flow_stock_entities SET version_id=? WHERE version_id='LEGACY'").run(steelMandrelFlow);
 sql.exec('COMMIT');
 await expect(await fixture.post({...payload,action:'update',id:record.id,expectedRevision:0,totalCount:3,healthyCount:3,reason:'اصلاح تعداد سابقه آزمون'}),200);
 assert.equal(pinBalance(fixture,steelPin),44);
 assert.equal(pinBalance(fixture,polycarbonatePin),50);
});
