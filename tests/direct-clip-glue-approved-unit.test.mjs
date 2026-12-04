import test from 'node:test';
import assert from 'node:assert/strict';
import {assemblyRuntimeFixture} from './fixtures/assembly-module-runtime-api.mjs';

const glueCode = 'ec013';
const glueName = 'چسب کلیپس';
const sizes = [['HMC-L','هموکلیپس Large','لارج'],['HMC-M','هموکلیپس Medium','مدیوم'],['HMC-XL','هموکلیپس XLarge','ایکس لارج']];
const near = (value, expected) => assert.ok(Math.abs(value - expected) < 1e-12, `${value} != ${expected}`);
const read = async (result, code) => {
 assert.equal(result.status, code, await result.clone().text());
 return result.json();
};
const boundary = f => f.sql.prepare('SELECT id,current_qty FROM inventory_items ORDER BY id').all();

function fixture(t, {catalogUnit='رول', withMaster=true, opening=0.005}={}){
 const f=assemblyRuntimeFixture();
 t.after(()=>f.close());
 const s=f.sql;
 s.exec("INSERT INTO warehouses(id,code,name) VALUES('CLIP-RAW','WH-RAW','انبار دیگر آزمون')");
 s.exec("INSERT INTO assembly_flow_versions(id,manifest_hash,cutoff,reason,actor_id,actor_name) VALUES('CLIP-FLOW','clip','1405/07/29','test','test','test')");
 for(const [code,product,size] of sizes){
  s.prepare("INSERT INTO products(id,code,name,family,is_active) VALUES(?,?,?,'کلیپس',1)").run(code,code,product);
  const name='ماژول پرس '+size;
  const itemId=f.stock(name,20);
  s.prepare("UPDATE inventory_items SET item_category='assembly_module',lot_number=? WHERE id=?").run('PRESS-'+code,itemId);
  s.prepare("INSERT INTO assembly_flow_entities(version_id,entity_key,family,name,kind,unit,stock_status) VALUES('CLIP-FLOW',?,'clips',?,'module','عدد','linked')").run('clips:'+name,name);
  s.prepare("INSERT INTO assembly_flow_stock_entities(item_id,version_id,entity_key) VALUES(?,'CLIP-FLOW',?)").run(itemId,'clips:'+name);
 }
 if(withMaster)s.prepare('INSERT INTO inventory_catalog(id,code,name,base_unit,is_active) VALUES(?,?,?,?,1)').run('CLIP-ADHESIVE',glueCode,glueName,catalogUnit);
 s.exec("INSERT INTO inventory_catalog(id,code,name,base_unit,is_active) VALUES('CLIP-DECOY','EC019','چسب','عدد',1)");
 const put=s.prepare("INSERT INTO inventory_items(id,warehouse_id,item_name,unit,current_qty,item_category,catalog_item_id,lot_number) VALUES(?,?,?,?,?,'raw',?,?)");
 if(withMaster){put.run('CLIP-GLUE','TEST-AM',glueName,catalogUnit,opening,'CLIP-ADHESIVE','REAL-GLUE');put.run('CLIP-GLUE-WRONG-WAREHOUSE','CLIP-RAW',glueName,catalogUnit,14,'CLIP-ADHESIVE','WRONG-WAREHOUSE');}
 put.run('CLIP-NAMESAKE','TEST-AM','چسب','عدد',100,'CLIP-DECOY','WRONG-ITEM');
 return f;
}

test('direct recording converts approved EC013 for each polymer size and replays or revises without stock drift',async t=>{
 const f=fixture(t);
 const adhesive=()=>f.sql.prepare("SELECT current_qty FROM inventory_items WHERE id='CLIP-GLUE'").get().current_qty;
 let expected=0.005;
 for(const [,productName,size] of sizes){
  const moduleName='ماژول چسب '+size,pressed='ماژول پرس '+size;
  const payload=await f.payload({productName,moduleName,totalCount:2,healthyCount:2,wasteRows:[{part:'چسب',count:1,reason:'آلودگی',detail:''}]});
  const pre=boundary(f), preview=await read(await f.post({...payload,action:'preview-inventory'}),200);
  assert.deepEqual(boundary(f),pre);
  assert.equal(preview.ready,true,JSON.stringify(preview));
  const glue=preview.preview.inputs.find(line=>line.name==='چسب');
  assert.equal(glue.catalogCode,glueCode);
  assert.equal(glue.unit,'رول');
  near(glue.requiredQty,0.0003);
  near(glue.availableQty,expected);
  const key=crypto.randomUUID();
  const saved=await read(await f.post(payload,{key}),201);
  const id=saved.record.id;
  expected-=0.0003;
  near(adhesive(),expected);
  assert.equal(f.qty(pressed),18);
  assert.equal(f.qty(moduleName),2);
  assert.equal((await read(await f.post(payload,{key}),200)).record.id,id);
  near(adhesive(),expected);
  const materials=f.sql.prepare("SELECT item_id,unit,quantity,lot_number FROM inventory_movements WHERE reference_no=? AND movement_type='production_consume' ORDER BY unit").all(id);
  const glueMovement=materials.find(m=>m.unit==='رول');
  assert.equal(materials.length,2);
  assert.equal(glueMovement.item_id,'CLIP-GLUE');
  assert.equal(glueMovement.lot_number,'REAL-GLUE');
  near(glueMovement.quantity,-0.0003);
  await read(await f.post({...payload,action:'update',id,expectedRevision:0,totalCount:3,healthyCount:3,reason:'اصلاح آزمایشی تعداد'}),200);
  expected-=0.0001;
  near(adhesive(),expected);
  assert.equal(f.qty(pressed),17);
  assert.equal(f.qty(moduleName),3);
 }
 assert.equal(f.sql.prepare("SELECT current_qty FROM inventory_items WHERE id='CLIP-NAMESAKE'").get().current_qty,100);
 assert.equal(f.sql.prepare("SELECT current_qty FROM inventory_items WHERE id='CLIP-GLUE-WRONG-WAREHOUSE'").get().current_qty,14);
});

test('direct glue rejects namesakes, duplicate active masters, incompatible units and actual shortages',async t=>{
 for(const options of [{withMaster:false},{catalogUnit:'کیلوگرم'},{duplicate:true},{opening:0.0001}]){
  const f=fixture(t,options);
  if(options.duplicate)f.sql.exec("INSERT INTO inventory_catalog(id,code,name,base_unit,is_active) VALUES('CLIP-DUP','EC013','چسب دوم','رول',1)");
  const pre=boundary(f), payload=await f.payload({productName:sizes[0][1],moduleName:'ماژول چسب لارج',totalCount:2,healthyCount:2});
  const result=await f.post(payload);
  const resultText=await result.text();
  assert.equal(result.status, options.opening ? 422 : 409,resultText);
  assert.deepEqual(boundary(f),pre);
  assert.equal(f.sql.prepare('SELECT COUNT(*) c FROM module_records').get().c,0);
 }
});

test('fractional glue takes only free roll balance across exact assembly lots',async t=>{
 const f=fixture(t,{opening:0.0003});
 f.sql.exec(`INSERT INTO inventory_items(id,warehouse_id,item_name,unit,current_qty,item_category,catalog_item_id,lot_number,created_at)
 VALUES('CLIP-SECOND','TEST-AM','چسب کلیپس','رول',0.0004,'raw','CLIP-ADHESIVE','SECOND-GLUE','2099-01-01');
 INSERT INTO stock_reservations(id,warehouse_id,catalog_item_id,item_name,source_type,source_id,source_line_id,quantity,created_by_user_id,created_by_name)
 VALUES('CLIP-RESERVE','TEST-AM','CLIP-ADHESIVE','چسب کلیپس','test','r','1',0.0001,'test','test');
 INSERT INTO production_stock_allocations(reservation_id,item_id,bom_revision_id,kind,unit) VALUES('CLIP-RESERVE','CLIP-GLUE','test','raw','رول');`);
 const payload=await f.payload({productName:sizes[0][1],moduleName:'ماژول چسب لارج',totalCount:6,healthyCount:6});
 const preview=await read(await f.post({...payload,action:'preview-inventory'}),200);
 assert.equal(preview.ready,true,JSON.stringify(preview));
 near(preview.preview.inputs.find(line=>line.name==='چسب').availableQty,0.0006);
 const saved=await read(await f.post(payload),201);
 const allocations=saved.record.consumption.allocations.filter(a=>a.unit==='رول');
 assert.deepEqual(allocations.map(a=>[a.itemId,a.quantity]),[['CLIP-GLUE',0.0002],['CLIP-SECOND',0.0004]]);
 const amount=id=>f.sql.prepare('SELECT current_qty FROM inventory_items WHERE id=?').get(id).current_qty;
 near(amount('CLIP-GLUE'),0.0001);
 near(amount('CLIP-SECOND'),0);
 await read(await f.post({...payload,totalCount:1,healthyCount:1,action:'update',expectedRevision:0,id:saved.record.id,reason:'آزمون برگشت دو لات'}),200);
 near(amount('CLIP-GLUE'),0.0002);
 near(amount('CLIP-SECOND'),0.0004);
});

test('direct roll allocation fails atomically if reservation changes between planning and commit',async t=>{
 const f=fixture(t,{opening:0.0005}), before=boundary(f);
 const payload=await f.payload({productName:sizes[0][1],moduleName:'ماژول چسب لارج',totalCount:4,healthyCount:4});
 f.raceNextWrite(()=>f.sql.exec(`INSERT INTO stock_reservations(id,warehouse_id,catalog_item_id,item_name,source_type,source_id,source_line_id,quantity,created_by_user_id,created_by_name)
 VALUES('NEW-RESERVE','TEST-AM','CLIP-ADHESIVE','چسب کلیپس','test','r','1',0.0003,'test','test')`),query=>query.includes('INSERT INTO assembly_module_receipts'));
 await read(await f.post(payload),409);
 assert.deepEqual(boundary(f),before);
 assert.equal(f.sql.prepare('SELECT COUNT(*) c FROM module_records').get().c,0);
 assert.equal(f.sql.prepare('SELECT COUNT(*) c FROM inventory_movements').get().c,0);
});

function reserveRolls(f, quantities, {lotId}={}){
 const insert=f.sql.prepare("INSERT INTO stock_reservations(id,warehouse_id,catalog_item_id,item_name,source_type,source_id,source_line_id,quantity,created_by_user_id,created_by_name) VALUES(?,'TEST-AM','CLIP-ADHESIVE','چسب کلیپس','test','r',?,?, 'test','test')");
 for(const [index,quantity] of quantities.entries()){
  const id='FRACTIONAL-'+index;
  insert.run(id,id,quantity);
  if(lotId)f.sql.prepare("INSERT INTO production_stock_allocations(reservation_id,item_id,bom_revision_id,kind,unit) VALUES(?,?,'test','raw','رول')").run(id,lotId);
 }
}

test('two active fractional holds leave exactly one EC013 piece free',async t=>{
 const f=fixture(t,{opening:0.0004});
 reserveRolls(f,[0.0001,0.0002],{lotId:'CLIP-GLUE'});
 const body=await f.payload({productName:sizes[0][1],moduleName:'ماژول چسب لارج',totalCount:1,healthyCount:1});
 const preview=await read(await f.post({...body,action:'preview-inventory'}),200);
 assert.equal(preview.ready,true,JSON.stringify(preview));
 assert.equal(preview.preview.inputs.find(line=>line.catalogCode===glueCode).availableQty,0.0001);
 const result=await read(await f.post(body),201);
 assert.equal(result.record.consumption.allocations.find(row=>row.itemId==='CLIP-GLUE').quantity,0.0001);
 assert.equal(f.sql.prepare("SELECT current_qty FROM inventory_items WHERE id='CLIP-GLUE'").get().current_qty,0.0003);
});

test('legacy EC013 holds distribute across lots exactly and preserve a real shortage',async t=>{
 const f=fixture(t,{opening:0.0002});
 f.sql.exec(`INSERT INTO inventory_items(id,warehouse_id,item_name,unit,current_qty,item_category,catalog_item_id,lot_number,created_at)
 VALUES('CLIP-SECOND','TEST-AM','چسب کلیپس','رول',0.0002,'raw','CLIP-ADHESIVE','SECOND-GLUE','2099-01-01');`);
 reserveRolls(f,[0.0001,0.0002]);
 const body=await f.payload({productName:sizes[0][1],moduleName:'ماژول چسب لارج',totalCount:2,healthyCount:2});
 const before=boundary(f);
 const preview=await read(await f.post({...body,action:'preview-inventory'}),200);
 assert.equal(preview.ready,false);
 const glue=preview.preview.inputs.find(line=>line.catalogCode===glueCode);
 assert.deepEqual([glue.requiredQty,glue.availableQty,glue.shortage],[0.0002,0.0001,0.0001]);
 await read(await f.post(body),422);
 assert.deepEqual(boundary(f),before);
 assert.equal(f.sql.prepare('SELECT COUNT(*) c FROM inventory_movements').get().c,0);
 const result=await read(await f.post({...body,totalCount:1,healthyCount:1}),201);
 assert.deepEqual(result.record.consumption.allocations.filter(row=>row.unit==='رول').map(row=>[row.itemId,row.quantity]),[['CLIP-SECOND',0.0001]]);
 assert.equal(f.sql.prepare("SELECT current_qty FROM inventory_items WHERE id='CLIP-GLUE'").get().current_qty,0.0002);
 assert.equal(f.sql.prepare("SELECT current_qty FROM inventory_items WHERE id='CLIP-SECOND'").get().current_qty,0.0001);
});
