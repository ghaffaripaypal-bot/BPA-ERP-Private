import test from 'node:test';
import assert from 'node:assert/strict';
import {setup} from './helpers/production-supply-db.mjs';
import {assemblyConversionStatements} from '../app/lib/assembly-flow.mjs';
import {optionalConsumptionStatements,reviseConsumptionStatements,readConsumption} from '../app/lib/production-optional-consumption.mjs';
const user={id:'usr-azizi',displayName:'آزمون محلی'};
const cases=[['ET034','سیلیکون کانولا','پرس کانولا سایز 10'],['ET020','فنر کف کوتاه','ماندرن سایز 10']];
function fixture(code,name,moduleName,{conflict=false}={}){
 const f=setup({itemCode:code});
 f.sql.exec("UPDATE inventory_items SET warehouse_id='assembly' WHERE id='S'");
 f.sql.prepare("INSERT INTO assembly_flow_versions(id,manifest_hash,cutoff,reason,actor_id,actor_name) VALUES('V','LOCAL','1405/07/29','آزمون محلی','LOCAL','LOCAL')").run();
 f.sql.prepare("INSERT INTO assembly_flow_entities(version_id,entity_key,family,name,kind,catalog_id,catalog_code,unit,stock_status) VALUES('V',?,'trocar',?,'raw',?,?,'','unit_or_code_missing')").run('trocar:'+name,name,conflict?'CONFLICT':'',conflict?'OTHER':'');
 f.sql.prepare("INSERT INTO assembly_flow_entities(version_id,entity_key,family,name,kind,catalog_id,catalog_code,unit,stock_status) VALUES('V',?,'trocar',?,'module','','','عدد','linked')").run('trocar:'+moduleName,moduleName);
 f.sql.prepare("INSERT INTO assembly_flow_inputs(version_id,parent_key,component_key,quantity,source_row) VALUES('V',?,?,1,1)").run('trocar:'+moduleName,'trocar:'+name);
 const p={recordId:'LOCAL-CONTEXT',sourceType:'module',productName:'تروکار 10 دوقلو',moduleName,activityType:'production',workOrder:'',workDate:'1405/08/12',totalCount:2,healthyCount:2,wasteRows:[]};
 return {...f,p,quantity:()=>f.sql.prepare("SELECT current_qty n FROM inventory_items WHERE id='S'").get().n,frozen:()=>JSON.stringify(['assembly_flow_versions','assembly_flow_entities','assembly_flow_inputs','products','bom_revisions','bom_lines','inventory_catalog'].map(table=>f.sql.prepare('SELECT * FROM '+table+' ORDER BY rowid').all()))};
}
test('approved count inputs preserve source quantity and optional consumption revision/undo never manufacture WIP',async()=>{
 for(const row of cases){const f=fixture(...row);try{const frozen=f.frozen();
  const plan=await assemblyConversionStatements(f.db,{...f.p,captureInputs:true});assert.equal(plan.allocations.length,1);assert.equal(plan.allocations[0].quantity,2);assert.equal(plan.allocations[0].unit,'عدد');
  await f.db.batch(await optionalConsumptionStatements(f.db,user,f.p));assert.equal(f.quantity(),98);assert.equal((await readConsumption(f.db,f.p.recordId)).status,'applied');
  const statements=await reviseConsumptionStatements(f.db,user,{...f.p,totalCount:3,healthyCount:3});await f.db.batch(statements);assert.equal(f.quantity(),97);assert.equal((await readConsumption(f.db,f.p.recordId)).allocations[0].quantity,3);
  const undo=await reviseConsumptionStatements(f.db,user,f.p,{cancel:true});await f.db.batch(undo);assert.equal(f.quantity(),100);await assert.rejects(()=>f.db.batch(undo));assert.equal(f.quantity(),100);
  assert.equal(f.sql.prepare("SELECT count(*) n FROM inventory_items WHERE id LIKE 'ASMOUT-%'").get().n,0);assert.equal(f.frozen(),frozen);
 }finally{f.sql.close();}}
});
test('new identity approval never reapplies a previously skipped statistics receipt',async()=>{
 for(const row of cases){const f=fixture(...row);try{
  f.sql.exec("UPDATE inventory_catalog SET is_active=0 WHERE id='C'");await f.db.batch(await optionalConsumptionStatements(f.db,user,f.p));const before=await readConsumption(f.db,f.p.recordId);assert.equal(before.status,'skipped');assert.equal(before.reason,'authority_unavailable');
  f.sql.exec("UPDATE inventory_catalog SET is_active=1 WHERE id='C'");assert.equal((await assemblyConversionStatements(f.db,{...f.p,captureInputs:true})).allocations[0].quantity,2);
  assert.deepEqual(await reviseConsumptionStatements(f.db,user,{...f.p,totalCount:3,healthyCount:3}),[]);assert.deepEqual(await readConsumption(f.db,f.p.recordId),before);assert.equal(f.quantity(),100);
 }finally{f.sql.close();}}
});
test('catalog CAS and conflicting explicit mapping fail closed without material deduction',async()=>{
 for(const row of cases){const f=fixture(...row);try{
  const planned=await optionalConsumptionStatements(f.db,user,f.p);f.sql.exec("UPDATE inventory_catalog SET base_unit='بسته' WHERE id='C'");await f.db.batch(planned);const receipt=await readConsumption(f.db,f.p.recordId);assert.equal(receipt.status,'skipped');assert.equal(receipt.reason,'concurrent_state_changed');assert.equal(f.quantity(),100);
  assert.throws(()=>f.sql.prepare("UPDATE assembly_flow_entities SET catalog_id='CONFLICT',catalog_code='OTHER' WHERE entity_key=?").run('trocar:'+row[1]),/ASSEMBLY_ROUTE_IMMUTABLE/);
  const conflicting=fixture(...row,{conflict:true});try{await assert.rejects(assemblyConversionStatements(conflicting.db,{...conflicting.p,captureInputs:true}),/نگاشت|کد و واحد/);assert.equal(conflicting.quantity(),100);}finally{conflicting.sql.close();}
 }finally{f.sql.close();}}
});
