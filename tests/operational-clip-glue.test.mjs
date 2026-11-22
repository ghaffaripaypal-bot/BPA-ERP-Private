import assert from 'node:assert/strict';
import test from 'node:test';
import {assemblyRuntimeFixture} from './fixtures/assembly-module-runtime-api.mjs';
import {assemblyConversionStatements,importAssemblyFlow} from '../app/lib/assembly-flow.mjs';
import {washClipModule} from '../app/lib/assembly-module-wash.mjs';
import {supplyForOrder} from '../app/lib/production-supply.mjs';

const sizes=[['Large','لارج'],['Medium','مدیوم'],['XLarge','ایکس لارج']];
const operator='usr-azizi';
async function status(response,expected){assert.equal(response.status,expected,await response.clone().text());return response.json();}

async function setup(t){
 const f=assemblyRuntimeFixture();t.after(()=>f.close());
 f.sql.exec(`INSERT OR REPLACE INTO factory_users(id,username,display_name,role_title,is_active) VALUES('usr-azizi','local-operator','آزمون','کمک‌سرپرست تولید',1);
 INSERT INTO app_sessions(id,user_id,expires_at) VALUES('test-session-usr-azizi','usr-azizi',datetime('now','+1 day'));
 INSERT INTO role_permissions(id,role_title,view_id,can_view,can_record) VALUES('TEST-CLIP','کمک‌سرپرست تولید','module',1,1)
 ON CONFLICT(role_title,view_id) DO UPDATE SET can_view=1,can_record=1;
 INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES('T-C','TC','قطعه آزمون کلیپس','عدد'),('T-G','TG','ماده چسب آزمون','عدد');`);
 const rows=[{family:'clips',name:'قطعه آزمون کلیپس',quantity:40},{family:'clips',name:'ماده چسب آزمون',quantity:40}];
 const recipes=sizes.flatMap(([product,size])=>{
  f.sql.prepare("INSERT INTO products(id,code,name,family,is_active) VALUES(?,?,?,'هموکلیپس',1)").run('TEST-'+product,'TEST-'+product,'هموکلیپس '+product);
  return [['ماژول مونتاژ '+size,'قطعه آزمون کلیپس'],['ماژول چسب '+size,'ماژول مونتاژ '+size],['ماژول چسب '+size,'ماده چسب آزمون']].map(([parent,component])=>({family:'clips',parent,component,quantity:1,sourceRow:3}));
 });
 await importAssemblyFlow(f.db,{rows,recipes,cutoff:'1405/07/29',reason:'مسیر آزمون کلیپس',codeMap:{'clips:قطعه آزمون کلیپس':'TC','clips:ماده چسب آزمون':'TG'}},{id:'usr-milad-zamani',displayName:'آزمون'});
 const base=await f.payload({recordMode:'operational'});delete base.definitionRevisionId;
 const payload=(name,stage,size,n,extra={})=>({...base,productName:'هموکلیپس '+name,moduleName:'ماژول '+stage+' '+size,totalCount:n,healthyCount:n,...extra});
 const post=(p,key=crypto.randomUUID())=>f.post(p,{actor:operator,key});
 return {...f,payload,postAsOperator:post};
}

test('operational supervisor previews and records each clip size directly, isolated by size; receipt, raw consumption, edits and replay reconcile',async t=>{
 const f=await setup(t),qty=id=>f.sql.prepare('SELECT current_qty n FROM inventory_items WHERE id=?').get(id).n;
 for(const [name,size] of sizes){
  const send=(stage,n,extra)=>f.postAsOperator(f.payload(name,stage,size,n,extra));
  await status(await send('مونتاژ',4),201);
  const initial=await status(await send('چسب',1,{action:'preview-inventory'}),200);
  assert.equal(initial.preview.inputs.find(i=>i.name==='ماژول پرس '+size).availableQty,0);
  await status(await send('چسب',1),400);
  const pressed=(await status(await send('پرس',4),201)).record.id,lot='ASMOUT-'+pressed;
  const rawBefore=f.qty('قطعه آزمون کلیپس'),adhesive=f.qty('ماده چسب آزمون');
  const preview=await status(await send('چسب',2,{action:'preview-inventory'}),200);
  assert.equal(preview.ready,true);assert.equal(preview.preview.inputs.find(i=>i.name==='ماژول پرس '+size).availableQty,4);
  const key=crypto.randomUUID(),body=f.payload(name,'چسب',size,2);
  const id=(await status(await f.postAsOperator(body,key),201)).record.id;
  assert.equal((await status(await f.postAsOperator(body,key),200)).record.id,id);
  assert.equal(qty(lot),2);assert.equal(qty('ASMOUT-'+id),2);assert.equal(f.qty('ماده چسب آزمون'),adhesive-2);
  for(const [revision,n] of [[0,3],[1,1]]){
   await status(await f.post({...f.payload(name,'چسب',size,n),id,action:'update',expectedRevision:revision,reason:'اصلاح آزمایشی تعداد'}),200);
   assert.equal(qty(lot),4-n);assert.equal(qty('ASMOUT-'+id),n);assert.equal(f.qty('ماده چسب آزمون'),adhesive-n);
  }
  assert.equal(f.qty('قطعه آزمون کلیپس'),rawBefore);
  assert.equal(f.sql.prepare('SELECT count(*) n FROM assembly_module_washes').get().n,0);
  const wash={id:'W-'+pressed,itemId:lot,good:3,scrap:1,workDate:body.workDate,reason:'شستشوی اختیاری بچ آزمون'};
  await assert.rejects(washClipModule(f.db,wash,{id:operator,displayName:'آزمون'}),/کل بچ/);
 }
});

test('approved counted press inventory without wash covers only its own size, both on the form and in supply',async t=>{
 const f=await setup(t);
 const version=f.sql.prepare('SELECT id FROM assembly_flow_versions ORDER BY rowid DESC LIMIT 1').get().id;
 const key='count-baseline:test:99',stage='ماژول پرس لارج';
 f.sql.prepare("INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES('COUNT-CAT','COUNT-PRESS',?,'عدد')").run(stage);
 f.sql.prepare("INSERT INTO assembly_flow_entities(version_id,entity_key,name,family,kind,unit,catalog_id,catalog_code,stock_status) VALUES(?,?,?,'clips','module','عدد','COUNT-CAT','COUNT-PRESS','approved_count_baseline')").run(version,key,stage);
 f.sql.prepare("INSERT INTO inventory_items(id,warehouse_id,item_name,unit,catalog_item_id,item_category,current_qty,lot_number) VALUES('COUNTED-PRESS','TEST-AM',?,'عدد','COUNT-CAT','assembly_count_baseline',5,'LOT-COUNT')").run(stage);
 f.sql.prepare("INSERT INTO assembly_flow_stock_entities(item_id,version_id,entity_key) VALUES('COUNTED-PRESS',?,?)").run(version,key);
 f.stock(stage,50);
 const preview=async(name,size)=>(await status(await f.postAsOperator(f.payload(name,'چسب',size,1,{action:'preview-inventory'})),200)).preview;
 for(const [product,size] of sizes)assert.equal((await preview(product,size)).inputs.find(i=>i.name==='ماژول پرس '+size).availableQty,product==='Large'?5:0);
 const rev='TEST-REV';
 f.sql.prepare("INSERT INTO bom_revisions(id,product_id,revision_no,status) VALUES(?,'TEST-Large',1,'active')").run(rev);
 f.sql.prepare("INSERT INTO bom_lines(id,bom_revision_id,section,item_name,item_code,quantity,unit) VALUES('TEST-B',?,'قطعات','قطعه آزمون کلیپس','TC',1,'عدد')").run(rev);
 const supply=await supplyForOrder(f.db,{id:'ORD',orderCode:'ORD',productName:'هموکلیپس Large',bomRevisionId:rev,bomRevisionNo:1,targetCount:5,status:'released'});
 assert.equal(supply.allocations.find(a=>a.itemId==='COUNTED-PRESS')?.quantity,5);
 const body=f.payload('Large','چسب','لارج',2),saved=(await status(await f.postAsOperator(body),201)).record.id;
 assert.equal(f.sql.prepare("SELECT quantity FROM inventory_movements WHERE reference_no=? AND item_id='COUNTED-PRESS'").get(saved).quantity,-2);
 assert.equal((await preview('Large','لارج')).inputs.find(i=>i.name===stage).availableQty,3);
 const addendum='count-addendum:test:99';
 f.sql.prepare("INSERT INTO assembly_flow_entities(version_id,entity_key,name,family,kind,unit,catalog_id,catalog_code,stock_status) VALUES(?,?,?,'clips','module','عدد','COUNT-CAT','COUNT-PRESS','approved_count_addendum')").run(version,addendum,stage);
 f.sql.prepare("UPDATE assembly_flow_stock_entities SET entity_key=? WHERE item_id='COUNTED-PRESS'").run(addendum);
 f.sql.exec("UPDATE inventory_items SET item_category='assembly_stock_addendum' WHERE id='COUNTED-PRESS'");
 assert.equal((await preview('Large','لارج')).inputs.find(i=>i.name===stage).availableQty,3);
 const prepared=await assemblyConversionStatements(f.db,{...body,recordId:'RACE-CATEGORY',userId:operator,userName:'آزمون'});
 f.sql.exec("UPDATE inventory_items SET item_category='assembly_count_baseline' WHERE id='COUNTED-PRESS'");
 await assert.rejects(f.db.batch(prepared));
 assert.equal(f.sql.prepare("SELECT count(*) n FROM inventory_movements WHERE reference_no='RACE-CATEGORY'").get().n,0);
 assert.equal((await preview('Large','لارج')).inputs.find(i=>i.name===stage).availableQty,0);
 f.sql.exec("UPDATE inventory_items SET item_category='assembly_stock_addendum' WHERE id='COUNTED-PRESS'");
 f.sql.prepare("UPDATE inventory_catalog SET is_active=0 WHERE id='COUNT-CAT'").run();
 assert.equal((await preview('Large','لارج')).inputs.find(i=>i.name===stage).availableQty,0);
});
