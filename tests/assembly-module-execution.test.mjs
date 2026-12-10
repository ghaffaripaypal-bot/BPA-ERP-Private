import test from 'node:test';import assert from 'node:assert/strict';import {DatabaseSync} from 'node:sqlite';import {readFileSync,readdirSync} from 'node:fs';
import {readModuleDefinitions,saveModuleDefinitions} from '../app/lib/assembly-module-store.mjs';
import {planModuleExecution,readModuleReceipt,reviseModuleExecution} from '../app/lib/assembly-module-execution.mjs';
let sql;const user={id:'usr-yazdan',displayName:'آزمون'};
const db={prepare(q){let a=[];return{bind(...v){a=v;return this},async first(){return sql.prepare(q).get(...a)||null},async all(){return{results:sql.prepare(q).all(...a)}},async run(){return sql.prepare(q).run(...a)}}},async batch(ss){sql.exec('BEGIN IMMEDIATE');try{for(const s of ss)await s.run();sql.exec('COMMIT')}catch(e){sql.exec('ROLLBACK');throw e}}};
function fixture(){sql?.close();sql=new DatabaseSync(':memory:');for(const f of readdirSync(new URL('../drizzle/',import.meta.url)).filter(f=>/^\d{4}_.*\.sql$/.test(f)).sort())sql.exec(readFileSync(new URL('../drizzle/'+f,import.meta.url),'utf8'));sql.exec("INSERT INTO warehouses(id,code,name) VALUES('AM','WH-ASSEMBLY','آزمون مونتاژ')");}
function stock(name,qty,{wip=false}={}){const id=crypto.randomUUID();sql.prepare("INSERT INTO inventory_items(id,warehouse_id,item_name,unit,current_qty,item_category) VALUES(?,'AM',?,'عدد',?,?)").run(id,name,qty,wip?'assembly_module':'raw');if(wip){sql.prepare("INSERT OR IGNORE INTO assembly_flow_versions(id,manifest_hash,cutoff,reason,actor_id,actor_name) VALUES('OLD','test','1405/07/29','synthetic','test','test')").run();sql.prepare("INSERT OR IGNORE INTO assembly_flow_entities(version_id,entity_key,family,name,kind,unit,stock_status) VALUES('OLD',?,'stapler',?,'module','عدد','linked')").run('stapler:'+name,name);sql.prepare("INSERT INTO assembly_flow_stock_entities(item_id,version_id,entity_key) VALUES(?,'OLD',?)").run(id,'stapler:'+name);}return id;}
const qty=name=>sql.prepare('SELECT COALESCE(SUM(current_qty),0) n FROM inventory_items WHERE item_name=?').get(name).n;
test('explicit catalog reference consumes exact catalog identity despite a misleading legacy item name',async()=>{
 fixture();sql.exec("INSERT INTO inventory_catalog(id,code,name,base_unit,is_active) VALUES('test-exact','TEST-EXACT','قطعه انتخاب شده','عدد',1)");
 const chosen=stock('نام قدیمی موجودی',2),decoy=stock('قطعه انتخاب شده',10);sql.prepare("UPDATE inventory_items SET catalog_item_id='test-exact' WHERE id=?").run(chosen);
 const state=await readModuleDefinitions(db),modules=structuredClone(state.modules);modules.find(m=>m.name==='ربات پوشر').inputs=[{name:'قطعه انتخاب شده',catalogItemId:'test-exact',quantity:1,unit:'عدد',source:'manual'}];
 await saveModuleDefinitions(db,user,{baseRevisionId:state.revisionId,modules,reason:'انتخاب هویت دقیق قطعه'},{canManage:true,canCreate:true});
 await assert.rejects(()=>params('ربات پوشر',3).then(p=>planModuleExecution(db,user,p)),e=>e.code==='INSUFFICIENT_STOCK'&&e.details.shortages[0].available===2);
 const p=await params('ربات پوشر',2),plan=await planModuleExecution(db,user,p);await db.batch(plan.statements);
 assert.equal(sql.prepare('SELECT current_qty n FROM inventory_items WHERE id=?').get(chosen).n,0);assert.equal(sql.prepare('SELECT current_qty n FROM inventory_items WHERE id=?').get(decoy).n,10);
 const receipt=await readModuleReceipt(db,p.recordId);assert.equal(receipt.receipt.allocations[0].itemId,chosen);assert.equal(receipt.definition.inputs[0].catalogItemId,'test-exact');
});
test('selected catalog identity deactivated after plan rolls back all stock and receipt writes',async()=>{
 fixture();sql.exec("INSERT INTO inventory_catalog(id,code,name,base_unit,is_active) VALUES('test-exact','TEST-EXACT','قطعه انتخاب شده','عدد',1)");
 const chosen=stock('قطعه انتخاب شده',2);sql.prepare("UPDATE inventory_items SET catalog_item_id='test-exact' WHERE id=?").run(chosen);
 const state=await readModuleDefinitions(db);state.modules.find(m=>m.name==='ربات پوشر').inputs=[{name:'قطعه انتخاب شده',catalogItemId:'test-exact',quantity:1,unit:'عدد',source:'manual'}];await saveModuleDefinitions(db,user,{baseRevisionId:state.revisionId,modules:state.modules,reason:'آزمون همزمانی کاتالوگ'},{canManage:true,canCreate:true});
 const plan=await planModuleExecution(db,user,await params('ربات پوشر',2));sql.exec("UPDATE inventory_catalog SET is_active=0 WHERE id='test-exact'");await assert.rejects(()=>db.batch(plan.statements));assert.equal(qty('قطعه انتخاب شده'),2);assert.equal(sql.prepare('SELECT count(*) n FROM assembly_module_receipts').get().n,0);
});
async function params(name,count=10,extra={}){return {recordId:'TEST-'+crypto.randomUUID(),productName:'استپلر 60P',moduleName:name,totalCount:count,healthyCount:count,repairPendingCount:0,workDate:'1405/08/14',definitionRevisionId:(await readModuleDefinitions(db)).revisionId,...extra};}
function catalogStock(code,name,stockName,quantity){
 const id='CAT-'+code,itemId=stock(stockName,quantity);
 sql.prepare('INSERT INTO inventory_catalog(id,code,name,base_unit,is_active) VALUES(?,?,?,\'عدد\',1)').run(id,code,name);
 sql.prepare('UPDATE inventory_items SET catalog_item_id=? WHERE id=?').run(id,itemId);
 return {id,itemId};
}
test('direct raw inputs use the linked assembly route identity without confusing warehouses or unrelated codes',async()=>{
 for(const [product,moduleName,inputName,code,masterName] of [
  ['تروکار 10 دوقلو','پیش تولید ماژول 1 سایز 10','تیغ سایز 10','ET002','تیغ تروکار سایز 10'],
  ['استپلر 60P','مونتاژ هولدر فلزی فایر','هولدر کارتریج استپلر','ES009','هولدر کارتریج استپلر 60P'],
  ['استپلر 60P','ربات پوشر','تایوک','ES029','تایوک استپلر'],
 ]){
  fixture();
  const chosen=catalogStock(code,masterName,masterName,2);
  const decoy=catalogStock('OTHER-'+code,inputName,inputName,5);
  sql.exec("INSERT INTO warehouses(id,code,name) VALUES('OTHER-WH','WH-RAW','انبار دیگر')");
  sql.prepare("INSERT INTO inventory_items(id,warehouse_id,item_name,unit,current_qty,item_category,catalog_item_id) VALUES('OTHER-STOCK','OTHER-WH',?,'عدد',8,'raw',?)").run(masterName,chosen.id);
  const state=await readModuleDefinitions(db),modules=structuredClone(state.modules);
  const definition=modules.find(m=>m.name===moduleName);
  definition.inputs=[{name:inputName,quantity:1,unit:'عدد',source:'manual'}];
  sql.prepare('INSERT INTO assembly_module_revisions(id,parent_revision_id,definitions_json,reason,created_by_user_id,created_by_name) VALUES(?,?,?,?,?,?)').run('ROUTE-IDENTITY',state.revisionId,JSON.stringify(modules),'آزمون هویت مسیر',user.id,user.displayName);
  sql.exec("INSERT INTO assembly_module_head(singleton,revision_id) VALUES(1,'ROUTE-IDENTITY'); INSERT INTO assembly_flow_versions(id,manifest_hash,cutoff,reason,actor_id,actor_name) VALUES('ROUTE','route','1405/07/29','test','test','test')");
  sql.prepare("INSERT INTO assembly_flow_entities(version_id,entity_key,family,name,kind,catalog_id,catalog_code,unit,stock_status) VALUES('ROUTE',?,?,?,'raw',?,?,'عدد','linked')").run(definition.family+':'+inputName,definition.family,inputName,chosen.id,code);
  const p=await params(moduleName,2,{productName:product}),plan=await planModuleExecution(db,user,p);
  assert.equal(plan.receipt.allocations[0].itemId,chosen.itemId);
  await db.batch(plan.statements);
  assert.equal(sql.prepare('SELECT current_qty n FROM inventory_items WHERE id=?').get(chosen.itemId).n,0);
  assert.equal(sql.prepare('SELECT current_qty n FROM inventory_items WHERE id=?').get(decoy.itemId).n,5);
  assert.equal(sql.prepare("SELECT current_qty n FROM inventory_items WHERE id='OTHER-STOCK'").get().n,8);
  sql.prepare("INSERT INTO inventory_catalog(id,code,name,base_unit,is_active) VALUES(?,?,?,'عدد',1)").run('DUPLICATE',code.toLowerCase(),masterName+' تکراری');
  await assert.rejects(()=>planModuleExecution(db,user,p),e=>e.status===409&&/هویت مصوب/.test(e.message));
 }
});
test('direct hemoclip execution and its older receipt use the same component after recoding its catalog code',async()=>{
 fixture();
 const productName='هموکلیپس Large',moduleName='ماژول مونتاژ لارج',component='کلیپس لارج',catalogId='CAT-1C49E196-B';
 sql.prepare("INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES(?, 'HPA-L', ?, 'عدد')").run(catalogId,component);
 sql.prepare("INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,unit,lot_number,current_qty) VALUES('CLIP-STOCK','AM',?,?,'عدد','CLIP-PART-LOT',36)").run(catalogId,component);
 const state=await readModuleDefinitions(db),definitions=structuredClone(state.modules);
 const definition=definitions.find(module=>module.name===moduleName);
 definition.inputs=[{name:component,quantity:6,unit:'عدد',source:'manual'}];
 sql.prepare('INSERT INTO assembly_module_revisions(id,parent_revision_id,definitions_json,reason,created_by_user_id,created_by_name) VALUES(?,?,?,?,?,?)')
  .run('CLIP-DIRECT',state.revisionId,JSON.stringify(definitions),'آزمون هویت همان کلیپس',user.id,user.displayName);
 sql.exec("INSERT INTO assembly_module_head(singleton,revision_id) VALUES(1,'CLIP-DIRECT'); INSERT INTO assembly_flow_versions(id,manifest_hash,cutoff,reason,actor_id,actor_name) VALUES('CLIP-ROUTE','clip','1405/07/29','test','test','test')");
 sql.prepare("INSERT INTO assembly_flow_entities(version_id,entity_key,family,name,kind,catalog_id,catalog_code,unit,stock_status) VALUES('CLIP-ROUTE',?,'clips',?,'raw',?,'HPA-L','عدد','linked')")
  .run('clips:'+component,component,catalogId);
 const p=await params(moduleName,2,{productName});
 await db.batch((await planModuleExecution(db,user,p)).statements);
 const before=await readModuleReceipt(db,p.recordId);
 assert.equal(before.receipt.approvedRawIdentities[0].code,'HPA-L');
 sql.exec(`UPDATE inventory_catalog SET code='EC002' WHERE id='CAT-1C49E196-B';
   INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES('FINISHED','HPA-L','هموکلیپس Large','عدد');
   INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,unit,lot_number,current_qty)
    VALUES('FINISHED-STOCK','AM','FINISHED','هموکلیپس Large','عدد','FINISHED-LOT',50)`);
 const record={id:p.recordId,module_name:moduleName,product_name:productName,activity_type:'production',record_mode:'statistics_only',total_count:2,healthy_count:2,work_date:p.workDate};
 await db.batch(await reviseModuleExecution(db,user,record,{...record,total_count:1,healthy_count:1},[]));
 const revised=await readModuleReceipt(db,p.recordId);
 assert.equal(revised.receipt.approvedRawIdentities[0].code,'HPA-L');
 assert.deepEqual(revised.receipt.allocations.map(item=>[item.catalogItemId,item.quantity,item.lot]),[[catalogId,6,'CLIP-PART-LOT']]);
 const next=await planModuleExecution(db,user,await params(moduleName,2,{productName}));
 assert.equal(next.receipt.approvedRawIdentities[0].code,'EC002');
 assert.deepEqual(next.receipt.allocations.map(item=>[item.catalogItemId,item.quantity,item.lot]),[[catalogId,12,'CLIP-PART-LOT']]);
 await db.batch(next.statements);
 assert.equal(sql.prepare("SELECT current_qty n FROM inventory_items WHERE id='CLIP-STOCK'").get().n,18);
 assert.equal(sql.prepare("SELECT current_qty n FROM inventory_items WHERE id='FINISHED-STOCK'").get().n,50);
 assert.equal(sql.prepare("SELECT catalog_code FROM assembly_flow_entities WHERE version_id='CLIP-ROUTE'").get().catalog_code,'HPA-L');
});

test('mandrel direct plans use the approved spring identity and do not consume same-name legacy stock',async()=>{
 fixture();const approved=catalogStock('ET022','فنر کلید سایز 5-10-12','فنر کلید',9),wrong=catalogStock('ITM-55B210CF','فنر کلید','فنر کلید',9),bottom=catalogStock('ET020','فنر وسط سایز 5-10-12','فنر وسط',8);
 const state=await readModuleDefinitions(db),modules=structuredClone(state.modules);
 for(const name of ['ماندرن پلی کربنات سایز 5','ماندرن استیل سایز 5','ماندرن سایز 10','ماندرن استیل سایز 10','ماندرن سایز 12','ماندرن استیل سایز 12'])modules.find(m=>m.name===name).inputs=[{name:'فنر کلید',quantity:1,unit:'عدد',source:'manual'},{name:name.endsWith('5')?'فنر کف بلند':'فنر کف کوتاه',quantity:1,unit:'عدد',source:'manual'}];
 sql.prepare('INSERT INTO assembly_module_revisions(id,parent_revision_id,definitions_json,reason,created_by_user_id,created_by_name) VALUES(?,?,?,?,?,?)').run('MANDREL-FIXTURE',state.revisionId,JSON.stringify(modules),'آزمون هویت فنر مصوب',user.id,user.displayName);
 sql.exec("INSERT INTO assembly_module_head(singleton,revision_id) VALUES(1,'MANDREL-FIXTURE')");
 for(const [size,name] of [[5,'ماندرن پلی کربنات سایز 5'],[5,'ماندرن استیل سایز 5'],[10,'ماندرن سایز 10'],[10,'ماندرن استیل سایز 10'],[12,'ماندرن سایز 12'],[12,'ماندرن استیل سایز 12']]){
  const p=await params(name,1,{productName:'تروکار '+size+' دوقلو'+(name.includes('استیل')?' استیل':'')}),plan=await planModuleExecution(db,user,p);assert.equal(plan.receipt.allocations.find(a=>a.name==='فنر کلید').itemId,approved.itemId);
  assert.equal(plan.receipt.allocations.find(a=>a.name===(size===5?'فنر کف بلند':'فنر کف کوتاه')).itemId,bottom.itemId);
  await db.batch(plan.statements);
 }
 assert.equal(sql.prepare('SELECT current_qty n FROM inventory_items WHERE id=?').get(wrong.itemId).n,9);
});
test('mandrel explicit catalog identity remains authoritative',async()=>{
 fixture();const approved=catalogStock('ET022','فنر کلید سایز 5-10-12','فنر کلید واقعی',3),explicit=catalogStock('ITM-55B210CF','فنر کلید','فنر کلید',2);
 const state=await readModuleDefinitions(db),modules=structuredClone(state.modules);modules.find(m=>m.name==='ماندرن سایز 10').inputs=[{name:'فنر کلید',catalogItemId:explicit.id,quantity:1,unit:'عدد',source:'manual'}];
 sql.prepare('INSERT INTO assembly_module_revisions(id,parent_revision_id,definitions_json,reason,created_by_user_id,created_by_name) VALUES(?,?,?,?,?,?)').run('EXPLICIT-MANDREL',state.revisionId,JSON.stringify(modules),'آزمون انتخاب صریح',user.id,user.displayName);sql.exec("INSERT INTO assembly_module_head(singleton,revision_id) VALUES(1,'EXPLICIT-MANDREL')");
 const p=await params('ماندرن سایز 10',1,{productName:'تروکار 10 دوقلو'}),plan=await planModuleExecution(db,user,p);assert.equal(plan.receipt.allocations[0].itemId,explicit.itemId);await db.batch(plan.statements);assert.equal(sql.prepare('SELECT current_qty n FROM inventory_items WHERE id=?').get(approved.itemId).n,3);
});
test('mandrel missing or duplicate approved spring master fails closed without using namesake stock',async()=>{
 for(const duplicate of [false,true]){fixture();const legacy=catalogStock('ITM-55B210CF','فنر کلید','فنر کلید',9);if(duplicate){catalogStock('ET022','فنر کلید واقعی','فنر کلید واقعی',3);catalogStock('et022','فنر دوم','فنر دوم',3);}
  const state=await readModuleDefinitions(db),modules=structuredClone(state.modules);modules.find(m=>m.name==='ماندرن سایز 10').inputs=[{name:'فنر کلید',quantity:1,unit:'عدد',source:'manual'}];
  sql.prepare('INSERT INTO assembly_module_revisions(id,parent_revision_id,definitions_json,reason,created_by_user_id,created_by_name) VALUES(?,?,?,?,?,?)').run('MISSING-SPRING',state.revisionId,JSON.stringify(modules),'آزمون نبود کد مصوب',user.id,user.displayName);sql.exec("INSERT INTO assembly_module_head(singleton,revision_id) VALUES(1,'MISSING-SPRING')");
  await assert.rejects(()=>params('ماندرن سایز 10',1,{productName:'تروکار 10 دوقلو'}).then(p=>planModuleExecution(db,user,p)),e=>e.status===409);assert.equal(sql.prepare('SELECT current_qty n FROM inventory_items WHERE id=?').get(legacy.itemId).n,9);
 }
});
test('mandrel approved springs reject incompatible units before matching namesakes',async()=>{
 fixture();catalogStock('ET022','فنر کلید سایز 5-10-12','فنر کلید',9);catalogStock('ET020','فنر وسط سایز 5-10-12','فنر وسط',9);
 const state=await readModuleDefinitions(db),modules=structuredClone(state.modules),names=['ماندرن پلی کربنات سایز 5','ماندرن استیل سایز 5','ماندرن سایز 10','ماندرن استیل سایز 10','ماندرن سایز 12','ماندرن استیل سایز 12'];
 for(const name of names)modules.find(m=>m.name===name).inputs=[{name:'فنر کلید',quantity:1,unit:'رول',source:'manual'}];
 sql.prepare('INSERT INTO assembly_module_revisions(id,parent_revision_id,definitions_json,reason,created_by_user_id,created_by_name) VALUES(?,?,?,?,?,?)').run('BAD-SPRING-UNIT',state.revisionId,JSON.stringify(modules),'آزمون واحد نامعتبر',user.id,user.displayName);sql.exec("INSERT INTO assembly_module_head(singleton,revision_id) VALUES(1,'BAD-SPRING-UNIT')");
 for(const name of names){const size=/سایز (5|10|12)/.exec(name)[1];await assert.rejects(()=>params(name,1,{productName:'تروکار '+size+' دوقلو'+(name.includes('استیل')?' استیل':'')}).then(p=>planModuleExecution(db,user,p)),/واحد|هویت/);}
 modules.find(m=>m.name==='ماندرن پلی کربنات سایز 5').inputs=[{name:'فنر کف بلند',quantity:1,unit:'رول',source:'manual'}];sql.prepare('INSERT INTO assembly_module_revisions(id,parent_revision_id,definitions_json,reason,created_by_user_id,created_by_name) VALUES(?,?,?,?,?,?)').run('BAD-BOTTOM-UNIT','BAD-SPRING-UNIT',JSON.stringify(modules),'آزمون واحد نامعتبر',user.id,user.displayName);sql.exec("UPDATE assembly_module_head SET revision_id='BAD-BOTTOM-UNIT'");
 await assert.rejects(()=>params('ماندرن پلی کربنات سایز 5',1,{productName:'تروکار 5 دوقلو'}).then(p=>planModuleExecution(db,user,p)),/واحد|هویت/);
});
test('approved ES018 supplies the final rivet pin without substituting for the side-riveted WIP',async()=>{
 fixture();
 const raw=catalogStock('ES018','پرچ بغل','پین بغل',1180);
 stock('مونتاژ هولدر فلزی محصول نهایی',1,{wip:true});
 const p=await params('پرچ نهایی هولدر و فک فلزی',1);
 await assert.rejects(()=>planModuleExecution(db,user,p),error=>{
  assert.equal(error.code,'INSUFFICIENT_STOCK');
  assert.deepEqual(error.details.shortages.map(s=>s.name),['پرچ بغل']);
  return true;
 });
 stock('پرچ بغل',1,{wip:true});
 const plan=await planModuleExecution(db,user,p);
 assert.equal(plan.previewInputs.find(input=>input.name==='پین پرچ کارتریج').availableQty,1180);
 await db.batch(plan.statements);
 assert.equal((await readModuleReceipt(db,p.recordId)).receipt.allocations.find(a=>a.name==='پین پرچ کارتریج').itemId,raw.itemId);
 assert.equal(qty('پین بغل'),1178);
});
test('final stapler rivet shortage explains the raw and processed balances even under one catalog id',async()=>{
 fixture();
 const raw=catalogStock('ES018','پرچ بغل','پین بغل',5962);
 const side=stock('پرچ بغل',52,{wip:true});
 sql.prepare('UPDATE inventory_items SET catalog_item_id=? WHERE id=?').run(raw.id,side);
 stock('مونتاژ هولدر فلزی محصول نهایی',245,{wip:true});
 const p=await params('پرچ نهایی هولدر و فک فلزی',245);
 await assert.rejects(planModuleExecution(db,user,p),error=>{
  assert.equal(error.code,'INSUFFICIENT_STOCK');
  assert.deepEqual(error.details.shortages.map(s=>[s.name,s.required,s.available,s.shortage]),[['پرچ بغل',245,52,193]]);
  assert.deepEqual(error.details.previewInputs.map(i=>[i.name,i.requiredQty,i.availableQty]).sort(),[
   ['مونتاژ هولدر فلزی محصول نهایی',245,245],['پرچ بغل',245,52],['پین پرچ کارتریج',490,5962],
  ].sort());
  assert.match(error.message,/پین خام ES018 مصرف جداگانه دارد/);
  return true;
 });
 assert.equal(sql.prepare('SELECT SUM(current_qty) AS n FROM inventory_items WHERE catalog_item_id=?').get(raw.id).n,6014);
});
test('approved identity does not override explicit catalog choice or widen a contextual approval to another parent',async()=>{
 fixture();
 const approved=catalogStock('ES018','پرچ بغل','پین بغل',1180);
 const explicit=catalogStock('TEST-EXPLICIT','پین پرچ کارتریج','پین منتخب',2);
 const spring=catalogStock('ET020','فنر وسط سایز 5-10-12','فنر کف',7);
 const state=await readModuleDefinitions(db),modules=structuredClone(state.modules);
 modules.find(m=>m.name==='پرچ نهایی هولدر و فک فلزی').inputs=[{name:'پین پرچ کارتریج',catalogItemId:explicit.id,quantity:2,unit:'عدد',source:'manual'}];
 for(const parent of ['ماندرن سایز 10','پرس التراسونیک سایز 10 - ولو یک تکه']){
  modules.find(m=>m.name===parent).inputs=[{name:'فنر کف کوتاه',quantity:1,unit:'عدد',source:'manual'}];
 }
 // Model an existing source revision. The editor correctly rejects adding a new unlinked part.
 sql.prepare('INSERT INTO assembly_module_revisions(id,parent_revision_id,definitions_json,reason,created_by_user_id,created_by_name) VALUES(?,?,?,?,?,?)')
  .run('SOURCE-FIXTURE',state.revisionId,JSON.stringify(modules),'آزمون دامنهٔ هویت مصوب',user.id,user.displayName);
 sql.exec("INSERT INTO assembly_module_head(singleton,revision_id) VALUES(1,'SOURCE-FIXTURE')");
 const explicitPlan=await planModuleExecution(db,user,await params('پرچ نهایی هولدر و فک فلزی',1));
 assert.equal(explicitPlan.receipt.allocations[0].itemId,explicit.itemId);
 assert.notEqual(explicitPlan.receipt.allocations[0].itemId,approved.itemId);
 const allowed=await planModuleExecution(db,user,await params('ماندرن سایز 10',1,{productName:'تروکار 10'}));
 assert.equal(allowed.receipt.allocations[0].itemId,spring.itemId);
 const blocked=await params('پرس التراسونیک سایز 10 - ولو یک تکه',1,{productName:'تروکار 10'});
 await assert.rejects(()=>planModuleExecution(db,user,blocked),error=>error.code==='INSUFFICIENT_STOCK'&&error.details.shortages[0].available===0);
});
test('historical revisions keep their prior raw lookup and new revisions retain the exact approved identity',async()=>{
 for(const originallyApproved of [false,true]){
  fixture();
  const approved=originallyApproved?catalogStock('ES018','پرچ بغل','پین بغل',10):null;
  const legacy=stock('پین پرچ کارتریج',10);
  stock('پرچ بغل',2,{wip:true});
  stock('مونتاژ هولدر فلزی محصول نهایی',2,{wip:true});
  const p=await params('پرچ نهایی هولدر و فک فلزی',2);
  await db.batch((await planModuleExecution(db,user,p)).statements);
  if(!approved)catalogStock('ES018','پرچ بغل','پین بغل',10);
  const expectedItem=approved?.itemId||legacy;
  const beforeReceipt=await readModuleReceipt(db,p.recordId);
  assert.equal(Boolean(beforeReceipt.receipt.approvedRawIdentities),originallyApproved);
  const record={id:p.recordId,module_name:p.moduleName,product_name:p.productName,activity_type:'production',record_mode:'statistics_only',total_count:2,healthy_count:2,work_date:p.workDate};
  const after={...record,total_count:1,healthy_count:1};
  const revised=await reviseModuleExecution(db,user,record,after,[]);
  if(originallyApproved){
   catalogStock('es018','همنام آزمون','موجودی اشتباه',100);
   await assert.rejects(()=>db.batch(revised));
   assert.equal((await readModuleReceipt(db,p.recordId)).revision_no,1);
   sql.exec("UPDATE inventory_catalog SET is_active=0 WHERE code='es018'");
  }
  await db.batch(revised);
  const receipt=await readModuleReceipt(db,p.recordId);
  assert.equal(receipt.revision_no,2);
  assert.equal(receipt.receipt.allocations.find(a=>a.name==='پین پرچ کارتریج').itemId,expectedItem);
  assert.equal(qty('پین بغل'),originallyApproved?8:10);
  assert.equal(qty('پین پرچ کارتریج'),originallyApproved?10:8);
 }
});
test('pusher then needle consumes direct stock exactly once and creates WIP/immutable receipt',async()=>{fixture();for(const [name,n] of [['کارتریج استپلر',10],['پوشر زرد',150],['پوشر نارنجی',150],['منگنه استپلر سایز 3',300],['منگنه استپلر سایز 3.5',300],['منگنه استپلر سایز 4',300]])stock(name,n);
 const p=await params('ربات پوشر');await db.batch((await planModuleExecution(db,user,p)).statements);assert.equal(qty('ربات پوشر'),10);assert.equal(qty('پوشر زرد'),0);assert.equal(qty('کارتریج استپلر'),0);
 const n=await params('ربات سوزن');await db.batch((await planModuleExecution(db,user,n)).statements);assert.equal(qty('ربات پوشر'),0);assert.equal(qty('ربات سوزن'),10);assert.equal(qty('پوشر زرد'),0);assert.equal(sql.prepare("SELECT COUNT(*) n FROM inventory_movements WHERE item_name='کارتریج استپلر'").get().n,1);
 assert.equal((await readModuleReceipt(db,n.recordId)).definition.name,'ربات سوزن');assert.throws(()=>sql.exec('DELETE FROM assembly_module_receipts'));
});
test('yellow pusher shortage is exact and rejects entire plan; no stock/receipt/output change',async()=>{fixture();stock('کارتریج استپلر',10);stock('پوشر زرد',149);stock('پوشر نارنجی',150);const p=await params('ربات پوشر');await assert.rejects(()=>planModuleExecution(db,user,p),e=>e.status===422&&e.code==='INSUFFICIENT_STOCK'&&e.details.shortages[0].shortage===1&&e.details.shortages[0].available===149);assert.equal(qty('کارتریج استپلر'),10);assert.equal(qty('ربات پوشر'),0);assert.equal(sql.prepare('SELECT count(*) n FROM assembly_module_receipts').get().n,0);});
test('edited aliases share one allocation budget and two uses of one reusable item keep exact claim capacity',async()=>{fixture();stock('پوشر زرد',20);const state=await readModuleDefinitions(db),modules=structuredClone(state.modules);modules.find(m=>m.name==='ربات پوشر').inputs=[{name:'پوشر سه دندانه چپ',quantity:1,unit:'عدد',source:'manual'},{name:'پوشر زرد',quantity:1,unit:'عدد',source:'manual'}];await saveModuleDefinitions(db,user,{baseRevisionId:state.revisionId,modules,reason:'دو ورودی با نام معادل برای آزمون'},{canManage:true,canCreate:true});
 const ordinary=await params('ربات پوشر');
 await assert.rejects(planModuleExecution(db,user,{...ordinary,totalCount:25,healthyCount:25}),error=>{
  assert.equal(error.code,'INSUFFICIENT_STOCK');
  assert.deepEqual(error.details.shortages.map(line=>[line.available,line.shortage]),[[20,5],[0,25]]);
  return true;
 });
 assert.equal(qty('پوشر زرد'),20);
 await db.batch((await planModuleExecution(db,user,ordinary)).statements);assert.equal(qty('پوشر زرد'),0);
 fixture();stock('مونتاژ هولدر فلزی فایر',20,{wip:true});stock('ربات سوزن',10,{wip:true});stock('فنر کارتریج',20);stock('اسلایدر',10);const d=await params('دمونتاژ کارتریج',20);await db.batch((await planModuleExecution(db,user,d)).statements);const holder=(await readModuleReceipt(db,d.recordId)).receipt.outputs[0].itemId,current=await readModuleDefinitions(db),edited=structuredClone(current.modules);edited.find(m=>m.name==='مونتاژ هولدر فلزی محصول نهایی').inputs.find(i=>i.name==='هولدر کارتریج استپلر').quantity=1;await saveModuleDefinitions(db,user,{baseRevisionId:current.revisionId,modules:edited,reason:'ویرایش صریح ضریب در تنظیمات برای آزمون'},{canManage:true,canCreate:true});await db.batch((await planModuleExecution(db,user,await params('مونتاژ هولدر فلزی محصول نهایی',10,{reusableHolderItemId:holder}))).statements);assert.equal(qty('هولدر کارتریج استپلر'),0);assert.equal(sql.prepare('SELECT SUM(quantity) n FROM assembly_module_reuse_claims WHERE item_id=?').get(holder).n,20);
});
test('concurrent plans cannot overspend same stock, definition change after planning rolls back',async()=>{fixture();stock('کارتریج استپلر',10);stock('پوشر زرد',150);stock('پوشر نارنجی',150);const p=await params('ربات پوشر'),a=await planModuleExecution(db,user,p),b=await planModuleExecution(db,user,await params('ربات پوشر'));await db.batch(a.statements);await assert.rejects(()=>db.batch(b.statements));assert.equal(qty('ربات پوشر'),10);
 fixture();stock('کارتریج استپلر',10);stock('پوشر زرد',150);stock('پوشر نارنجی',150);const plan=await planModuleExecution(db,user,await params('ربات پوشر')),d=await readModuleDefinitions(db);await saveModuleDefinitions(db,user,{baseRevisionId:d.revisionId,modules:d.modules,reason:'تغییر نسخه آزمایشی'},{canManage:true,canCreate:true});await assert.rejects(()=>db.batch(plan.statements));assert.equal(qty('کارتریج استپلر'),10);assert.equal(qty('ربات پوشر'),0);
});
test('omitted revision, wrong product module and client optional flag never bypass strict stock rules',async()=>{fixture();for(const extra of [{definitionRevisionId:''},{productName:'تروکار 12'},{inventoryPolicy:'if_available'}])await assert.rejects(()=>params('ربات پوشر',10,extra).then(p=>planModuleExecution(db,user,p)));});
test('fire QC refers to real holder and jaw with healthy/rework counts and never consumes; lock QC uses healthy only',async()=>{fixture();const holder=stock('مونتاژ هولدر فلزی فایر',10,{wip:true}),jaw=stock('مونتاژ فک فلزی',10,{wip:true});const p=await params('QC فایر',10,{healthyCount:8,repairPendingCount:2,referenceSources:[{name:'مونتاژ هولدر فلزی فایر',itemId:holder},{name:'مونتاژ فک فلزی',itemId:jaw}]});await db.batch((await planModuleExecution(db,user,p)).statements);assert.equal(qty('مونتاژ هولدر فلزی فایر'),10);assert.equal(qty('مونتاژ فک فلزی'),10);assert.equal(sql.prepare('SELECT count(*) n FROM inventory_movements').get().n,0);assert.equal((await readModuleReceipt(db,p.recordId)).receipt.repairPendingCount,2);
 const lock=await params('QC قفل',8,{referenceSources:[{name:'ماژول فایر',recordId:p.recordId}]});await db.batch((await planModuleExecution(db,user,lock)).statements);await assert.rejects(()=>planModuleExecution(db,user,{...lock,recordId:'bad',totalCount:9,healthyCount:9}));assert.equal(sql.prepare('SELECT count(*) n FROM inventory_movements').get().n,0);
});
test('dismantling returns only real metal holder; later reassembly consumes fresh direct parts once',async()=>{fixture();stock('مونتاژ هولدر فلزی فایر',10,{wip:true});stock('ربات سوزن',10,{wip:true});stock('اسلایدر',10);stock('کارتریج استپلر',99);const p=await params('دمونتاژ کارتریج');await db.batch((await planModuleExecution(db,user,p)).statements);assert.equal(qty('مونتاژ هولدر فلزی فایر'),0);assert.equal(qty('هولدر کارتریج استپلر'),10);assert.equal(qty('کارتریج استپلر'),99);await assert.rejects(()=>params('دمونتاژ کارتریج').then(p=>planModuleExecution(db,user,p)),e=>e.code==='INSUFFICIENT_STOCK');
 const next=await params('مونتاژ هولدر فلزی فایر');await db.batch((await planModuleExecution(db,user,next)).statements);assert.equal(qty('هولدر کارتریج استپلر'),0);assert.equal(qty('اسلایدر'),0);assert.equal(qty('ربات سوزن'),0);assert.equal(qty('کارتریج استپلر'),99);assert.equal(qty('مونتاژ هولدر فلزی فایر'),10);
});
test('edit and cancel preserve snapshot and signed ledger; note-only edit does not reconsume',async()=>{fixture();const cartridge=stock('کارتریج استپلر',20);stock('پوشر زرد',300);stock('پوشر نارنجی',300);const p=await params('ربات پوشر');await db.batch((await planModuleExecution(db,user,p)).statements);
 const before={id:p.recordId,module_name:p.moduleName,product_name:p.productName,activity_type:'production',record_mode:'statistics_only',total_count:10,healthy_count:10,work_date:p.workDate};
 const d=await readModuleDefinitions(db);d.modules.find(m=>m.name==='ربات پوشر').inputs.find(i=>i.name==='کارتریج استپلر').quantity=3;await saveModuleDefinitions(db,user,{baseRevisionId:d.revisionId,modules:d.modules,reason:'تغییر دستور برای ثبت بعدی'},{canManage:true,canCreate:true});
 await db.batch(await reviseModuleExecution(db,user,before,{...before,notes:'note'},[]));assert.equal(sql.prepare('SELECT count(*) n FROM assembly_module_receipts').get().n,1);
 const after={...before,total_count:5,healthy_count:5};await db.batch(await reviseModuleExecution(db,user,before,after,[]));assert.equal(qty('کارتریج استپلر'),15);assert.equal(qty('ربات پوشر'),5);assert.equal((await readModuleReceipt(db,p.recordId)).definition.inputs.find(i=>i.name==='کارتریج استپلر').quantity,1);
 const signed=()=>sql.prepare("SELECT COALESCE(SUM(CASE WHEN movement_type='production_consume' THEN -abs(quantity) WHEN movement_type='production_output' THEN abs(quantity) ELSE quantity END),0) n FROM inventory_movements WHERE item_id=?").get(cartridge).n;
 assert.equal(signed(),-5);await db.batch(await reviseModuleExecution(db,user,after,after,[],{cancel:true}));assert.equal(qty('کارتریج استپلر'),20);assert.equal(qty('ربات پوشر'),0);assert.equal(signed(),0);
});
test('positive-quantity warehouse out prevents edit and cancel of spent output atomically',async()=>{fixture();stock('کارتریج استپلر',10);stock('پوشر زرد',150);stock('پوشر نارنجی',150);const p=await params('ربات پوشر');await db.batch((await planModuleExecution(db,user,p)).statements);const receipt=await readModuleReceipt(db,p.recordId),id=receipt.receipt.outputs[0].itemId;
 sql.prepare("INSERT INTO inventory_movements(id,movement_type,warehouse_id,item_id,item_name,unit,quantity,movement_date,reference_no,created_by_user_id,created_by_name) VALUES('OUT','out','AM',?,'ربات پوشر','عدد',1,'1405/08/14','OTHER','test','test')").run(id);sql.prepare('UPDATE inventory_items SET current_qty=current_qty-1 WHERE id=?').run(id);
 const before={id:p.recordId,module_name:p.moduleName,product_name:p.productName,activity_type:'production',record_mode:'statistics_only',total_count:10,healthy_count:10,work_date:p.workDate};for(const cancel of [false,true])await assert.rejects(()=>reviseModuleExecution(db,user,before,{...before,total_count:5,healthy_count:5},[],{cancel}),e=>e.code==='MODULE_OUTPUT_IN_USE');assert.equal(qty('کارتریج استپلر'),0);assert.equal(qty('ربات پوشر'),9);assert.equal((await readModuleReceipt(db,p.recordId)).revision_no,1);
});
test('final reassembly claims real dismantled holder once while the BOM raw-holder coefficient stays zero',async()=>{fixture();stock('ربات سوزن',20,{wip:true});stock('فنر کارتریج',40);stock('اسلایدر',20);const missing=await params('مونتاژ هولدر فلزی محصول نهایی');await assert.rejects(()=>planModuleExecution(db,user,missing));
 stock('مونتاژ هولدر فلزی فایر',10,{wip:true});const dismantle=await params('دمونتاژ کارتریج');await db.batch((await planModuleExecution(db,user,dismantle)).statements);const holder=(await readModuleReceipt(db,dismantle.recordId)).receipt.outputs[0].itemId;
 const p=await params('مونتاژ هولدر فلزی محصول نهایی',10,{reusableHolderItemId:holder});await db.batch((await planModuleExecution(db,user,p)).statements);assert.equal(qty('هولدر کارتریج استپلر'),0);assert.equal(qty('مونتاژ هولدر فلزی محصول نهایی'),10);assert.equal((await readModuleReceipt(db,p.recordId)).definition.inputs.find(i=>i.name==='هولدر کارتریج استپلر').quantity,0);
 await assert.rejects(()=>planModuleExecution(db,user,{...p,recordId:'REUSE-AGAIN'}));assert.equal(qty('ربات سوزن'),10);assert.equal(qty('مونتاژ هولدر فلزی محصول نهایی'),10);
 sql.prepare('UPDATE inventory_items SET current_qty=current_qty+10 WHERE id=?').run(holder);await assert.rejects(()=>planModuleExecution(db,user,{...p,recordId:'FORGED-RETURN'}),e=>e.code==='INSUFFICIENT_STOCK');
});
test('reusable custody races fire/final atomically and preserves repair ownership and compensation capacity',async()=>{fixture();stock('ربات سوزن',30,{wip:true});stock('فنر کارتریج',60);stock('اسلایدر',30);stock('مونتاژ هولدر فلزی فایر',10,{wip:true});const d=await params('دمونتاژ کارتریج');await db.batch((await planModuleExecution(db,user,d)).statements);const holder=(await readModuleReceipt(db,d.recordId)).receipt.outputs[0].itemId;
 const p=await params('مونتاژ هولدر فلزی محصول نهایی',10,{healthyCount:8,repairPendingCount:2,reusableHolderItemId:holder}),final=await planModuleExecution(db,user,p),fire=await planModuleExecution(db,user,await params('مونتاژ هولدر فلزی فایر'));await db.batch(final.statements);await assert.rejects(()=>db.batch(fire.statements));assert.equal(qty('هولدر کارتریج استپلر'),0);
 const r=await readModuleReceipt(db,p.recordId);assert.equal(r.receipt.outputs.find(o=>o.disposition==='wip').quantity,8);assert.equal(r.receipt.outputs.find(o=>o.disposition==='repair').quantity,2);assert.equal(r.receipt.allocations.find(a=>a.kind==='reuse_custody').quantity,10);
 const before={id:p.recordId,module_name:p.moduleName,product_name:p.productName,activity_type:'production',record_mode:'statistics_only',total_count:10,healthy_count:8,work_date:p.workDate};await db.batch(await reviseModuleExecution(db,user,before,before,[],{cancel:true}));assert.equal(qty('هولدر کارتریج استپلر'),10);assert.equal(sql.prepare('SELECT sum(quantity) n FROM assembly_module_reuse_claims WHERE item_id=?').get(holder).n,0);
 const retried=await planModuleExecution(db,user,await params('مونتاژ هولدر فلزی محصول نهایی',10,{reusableHolderItemId:holder}));await assert.rejects(()=>db.batch([...retried.statements,db.prepare("SELECT json('FAIL')")]));assert.equal(qty('هولدر کارتریج استپلر'),10);assert.equal(sql.prepare('SELECT sum(quantity) n FROM assembly_module_reuse_claims WHERE item_id=?').get(holder).n,0);
});
test('generic out then adjust back does not revive the original dismantle entitlement',async()=>{fixture();stock('ربات سوزن',10,{wip:true});stock('فنر کارتریج',20);stock('اسلایدر',10);stock('مونتاژ هولدر فلزی فایر',10,{wip:true});const d=await params('دمونتاژ کارتریج');await db.batch((await planModuleExecution(db,user,d)).statements);const holder=(await readModuleReceipt(db,d.recordId)).receipt.outputs[0].itemId;
 for(const [id,type,q] of [['EXTERNAL','out',10],['RETURN','adjust',10]])sql.prepare("INSERT INTO inventory_movements(id,movement_type,warehouse_id,item_id,item_name,unit,quantity,movement_date,reference_no,created_by_user_id,created_by_name) VALUES(?,?,'AM',?,'هولدر کارتریج استپلر','عدد',?,'1405/08/14','manual','test','test')").run(id,type,holder,q);
 await assert.rejects(()=>params('مونتاژ هولدر فلزی محصول نهایی',10,{reusableHolderItemId:holder}).then(p=>planModuleExecution(db,user,p)),e=>e.code==='INSUFFICIENT_STOCK');
});
test('QC fire referenced by lock cannot reduce its healthy result or be cancelled despite having no output rows',async()=>{fixture();const holder=stock('مونتاژ هولدر فلزی فایر',10,{wip:true}),jaw=stock('مونتاژ فک فلزی',10,{wip:true});const p=await params('QC فایر',10,{healthyCount:8,repairPendingCount:2,referenceSources:[{name:'مونتاژ هولدر فلزی فایر',itemId:holder},{name:'مونتاژ فک فلزی',itemId:jaw}]});await db.batch((await planModuleExecution(db,user,p)).statements);await db.batch((await planModuleExecution(db,user,await params('QC قفل',8,{referenceSources:[{name:'ماژول فایر',recordId:p.recordId}]}))).statements);
 const before={id:p.recordId,module_name:p.moduleName,product_name:p.productName,activity_type:'production',record_mode:'statistics_only',total_count:10,healthy_count:8,work_date:p.workDate};for(const cancel of [false,true])await assert.rejects(()=>reviseModuleExecution(db,user,before,{...before,total_count:10,healthy_count:1},[],{cancel}),e=>e.status===409);assert.equal((await readModuleReceipt(db,p.recordId)).revision_no,1);
});
test('side rivet stocks the approved WIP separately and final riveting can allocate proven old and new outputs together',async()=>{
 fixture();
 const pin=catalogStock('ES018','پین پرچ بغل','پین پرچ بغل',30);
 stock('مونتاژ فک فلزی',2,{wip:true});
 stock('مونتاژ هولدر فلزی محصول نهایی',3,{wip:true});
 const legacy=stock('پرچ بغل',1,{wip:true});
 sql.prepare('UPDATE inventory_items SET catalog_item_id=? WHERE id=?').run(pin.id,legacy);
 const side=await params('پرچ بغل',2);
 await assert.rejects(planModuleExecution(db,user,side),/WIP-STP-SIDE-RIVET/);
 sql.exec("INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES('NEW-SIDE','WIP-STP-SIDE-RIVET','پرچ بغل آماده','عدد')");
 const produce=await planModuleExecution(db,user,side);await db.batch(produce.statements);
 const row=sql.prepare("SELECT id,item_name,current_qty FROM inventory_items WHERE catalog_item_id='NEW-SIDE'").get();
 assert.equal(row.item_name,'پرچ بغل آماده');assert.equal(row.current_qty,2);
 const final=await params('پرچ نهایی هولدر و فک فلزی',3);
 const consume=await planModuleExecution(db,user,final);await db.batch(consume.statements);
 assert.equal(sql.prepare('SELECT current_qty FROM inventory_items WHERE id=?').get(legacy).current_qty,0);
 assert.equal(sql.prepare('SELECT current_qty FROM inventory_items WHERE id=?').get(row.id).current_qty,0);
 assert.equal(sql.prepare('SELECT current_qty FROM inventory_items WHERE id=?').get(pin.itemId).current_qty,20);
 const posted={id:final.recordId,module_name:final.moduleName,product_name:final.productName,activity_type:'production',record_mode:'statistics_only',total_count:3,healthy_count:3,work_date:final.workDate};
 await db.batch(await reviseModuleExecution(db,user,posted,posted,[],{cancel:true}));
 const physicalQty=id=>sql.prepare('SELECT current_qty FROM inventory_items WHERE id=?').get(id).current_qty;
 assert.equal(physicalQty(legacy),1);assert.equal(physicalQty(row.id),2);assert.equal(physicalQty(pin.itemId),26);
});
