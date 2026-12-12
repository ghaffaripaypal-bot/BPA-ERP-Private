import test from 'node:test';
import assert from 'node:assert/strict';
import {assemblyRuntimeFixture} from './fixtures/assembly-module-runtime-api.mjs';

const stage='پیش تولید اچ';
async function jawFixture(t){
 const f=assemblyRuntimeFixture(),{sql}=f;
 t.after(f.close);
 const state=await(await f.definitions()).json();
 const jaw=state.modules.find(m=>m.name==='مونتاژ فک فلزی');
 for(const name of ['اچ استپلر سایز کوچک','اچ استپلر سایز بزرگ'])f.stock(name,1120);
 const policy={inventoryPolicy:'if_available'};
 const h=await f.payload({...policy,moduleName:stage,totalCount:1120,healthyCount:1120});
 assert.equal((await f.post(h)).status,201);
 const output=sql.prepare('SELECT item_id FROM assembly_module_output_links WHERE output_name=?').get(stage).item_id;
 const body=await f.payload({...policy,moduleName:jaw.name,jawCondition:'new',totalCount:1,healthyCount:1,startTime:'10:00',endTime:'11:00'});
 sql.exec(`INSERT INTO assembly_flow_versions(id,manifest_hash,cutoff,reason,actor_id,actor_name) VALUES('FLOW','HASH','1405/08/01','آزمون','test','آزمون');
 INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES('COUNT','TEST-H','پیش تولید اچ','عدد')`);
 function link(id,name,kind){
  const key=kind?'count-'+kind+':'+id:'stapler:'+name;
  sql.prepare("INSERT INTO assembly_flow_entities(version_id,entity_key,family,name,kind,catalog_id,catalog_code,unit,stock_status) VALUES('FLOW',?,'stapler',?,'module',?,?,'عدد',?)").run(key,name,kind?'COUNT':'',kind?'TEST-H':'',kind?'approved_count_'+kind:'linked');
  sql.prepare("INSERT INTO assembly_flow_stock_entities(item_id,version_id,entity_key) VALUES(?,'FLOW',?)").run(id,key);
 }
 for(const i of jaw.inputs){
  if(i.name===stage)continue;
  const id=f.stock(i.name,10);
  if(i.name.startsWith('پیش تولید'))link(id,i.name);
 }
 function count(kind,lot,qty=10){
  const id=f.stock(stage,qty);
  sql.prepare("UPDATE inventory_items SET catalog_item_id='COUNT',item_category=?,lot_number=?,created_at='2025-01-01' WHERE id=?").run(kind==='addendum'?'assembly_stock_addendum':'assembly_count_baseline',lot,id);
  link(id,stage,kind);
  return id;
 }
 const setLot=(id,lot)=>sql.prepare('UPDATE inventory_items SET lot_number=? WHERE id=?').run(lot,id);
 return {f,body,count,setLot,output};
}

test('independent jaw statistics reject ambiguous positive counts before allocating any stock',async t=>{
 const {f,body,count,setLot,output}=await jawFixture(t);
 const base=count('baseline',''),add=count('addendum','ADD');
 f.sql.exec(`INSERT INTO stock_reservations(id,warehouse_id,catalog_item_id,item_name,source_type,source_id,source_line_id,quantity,needed_date,created_by_user_id,created_by_name)
  VALUES('hold','TEST-AM','COUNT','پیش تولید اچ','production_order','order','line',10,'','usr-yazdan','آزمون')`);
 f.sql.prepare("INSERT INTO production_stock_allocations(reservation_id,item_id,bom_revision_id,kind,entity_key,unit) VALUES('hold',?,'bom','module',?,'عدد')").run(base,'count-baseline:'+base);
 for(const [a,b,c] of [['','ADD',''],['BASE','—',''],['BASE',' BASE ',''],['BASE','ADD','ADD']]){
  setLot(base,a);setLot(add,b);setLot(output,c);
  const before=f.snapshot();
  const preview=await f.post({...body,action:'preview-inventory'});
  const save=await f.post(body);
  assert.deepEqual([preview.status,save.status,f.qty(stage)],[422,422,1140]);
  const {ready,preview:details}=await preview.json();
  assert.equal(ready,false);
  assert.match(details.issues.join(' '),/سری ساخت شمارش.*پیش تولید اچ/);
  assert.ok(!details.inputs.some(row=>row.name===stage));
  assert.equal(f.snapshot(),before);
 }
 setLot(output,'');setLot(base,'BASE');setLot(add,'ADD');
 const opts={key:'jaw-count-replay-0001'};
 assert.equal((await f.post(body,opts)).status,201);
 assert.equal((await f.post(body,opts)).status,200);
 assert.equal(f.qty(stage),1138);
 assert.equal(f.sql.prepare('SELECT quantity FROM inventory_movements WHERE item_id=?').get(add).quantity,-2);
 assert.equal(f.sql.prepare('SELECT current_qty FROM inventory_items WHERE id=?').get(base).current_qty,10);
});

test('direct WIP rechecks new counts and another output lot atomically, ignoring exhausted counts',async t=>{
 const {f,body,count,setLot,output}=await jawFixture(t);
 count('baseline','',0);
 const race=async change=>{
  const before=f.sql.prepare('SELECT COUNT(*) n FROM inventory_movements').get().n;
  f.raceNextWrite(change,q=>q.includes('INSERT INTO assembly_module_receipts'));
  assert.equal((await f.post(body)).status,409);
  assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM inventory_movements').get().n,before);
  assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM module_records').get().n,1);
 };
 let added;
 await race(()=>{added=count('addendum','')});
 setLot(added,'ADD');
 await race(()=>setLot(output,'ADD'));
 setLot(output,'');
 assert.equal((await f.post(body)).status,201);
 assert.equal(f.qty(stage),1128);
});

test('editing a jaw receipt validates its restored count even after the last two pieces were used',async t=>{
 const {f,body,count,setLot,output}=await jawFixture(t);
 const base=count('baseline','LAST',2);
 const saved=await f.post(body);
 assert.equal(saved.status,201);
 const {record}=await saved.json();
 assert.equal(f.sql.prepare('SELECT current_qty FROM inventory_items WHERE id=?').get(base).current_qty,0);
 const edit={...body,action:'update',expectedRevision:0,id:record.id,totalCount:2,healthyCount:2,reason:'اصلاح تعداد فک فلزی'};
 setLot(output,'LAST');
 const before=f.snapshot();
 const duplicate=await f.post(edit);
 assert.equal(duplicate.status,422,await duplicate.clone().text());
 assert.match((await duplicate.json()).error,/سری ساخت شمارش/);
 assert.equal(f.snapshot(),before);
 setLot(output,'');
 const changed=await f.post(edit);
 assert.equal(changed.status,200,await changed.clone().text());
 assert.equal(f.qty(stage),1118);
});
