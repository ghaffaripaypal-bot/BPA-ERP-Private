import test from 'node:test';
import assert from 'node:assert/strict';
import {supplyForOrder} from '../app/lib/production-supply.mjs';
import {setup} from './helpers/production-supply-db.mjs';
import {assemblyConversionStatements,assemblyRouteOptions} from '../app/lib/assembly-flow.mjs';
import {steelMandrelContents,steelMandrelFlow as version} from '../app/lib/steel-mandrel-pin.mjs';

test('new steel mandrels use two PC pins; archived records retain their original steel lot',async()=>{
 const {sql,db}=setup();
 try {
  sql.prepare("INSERT INTO assembly_flow_versions(id,manifest_hash,cutoff,reason,actor_id,actor_name) VALUES(?,'fixture','1405/07/29','fixture','test','test')").run(version);
  const pc='CAT-0109F158-2',steel='CAT-DF80AFC5-3';
  const entity=sql.prepare("INSERT INTO assembly_flow_entities(version_id,entity_key,name,family,kind,catalog_code,catalog_id,stock_status,unit) VALUES(?,?,?,'trocar',?,?,?,'linked','عدد')");
  for(const [name,code,id] of [['پین استیل','ET018',steel],['پین پلی کربنات','ET053',pc],['فنر پین','ET019','spring']]){
   sql.prepare("INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES(?,?,?,'عدد')").run(id,code,name);
   sql.prepare("INSERT INTO inventory_items(id,warehouse_id,item_name,unit,current_qty,catalog_item_id) VALUES(?,'assembly',?,'عدد',50,?)").run(code,name,id);
   entity.run(version,'trocar:'+name,name,'raw',code,id);
  }
  for(const [size,row] of [[5,29],[10,101],[12,239]]){
   const name='ماندرن استیل سایز '+size, parent='trocar:'+name;
   entity.run(version,parent,name,'module','','');
   for(const [part,source] of [['پین استیل',row],['فنر پین',row-3]])
    sql.prepare('INSERT INTO assembly_flow_inputs(version_id,parent_key,component_key,quantity,source_row) VALUES(?,?,?,2,?)').run(version,parent,'trocar:'+part,source);
   const p={recordId:'new'+size,productName:'تروکار '+size+' دوقلو',moduleName:name,totalCount:2,healthyCount:2,wasteRows:[],workDate:'1405/09/05',userId:'test',userName:'test',suppressOutput:false};
   const routes=await assemblyRouteOptions(db,p.productName);
   assert.deepEqual(routes.routes.find(r=>r.entityKey===parent).parts.sort(),['فنر پین','پین پلی کربنات'].sort());
   const preview={inputs:[],issues:[]};
   await assemblyConversionStatements(db,{...p,preview});
   assert.deepEqual(preview.inputs.map(i=>[i.catalogCode,i.requiredQty]).sort(),[['ET019',4],['ET053',4]]);
   await db.batch(await assemblyConversionStatements(db,p));
   const marker=JSON.parse(sql.prepare('SELECT details_json FROM record_operation_details WHERE record_id=?').get(p.recordId).details_json).steelMandrelPin;
   assert.deepEqual(marker,{parent,version,catalogId:pc});
   const contents=new Map([[steel,2],['spring',2]]);
   assert.deepEqual(steelMandrelContents(contents,parent,marker),new Map([[pc,2],['spring',2]]));
   assert.equal(steelMandrelContents(contents,parent,undefined),contents);
   for(const [recordId,code] of [[p.recordId,'ET053'],['old','ET018']]){
    const frozen={inputs:[],issues:[]};
    await assemblyConversionStatements(db,{...p,recordId,restored:new Map(),preview:frozen});
    assert.ok(frozen.inputs.some(i=>i.catalogCode===code&&i.requiredQty===4));
   }
   const optional=await assemblyConversionStatements(db,{...p,captureInputs:true});
   assert.ok(optional.allocations.some(i=>i.catalogItemId===pc&&i.quantity===4));
  }
  sql.exec("INSERT INTO bom_revisions(id,product_id,revision_no,status) VALUES('R3','P',3,'available')");
  sql.prepare("INSERT INTO bom_lines(id,bom_revision_id,item_name,item_code,catalog_item_id,quantity,unit) VALUES('LPC','R3','پین پلی کربنات','ET053',?,'2','عدد')").run(pc);
  sql.prepare("INSERT INTO bom_lines(id,bom_revision_id,item_name,item_code,catalog_item_id,quantity,unit) VALUES('LSP','R3','فنر پین','ET019','spring','2','عدد')").run();
  const report=await supplyForOrder(db,{id:'O3',orderCode:'DT3',productName:'تروکار 10 دوقلو',bomRevisionId:'R3',bomRevisionNo:3,targetCount:30});
  assert.ok(report.allocations.some(a=>a.itemId==='ASMOUT-new10'&&a.kind==='module'));
  sql.prepare("UPDATE inventory_catalog SET is_active=0 WHERE id=?").run(pc);
  await assert.rejects(assemblyConversionStatements(db,{recordId:'blocked',productName:'تروکار 10 دوقلو',moduleName:'ماندرن استیل سایز 10',totalCount:1,healthyCount:1,wasteRows:[],preview:{inputs:[],issues:[]}}),/ET053/);
  assert.equal(sql.prepare("SELECT current_qty FROM inventory_items WHERE id='ET018'").get().current_qty,50);
  assert.equal(sql.prepare("SELECT current_qty FROM inventory_items WHERE id='ET053'").get().current_qty,38);
 } finally {sql.close();}
});
