import {clipWashBatches,washClipModule} from '../app/lib/assembly-module-wash.mjs';
import test from 'node:test';import assert from 'node:assert/strict';import {DatabaseSync} from 'node:sqlite';import {readFileSync,readdirSync} from 'node:fs';
import {importAssemblyFlow,assemblyConversionStatements,assemblyRouteOptions,assemblyReadySources,allocateAssemblyReady,readAssemblyOperationalDefinitionTree} from '../app/lib/assembly-flow.mjs';
import {readOperationalRecipeEditor,saveOperationalRecipes} from '../app/lib/assembly-operational-recipes.mjs';
let sql;const owner={id:'usr-milad-zamani',displayName:'مدیر'};
const db={prepare(q){let a=[];return{bind(...v){a=v;return this},async first(){return sql.prepare(q).get(...a)||null},async all(){return{results:sql.prepare(q).all(...a)}},async run(){return sql.prepare(q).run(...a)}}},async batch(ss){sql.exec('BEGIN IMMEDIATE');try{for(const s of ss)await s.run();sql.exec('COMMIT')}catch(e){sql.exec('ROLLBACK');throw e}}};
function fixture(){sql?.close();sql=new DatabaseSync(':memory:');for(const f of readdirSync(new URL('../drizzle/',import.meta.url)).filter(f=>/^\d{4}_.*\.sql$/.test(f)).sort())sql.exec(readFileSync(new URL('../drizzle/'+f,import.meta.url),'utf8'));sql.exec("INSERT INTO warehouses(id,code,name) VALUES('A','WH-ASSEMBLY','مونتاژ'),('C','WH-CLEAN','کلین‌روم');INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES('P','PART','قطعه نمونه','عدد');INSERT INTO inventory_items(id,warehouse_id,item_name,unit,catalog_item_id,current_qty) VALUES('OLD','A','قطعه نمونه','عدد','P',17),('CR','C','قطعه نمونه','عدد','P',99);INSERT INTO inventory_movements(id,movement_type,warehouse_id,item_id,item_name,unit,quantity,movement_date,created_by_user_id,created_by_name) VALUES('AFTER','production_consume','A','OLD','قطعه نمونه','عدد',-2,'1405/07/30','usr-yazdan','یزدان');");return {cutoff:'1405/07/29',rows:[{itemKey:'trocar:قطعه نمونه',family:'trocar',name:'قطعه نمونه',quantity:20},{itemKey:'trocar:ماندرن سایز 5',family:'trocar',name:'ماندرن سایز 5',quantity:3},{itemKey:'trocar:بسته بندی سایز 5 سینگل',family:'trocar',name:'بسته بندی سایز 5 سینگل',quantity:0}],recipes:[{family:'trocar',parent:'ماندرن سایز 5',component:'قطعه نمونه',quantity:2,sourceRow:2},{family:'trocar',parent:'بسته بندی سایز 5 سینگل',component:'ماندرن سایز 5',quantity:1,sourceRow:3}],codeMap:{'trocar:قطعه نمونه':'PART'},reason:'آزمون نسخه و مبنای مصوب مدیر'};}
const params={recordId:'MOD-NEW',productName:'تروکار 5',moduleName:'ماندرن سایز 5',totalCount:2,healthyCount:2,workDate:'1405/07/30',userId:'usr-yazdan',userName:'یزدان',wasteRows:[]};

const trocarKey = name => 'trocar:' + name;
const cannula = size => 'کانولا سایز ' + size;
const valvedCannula = size => 'کانولا شیرخورده سایز ' + size;
const preCannula = size => 'پیش تولید کانولا سایز ' + size;

async function recipeFixture() {
 const manifest = fixture();
 const materials = [['شیر','VALVE'],['مغزی','CORE'],...['5','10','12'].map(size=>[cannula(size),'CAN'+size])];
 for(const [name,code] of materials){
  sql.prepare("INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES(?,?,?,'عدد')").run(code,code,name);
  manifest.rows.push({family:'trocar',name,quantity:30});
  manifest.codeMap[trocarKey(name)]=code;
 }
 for(const size of ['5','10','12']){
  for(const name of [valvedCannula(size),preCannula(size)]) manifest.rows.push({family:'trocar',name,quantity:10});
  for(const [parent,component] of [[valvedCannula(size),'شیر'],[valvedCannula(size),cannula(size)],[preCannula(size),valvedCannula(size)],[preCannula(size),'مغزی']])
   manifest.recipes.push({family:'trocar',parent,component,quantity:1,sourceRow:20+manifest.recipes.length});
 }
 manifest.recipes.push({family:'trocar',parent:'بسته بندی تروکار اپتیکال - ولو یک تکه',component:preCannula('12'),quantity:1,sourceRow:62});
 return (await importAssemblyFlow(db,manifest,owner)).id;
}

const routeKeysFor = async product => (await assemblyRouteOptions(db,product)).routes.map(route=>route.entityKey);
const configuredInputs = (quantity, size='10') => [{componentKey:trocarKey('شیر'),quantity},{componentKey:trocarKey(cannula(size)),quantity:1}];
const recipePayload = (flowVersionId,baseRevisionId,quantity,size='10') => ({
 flowVersionId,baseRevisionId,reason:'آزمون تغییر دستور مصرف',
 changes:[{parentKey:trocarKey(valvedCannula(size)),inputs:configuredInputs(quantity,size)}],
});
const cannulaParams = {...params,productName:'تروکار 10 دوقلو',moduleName:valvedCannula('10'),totalCount:1,healthyCount:1,workOrder:'',operationalRecipe:true};
const makeModuleDetails = recordId => sql.prepare("INSERT INTO record_operation_details(record_id,record_type,details_json) VALUES(?,'module','{}')").run(recordId);
const moduleDetails = recordId => JSON.parse(sql.prepare("SELECT details_json FROM record_operation_details WHERE record_id=?").get(recordId).details_json);
const valveQty = () => sql.prepare("SELECT SUM(current_qty) qty FROM inventory_items WHERE warehouse_id='A' AND catalog_item_id='VALVE'").get().qty;
async function cannulaPreview(record={}) {
 const preview={inputs:[],issues:[]};
 await assemblyConversionStatements(db,{...cannulaParams,...record,preview});
 return preview;
}

test('ordinary cannula editing uses six exact installed identities, including the shared optical size 12 predecessor',async()=>{
 const version=await recipeFixture();
 for(const size of ['5','10','12']){
  const keys=await routeKeysFor('تروکار '+size);
  const editor=await readOperationalRecipeEditor(db,version,keys);
  assert.deepEqual(editor.editableStageKeys,[valvedCannula(size),preCannula(size)].map(trocarKey));
  if(size==='5') assert.ok(editor.lockedStageReasons[trocarKey('ماندرن سایز 5')]);
 }
 const keys=await routeKeysFor('تروکار اپتیکال سایز 12 ولو یک تکه');
 const optical=await readOperationalRecipeEditor(db,version,keys);
 assert.deepEqual(optical.editableStageKeys,[trocarKey(preCannula('12'))]);
 const keys12=await routeKeysFor('تروکار 12');
 const payload={...recipePayload(version,'',2,'12'),changes:[{parentKey:trocarKey(preCannula('12')),inputs:[
  {componentKey:trocarKey(valvedCannula('12')),quantity:1},{componentKey:trocarKey('مغزی'),quantity:2},
 ]}]};
 await saveOperationalRecipes(db,owner,payload,version,keys12);
 const preview=await cannulaPreview({productName:'تروکار اپتیکال سایز 12 ولو یک تکه',moduleName:preCannula('12')});
 assert.equal(preview.inputs.find(input=>input.name==='مغزی').requiredQty,2);
 const common=await cannulaPreview({productName:'تروکار 12 و اپتیکال',moduleName:preCannula('12')});
 assert.equal(common.inputs.find(input=>input.name==='مغزی').requiredQty,2);
 const updated=await readOperationalRecipeEditor(db,version,keys);
 assert.deepEqual(updated.overrides[trocarKey(preCannula('12'))],payload.changes[0].inputs);
});

test('an operational recipe revision affects new previews and stock while base, legacy, historical, and work-order records stay pinned',async()=>{
 const version=await recipeFixture(),keys=await routeKeysFor(cannulaParams.productName);
 assert.equal(valveQty(),30);
 makeModuleDetails('BEFORE');
 await db.batch(await assemblyConversionStatements(db,{...cannulaParams,recordId:'BEFORE'}));
 assert.equal(moduleDetails('BEFORE').assemblyRecipeRevisionId,'');
 assert.equal(valveQty(),29);
 const first=await saveOperationalRecipes(db,owner,recipePayload(version,'',2),version,keys);
 const live=await cannulaPreview();
 assert.equal(live.operationalRecipeRevisionId,first.revisionId);
 assert.equal(live.inputs.find(input=>input.name==='شیر').requiredQty,2);
 const tree=await readAssemblyOperationalDefinitionTree(db,cannulaParams.productName);
 const stage=tree.stages.find(row=>row.id===trocarKey(valvedCannula('10')));
 assert.equal(stage.inputs.find(input=>input.name==='شیر').quantity,2);
 assert.equal(stage.inputs.find(input=>input.name===cannula('10')).quantity,1);
 assert.equal(valveQty(),29);
 makeModuleDetails('AFTER');
 await db.batch(await assemblyConversionStatements(db,{...cannulaParams,recordId:'AFTER',expectedOperationalRecipeRevisionId:first.revisionId}));
 assert.equal(moduleDetails('AFTER').assemblyRecipeRevisionId,first.revisionId);
 assert.equal(valveQty(),27);
 assert.equal(sql.prepare("SELECT SUM(quantity) qty FROM inventory_movements WHERE reference_no='AFTER' AND item_name='شیر'").get().qty,-2);
 const second=await saveOperationalRecipes(db,owner,recipePayload(version,first.revisionId,3),version,keys);
 assert.notEqual(first.revisionId,second.revisionId);
 for(const [record,quantity] of [[{recordId:'BEFORE',restored:new Map()},1],[{recordId:'PRE-MIGRATION',restored:new Map()},1],
  [{recordId:'AFTER',restored:new Map()},2],[{workOrder:'ISSUED'},1],[{},3]]){
  assert.equal((await cannulaPreview(record)).inputs.find(input=>input.name==='شیر').requiredQty,quantity);
 }
 const statistics=await assemblyConversionStatements(db,{...cannulaParams,captureInputs:true});
 assert.equal(statistics.allocations.find(row=>row.catalogItemId==='VALVE').quantity,1);
 assert.equal(sql.prepare("SELECT quantity FROM assembly_flow_inputs WHERE version_id=? AND parent_key=? AND component_key=?").get(version,trocarKey(valvedCannula('10')),trocarKey('شیر')).quantity,1);
 assert.equal(sql.prepare("SELECT COUNT(*) n FROM audit_events WHERE action='publish_operational_recipe'").get().n,2);
});

test('operational recipe commits and module stock fail atomically for invalid graph, stale preview, or concurrent revision',async()=>{
 const version=await recipeFixture(),keys=await routeKeysFor(cannulaParams.productName);
 const payload=recipePayload(version,'',2);
 const cycle={...payload,changes:[{parentKey:trocarKey(valvedCannula('10')),inputs:[{componentKey:trocarKey(preCannula('10')),quantity:1}]}]};
 await assert.rejects(saveOperationalRecipes(db,owner,cycle,version,keys),/چرخه/);
 await assert.rejects(saveOperationalRecipes(db,owner,{...payload,changes:[...payload.changes,{...payload.changes[0],parentKey:trocarKey('ماندرن سایز 5')}]},version,keys),/مجاز/);
 makeModuleDetails('STALE');
 const planned=await assemblyConversionStatements(db,{...cannulaParams,recordId:'STALE',expectedOperationalRecipeRevisionId:''});
 await saveOperationalRecipes(db,owner,payload,version,keys);
 await assert.rejects(saveOperationalRecipes(db,owner,payload,version,keys),{status:409});
 await assert.rejects(assemblyConversionStatements(db,{...cannulaParams,expectedOperationalRecipeRevisionId:''}),{status:409});
 await assert.rejects(db.batch(planned));
 assert.deepEqual(moduleDetails('STALE'),{});
 assert.equal(valveQty(),30);
 assert.equal(sql.prepare("SELECT COUNT(*) n FROM inventory_movements WHERE reference_no='STALE'").get().n,0);
 assert.throws(()=>sql.exec("DELETE FROM assembly_flow_recipe_revisions"),/ASSEMBLY_RECIPE_IMMUTABLE/);
});

test('trocar 5 reports the exact blade code and consumes only the approved blade and prior stage once',async()=>{
 const manifest=fixture();
 sql.exec("INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES('BLADE-OTHER','ITM-FE8B5A0C','تیغ سایز 5','عدد'),('BLADE-APPROVED','ET001','تیغ تروکار سایز 5','عدد')");
 manifest.rows.push({family:'trocar',name:'تیغ سایز 5',quantity:0},{family:'trocar',name:'پیش تولید ماژول 1 سایز 5',quantity:0});
 manifest.codeMap['trocar:تیغ سایز 5']='ITM-FE8B5A0C';
 manifest.recipes=[{family:'trocar',parent:'پیش تولید ماژول 1 سایز 5',component:'تیغ سایز 5',quantity:1,sourceRow:4},{family:'trocar',parent:'ماندرن سایز 5',component:'پیش تولید ماژول 1 سایز 5',quantity:1,sourceRow:5}];
 await importAssemblyFlow(db,manifest,owner);
 sql.exec("INSERT INTO inventory_items(id,warehouse_id,item_name,unit,catalog_item_id,current_qty) VALUES('BLADE-OTHER-STOCK','A','تیغ سایز 5','عدد','BLADE-OTHER',8)");
 const first={...params,recordId:'PRE',moduleName:'پیش تولید ماژول 1 سایز 5',totalCount:1,healthyCount:1};
 await assert.rejects(assemblyConversionStatements(db,first),/تیغ سایز 5.*کد ET001.* 0 /);
 assert.equal(sql.prepare("SELECT current_qty n FROM inventory_items WHERE id='BLADE-OTHER-STOCK'").get().n,8);
 sql.exec("INSERT INTO inventory_items(id,warehouse_id,item_name,unit,catalog_item_id,current_qty) VALUES('BLADE-APPROVED-STOCK','A','تیغ سایز 5','عدد','BLADE-APPROVED',1)");
 await db.batch(await assemblyConversionStatements(db,first));
 assert.equal(sql.prepare("SELECT current_qty n FROM inventory_items WHERE id='BLADE-APPROVED-STOCK'").get().n,0);
 assert.equal(sql.prepare("SELECT current_qty n FROM inventory_items WHERE id='ASMOUT-PRE'").get().n,1);
 await db.batch(await assemblyConversionStatements(db,{...params,recordId:'MANDREL',totalCount:1,healthyCount:1}));
 assert.equal(sql.prepare("SELECT current_qty n FROM inventory_items WHERE id='ASMOUT-PRE'").get().n,0);
 assert.equal(sql.prepare("SELECT current_qty n FROM inventory_items WHERE id='BLADE-OTHER-STOCK'").get().n,8);
});

function clipFixture(){
 const manifest=fixture();
 sql.exec("INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES('B','EC012','بلیستر ایکس لارج','عدد'),('T','EC017','تایوک چاپدار ایکس لارج','عدد'),('G','EC015','تایوک گرید پیپر','عدد')");
 for(const [name,quantity,code] of [['قطعه کلیپس',20,'PART'],['بلیستر ایکس لارج',7,'EC012'],['تایوک چاپدار ایکس لارج',9,'EC017'],['تایوک گرید پیپر',5,'EC015']]){
  manifest.rows.push({family:'clips',name,quantity});manifest.codeMap['clips:'+name]=code;
 }
 manifest.rows.push({family:'clips',name:'ماژول مونتاژ ایکس لارج',quantity:3});
 for(const [parent,component] of [['ماژول مونتاژ ایکس لارج','قطعه کلیپس'],['بسته بندی ایکس لارج','ماژول مونتاژ ایکس لارج'],['بسته بندی ایکس لارج','بلیستر ایکس لارج'],['بسته بندی ایکس لارج','تایوک چاپدار ایکس لارج'],['بسته بندی ایکس لارج گرید پیپر','ماژول مونتاژ ایکس لارج'],['بسته بندی ایکس لارج گرید پیپر','تایوک گرید پیپر']])manifest.recipes.push({family:'clips',parent,component,quantity:1,sourceRow:20});
 return manifest;
}
const clipParams={...params,productName:'هموکلیپس XLarge',moduleName:'ماژول مونتاژ ایکس لارج'};
const clipStock=code=>sql.prepare("SELECT COALESCE(SUM(current_qty),0) n FROM inventory_items WHERE warehouse_id='A' AND catalog_item_id=?").get(code).n;

test('clip packaging scrap at preproduction consumes real stock once without an issued plan',async()=>{
 await importAssemblyFlow(db,clipFixture(),owner);
 assert.equal(sql.prepare('SELECT COUNT(*) n FROM production_orders').get().n,0);
 await db.batch(await assemblyConversionStatements(db,{...clipParams,wasteRows:[{part:'بلیستر ایکس لارج',count:2},{part:'تایوک چاپدار ایکس لارج',count:1},{part:'تایوک گرید پیپر',count:1}]}));
 assert.equal(clipStock('P'),36);assert.equal(clipStock('B'),5);assert.equal(clipStock('T'),8);assert.equal(clipStock('G'),4);
 assert.equal(sql.prepare("SELECT current_qty q FROM inventory_items WHERE id='ASMOUT-MOD-NEW'").get().q,2);
 assert.equal(sql.prepare("SELECT COUNT(*) n FROM stock_reservations").get().n,0);
});

test('clip standard packing consumption and extra blister waste are added exactly once',async()=>{
 await importAssemblyFlow(db,clipFixture(),owner);
 await db.batch(await assemblyConversionStatements(db,{...clipParams,moduleName:'بسته بندی ایکس لارج',wasteRows:[{part:'بلیستر ایکس لارج',count:2}]}));
 assert.equal(clipStock('B'),3);assert.equal(clipStock('T'),7);
});

test('the installed clip source retains its authenticity edge while new demand and handoff omit it',async()=>{
 const manifest=clipFixture();
 const stage='بسته بندی ایکس لارج',product='هموکلیپس XLarge';
 const auth='برچسب اصالت ایکس لارج',label='لیبل عادی محصول';
 sql.exec("INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES('AUTH','EL008','برچسب اصالت ایکس لارج','عدد'),('LABEL','EL022','لیبل عادی محصول','عدد')");
 for(const [name,code,row] of [[auth,'EL008',27],[label,'EL022',28]]){
  manifest.rows.push({name,family:'clips',quantity:5});
  manifest.codeMap['clips:'+name]=code;
  manifest.recipes.push({parent:stage,component:name,family:'clips',quantity:1,sourceRow:row});
 }
 await importAssemblyFlow(db,manifest,owner);
 const savedEdges=()=>sql.prepare('SELECT * FROM assembly_flow_inputs ORDER BY parent_key,component_key').all();
 const archivedEdges=savedEdges();
 assert.ok(archivedEdges.some(row=>row.component_key==='clips:'+auth&&row.source_row===27));
 const tree=await readAssemblyOperationalDefinitionTree(db,product,{});
 const inputs=tree.stages.find(row=>row.id==='clips:'+stage).inputs;
 assert.equal(inputs.some(row=>row.name===auth),false);
 assert.ok(inputs.some(row=>row.name===label&&row.deferred));
 const route=(await assemblyRouteOptions(db,product)).routes.find(row=>row.label===stage);
 assert.ok(route.parts.includes(auth),'Explicit scrap selection must still offer the real part');
 const physical={...clipParams,moduleName:stage,totalCount:1,healthyCount:1,suppressOutput:true};
 makeModuleDetails(physical.recordId);
 await db.batch(await assemblyConversionStatements(db,{...physical,wasteRows:[{part:auth,count:1}]}));
 const priorDetails=moduleDetails(physical.recordId);
 assert.deepEqual(priorDetails.labelsDeferred.deferredInputs.filter(row=>[auth,label].includes(row.name)).map(row=>row.name),[label]);
 assert.equal(clipStock('AUTH'),4);
 assert.equal(clipStock('LABEL'),5);
 const restored=new Map();
 const matchingStock=sql.prepare("SELECT id FROM inventory_items WHERE warehouse_id='A' AND catalog_item_id IN('AUTH','LABEL')").all();
 assert.equal(matchingStock.length,2);
 const preview={inputs:[],issues:[]};
 await assemblyConversionStatements(db,{...physical,preview,restored});
 assert.equal(preview.inputs.some(row=>row.name===auth),false);
 makeModuleDetails('MOD-LEGACY-AUTH');
 const legacyPreview={inputs:[],issues:[]};
 await assemblyConversionStatements(db,{...physical,recordId:'MOD-LEGACY-AUTH',preview:legacyPreview,restored});
 assert.equal(legacyPreview.inputs.find(row=>row.name===auth)?.requiredQty,1);
 assert.deepEqual(savedEdges(),archivedEdges);
});

test('record-only clip QC can record packaging waste without manufacturing a new module',async()=>{
 await importAssemblyFlow(db,clipFixture(),owner);
 await db.batch(await assemblyConversionStatements(db,{...clipParams,moduleName:'QC کلیپس',wasteRows:[{part:'تایوک گرید پیپر',count:1}]}));
 assert.equal(clipStock('G'),4);assert.equal(sql.prepare("SELECT COUNT(*) n FROM inventory_items WHERE id='ASMOUT-MOD-NEW'").get().n,0);
 assert.equal(sql.prepare('SELECT COUNT(*) n FROM assembly_record_routes').get().n,0);
});

test('clip scrap rejects a wrong size or shortage and protects a stale unit mapping atomically',async()=>{
 await importAssemblyFlow(db,clipFixture(),owner);
 await assert.rejects(assemblyConversionStatements(db,{...clipParams,wasteRows:[{part:'بلیستر لارج',count:1}]}),/سایز/);
 await assert.rejects(assemblyConversionStatements(db,{...clipParams,wasteRows:[{part:'بلیستر ایکس لارج',count:8}]}),/موجودی/);
 const statements=await assemblyConversionStatements(db,{...clipParams,wasteRows:[{part:'بلیستر ایکس لارج',count:1}]});
 sql.exec("UPDATE inventory_catalog SET base_unit='رول' WHERE id='B'");await assert.rejects(db.batch(statements));
 assert.equal(clipStock('B'),7);assert.equal(sql.prepare("SELECT COUNT(*) n FROM inventory_items WHERE id='ASMOUT-MOD-NEW'").get().n,0);
});
test('clips cannot register a printing operation through the inventory engine',async()=>{
 await importAssemblyFlow(db,fixture(),owner);
 await assert.rejects(assemblyConversionStatements(db,{...params,productName:'هموکلیپس XLarge',moduleName:'چاپ قطعات'}),/چاپ/);
});

test('all three clip assembly inputs retain six units and their original stock IDs and Lots after a part recode',async()=>{
 const manifest=fixture();
 const clips=[
  ['M','Medium','مدیوم','CAT-6F8CE2D3-F','EC001',9],
  ['L','Large','لارج','CAT-1C49E196-B','EC002',3],
  ['XL','XLarge','ایکس لارج','CAT-34145F52-F','EC003',6],
 ];
 for(const [size,,persian,id,,row] of clips){
  const stage='ماژول مونتاژ '+persian,component='کلیپس '+persian,code='HPA-'+size;
  sql.prepare("INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES(?,?,?,'عدد')").run(id,code,component);
  sql.prepare("INSERT INTO inventory_items(id,warehouse_id,item_name,unit,catalog_item_id,current_qty,lot_number) VALUES(?,'A',?,'عدد',?,24,?)").run('CLIP-'+size,component,id,'PART-LOT-'+size);
  sql.prepare("INSERT INTO inventory_items(id,warehouse_id,item_name,unit,catalog_item_id,current_qty,lot_number) VALUES(?,'C',?,'عدد',?,50,?)").run('CLEAN-'+size,component,id,'CLEAN-LOT-'+size);
  manifest.codeMap['clips:'+component]=code;
  manifest.recipes.push({family:'clips',parent:stage,component,quantity:6,sourceRow:row});
 }
 await importAssemblyFlow(db,manifest,owner);
 const originalSource=sql.prepare("SELECT i.*,e.catalog_id,e.catalog_code FROM assembly_flow_inputs i JOIN assembly_flow_entities e ON e.version_id=i.version_id AND e.entity_key=i.component_key WHERE e.family='clips' ORDER BY i.source_row").all();
 for(const [size,english,persian,id,partCode] of clips){
  const stage='ماژول مونتاژ '+persian,productName='هموکلیپس '+english;
  const action={...params,recordId:'CLIP-REC-'+size,productName,moduleName:stage};
  const old=await readAssemblyOperationalDefinitionTree(db,productName,{});
  assert.equal(old.stages.find(entry=>entry.id==='clips:'+stage).inputs[0].code,'HPA-'+size);
  sql.prepare('UPDATE inventory_catalog SET code=? WHERE id=?').run(partCode,id);
  sql.prepare("INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES(?,?,?,'عدد')").run('FINISHED-'+size,'HPA-'+size,productName);
  sql.prepare("INSERT INTO inventory_items(id,warehouse_id,item_name,unit,catalog_item_id,current_qty,lot_number) VALUES(?,'A',?,'عدد',?,50,?)").run('FINISHED-'+size,productName,'FINISHED-'+size,'FINISHED-LOT-'+size);
  const tree=await readAssemblyOperationalDefinitionTree(db,productName,{});
  const line=tree.stages.find(entry=>entry.id==='clips:'+stage).inputs[0];
  assert.deepEqual([line.code,line.catalogItemId,line.quantity],[partCode,id,6]);
  const strict=await assemblyConversionStatements(db,{...action,captureInputs:true});
  assert.deepEqual(strict.allocations.map(item=>[item.catalogItemId,item.lot,item.quantity]),[[id,'PART-LOT-'+size,12]]);
  await db.batch(await assemblyConversionStatements(db,action));
  const movement=sql.prepare("SELECT item_id,unit,lot_number,quantity FROM inventory_movements WHERE reference_no=? AND quantity<0").all(action.recordId);
  assert.deepEqual(movement.map(item=>[item.item_id,item.unit,item.lot_number,item.quantity]),[['CLIP-'+size,'عدد','PART-LOT-'+size,-12]]);
  assert.equal(sql.prepare('SELECT current_qty FROM inventory_items WHERE id=?').get('FINISHED-'+size).current_qty,50);
  assert.equal(sql.prepare('SELECT current_qty FROM inventory_items WHERE id=?').get('CLEAN-'+size).current_qty,50);
 }
 assert.deepEqual(sql.prepare("SELECT i.*,e.catalog_id,e.catalog_code FROM assembly_flow_inputs i JOIN assembly_flow_entities e ON e.version_id=i.version_id AND e.entity_key=i.component_key WHERE e.family='clips' ORDER BY i.source_row").all(),originalSource);
});
test('opening is reconciled once with later deltas; module conversion consumes assembly only and creates completed WIP',async()=>{
 const m=fixture();await importAssemblyFlow(db,m,owner);assert.equal((await importAssemblyFlow(db,m,owner)).replayed,true);
 assert.equal(sql.prepare("SELECT SUM(current_qty) n FROM inventory_items WHERE warehouse_id='A' AND catalog_item_id='P'").get().n,18);
 const ss=await assemblyConversionStatements(db,params);await db.batch(ss);
 assert.equal(sql.prepare("SELECT SUM(current_qty) n FROM inventory_items WHERE warehouse_id='A' AND catalog_item_id='P'").get().n,14);
 assert.equal(sql.prepare("SELECT current_qty FROM inventory_items WHERE id='CR'").get().current_qty,99);
 assert.equal(sql.prepare("SELECT current_qty FROM inventory_items WHERE id='ASMOUT-MOD-NEW'").get().current_qty,2);
 assert.equal((await assemblyRouteOptions(db,'تروکار 5')).routes.some(r=>r.label==='ماندرن سایز 5'),true);
});
test('insufficient stock rolls back all inputs and output; prior modules offset physical parts without consuming raw twice',async()=>{
 const m=fixture();await importAssemblyFlow(db,m,owner);
 await assert.rejects(assemblyConversionStatements(db,{...params,totalCount:50,healthyCount:50}),/موجودی/);
 assert.equal(sql.prepare("SELECT SUM(current_qty) n FROM inventory_items WHERE warehouse_id='A' AND catalog_item_id='P'").get().n,18);
 await db.batch(await assemblyConversionStatements(db,{...params,recordId:'PACK',productName:'تروکار 5 سینگل',moduleName:'بسته بندی سایز 5 سینگل',totalCount:2,healthyCount:2}));
 assert.equal(sql.prepare("SELECT SUM(current_qty) n FROM inventory_items WHERE warehouse_id='A' AND catalog_item_id='P'").get().n,18);
 const ready=sql.prepare("SELECT current_qty FROM inventory_items WHERE id='ASMOUT-PACK'").get();assert.equal(ready.current_qty,2);
});
test('unsupported units fail closed and no artificial master code is created',async()=>{
 const m=fixture();sql.exec("UPDATE inventory_catalog SET base_unit='رول' WHERE id='P'");const catalogBefore=JSON.stringify(sql.prepare('SELECT * FROM inventory_catalog ORDER BY id').all());await importAssemblyFlow(db,m,owner);await assert.rejects(assemblyConversionStatements(db,params),/واحد/);
 assert.equal(JSON.stringify(sql.prepare('SELECT * FROM inventory_catalog ORDER BY id').all()),catalogBefore);
});

test('owner-approved label roll consumes recorded stock once while preserving the frozen route',async()=>{
 const m=fixture();sql.exec("UPDATE inventory_catalog SET code='EL009',base_unit='رول' WHERE id='P';UPDATE inventory_items SET unit='رول' WHERE catalog_item_id='P'");m.codeMap['trocar:قطعه نمونه']='EL009';
 await importAssemblyFlow(db,m,owner);
 const before=sql.prepare("SELECT * FROM assembly_flow_entities WHERE entity_key='trocar:قطعه نمونه'").get();
 assert.equal(before.stock_status,'unit_or_code_missing');
 await db.batch(await assemblyConversionStatements(db,params));
 assert.equal(sql.prepare("SELECT current_qty FROM inventory_items WHERE id='OLD'").get().current_qty,16.992);
 assert.equal(sql.prepare("SELECT current_qty FROM inventory_items WHERE id='ASMOUT-MOD-NEW'").get().current_qty,2);
 assert.deepEqual(sql.prepare("SELECT * FROM assembly_flow_entities WHERE entity_key='trocar:قطعه نمونه'").get(),before);
 assert.equal(sql.prepare("SELECT base_unit FROM inventory_catalog WHERE id='P'").get().base_unit,'رول');
 assert.match(sql.prepare("SELECT notes FROM inventory_movements WHERE reference_no='MOD-NEW' AND quantity<0").get().notes,/تأیید مدیر/);
});

test('an approved label catalogue change before commit rolls back consumption and output',async()=>{
 const m=fixture();sql.exec("UPDATE inventory_catalog SET code='EL012',base_unit='رول' WHERE id='P';UPDATE inventory_items SET unit='رول' WHERE catalog_item_id='P'");m.codeMap['trocar:قطعه نمونه']='EL012';
 await importAssemblyFlow(db,m,owner);
 const prepared=await assemblyConversionStatements(db,params),before=sql.prepare("SELECT current_qty FROM inventory_items WHERE id='OLD'").get().current_qty;
 sql.exec("UPDATE inventory_catalog SET code='EL022' WHERE id='P'");
 await assert.rejects(db.batch(prepared));
 assert.equal(sql.prepare("SELECT current_qty FROM inventory_items WHERE id='OLD'").get().current_qty,before);
 assert.equal(sql.prepare("SELECT COUNT(*) n FROM inventory_items WHERE id='ASMOUT-MOD-NEW'").get().n,0);
});

test('invalid counts and graph cycles are rejected before any stock mutation',async()=>{
 let m=fixture();await importAssemblyFlow(db,m,owner);
 for(const bad of [{totalCount:-1,healthyCount:0},{totalCount:2,healthyCount:3},{totalCount:NaN},{totalCount:2.5},{wasteRows:[{part:'قطعه نمونه',count:-3}]}])await assert.rejects(assemblyConversionStatements(db,{...params,...bad}),/تعداد|ضایعات/);
 m=fixture();m.recipes.push({family:'trocar',parent:'قطعه نمونه',component:'ماندرن سایز 5',quantity:1,sourceRow:9});await assert.rejects(importAssemblyFlow(db,m,owner),/چرخه/);assert.equal(sql.prepare('SELECT COUNT(*) n FROM assembly_flow_versions').get().n,0);
});
test('a concurrent module consumption cannot overdraw and duplicate output rolls back its second consumption',async()=>{
 const m=fixture();await importAssemblyFlow(db,m,owner);
 const first=await assemblyConversionStatements(db,{...params,totalCount:6,healthyCount:6});const second=await assemblyConversionStatements(db,{...params,recordId:'SECOND',totalCount:6,healthyCount:6});
 await db.batch(first);await assert.rejects(db.batch(second));assert.equal(sql.prepare("SELECT SUM(current_qty) n FROM inventory_items WHERE warehouse_id='A' AND catalog_item_id='P'").get().n,6);
 await assert.rejects(db.batch(await assemblyConversionStatements(db,params)));assert.equal(sql.prepare("SELECT SUM(current_qty) n FROM inventory_items WHERE warehouse_id='A' AND catalog_item_id='P'").get().n,6);
});

test('assembly list separates clip sizes and rejects an unrelated trocar size',async()=>{
 const m=fixture();m.recipes.push({family:'clips',parent:'پرس کلیپس M',component:'کلیپس M',quantity:1,sourceRow:20},{family:'clips',parent:'پرس کلیپس XL',component:'کلیپس XL',quantity:1,sourceRow:21});await importAssemblyFlow(db,m,owner);
 const routes=(await assemblyRouteOptions(db,'کلیپس XL')).routes;assert.equal(routes.some(r=>r.label==='پرس کلیپس M'),false);assert.equal(routes.some(r=>r.label==='پرس کلیپس XL'),true);
 assert.equal((await assemblyRouteOptions(db,'تروکار 10')).routes.some(r=>r.label==='ماندرن سایز 5'),false);
});

test('production declaration consumes only completed ready stock and cannot reuse its balance',async()=>{
 const m=fixture();await importAssemblyFlow(db,m,owner);await db.batch(await assemblyConversionStatements(db,{...params,recordId:'PACK',productName:'تروکار 5 سینگل',moduleName:'بسته بندی سایز 5 سینگل',totalCount:2,healthyCount:2}));
 sql.exec("INSERT INTO module_records(id,work_date,operator_name,module_name,product_name,work_order,total_count,healthy_count,start_time,end_time,actual_minutes) VALUES('PACK','1405/07/30','تست','بسته بندی سایز 5 سینگل','تروکار 5 سینگل','WO',2,2,'08:00','09:00',60)");
 assert.equal((await assemblyReadySources(db,'تروکار 5 سینگل','WO')).sources[0].remainingQty,2);
 await db.batch(await allocateAssemblyReady(db,{workflowId:'DECL',moduleId:'PACK',productName:'تروکار 5 سینگل',workOrder:'WO',quantity:2,workDate:'1405/07/30',userId:owner.id,userName:'مدیر'}));
 assert.equal((await assemblyReadySources(db,'تروکار 5 سینگل','WO')).sources.length,0);assert.equal(sql.prepare("SELECT SUM(current_qty) n FROM inventory_items WHERE warehouse_id='A' AND catalog_item_id='P'").get().n,18);
 await assert.rejects(db.batch(await allocateAssemblyReady(db,{workflowId:'DECL2',moduleId:'PACK',productName:'تروکار 5 سینگل',workOrder:'WO',quantity:1,workDate:'1405/07/30',userId:owner.id,userName:'مدیر'}))); 
});

test('real Persian and English clip names stay in their own size',async()=>{const m=fixture();m.recipes.push({family:'clips',parent:'ماژول مونتاژ لارج',component:'کلیپس لارج',quantity:1,sourceRow:20},{family:'clips',parent:'ماژول مونتاژ ایکس لارج',component:'کلیپس ایکس لارج',quantity:1,sourceRow:21});await importAssemblyFlow(db,m,owner);const r=(await assemblyRouteOptions(db,'هموکلیپس XLarge')).routes;assert.equal(r.length,1);assert.equal(r[0].label,'ماژول مونتاژ ایکس لارج');});

test('ready routes cannot relabel double steel packaging as a single PC product',async()=>{const m=fixture();m.recipes.push({family:'trocar',parent:'بسته بندی سایز 5 دوقلو استیل',component:'ماندرن سایز 5',quantity:2,sourceRow:30});await importAssemblyFlow(db,m,owner);const r=(await assemblyRouteOptions(db,'تروکار 5 سینگل')).routes;assert.equal(r.some(r=>r.label==='بسته بندی سایز 5 دوقلو استیل'),false);assert.equal(r.some(r=>r.label==='بسته بندی سایز 5 سینگل'),true);await assert.rejects(assemblyConversionStatements(db,{...params,productName:'تروکار 5 سینگل',moduleName:'بسته بندی سایز 5 دوقلو استیل'}),/مسیر/);});

test('stale source allocation cannot cross a concurrent work-order identity change',async()=>{
 const m=fixture();await importAssemblyFlow(db,m,owner);await db.batch(await assemblyConversionStatements(db,{...params,recordId:'PACK',productName:'تروکار 5 سینگل',moduleName:'بسته بندی سایز 5 سینگل',totalCount:2,healthyCount:2}));sql.exec("INSERT INTO module_records(id,work_date,operator_name,module_name,product_name,work_order,total_count,healthy_count,start_time,end_time,actual_minutes) VALUES('PACK','1405/07/30','تست','بسته بندی سایز 5 سینگل','تروکار 5 سینگل','WO-A',2,2,'08:00','09:00',60)");
 const statements=await allocateAssemblyReady(db,{workflowId:'DECL',moduleId:'PACK',productName:'تروکار 5 سینگل',workOrder:'WO-A',quantity:2,workDate:'1405/07/30',userId:owner.id,userName:'مدیر'});sql.exec("UPDATE module_records SET work_order='WO-B' WHERE id='PACK'");await assert.rejects(db.batch(statements));assert.equal(sql.prepare("SELECT current_qty FROM inventory_items WHERE id='ASMOUT-PACK'").get().current_qty,2);assert.equal(sql.prepare('SELECT COUNT(*) n FROM assembly_ready_allocations').get().n,0);
});

test('prepared component consumption cannot consume stock renamed into another part',async()=>{const m=fixture();await importAssemblyFlow(db,m,owner);const ss=await assemblyConversionStatements(db,params);sql.exec("UPDATE inventory_items SET item_name='قطعه دیگر' WHERE catalog_item_id='P' AND warehouse_id='A'");await assert.rejects(db.batch(ss));assert.equal(sql.prepare("SELECT COUNT(*) n FROM inventory_items WHERE id='ASMOUT-MOD-NEW'").get().n,0);});


test('operational clip press consumes unwashed same-size assembly once and outputs separate WIP in all three sizes',async()=>{
 for(const [product,size] of [['Large','لارج'],['Medium','مدیوم'],['XLarge','ایکس لارج']]){
  const m=fixture(),productName='هموکلیپس '+product,montage='ماژول مونتاژ '+size,press='ماژول پرس '+size,glue='ماژول چسب '+size;
  m.rows.push({itemKey:'clips:قطعه کلیپس',family:'clips',name:'قطعه کلیپس',quantity:10});
  m.recipes.push({family:'clips',parent:montage,component:'قطعه کلیپس',quantity:1,sourceRow:20},{family:'clips',parent:glue,component:montage,quantity:1,sourceRow:21});
  m.codeMap['clips:قطعه کلیپس']='PART';await importAssemblyFlow(db,m,owner);
  const options=await assemblyRouteOptions(db,productName);
  assert.deepEqual(options.routes.find(r=>r.label===press)?.parts,[montage]);
  assert.ok(!(await assemblyRouteOptions(db,productName+' تیتانیوم')).routes.some(r=>r.label===press));
  const plan=(id,moduleName,n)=>assemblyConversionStatements(db,{...params,productName,moduleName,recordId:id,totalCount:n,healthyCount:n});
  await db.batch(await plan('MONT',montage,3));
  const before=sql.prepare("SELECT SUM(current_qty) n FROM inventory_items WHERE catalog_item_id='P'").get().n;
  const first=await plan('PRESS',press,2),racer=await plan('PRESS-OTHER',press,2);
  await db.batch(first);await assert.rejects(db.batch(racer));
  assert.equal(sql.prepare("SELECT current_qty FROM inventory_items WHERE id='ASMOUT-MONT'").get().current_qty,1);
  assert.equal(sql.prepare("SELECT current_qty FROM inventory_items WHERE id='ASMOUT-PRESS'").get().current_qty,2);
  assert.equal(sql.prepare("SELECT SUM(current_qty) n FROM inventory_items WHERE catalog_item_id='P'").get().n,before);
  // Existing wash receipts belong to exact legacy assembly lots. They are usable only once.
  const historical=(id,source,quantity)=>sql.prepare(`INSERT INTO assembly_module_washes(id,item_id,source_quantity,good,scrap,source_product,source_module,source_work_date,work_date,reason,actor_id,actor_name)
   VALUES(?,?,?,?,0,?,?,'1405/07/30','1405/07/30','رسید قبلی معتبر','usr-yazdan','آزمون')`).run('W-'+id,'ASMOUT-'+id,quantity,quantity,productName,source);
  const stale=await plan('STALE-PRESS',press,1);
  historical('MONT',montage,1);
  await assert.rejects(db.batch(stale));await assert.rejects(plan('PRESS-AGAIN',press,1));
  // A historical receipt keeps its basis; fresh glue must draw on a pressed lot.
  const version=(await assemblyRouteOptions(db,productName)).versionId,preview={inputs:[],issues:[]};
  await assemblyConversionStatements(db,{...params,productName,moduleName:glue,totalCount:3,healthyCount:3,preview});
  assert.equal(preview.inputs.find(i=>i.name===press).availableQty,2);
  sql.prepare("INSERT INTO record_operation_details(record_id,record_type,details_json) VALUES('OLD-GLUE','module',?)").run(JSON.stringify({clipGluePressVersion:version}));
  await db.batch(await assemblyConversionStatements(db,{...params,productName,moduleName:glue,recordId:'OLD-GLUE',totalCount:1,healthyCount:1,restored:new Map()}));
  assert.equal(sql.prepare("SELECT item_id FROM inventory_movements WHERE reference_no='OLD-GLUE' AND quantity<0").get().item_id,'ASMOUT-MONT');
  const direct=await plan('GLUE-NOW',glue,2);
  const insert=sql.prepare(`INSERT INTO module_records(id,work_date,operator_name,module_name,product_name,work_order,total_count,healthy_count,start_time,end_time,actual_minutes)
   VALUES('PRESS','1405/07/30','آزمون',?,?,'WO',2,2,'08:00','09:00',60)`);insert.run(press,productName);
  assert.deepEqual((await clipWashBatches(db)).map(b=>b.id),['ASMOUT-PRESS']);
  const wash={id:'W-PRESS',itemId:'ASMOUT-PRESS',good:2,scrap:0,workDate:'1405/07/30',reason:'شستشوی بچ واقعی'};
  await assert.rejects(washClipModule(db,{...wash,good:1},owner),/کل بچ/);
  assert.equal((await washClipModule(db,wash,owner)).replayed,false);
  assert.equal((await washClipModule(db,wash,owner)).replayed,true);
  const glueFirst=await plan('GLUE-A',glue,1),glueAll=await plan('GLUE-B',glue,2);
  await db.batch(glueFirst);await assert.rejects(db.batch(glueAll));await db.batch(await plan('GLUE-C',glue,1));
  await assert.rejects(db.batch(direct));await assert.rejects(plan('GLUE-D',glue,1),/ماژول پرس/);
 }
});

test('unwashed assembly cannot feed glue directly',async()=>{const m=fixture();m.rows.push({itemKey:'clips:قطعه کلیپس',family:'clips',name:'قطعه کلیپس',quantity:10});m.recipes.push({family:'clips',parent:'ماژول مونتاژ لارج',component:'قطعه کلیپس',quantity:1,sourceRow:20},{family:'clips',parent:'ماژول چسب لارج',component:'ماژول مونتاژ لارج',quantity:1,sourceRow:21});m.codeMap['clips:قطعه کلیپس']='PART';await importAssemblyFlow(db,m,owner);await db.batch(await assemblyConversionStatements(db,{...params,productName:'هموکلیپس Large',moduleName:'ماژول مونتاژ لارج',recordId:'CLIP',totalCount:2,healthyCount:2}));await assert.rejects(assemblyConversionStatements(db,{...params,productName:'هموکلیپس Large',moduleName:'ماژول چسب لارج',recordId:'GLUE',totalCount:1,healthyCount:1}),/ماژول پرس/);});

test('pressed clip wash keeps scrap history and unlocks only the actual good stock',async()=>{
 const m=fixture();m.rows.push({itemKey:'clips:قطعه کلیپس',family:'clips',name:'قطعه کلیپس',quantity:10});m.recipes.push({family:'clips',parent:'ماژول مونتاژ لارج',component:'قطعه کلیپس',quantity:1,sourceRow:20},{family:'clips',parent:'ماژول چسب لارج',component:'ماژول مونتاژ لارج',quantity:1,sourceRow:21});m.codeMap['clips:قطعه کلیپس']='PART';await importAssemblyFlow(db,m,owner);await db.batch(await assemblyConversionStatements(db,{...params,productName:'هموکلیپس Large',moduleName:'ماژول مونتاژ لارج',recordId:'CLIP',totalCount:2,healthyCount:2}));
 sql.exec("INSERT INTO module_records(id,work_date,operator_name,module_name,product_name,work_order,total_count,healthy_count,start_time,end_time,actual_minutes) VALUES('CLIP','1405/07/30','تست','ماژول مونتاژ لارج','هموکلیپس Large','WO',2,2,'08:00','09:00',60)");
 assert.deepEqual(await clipWashBatches(db),[]);
 await assert.rejects(washClipModule(db,{id:'OLD-WASH',itemId:'ASMOUT-CLIP',good:2,scrap:0,workDate:'1405/07/30',reason:'بررسی منبع واقعی'},owner),/منبع/);
 await db.batch(await assemblyConversionStatements(db,{...params,productName:'هموکلیپس Large',moduleName:'ماژول پرس لارج',recordId:'PRESSED',totalCount:2,healthyCount:2}));
 sql.exec("INSERT INTO module_records(id,work_date,operator_name,module_name,product_name,work_order,total_count,healthy_count,start_time,end_time,actual_minutes) VALUES('PRESSED','1405/07/30','تست','ماژول پرس لارج','هموکلیپس Large','WO',2,2,'08:00','09:00',60)");
 assert.deepEqual((await clipWashBatches(db)).map(b=>b.id),['ASMOUT-PRESSED']);
 const beforeWash=await assemblyConversionStatements(db,{...params,productName:'هموکلیپس Large',moduleName:'ماژول چسب لارج',recordId:'GLUE-ALL',totalCount:2,healthyCount:2});
 const input={id:'WASH-CLIP',itemId:'ASMOUT-PRESSED',good:1,scrap:1,workDate:'1405/07/30',reason:'یک قطعه آسیب در شستشو'};await assert.rejects(washClipModule(db,input,{id:'usr-arefnia'}),/دسترسی/);await washClipModule(db,input,owner);assert.equal((await washClipModule(db,input,owner)).replayed,true);assert.equal(sql.prepare("SELECT current_qty FROM inventory_items WHERE id='ASMOUT-PRESSED'").get().current_qty,1);
 await assert.rejects(db.batch(beforeWash));
 await db.batch(await assemblyConversionStatements(db,{...params,productName:'هموکلیپس Large',moduleName:'ماژول چسب لارج',recordId:'GLUE',totalCount:1,healthyCount:1}));assert.equal(sql.prepare("SELECT current_qty FROM inventory_items WHERE id='ASMOUT-GLUE'").get().current_qty,1);assert.equal(sql.prepare('SELECT COUNT(*) n FROM assembly_module_washes').get().n,1);
});

test('only explicit source-backed masters can be added; old master rows remain untouched',async()=>{const m=fixture();m.approvedMasters=[{code:'EL001',name:'لیبل اصالت سایز 5',unit:'عدد',source:'https://bpa.anbaronline.ir/Product/Edit/214'}];m.codeMap['trocar:قطعه نمونه']='EL001';await importAssemblyFlow(db,m,owner);assert.equal(sql.prepare("SELECT base_unit FROM inventory_catalog WHERE code='EL001'").get()?.base_unit,'عدد');assert.equal(sql.prepare("SELECT name FROM inventory_catalog WHERE code='PART'").get().name,'قطعه نمونه');assert.equal(sql.prepare("SELECT COUNT(*) n FROM audit_events WHERE action='import_master'").get().n,1);});

test('master import refuses a conflicting existing unit and cannot overwrite it',async()=>{const m=fixture();sql.exec("INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES('EL','EL001','لیبل اصالت سایز 5','رول')");m.approvedMasters=[{code:'EL001',name:'لیبل اصالت سایز 5',unit:'عدد',source:'https://bpa.anbaronline.ir/Product/Edit/214'}];await assert.rejects(importAssemblyFlow(db,m,owner),/مغایرت/);assert.equal(sql.prepare("SELECT base_unit FROM inventory_catalog WHERE id='EL'").get().base_unit,'رول');assert.equal(sql.prepare('SELECT COUNT(*) n FROM assembly_flow_versions').get().n,0);});

async function onePieceFixture(){
 const m=fixture();
 sql.exec("INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES('CAT-353BFB88-F','ET078','سیلیکون یک تکه','عدد'),('CAT-9E546C6B-8','ET049','سیلیکون یک تکه کامل مشکی سایز 10-12','عدد');INSERT INTO inventory_items(id,warehouse_id,item_name,unit,catalog_item_id,current_qty) VALUES('VALVE-A','A','سیلیکون یک تکه کامل مشکی سایز 10-12','عدد','CAT-9E546C6B-8',9),('VALVE-C','C','سیلیکون یک تکه کامل مشکی سایز 10-12','عدد','CAT-9E546C6B-8',100)");
 m.rows.push({family:'trocar',name:'سیلیکون یک تکه',quantity:0});m.codeMap['trocar:سیلیکون یک تکه']='ET078';
 m.recipes.push({family:'trocar',parent:'پیش تولید ولو یک تکه',component:'سیلیکون یک تکه',quantity:1,sourceRow:120});
 await importAssemblyFlow(db,m,owner);
 return {...params,productName:'تروکار 10',moduleName:'پیش تولید ولو یک تکه'};
}
test('owner-confirmed onepiece valve consumes ET049 in assembly without rewriting old route or unlinked balances',async()=>{
 const p=await onePieceFixture(),before=sql.prepare("SELECT * FROM assembly_flow_entities WHERE entity_key='trocar:سیلیکون یک تکه'").get();
 await db.batch(await assemblyConversionStatements(db,p));
 assert.equal(sql.prepare("SELECT current_qty q FROM inventory_items WHERE id='VALVE-A'").get().q,7);
 assert.equal(sql.prepare("SELECT current_qty q FROM inventory_items WHERE id='VALVE-C'").get().q,100);
 assert.deepEqual(sql.prepare("SELECT * FROM assembly_flow_entities WHERE entity_key='trocar:سیلیکون یک تکه'").get(),before);
 assert.match(sql.prepare("SELECT notes FROM inventory_movements WHERE reference_no='MOD-NEW' AND quantity<0").get().notes,/تأیید مدیر/);
});
test('onepiece approval rejects a changed target identity atomically and never borrows cleanroom stock',async()=>{
 const p=await onePieceFixture(),statements=await assemblyConversionStatements(db,p);
 sql.exec("UPDATE inventory_catalog SET code='OTHER' WHERE id='CAT-9E546C6B-8'");await assert.rejects(db.batch(statements));
 assert.equal(sql.prepare("SELECT current_qty q FROM inventory_items WHERE id='VALVE-A'").get().q,9);
 sql.exec("UPDATE inventory_catalog SET code='ET049' WHERE id='CAT-9E546C6B-8';UPDATE inventory_items SET current_qty=0 WHERE id='VALVE-A'");
 await assert.rejects(assemblyConversionStatements(db,p),/موجودی/);
 assert.equal(sql.prepare("SELECT current_qty q FROM inventory_items WHERE id='VALVE-C'").get().q,100);
});

async function nailFlowFixture(){
 const m=fixture(),raw=[['سیلیکون ناخنی','ET035',4],['سیلیکون کف','ET038',1],['هولدر کف سایز 10/12','ET041',1],['سیلیکون 4تکه','ET036',4],['سیلیکون یک تکه','ET078',1],['سیلیکون ساپورت','ET037',1],['هولدر نهایی سایز 10/12','ET040',1],['هولدر میانی سایز 10/12','ET039',1]];
 for(const [name,code]of raw){sql.prepare("INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES(?,?,?,'عدد')").run(code,code,name);m.rows.push({family:'trocar',name,quantity:100});m.codeMap['trocar:'+name]=code;}
 for(const[pi,indices]of [[0,[0,3,5,2,6,7,1]],[1,[0,4,5,2,6,7,1]]])for(const[offset,index]of indices.entries())m.recipes.push({family:'trocar',parent:pi?'پیش تولید ولو یک تکه':'پیش تولید ولو 4 تکه',component:raw[index][0],quantity:raw[index][2],sourceRow:112+pi*7+offset});
 await importAssemblyFlow(db,m,owner);return m;
}
test('new nail stage converts source BOM parts once and later valve press consumes its WIP rather than raw parts again',async()=>{
 await nailFlowFixture();const before=sql.prepare("SELECT * FROM assembly_flow_inputs WHERE parent_key='trocar:پیش تولید ولو 4 تکه' ORDER BY component_key").all();
 for(const size of [10,12]){
  const {routes}=await assemblyRouteOptions(db,'تروکار '+size);
  assert.equal(routes.find(r=>r.label==='مونتاژ ناخنی')?.entityKey,'trocar:مونتاژ ناخنی');
 }
 sql.exec("INSERT INTO record_operation_details(record_id,record_type,details_json) VALUES('NAIL','module','{}'),('VALVE','module','{}')");
 await db.batch(await assemblyConversionStatements(db,{...params,recordId:'NAIL',productName:'تروکار 10',moduleName:'مونتاژ ناخنی'}));
 const qty=c=>sql.prepare("SELECT SUM(current_qty) n FROM inventory_items WHERE warehouse_id='A' AND catalog_item_id=?").get(c).n;
 assert.equal(qty('ET035'),92);assert.equal(qty('ET038'),98);assert.equal(qty('ET041'),98);
 await db.batch(await assemblyConversionStatements(db,{...params,recordId:'VALVE',productName:'تروکار 10',moduleName:'پیش تولید ولو 4 تکه',totalCount:1,healthyCount:1}));
 assert.equal(sql.prepare("SELECT current_qty n FROM inventory_items WHERE id='ASMOUT-NAIL'").get().n,1);assert.equal(qty('ET035'),92);
 assert.deepEqual(sql.prepare("SELECT * FROM assembly_flow_inputs WHERE parent_key='trocar:پیش تولید ولو 4 تکه' ORDER BY component_key").all(),before);
 assert.ok(JSON.parse(sql.prepare("SELECT details_json d FROM record_operation_details WHERE record_id='VALVE'").get().d).assemblyNailExtension);
 sql.exec("INSERT INTO record_operation_details(record_id,record_type,details_json) VALUES('LEGACY','module','{}')");
 await db.batch(await assemblyConversionStatements(db,{...params,recordId:'LEGACY',productName:'تروکار 10',moduleName:'پیش تولید ولو 4 تکه',totalCount:1,healthyCount:1,restored:new Map()}));
 assert.equal(qty('ET035'),88);assert.equal(sql.prepare("SELECT current_qty n FROM inventory_items WHERE id='ASMOUT-NAIL'").get().n,1);
 assert.equal(JSON.parse(sql.prepare("SELECT details_json d FROM record_operation_details WHERE record_id='LEGACY'").get().d).assemblyNailExtension,undefined);
});

test('operational conversion consumes the exact approved-count WIP identity of the same stage',async()=>{
 const manifest=fixture();
 manifest.rows.find(row=>row.name==='ماندرن سایز 5').quantity=0;
 await importAssemblyFlow(db,manifest,owner);
 const version=(await assemblyRouteOptions(db,'تروکار 5 سینگل')).versionId;
 sql.exec("INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES('WIP','COUNT-WIP','ماندرن سایز 5','عدد')");
 const entity=sql.prepare("INSERT INTO assembly_flow_entities(version_id,entity_key,family,name,kind,catalog_id,catalog_code,unit,stock_status) VALUES(?,?,?,?,'module','WIP','COUNT-WIP','عدد',?)");
 const item=sql.prepare("INSERT INTO inventory_items(id,warehouse_id,item_name,item_category,unit,catalog_item_id,current_qty) VALUES(?,'A',?,'assembly_count_baseline','عدد','WIP',?)");
 const link=sql.prepare("INSERT INTO assembly_flow_stock_entities(item_id,version_id,entity_key) VALUES(?,?,?)");
 for(const [id,name,family,status,qty] of [['COUNT-VALID','ماندرن سایز 5','trocar','approved_count_baseline',10],['COUNT-OTHER','ماندرن سایز 5','clips','approved_count_baseline',30],['COUNT-WRONG-STAGE','ماندرن سایز 10','trocar','approved_count_baseline',30],['COUNT-UNAPPROVED','ماندرن سایز 5','trocar','linked',30]]){
  const key='count-baseline:'+id;entity.run(version,key,family,name,status);item.run(id,name,qty);link.run(id,version,key);
 }
 sql.exec("UPDATE inventory_items SET lot_number='VALID-LOT' WHERE id='COUNT-VALID'");
 const request={...params,productName:'تروکار 5 سینگل',moduleName:'بسته بندی سایز 5 سینگل'};
 const preview={inputs:[],issues:[]};
 await assemblyConversionStatements(db,{...request,preview});
 assert.equal(preview.inputs[0].availableQty,10);
 const capture=await assemblyConversionStatements(db,{...request,captureInputs:true});
 assert.deepEqual(capture.allocations.map(a=>[a.itemId,a.entityKey,a.quantity]),[['COUNT-VALID','count-baseline:COUNT-VALID',2]]);
 const stale=await assemblyConversionStatements(db,request);
 sql.exec("UPDATE inventory_catalog SET is_active=0 WHERE id='WIP'");
 await assert.rejects(db.batch(stale));
 assert.equal(sql.prepare("SELECT current_qty FROM inventory_items WHERE id='COUNT-VALID'").get().current_qty,10);
 sql.exec("UPDATE inventory_catalog SET is_active=1 WHERE id='WIP'");

 await db.batch(await assemblyConversionStatements(db,request));
 assert.deepEqual(sql.prepare("SELECT current_qty FROM inventory_items WHERE id LIKE 'COUNT-%' ORDER BY id").all().map(row=>row.current_qty),[30,30,8,30]);
});

test('raw consumption cannot debit a prior production stage that shares its catalog id',async()=>{
 const manifest=fixture();await importAssemblyFlow(db,manifest,owner);
 sql.exec("UPDATE inventory_items SET current_qty=0 WHERE warehouse_id='A';INSERT INTO inventory_items(id,warehouse_id,item_name,item_category,unit,catalog_item_id,current_qty) VALUES('WIP-ROW','A','قطعه نمونه','assembly_count_baseline','عدد','P',50)");
 const v=(await assemblyRouteOptions(db,params.productName)).versionId;
 sql.prepare('INSERT INTO assembly_flow_stock_entities VALUES(?,?,?)').run('WIP-ROW',v,'trocar:ماندرن سایز 5');
 const preview={inputs:[],issues:[]};
 await assemblyConversionStatements(db,{...params,preview});
 assert.equal(preview.inputs[0].availableQty,0);
 await assert.rejects(assemblyConversionStatements(db,{...params,captureInputs:true}),/موجودی/);
 await assert.rejects(assemblyConversionStatements(db,params),/موجودی/);
 sql.exec("INSERT INTO inventory_items(id,warehouse_id,item_name,unit,catalog_item_id,current_qty) VALUES('RAW-VALID','A','قطعه نمونه','عدد','P',4)");
 const capture=await assemblyConversionStatements(db,{...params,captureInputs:true});
 assert.deepEqual(capture.allocations.map(x=>[x.itemId,x.quantity]),[['RAW-VALID',4]]);
 const pending=await assemblyConversionStatements(db,params);
 sql.prepare('INSERT INTO assembly_flow_stock_entities VALUES(?,?,?)').run('RAW-VALID',v,'trocar:ماندرن سایز 5');
 await assert.rejects(db.batch(pending));
 assert.equal(sql.prepare("SELECT current_qty q FROM inventory_items WHERE id='RAW-VALID'").get().q,4);
 sql.exec("DELETE FROM assembly_flow_stock_entities WHERE item_id='RAW-VALID'");
 await db.batch(await assemblyConversionStatements(db,params));
 assert.equal(sql.prepare("SELECT current_qty q FROM inventory_items WHERE id='WIP-ROW'").get().q,50);
 assert.equal(sql.prepare("SELECT current_qty q FROM inventory_items WHERE id='RAW-VALID'").get().q,0);
});
test('operational side-rivet output uses a distinct catalog while leaving original stage identity intact',async()=>{
 const manifest=fixture();
 sql.exec("INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES('PIN','ES018','پین پرچ بغل','عدد')");
 manifest.rows.push({family:'stapler',name:'پین پرچ بغل',quantity:12},{family:'stapler',name:'مونتاژ فک فلزی',quantity:3},{family:'stapler',name:'پرچ بغل',quantity:0});
 manifest.codeMap['stapler:پین پرچ بغل']='ES018';
 manifest.recipes.push({family:'stapler',parent:'مونتاژ فک فلزی',component:'پین پرچ بغل',quantity:1,sourceRow:1},{family:'stapler',parent:'پرچ بغل',component:'مونتاژ فک فلزی',quantity:1,sourceRow:34},{family:'stapler',parent:'پرچ بغل',component:'پین پرچ بغل',quantity:2,sourceRow:35});
 await importAssemblyFlow(db,manifest,owner);
 const p={...params,productName:'استپلر 60P',moduleName:'پرچ بغل',totalCount:2,healthyCount:2};
 await assert.rejects(assemblyConversionStatements(db,p),/WIP-STP-SIDE-RIVET/);
 sql.exec("INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES('SIDE','WIP-STP-SIDE-RIVET','پرچ بغل آماده','عدد')");
 const stale=await assemblyConversionStatements(db,p);
 sql.exec("UPDATE inventory_catalog SET is_active=0 WHERE id='SIDE'");
 await assert.rejects(db.batch(stale));sql.exec("UPDATE inventory_catalog SET is_active=1 WHERE id='SIDE'");
 await db.batch(await assemblyConversionStatements(db,p));
 const item=sql.prepare("SELECT i.catalog_item_id,i.item_name,i.current_qty,s.entity_key FROM inventory_items i JOIN assembly_flow_stock_entities s ON i.id=s.item_id WHERE i.id=?").get('ASMOUT-'+p.recordId);
 assert.deepEqual({...item},{catalog_item_id:'SIDE',item_name:'پرچ بغل آماده',current_qty:2,entity_key:'stapler:پرچ بغل'});
});

test('optical 12 deduplicates direct cannula inputs, links ultrasonic and cannula cap, and preserves pre-marker history',async()=>{
 const manifest=fixture();
 sql.exec(`
  INSERT INTO products(id,code,name,family,is_active) VALUES('OPT-12','BPO-12','تروکار 12 اپتیک','trocar',1);
  INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES
   ('CAT-CA5D08DE-E','ET054','تایوک تروکار عرض ۱۵','رول'),
   ('CAT-ET034','ET034','سیلیکون سایز 10-12(ولو 1)','عدد'),
   ('CAT-353BFB88-F','ET078','سیلیکون یک تکه','عدد'),
   ('CAT-9E546C6B-8','ET049','سیلیکون یک تکه کامل مشکی سایز 10-12','عدد');
  INSERT INTO inventory_items(id,warehouse_id,item_name,unit,catalog_item_id,lot_number,current_qty) VALUES
   ('TYVEK-ROLL','A','تایوک تروکار عرض ۱۵','رول','CAT-CA5D08DE-E','LOT-TYV',2),
   ('SIL-12','A','سیلیکون سایز 10-12(ولو 1)','عدد','CAT-ET034','LOT-SIL',10);
 `);
 const rawParts=[
  ['U اپتیکال','EOT001'],['کانولا اپتیکال','EOT002'],['آپرکپ اپتیکال','EOT003'],
  ['کانولا سایز 12','ET025'],['شیر','ET026'],['مغزی','ET027'],
  ['در کانولا سایز 10/12','ET029'],['فنر در کانولا سایز 10/12','ET030'],['قفل کانولا سایز 10/12','ET031'],
  ['التراسونیک بالا سایز 12','ET044'],['التراسونیک کف سایز 12','ET045'],
  ['سیلیکون 4تکه','ET036'],['سیلیکون ساپورت','ET037'],['سیلیکون کف','ET038'],
  ['سیلیکون ناخنی','ET035'],['هولدر میانی سایز 10/12','ET039'],['هولدر نهایی سایز 10/12','ET040'],
  ['هولدر کف سایز 10/12','ET041'],['هولدر نگهدارنده سایز 12','ET048'],
  ['لیبل محصول','EL009'],['لیبل 4تکه','EL012'],['جعبه تروکار سایز 12 قدیم','EB012'],['کارتن تروکار سایز 10/12 قدیم','ECN12'],
 ];
 for(const [name,code] of rawParts){
  sql.prepare("INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES(?,?,?,'عدد')").run(code,code,name);
  manifest.rows.push({family:'trocar',name,quantity:20});
  manifest.codeMap[trocarKey(name)]=code;
 }
 manifest.rows.push({family:'trocar',name:'سیلیکون یک تکه',quantity:20});
 manifest.codeMap[trocarKey('سیلیکون یک تکه')]='ET078';
 const moduleStockNames=[
  'ماژول 1 اپتیکال','پرس کانولا سایز 12','پیش تولید کانولا سایز 12','کانولا شیرخورده سایز 12','پیش تولید در کانولا',
  'پرس التراسونیک سایز 12 - ولو 4 تکه','پرس التراسونیک سایز 12 - ولو یک تکه','پیش تولید ولو 4 تکه','پیش تولید ولو یک تکه',
 ];
 for(const name of moduleStockNames)manifest.rows.push({family:'trocar',name,quantity:10});
 const edges=[
  ['ماژول 1 اپتیکال','U اپتیکال',1,334],['ماژول 1 اپتیکال','کانولا اپتیکال',1,335],['ماژول 1 اپتیکال','آپرکپ اپتیکال',1,336],
  ['کانولا شیرخورده سایز 12','شیر',1,240],['کانولا شیرخورده سایز 12','کانولا سایز 12',1,241],
  ['پیش تولید کانولا سایز 12','کانولا شیرخورده سایز 12',1,242],['پیش تولید کانولا سایز 12','مغزی',1,243],
  ['پیش تولید در کانولا','فنر در کانولا سایز 10/12',4,106],['پیش تولید در کانولا','در کانولا سایز 10/12',1,107],
  ['پرس کانولا سایز 12','پیش تولید کانولا سایز 12',1,244],['پرس کانولا سایز 12','پیش تولید در کانولا',1,245],
  ['پرس کانولا سایز 12','سیلیکون کانولا',1,246],['پرس کانولا سایز 12','قفل کانولا سایز 10/12',2,247],
  ['پیش تولید ولو 4 تکه','سیلیکون ناخنی',4,112],['پیش تولید ولو 4 تکه','سیلیکون 4تکه',4,113],['پیش تولید ولو 4 تکه','سیلیکون ساپورت',1,114],
  ['پیش تولید ولو 4 تکه','هولدر کف سایز 10/12',1,115],['پیش تولید ولو 4 تکه','هولدر نهایی سایز 10/12',1,116],
  ['پیش تولید ولو 4 تکه','هولدر میانی سایز 10/12',1,117],['پیش تولید ولو 4 تکه','سیلیکون کف',1,118],
  ['پیش تولید ولو یک تکه','سیلیکون ناخنی',4,119],['پیش تولید ولو یک تکه','سیلیکون یک تکه',1,120],['پیش تولید ولو یک تکه','سیلیکون ساپورت',1,121],
  ['پیش تولید ولو یک تکه','هولدر کف سایز 10/12',1,122],['پیش تولید ولو یک تکه','هولدر نهایی سایز 10/12',1,123],
  ['پیش تولید ولو یک تکه','هولدر میانی سایز 10/12',1,124],['پیش تولید ولو یک تکه','سیلیکون کف',1,125],
  ['پرس التراسونیک سایز 12 - ولو یک تکه','پیش تولید ولو یک تکه',1,248],
  ['پرس التراسونیک سایز 12 - ولو یک تکه','التراسونیک کف سایز 12',1,249],
  ['پرس التراسونیک سایز 12 - ولو یک تکه','التراسونیک بالا سایز 12',1,250],
  ['پرس التراسونیک سایز 12 - ولو 4 تکه','پیش تولید ولو 4 تکه',1,251],
  ['پرس التراسونیک سایز 12 - ولو 4 تکه','التراسونیک کف سایز 12',1,252],
  ['پرس التراسونیک سایز 12 - ولو 4 تکه','التراسونیک بالا سایز 12',1,253],
 ];
 for(const [parent,component,quantity,sourceRow] of edges)manifest.recipes.push({family:'trocar',parent,component,quantity,sourceRow});
 for(const [root,ultrasonic,tyvekRow,base] of [
  ['بسته بندی تروکار اپتیکال - ولو 4 تکه','پرس التراسونیک سایز 12 - ولو 4 تکه',346,337],
  ['بسته بندی تروکار اپتیکال - ولو یک تکه','پرس التراسونیک سایز 12 - ولو یک تکه',358,349],
 ]){
  for(const [offset,[component,quantity]] of [
   ['ماژول 1 اپتیکال',1],['پیش تولید در کانولا',1],['کانولا شیرخورده سایز 12',1],
   ['پیش تولید کانولا سایز 12',1],['پرس کانولا سایز 12',1],[ultrasonic,1],
   ['لیبل محصول',1.2],['لیبل 4تکه',1],['هولدر نگهدارنده سایز 12',1],
   ['تایوک رولی سایز 5',0.004],['جعبه تروکار سایز 12 قدیم',0.16],['کارتن تروکار سایز 10/12 قدیم',0.01],
  ].entries()){
   manifest.recipes.push({family:'trocar',parent:root,component,quantity,sourceRow:component==='تایوک رولی سایز 5'?tyvekRow:base+offset});
  }
 }
 const version=(await importAssemblyFlow(db,manifest,owner)).id;
 const tree=await readAssemblyOperationalDefinitionTree(db,'تروکار 12 اپتیک');
 assert.deepEqual([...tree.roots].sort(),[
  'trocar:بسته بندی تروکار اپتیکال - ولو 4 تکه',
  'trocar:بسته بندی تروکار اپتیکال - ولو یک تکه',
 ]);
 for(const stage of tree.stages){
  assert.equal(stage.issue,'',stage.id);
  assert.ok(stage.inputs.every(input=>!input.review),`${stage.id}: ${JSON.stringify(stage.inputs)}`);
 }
 for(const rootId of tree.roots){
  const rootStage=tree.stages.find(s=>s.id===rootId);
  const pressInput=rootStage.inputs.find(i=>i.id===trocarKey('پرس کانولا سایز 12'));
  assert.equal(pressInput?.quantity,1);
  assert.equal(pressInput?.childId,trocarKey('پرس کانولا سایز 12'));
  for(const dup of ['پیش تولید در کانولا','کانولا شیرخورده سایز 12','پیش تولید کانولا سایز 12']){
   assert.equal(rootStage.inputs.some(i=>i.id===trocarKey(dup)),false,dup);
  }
 }
 const pressStage=tree.stages.find(s=>s.id===trocarKey('پرس کانولا سایز 12'));
 assert.equal(pressStage.inputs.find(i=>i.name==='پیش تولید کانولا سایز 12')?.childId,trocarKey('پیش تولید کانولا سایز 12'));
 assert.equal(pressStage.inputs.find(i=>i.name==='پیش تولید در کانولا')?.childId,trocarKey('پیش تولید در کانولا'));
 for(const [ultra,valve] of [
  ['پرس التراسونیک سایز 12 - ولو 4 تکه','پیش تولید ولو 4 تکه'],
  ['پرس التراسونیک سایز 12 - ولو یک تکه','پیش تولید ولو یک تکه'],
 ]){
  const stage=tree.stages.find(s=>s.id===trocarKey(ultra));
  assert.equal(stage.inputs.find(i=>i.code==='ET045')?.quantity,1);
  assert.equal(stage.inputs.find(i=>i.code==='ET044')?.quantity,1);
  assert.equal(stage.inputs.find(i=>i.name===valve)?.childId,trocarKey(valve));
 }
 const optsAll=await routeKeysFor('تروکار 12 اپتیک');
 assert.ok(optsAll.includes(trocarKey('پیش تولید در کانولا')));
 assert.ok(optsAll.includes(trocarKey('پرس التراسونیک سایز 12 - ولو 4 تکه')));
 const optsFour=await routeKeysFor('تروکار 12 اپتیک ولو 4 تکه');
 assert.ok(optsFour.includes(trocarKey('پرس التراسونیک سایز 12 - ولو 4 تکه')));
 assert.equal(optsFour.includes(trocarKey('پرس التراسونیک سایز 12 - ولو یک تکه')),false);
 const optsCommon=await routeKeysFor('تروکار 12 و اپتیکال');
 assert.deepEqual([...optsCommon].sort(),['کانولا شیرخورده سایز 12','پیش تولید کانولا سایز 12','پرس کانولا سایز 12'].map(trocarKey).sort());

 const packQty=name=>sql.prepare("SELECT SUM(current_qty) n FROM inventory_items WHERE warehouse_id='A' AND item_name=? AND item_category='assembly_opening'").get(name).n;
 const itemForStage=name=>sql.prepare("SELECT id FROM inventory_items WHERE warehouse_id='A' AND item_name=? AND item_category='assembly_opening'").get(name).id;
 const packParams={...params,recordId:'OPT-PACK-NEW',productName:'تروکار 12 اپتیک',moduleName:'بسته بندی تروکار اپتیکال - ولو 4 تکه',totalCount:1,healthyCount:1};
 const previewNew={inputs:[],issues:[]};
 await assemblyConversionStatements(db,{...packParams,preview:previewNew});
 assert.equal(previewNew.inputs.find(i=>i.sourceStage==='پرس کانولا سایز 12')?.requiredQty,1);
 for(const dup of ['پیش تولید در کانولا','کانولا شیرخورده سایز 12','پیش تولید کانولا سایز 12']){
  assert.equal(previewNew.inputs.some(i=>i.sourceStage===dup),false,dup);
 }
 await db.batch(await assemblyConversionStatements(db,packParams));
 assert.equal(packQty('پرس کانولا سایز 12'),9);
 assert.equal(packQty('پیش تولید در کانولا'),10);
 assert.equal(packQty('کانولا شیرخورده سایز 12'),10);
 assert.equal(packQty('پیش تولید کانولا سایز 12'),10);
 const newDetails=moduleDetails('OPT-PACK-NEW');
 assert.equal(newDetails.opticalPackingCannulaDedup?.rule,'optical-packing-press-only-14050919-v1');
 assert.equal(newDetails.opticalPackingCannulaDedup?.versionId,version);

 const restoredNew=new Map([[itemForStage('پرس کانولا سایز 12'),1]]);
 const editPreviewNew={inputs:[],issues:[]};
 await assemblyConversionStatements(db,{...packParams,totalCount:2,healthyCount:2,restored:restoredNew,preview:editPreviewNew});
 assert.equal(editPreviewNew.inputs.find(i=>i.sourceStage==='پرس کانولا سایز 12')?.requiredQty,2);
 for(const dup of ['پیش تولید در کانولا','کانولا شیرخورده سایز 12','پیش تولید کانولا سایز 12']){
  assert.equal(editPreviewNew.inputs.some(i=>i.sourceStage===dup),false,dup);
 }

 sql.prepare("INSERT INTO record_operation_details(record_id,record_type,details_json) VALUES('OPT-PACK-HIST','module',?)").run(JSON.stringify({
  trocarTyvekApproval:{catalogId:'CAT-CA5D08DE-E',warehouseId:'A',code:'ET054',unit:'رول'},
 }));
 const restoredHist=new Map([
  ['پرس کانولا سایز 12',1],['پیش تولید در کانولا',1],['کانولا شیرخورده سایز 12',1],['پیش تولید کانولا سایز 12',1],
 ].map(([name,q])=>[itemForStage(name),q]));
 const editPreviewHist={inputs:[],issues:[]};
 await assemblyConversionStatements(db,{...packParams,recordId:'OPT-PACK-HIST',restored:restoredHist,preview:editPreviewHist});
 for(const stage of ['پرس کانولا سایز 12','پیش تولید در کانولا','کانولا شیرخورده سایز 12','پیش تولید کانولا سایز 12']){
  assert.equal(editPreviewHist.inputs.find(i=>i.sourceStage===stage)?.requiredQty,1,stage);
 }
});

test('BPD-10 admits only the one-piece steel packaging root alongside PC routes and keeps other products isolated',async()=>{
 const manifest=fixture();
 sql.exec("INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES('ET005','ET005','شفت استیل 10/12','عدد'),('ET051','ET051','شفت پلی کربنات 10/12','عدد')");
 for(const [name,code] of [['شفت استیل 10/12','ET005'],['شفت پلی کربنات 10/12','ET051']]){
  manifest.rows.push({family:'trocar',name,quantity:10});
  manifest.codeMap[trocarKey(name)]=code;
 }
 for(const [parent,component,sourceRow] of [
  ['پیش تولید ماژول 1 استیل سایز 10','شفت استیل 10/12',83],
  ['ماندرن استیل سایز 10','پیش تولید ماژول 1 استیل سایز 10',94],
  ['بسته بندی 10 دوقلو استیل - ولو یک تکه','ماندرن استیل سایز 10',194],
  ['بسته بندی 10 دوقلو استیل- ولو 4 تکه','ماندرن استیل سایز 10',204],
  ['پیش تولید ماژول 1 سایز 10','شفت پلی کربنات 10/12',66],
  ['ماندرن سایز 10','پیش تولید ماژول 1 سایز 10',73],
  ['بسته بندی 10 دوقلو - ولو یک تکه','ماندرن سایز 10',174],
  ['بسته بندی 10 دوقلو - ولو 4 تکه','ماندرن سایز 10',184],
  ['بسته بندی 10 سینگل - ولو یک تکه','ماندرن سایز 10',134],
  ['بسته بندی سایز 5 دوقلو','ماندرن سایز 5',60],
  ['بسته بندی 12 دوقلو - ولو یک تکه','ماندرن سایز 10',296],
 ]){
  manifest.recipes.push({family:'trocar',parent,component,quantity:1,sourceRow});
 }
 await importAssemblyFlow(db,manifest,owner);
 const steelOneKey=trocarKey('بسته بندی 10 دوقلو استیل - ولو یک تکه');
 const steelFourKey=trocarKey('بسته بندی 10 دوقلو استیل- ولو 4 تکه');
 for(const doubleTen of ['تروکار 10 دوقلو','تروکار دوقلو ۱۰']){
  const keys=await routeKeysFor(doubleTen);
  assert.ok(keys.includes(steelOneKey),doubleTen);
  assert.ok(keys.includes(trocarKey('بسته بندی 10 دوقلو - ولو یک تکه')),doubleTen);
  assert.ok(keys.includes(trocarKey('بسته بندی 10 دوقلو - ولو 4 تکه')),doubleTen);
  assert.equal(keys.includes(steelFourKey),false,doubleTen);
 }
 for(const isolated of ['تروکار 10 سینگل','تروکار 5 دوقلو','تروکار 12 دوقلو','تروکار 10 دوقلو ولو 4 تکه']){
  const keys=await routeKeysFor(isolated);
  assert.equal(keys.includes(steelOneKey),false,isolated);
 }
});

test('BPD-5 admits بسته بندی سایز 5 دوقلو استیل alongside PC route and isolates single, 10, and 12 products',async()=>{
 const manifest=fixture();
 sql.exec("INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES('ET004','ET004','شفت استیل سایز 5','عدد'),('ET052','ET052','شفت پلی کربنات 5','عدد')");
 for(const [name,code] of [['شفت استیل سایز 5','ET004'],['شفت پلی کربنات 5','ET052']]){
  manifest.rows.push({family:'trocar',name,quantity:10});
  manifest.codeMap[trocarKey(name)]=code;
 }
 for(const name of [
  'پیش تولید ماژول 1 استیل سایز 5','ماندرن استیل سایز 5','بسته بندی سایز 5 دوقلو استیل',
  'پیش تولید ماژول 1 سایز 5','ماندرن پلی کربنات سایز 5','بسته بندی سایز 5 دوقلو',
  'کانولا شیرخورده سایز 5','پیش تولید کانولا سایز 5','پرس کانولا سایز 5',
  'بسته بندی سایز 5 سینگل','بسته بندی سایز 5 سینگل استیل',
  'بسته بندی 10 دوقلو استیل - ولو یک تکه','بسته بندی 12 دوقلو - ولو یک تکه',
 ]){
  if(!manifest.rows.some(r=>r.name===name))manifest.rows.push({family:'trocar',name,quantity:0});
 }
 for(const [parent,component,sourceRow] of [
  ['پیش تولید ماژول 1 استیل سایز 5','شفت استیل سایز 5',11],
  ['ماندرن استیل سایز 5','پیش تولید ماژول 1 استیل سایز 5',22],
  ['بسته بندی سایز 5 دوقلو استیل','ماندرن استیل سایز 5',65],
  ['بسته بندی سایز 5 دوقلو استیل','پرس کانولا سایز 5',66],
  ['پیش تولید ماژول 1 سایز 5','شفت پلی کربنات 5',5],
  ['ماندرن پلی کربنات سایز 5','پیش تولید ماژول 1 سایز 5',14],
  ['بسته بندی سایز 5 دوقلو','ماندرن پلی کربنات سایز 5',56],
  ['بسته بندی سایز 5 دوقلو','پرس کانولا سایز 5',57],
  ['کانولا شیرخورده سایز 5','قطعه نمونه',31],
  ['پیش تولید کانولا سایز 5','کانولا شیرخورده سایز 5',32],
  ['پرس کانولا سایز 5','پیش تولید کانولا سایز 5',34],
  ['بسته بندی سایز 5 سینگل','ماندرن پلی کربنات سایز 5',38],
  ['بسته بندی سایز 5 سینگل استیل','ماندرن استیل سایز 5',47],
  ['بسته بندی 10 دوقلو استیل - ولو یک تکه','قطعه نمونه',194],
  ['بسته بندی 12 دوقلو - ولو یک تکه','قطعه نمونه',296],
 ]){
  manifest.recipes.push({family:'trocar',parent,component,quantity:1,sourceRow});
 }
 await importAssemblyFlow(db,manifest,owner);
 const doubleFiveSteel=trocarKey('بسته بندی سایز 5 دوقلو استیل');
 const doubleFivePc=trocarKey('بسته بندی سایز 5 دوقلو');
 for(const doubleFive of ['تروکار 5 دوقلو','تروکار دوقلو ۵']){
  const keys=await routeKeysFor(doubleFive);
  assert.ok(keys.includes(doubleFiveSteel),doubleFive);
  assert.ok(keys.includes(doubleFivePc),doubleFive);
  for(const stage of [
   'ماندرن استیل سایز 5','پیش تولید ماژول 1 استیل سایز 5',
   'ماندرن پلی کربنات سایز 5','پرس کانولا سایز 5','پیش تولید کانولا سایز 5','کانولا شیرخورده سایز 5',
  ]){
   assert.ok(keys.includes(trocarKey(stage)),`${doubleFive} should include ${stage}`);
  }
  assert.equal(keys.includes(trocarKey('بسته بندی سایز 5 سینگل')),false,doubleFive);
  assert.equal(keys.includes(trocarKey('بسته بندی سایز 5 سینگل استیل')),false,doubleFive);
 }
 const singleFiveKeys=await routeKeysFor('تروکار 5 سینگل');
 assert.ok(singleFiveKeys.includes(trocarKey('بسته بندی سایز 5 سینگل')),'single 5 keeps PC single');
 assert.equal(singleFiveKeys.includes(doubleFiveSteel),false,'single 5 excludes double steel');
 assert.equal(singleFiveKeys.includes(doubleFivePc),false,'single 5 excludes double PC');
 assert.equal(singleFiveKeys.includes(trocarKey('بسته بندی سایز 5 سینگل استیل')),false,'single 5 excludes single steel');
 for(const otherProduct of ['تروکار 10 دوقلو','تروکار 12 دوقلو','تروکار 12 اپتیک']){
  const keys=await routeKeysFor(otherProduct);
  assert.equal(keys.includes(doubleFiveSteel),false,otherProduct);
 }
});
