import test from 'node:test';
import assert from 'node:assert/strict';
import {assemblyConversionStatements} from '../app/lib/assembly-flow.mjs';
import {productionSupplyProjection} from '../app/lib/production-supply.mjs';
import {steelMandrelFlow as version} from '../app/lib/steel-mandrel-pin.mjs';
import {setup} from './helpers/production-supply-db.mjs';

const pcMandrel = 'ماندرن پلی کربنات سایز 5';
const steelMandrel = 'ماندرن استیل سایز 5';
const pcPreproduction = 'پیش تولید ماژول 1 سایز 5';
const steelPreproduction = 'پیش تولید ماژول 1 استیل سایز 5';
const product = 'تروکار 5 دوقلو';
const scope = {stockScope:'all-active',explainCoverage:true};
const partCodes = ['ET008','ET013','ET014'];
const recipe = {
  blade: ['ET001','blade','تیغ تروکار سایز 5'],
  legacyBlade: ['ITM-FE8B5A0C','old-blade','تیغ سایز 5'],
  key: ['ET022','key-spring','فنر کلید'],
  legacyKey: ['ITM-55B210CF','old-key-spring','فنر کلید قدیمی'],
  spring: ['ET020','bottom-spring','فنر وسط سایز 5-10-12'],
  steelPin: ['ET018','CAT-DF80AFC5-3','پین استیل'],
  pcPin: ['ET053','CAT-0109F158-2','پین پلی کربنات'],
  pcShaft: ['ET052','pc-shaft','شفت پلی کربنات سایز 5'],
  steelShaft: ['ET004','steel-shaft','شفت سایز 5'],
  shield: ['ET008','shield','محافظ تیغ سایز 5'],
  h: ['ET013','et013','اچ سایز 5-10-12'],
  cap: ['ET014','cap','آپرکپ سایز 5'],
};

async function fixture({oldSteelPins=false}={}) {
  const {sql,db} = setup();
  sql.prepare("INSERT INTO assembly_flow_versions(id,manifest_hash,cutoff,reason,actor_id,actor_name) VALUES(?,'receipt-fixture','1405/08/01','fixture','tester','tester')").run(version);
  const catalog = sql.prepare("INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES(?,?,?,'عدد')");
  const stock = sql.prepare("INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,unit,lot_number,current_qty) VALUES(?,'assembly',?,?,'عدد',?,100)");
  for (const [code,id,name] of Object.values(recipe)) {
    catalog.run(id,code,name);
    stock.run('stock-'+code,id,name,'lot-'+code);
  }
  const entity = sql.prepare("INSERT INTO assembly_flow_entities(version_id,entity_key,family,name,kind,catalog_id,catalog_code,unit,stock_status) VALUES(?,?,'trocar',?,?,?,?,?,?)");
  const key = name => 'trocar:'+name;
  for (const [name,id,code] of [
    ['تیغ سایز 5','old-blade','ITM-FE8B5A0C'],['فنر کلید','old-key-spring','ITM-55B210CF'],
    ...['steelPin','pcPin','pcShaft','steelShaft','shield','h','cap'].map(label=>{
      const [code,id,name]=recipe[label];
      return [name,id,code];
    }),
  ]) entity.run(version,key(name),name,'raw',id,code,'عدد','linked');
  entity.run(version,key('فنر کف بلند'),'فنر کف بلند','raw','','','','unit_or_code_missing');
  for (const name of [pcMandrel,steelMandrel,pcPreproduction,steelPreproduction]) entity.run(version,key(name),name,'module','','','عدد','linked');
  const edge = sql.prepare('INSERT INTO assembly_flow_inputs(version_id,parent_key,component_key,quantity,source_row) VALUES(?,?,?,?,?)');
  for (const [module,shaft] of [[pcPreproduction,recipe.pcShaft[2]],[steelPreproduction,recipe.steelShaft[2]]]) {
    for (const part of ['تیغ سایز 5',shaft,recipe.shield[2],recipe.h[2]]) edge.run(version,key(module),key(part),1,12);
  }
  for (const [module,source,pin,springRow] of [
    [pcMandrel,pcPreproduction,recipe.pcPin[2],19],[steelMandrel,steelPreproduction,recipe.steelPin[2],27],
  ]) {
    edge.run(version,key(module),key(source),1,springRow-1);
    edge.run(version,key(module),key('فنر کف بلند'),1,springRow);
    edge.run(version,key(module),key('فنر کلید'),1,springRow+1);
    edge.run(version,key(module),key(pin),2,module===steelMandrel?29:21);
    edge.run(version,key(module),key(recipe.cap[2]),1,springRow+3);
  }
  const record = sql.prepare("INSERT INTO module_records(id,work_date,operator_name,module_name,product_name,work_order,total_count,healthy_count,start_time,end_time,actual_minutes,record_mode) VALUES(?,?,'آزمون',?,'تروکار 5','',?,?,'07:00','08:00',60,'operational')");
  for (const [id,module,total,date] of [
    ['pre-pc-a',pcPreproduction,2,'1405/08/27'],
    ['pre-pc-b',pcPreproduction,8,'1405/08/27'],
    ['pre-steel',steelPreproduction,3,'1405/08/27'],
    ['mandrel-pc',pcMandrel,4,'1405/09/02'],
    ['mandrel-steel',steelMandrel,3,'1405/09/05'],
  ]) {
    record.run(id,date,module,total,total);
    sql.prepare("INSERT INTO record_operation_details(record_id,record_type,details_json) VALUES(?,'module','{}')").run(id);
    await db.batch(await assemblyConversionStatements(db,{
      recordId:id,moduleName:module,productName:'تروکار 5',workOrder:'',workDate:date,totalCount:total,healthyCount:total,
      userId:'tester',userName:'آزمون',wasteRows:[],
    }));
  }
  sql.exec("UPDATE inventory_items SET current_qty=0 WHERE id NOT LIKE 'ASMOUT-mandrel-%'; UPDATE inventory_items SET current_qty=3 WHERE id='ASMOUT-mandrel-pc'; INSERT INTO bom_revisions(id,product_id,revision_no,status) VALUES('PC-BOM','P',3,'available'),('STEEL-BOM','P',4,'available');");
  const line = sql.prepare("INSERT INTO bom_lines(id,bom_revision_id,item_name,item_code,catalog_item_id,unit,quantity) VALUES(?,?,?,?,?,'عدد',?)");
  for (const [revision,shaft,pin] of [['PC-BOM','pcShaft','pcPin'],['STEEL-BOM','steelShaft',oldSteelPins?'steelPin':'pcPin']]) {
    for (const label of ['blade','key','spring',pin,'shield','h','cap',shaft]) {
      const [code,id,name] = recipe[label];
      line.run(revision+'-'+code,revision,name,code,id,label===pin?'2':'1');
    }
  }
  sql.prepare("UPDATE products SET name=?,code='BPD-5' WHERE id='P'").run(product);
  sql.prepare("UPDATE production_orders SET product_name=?,bom_revision_id='PC-BOM',bom_revision_no=3,target_count=6,work_date='1405/09/07' WHERE id='O1'").run(product);
  sql.prepare("UPDATE production_orders SET product_name=?,bom_revision_id='STEEL-BOM',bom_revision_no=4,target_count=5,work_date='1405/09/08' WHERE id='O2'").run(product);
  return {sql,db};
}

function offsets(order) {
  return Object.fromEntries(order.lines.filter(x=>partCodes.includes(x.itemCode)).map(x=>[x.itemCode,x.moduleOffset]));
}

test('issued orders credit only traceable historical mandrel output with their own matching shaft and proven splits',async t=>{
  const {sql,db} = await fixture();
  t.after(()=>sql.close());
  sql.exec("UPDATE inventory_items SET item_name='نام اصلاح شدهٔ انبار' WHERE id IN ('stock-ET020','ASMOUT-mandrel-pc')");
  sql.exec("UPDATE inventory_movements SET quantity=quantity-2 WHERE reference_no='mandrel-pc' AND item_id='stock-ET014'");
  let receiptQueries=0;
  const measured={...db,prepare(query){
    if(query.startsWith('WITH RECURSIVE outputs(id)'))receiptQueries++;
    return db.prepare(query);
  }};
  const stock = ()=>sql.prepare('SELECT id,current_qty FROM inventory_items ORDER BY id').all();
  const original = stock();
  const before = sql.prepare('SELECT revision FROM production_supply_revision').get();
  const {orders} = await productionSupplyProjection(measured,scope);
  assert.equal(orders.every(row=>!row.unresolvedPreproduction),true);
  for (const order of orders) assert.deepEqual(offsets(order),{ET008:3,ET013:3,ET014:3});
  assert.deepEqual(orders.map(order=>order.allocations.filter(row=>row.kind==='module').map(row=>[row.itemId,row.quantity])),
    [[['ASMOUT-mandrel-pc',3]],[['ASMOUT-mandrel-steel',3]]]);
  assert.deepEqual(stock(),original);
  assert.deepEqual(sql.prepare('SELECT revision FROM production_supply_revision').get(),before);
  assert.equal(sql.prepare('SELECT count(*) n FROM stock_reservations').get().n,0);
  assert.equal(receiptQueries,3,'receipt reads are batched and reused across both orders');
});

test('one partially available traceable lot is allocated at most once across released orders',async t=>{
  const {sql,db} = await fixture();
  t.after(()=>sql.close());
  sql.exec("UPDATE production_orders SET bom_revision_id='PC-BOM',bom_revision_no=3,target_count=6 WHERE id='O2'; UPDATE inventory_items SET current_qty=0 WHERE id='ASMOUT-mandrel-steel';");
  const {orders} = await productionSupplyProjection(db,scope);
  assert.equal(orders.every(row=>!row.unresolvedPreproduction),true);
  assert.deepEqual(orders.map(order=>offsets(order)),[{ET008:3,ET013:3,ET014:3},{ET008:0,ET013:0,ET014:0}]);
});

test('missing, contradictory or partial input testimony keeps the affected mandrel stock uncredited',async ()=>{
  for (const mutation of [
    "UPDATE record_operation_details SET details_json=json_remove(details_json,'$.mandrelSpringApproval') WHERE record_id='mandrel-pc'",
    "UPDATE record_operation_details SET details_json=json_remove(details_json,'$.bladeFiveApproval') WHERE record_id='pre-pc-a'",
    "UPDATE inventory_movements SET quantity=-1 WHERE reference_no='mandrel-pc' AND item_id='stock-ET020'",
    "UPDATE inventory_movements SET lot_number='wrong-lot' WHERE reference_no='mandrel-pc' AND item_id='stock-ET053'",
    "UPDATE inventory_items SET catalog_item_id='old-blade' WHERE id='stock-ET001'",
  ]) {
    const {sql,db} = await fixture();
    try {
      sql.exec(mutation);
      const row = (await productionSupplyProjection(db,{...scope,orderId:'O1'})).orders[0];
      assert.equal(row.unresolvedPreproduction,true,mutation);
      assert.deepEqual(offsets(row),{ET008:0,ET013:0,ET014:0},mutation);
    } finally {sql.close();}
  }
});

test('multiple consumption movements cannot claim more units from a child lot than that child produced',async t=>{
  const {sql,db} = await fixture();
  t.after(()=>sql.close());
  const childA = 'ASMOUT-pre-pc-a';
  const childB = 'ASMOUT-pre-pc-b';
  const movements = sql.prepare("SELECT quantity FROM inventory_movements WHERE reference_no='mandrel-pc' AND item_id=? AND movement_type='production_consume'");
  assert.deepEqual([movements.get(childA)?.quantity,movements.get(childB)?.quantity],[-2,-2]);
  const childLot = sql.prepare('SELECT lot_number FROM inventory_items WHERE id=?').get(childA).lot_number;
  sql.prepare("UPDATE inventory_movements SET item_id=?,lot_number=? WHERE reference_no='mandrel-pc' AND item_id=? AND movement_type='production_consume'").run(childA,childLot,childB);
  assert.deepEqual(movements.all(childA).map(row=>row.quantity),[-2,-2]);
  const row = (await productionSupplyProjection(db,{...scope,orderId:'O1'})).orders[0];
  assert.equal(row.unresolvedPreproduction,true);
  assert.deepEqual(offsets(row),{ET008:0,ET013:0,ET014:0});
});

test('a pre-cutover steel receipt with posted ET018 keeps that identity even when the current route prefers ET053',async t=>{
  const {sql,db} = await fixture({oldSteelPins:true});
  t.after(()=>sql.close());
  sql.exec("UPDATE record_operation_details SET details_json=json_remove(details_json,'$.steelMandrelPin') WHERE record_id='mandrel-steel'");
  sql.prepare("UPDATE inventory_movements SET item_id='stock-ET018',item_name=?,lot_number='lot-ET018' WHERE reference_no='mandrel-steel' AND item_id='stock-ET053'").run(recipe.steelPin[2]);
  const row = (await productionSupplyProjection(db,{...scope,orderId:'O2'})).orders[0];
  assert.equal(row.unresolvedPreproduction,false);
  assert.equal(row.lines.find(r=>r.itemCode==='ET018').moduleOffset,6);
  assert.equal(row.lines.some(r=>r.itemCode==='ET053'),false);
});

test('a balance edit during the receipt read invalidates the supply revision',async t=>{
  const {sql,db} = await fixture();
  t.after(()=>sql.close());
  let changed=false;
  const racing={...db,prepare(query){
    const original=db.prepare(query);
    if(query.startsWith('WITH RECURSIVE outputs(id)')&&!changed){
      changed=true;
      sql.exec("UPDATE inventory_items SET current_qty=2 WHERE id='ASMOUT-mandrel-pc'");
    }
    return original;
  }};
  await assert.rejects(()=>productionSupplyProjection(racing,scope),/PRODUCTION_RESERVATION_CONFLICT/);
  assert.equal(changed,true);
});
