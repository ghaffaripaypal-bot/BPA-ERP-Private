import test from 'node:test';
import assert from 'node:assert/strict';
import {validateModuleOperation} from '../app/lib/production-activity.mjs';
import {readFileSync,existsSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import ts from 'typescript';
import {assemblyRouteOptions,mergeAssemblyContext} from '../app/lib/assembly-flow.mjs';
import {buildModuleContext} from '../app/lib/module-context.mjs';
import {decodeModuleDetails} from '../app/lib/module-context.mjs';
import {moduleFixFixture,source} from './fixtures/operational-modules-api.mjs';
const root=new URL('../',import.meta.url),privateCopy={skip:!existsSync(new URL('output/liara-migration/release-0.22.72-offinstance-1792995417978/restored/erp.sqlite',root))&&'Private restored source is local-only.'};
const valves=['پیش تولید ولو یک تکه','پیش تولید ولو 4 تکه'];
if(existsSync(source))test('existing Single Double and Optical 10/12 use each canonical valve exactly once; size5 stays excluded',async()=>{
 const f=await moduleFixFixture();try{const before=f.snapshot();const products=f.sql.prepare("SELECT name,code FROM products WHERE is_active=1").all();assert.equal(products.length,14);assert.ok(products.some(p=>p.code==='BPO-12'));assert.equal(products.some(p=>/اپتیک/.test(p.name)&&/10/.test(p.name)),false);
 for(const p of products.filter(p=>/تروکار/.test(p.name))){const r=await f.dispatch('/api/module-records?optionsFor='+encodeURIComponent(p.name));assert.equal(r.status,200);const b=await r.json();for(const label of valves){const matches=b.routes.filter(row=>row.label===label);assert.equal(matches.length,/(?:^|\D)5(?:\D|$)/.test(p.name)?0:1,p.code+' '+label);if(matches.length)assert.equal(matches[0].entityKey,'trocar:'+label);}}
 assert.deepEqual(f.snapshot(),before);
 }finally{f.sql.close();}
});
test('returned pack repair requires shared part quantity and size metadata',()=>{
 const counts={moduleName:'',activityName:'اصلاح پک‌های مرجوعی',totalCount:0,healthyCount:0};const supportWork={partName:'پک',quantity:12,size:'12',productName:'تروکار 12 دوقلو'};
 assert.deepEqual(validateModuleOperation({supportWork},counts).supportWork,supportWork);assert.throws(()=>validateModuleOperation({},counts),/قطعه/);for(const patch of [{quantity:0},{quantity:1.5},{size:''},{partName:''}])assert.throws(()=>validateModuleOperation({supportWork:{...supportWork,...patch}},counts));
});
if(existsSync(source))test('historical optical valve statistics replay and edit without duplicating identities or changing stock',async()=>{
 const f=await moduleFixFixture();try{f.sql.exec('UPDATE inventory_items SET current_qty=0');const before=f.snapshot(),hash=f.hash(),optic=f.sql.prepare("SELECT name FROM products WHERE code='BPO-12'").get().name;
 for(const label of valves){const payload=f.payload(optic,label),key=crypto.randomUUID();let r=await f.seedLegacy(payload,key);assert.equal(r.status,201,await r.clone().text());const b=await r.json();assert.equal(b.record.consumption.status,'skipped');r=await f.dispatch('/api/module-records','POST',payload,key);assert.equal(r.status,200);assert.equal((await r.json()).record.id,b.record.id);r=await f.dispatch('/api/module-records','POST',{...payload,action:'update',id:b.record.id,expectedRevision:0,reason:'اصلاح آمار اپتیک در کپی',totalCount:3,healthyCount:3});assert.equal(r.status,200,await r.clone().text());assert.equal(f.sql.prepare('SELECT total_count FROM module_records WHERE id=?').get(b.record.id).total_count,3);}
 assert.deepEqual(f.snapshot(),before);assert.equal(f.hash(),hash);
 }finally{f.sql.close();}
});
test('returned pack repair and deburring persist edits and helper labor for both families without physical return',async()=>{
 const f=await moduleFixFixture({synthetic:true});
 try{
  f.sql.exec(`INSERT INTO personnel(id,personnel_no,full_name,department,job_title,is_active)
   VALUES('SYN-PERSON-2','SYN-002','کمک اپراتور آزمون','مونتاژ','بسته‌بندی',1)`);
  const before=f.snapshot();
  const base=f.payload('','');
  const details=f.sql.prepare('SELECT details_json FROM record_operation_details WHERE record_id=?');
  const helpers=f.sql.prepare('SELECT actual_minutes FROM module_record_helpers WHERE module_record_id=?');
  for(const [productName,size] of [['تروکار 12 دوقلو','12'],['استپلر 60P','60P']]){
   for(const activityName of ['پلیسه‌گیری','اصلاح پک‌های مرجوعی']){
    const payload={...base,activityType:'support',recordMode:'operational',inventoryPolicy:undefined,
     activityName,totalCount:0,healthyCount:0,supportWork:{partName:'پک',quantity:12,size,productName},
     helpers:[{personnelId:'SYN-PERSON-2',startTime:'08:15',endTime:'09:00',downtimeMinutes:5}]};
    const key=crypto.randomUUID(), created=await f.dispatch('/api/module-records','POST',payload,key);
    assert.equal(created.status,201,await created.clone().text());
    const {record}=await created.json();
    assert.deepEqual(JSON.parse(details.get(record.id).details_json).supportWork,payload.supportWork);
    assert.equal(helpers.get(record.id).actual_minutes,40);
    const replay=await f.dispatch('/api/module-records','POST',payload,key);
    assert.equal(replay.status,200);
    assert.equal((await replay.json()).record.id,record.id);
    const updated={...payload.supportWork,quantity:15};
    const edit=await f.dispatch('/api/module-records','POST',{...payload,action:'update',id:record.id,expectedRevision:0,
     reason:'اصلاح تعداد فعالیت در کپی',supportWork:updated});
    assert.equal(edit.status,200,await edit.clone().text());
    assert.deepEqual(JSON.parse(details.get(record.id).details_json).supportWork,updated);
    assert.equal(helpers.get(record.id).actual_minutes,40);
    const history=await f.dispatch('/api/module-records');
    assert.equal(history.status,200);
    const entry=(await history.json()).records.find(row=>row.id===record.id);
    const revisions=JSON.parse(entry.editHistory);
    assert.equal(revisions.length,1);
    assert.equal(JSON.parse(revisions[0].before.operationDetails).supportWork.quantity,12);
    assert.equal(JSON.parse(revisions[0].after.operationDetails).supportWork.quantity,15);
   }
  }
  assert.deepEqual(f.snapshot(),before);
 }finally{f.sql.close();}
});

test('60P three C needle sizes remain independently selectable and editable with distinct C2 untouched',async()=>{
 const f=await moduleFixFixture({synthetic:true});
 try{
  const codes=['ES005','ES006','ES007','ES026','ES027','ES028'];
  const sizes=['3','3.5','4'];
  const seed=f.sql.prepare("INSERT INTO inventory_catalog(id,code,name,base_unit,is_active) VALUES(?,?,?,'عدد',1)");
  for(const [index,code] of codes.entries()){
   seed.run('LOCAL-NEEDLE-'+code,code,'منگنه استپلر '+(index<3?'C':'C2')+' سایز '+sizes[index%3]);
  }
  const productName='استپلر 60P';
  // Initialize the legacy row shape through the normal registration route.
  const setup=await f.dispatch('/api/module-records','POST',{...f.payload('',''),recordMode:'operational',inventoryPolicy:undefined,
   activityType:'support',activityName:'پلیسه‌گیری',healthyCount:0,totalCount:0,
   supportWork:{partName:'فک فلزی',quantity:1,size:'60P',productName}});
  assert.equal(setup.status,201,await setup.clone().text());
  const before=f.snapshot();
  const options=await f.dispatch('/api/module-records?optionsFor='+encodeURIComponent(productName));
  assert.equal(options.status,200,await options.clone().text());
  const {routes}=await options.json();
  const retiredModule='QC سوزن';
  assert.equal(routes.some(row=>row.label===retiredModule),false);
  const historicalOptions=await f.dispatch('/api/module-records?optionsFor='+encodeURIComponent(productName)+'&forRevision=1');
  assert.equal(historicalOptions.status,200,await historicalOptions.clone().text());
  const historicalQc=(await historicalOptions.json()).routes.find(row=>row.label===retiredModule);
  assert.ok(historicalQc);
  const stored=f.sql.prepare('SELECT scrap_details FROM module_records WHERE id=?');
  const wasteFor=id=>decodeModuleDetails(stored.get(id).scrap_details).waste.map(({part,count})=>({part,count}));
  const counts=rows=>rows.map(({part,count})=>({part,count}));
  const catalog=f.sql.prepare("SELECT code,name FROM inventory_catalog WHERE code IN ('ES005','ES006','ES007','ES026','ES027','ES028') ORDER BY code").all();
  assert.deepEqual(catalog.map(row=>row.code),codes);
  assert.ok(catalog.slice(0,3).every(row=>/ C /.test(row.name)));
  assert.ok(catalog.slice(3).every(row=>/C2/.test(row.name)));
  for(const moduleName of ['ربات سوزن','رکورد سوزن',retiredModule]){
   const route=moduleName===retiredModule?historicalQc:routes.find(row=>row.label===moduleName);
   assert.ok(route,moduleName);
   const {parts}=route;
   const wasteRows=sizes.map((size,index)=>({part:parts.find(part=>part==='منگنه استپلر سایز '+size),
    count:index+1,reason:'ضایعات آزمون',detail:''}));
   assert.ok(wasteRows.every(row=>row.part));
   const payload={...f.payload(productName,moduleName),...(moduleName==='رکورد سوزن'?{}:{needleType:'final'}),wasteRows};
   if(moduleName===retiredModule){
    const original=f.state.user;
    const recorder=f.sql.prepare("SELECT id,display_name AS displayName,role_title AS roleTitle FROM factory_users WHERE id='usr-yazdan' AND is_active=1").get();
    assert.ok(recorder);
    recorder.permissions=f.sql.prepare('SELECT view_id AS viewId,can_view AS canView,can_record AS canRecord FROM role_permissions WHERE role_title=?').all(recorder.roleTitle);
    const recordCount=()=>f.sql.prepare('SELECT COUNT(*) AS n FROM module_records').get().n;
    const count=recordCount();
    f.state.user=recorder;
    try{
     for(const request of [payload,{...payload,action:'preview-inventory'}]){
      const denied=await f.dispatch('/api/module-records','POST',request);
      assert.equal(denied.status,422,await denied.clone().text());
      assert.equal((await denied.json()).code,'MODULE_OPTION_RETIRED');
     }
    }finally{f.state.user=original;}
    assert.equal(recordCount(),count);
   }
   const key=crypto.randomUUID(), created=await f.seedLegacy(payload,key);
   assert.equal(created.status,201,await created.clone().text());
   const {record}=await created.json();
   assert.deepEqual(wasteFor(record.id),counts(wasteRows));
   const replay=await f.dispatch('/api/module-records','POST',payload,key);
   assert.equal(replay.status,200);
   assert.equal((await replay.json()).record.id,record.id);
   const editedWaste=wasteRows.map((row,index)=>({...row,count:index+4}));
   const edit=await f.dispatch('/api/module-records','POST',{...payload,action:'update',id:record.id,expectedRevision:0,
    reason:'اصلاح مستقل ضایعات سوزن',wasteRows:editedWaste});
   assert.equal(edit.status,200,await edit.clone().text());
   assert.deepEqual(wasteFor(record.id),counts(editedWaste));
  }
  assert.deepEqual(f.snapshot(),before);
 }finally{f.sql.close();}
});

test('all14 product module and entity projections retain baseline rules except two canonical valves for BPO12',privateCopy,async()=>{
 const baseline=JSON.parse(readFileSync(new URL('output/production-package-20261027/before-source-hashes.json',root),'utf8'));const file=new URL('app/lib/assembly-flow.mjs',root);let code=execFileSync('git',['show',baseline.head+':app/lib/assembly-flow.mjs'],{cwd:fileURLToPath(root),encoding:'utf8'});assert.equal(createHash('sha256').update(code).digest('hex'),baseline.files['app/lib/assembly-flow.mjs']);code=code.replace(/['"](\.\/[^'"]+\.mjs)['"]/g,(_,p)=>JSON.stringify(new URL(p,file).href));const old=await import('data:text/javascript;base64,'+Buffer.from(code).toString('base64'));
 const data=ts.transpileModule(readFileSync(new URL('app/data/factory-source-data.ts',root),'utf8'),{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText;const {modulesForProduct}=await import('data:text/javascript;base64,'+Buffer.from(data).toString('base64'));const f=await moduleFixFixture(),evidence=[];try{const before=f.snapshot(),products=f.sql.prepare('SELECT name,code FROM products WHERE is_active=1 ORDER BY code').all();assert.equal(products.length,14);for(const p of products){const fixed=buildModuleContext(modulesForProduct(p.name),[]),a=old.mergeAssemblyContext(await old.assemblyRouteOptions(f.d1,p.name),fixed),b=mergeAssemblyContext(await assemblyRouteOptions(f.d1,p.name),fixed);const project=rows=>rows.map(r=>({label:r.label,entityKey:r.entityKey||'',group:r.group,parts:r.parts})).sort((x,y)=>x.label.localeCompare(y.label));const previous=project(a),current=project(b);if(p.code==='BPO-12'){assert.deepEqual(current.filter(r=>!valves.includes(r.label)),previous);assert.deepEqual(current.filter(r=>valves.includes(r.label)).map(r=>r.entityKey).sort(),['trocar:پیش تولید ولو 4 تکه','trocar:پیش تولید ولو یک تکه'].sort());}else assert.deepEqual(current,previous,p.code);assert.equal(new Set(current.map(r=>r.label)).size,current.length);evidence.push({code:p.code,before:previous,after:current});}assert.deepEqual(f.snapshot(),before);console.log('PRODUCTION_MODULE_14_PROJECTIONS',JSON.stringify(evidence));}finally{f.sql.close();}
});

function seedValveFlowFixture(f){
 const variants=[['BPS-5','تروکار 5 سینگل'],['BPD-5','تروکار 5 دوقلو'],
  ['BPS-10','تروکار 10 سینگل'],['BPD-10','تروکار 10 دوقلو'],
  ['BPS-12','تروکار 12 سینگل'],['BPD-12','تروکار 12 دوقلو'],['BPO-12','تروکار 12 اپتیک']];
 const product=f.sql.prepare("INSERT INTO products(id,code,name,family,is_active) VALUES(?,?,?,'تروکار',1) ON CONFLICT(code) DO UPDATE SET name=excluded.name");
 for(const [code,productName] of variants)product.run('LOCAL-VALVE-'+code,code,productName);
 f.sql.exec(`
  INSERT INTO inventory_catalog(id,code,name,base_unit,is_active)
    VALUES('LOCAL-VALVE-CAT','LOCAL-VALVE-CODE','ورودی ساختگی ولو','عدد',1);
  INSERT INTO inventory_items(id,warehouse_id,item_name,unit,current_qty,catalog_item_id)
    VALUES('LOCAL-VALVE-STOCK','SYN-WH-ASSEMBLY','ورودی ساختگی ولو','عدد',0,'LOCAL-VALVE-CAT');
  INSERT INTO assembly_flow_versions(id,manifest_hash,cutoff,reason,actor_id,actor_name)
    VALUES('LOCAL-VALVE-FLOW','local-valve-fixture','1405/08/01','مرجع ساختگی آزمون','usr-azizi','آزمون محلی');
  INSERT INTO assembly_flow_entities(version_id,entity_key,family,name,kind,catalog_id,catalog_code,unit,stock_status)
    VALUES('LOCAL-VALVE-FLOW','trocar:raw-fixture','trocar','ورودی ساختگی ولو','raw',
      'LOCAL-VALVE-CAT','LOCAL-VALVE-CODE','عدد','linked');
 `);
 const route=f.sql.prepare(`INSERT INTO assembly_flow_entities(version_id,entity_key,family,name,kind)
  VALUES('LOCAL-VALVE-FLOW',?,'trocar',?,'module')`);
 const input=f.sql.prepare(`INSERT INTO assembly_flow_inputs(version_id,parent_key,component_key,quantity,source_row)
  VALUES('LOCAL-VALVE-FLOW',?,'trocar:raw-fixture',1,?)`);
 for(const [index,label] of valves.entries()){
  route.run('trocar:'+label,label);
  input.run('trocar:'+label,index+1);
 }
 return variants;
}

test('current valve choices resolve each canonical route once for synthetic single double and optical variants',async()=>{
 const f=await moduleFixFixture({synthetic:true});
 try{
  const products=seedValveFlowFixture(f),before=f.snapshot();
  for(const [code,productName] of products){
   const query=new URLSearchParams({optionsFor:productName});
   const r=await f.dispatch('/api/module-records?'+query);
   assert.equal(r.status,200,await r.clone().text());
   const {routes}=await r.json();
   for(const label of valves){
    assert.deepEqual(routes.filter(row=>row.label===label).map(row=>row.entityKey),
     code.endsWith('-5')?[]:['trocar:'+label],code+' '+label);
   }
  }
  assert.deepEqual(f.snapshot(),before);
 }finally{f.sql.close();}
});

test('older optical valve counts replay and revise with their skipped receipt even after stock arrives',async()=>{
 const f=await moduleFixFixture({synthetic:true});
 try{
  seedValveFlowFixture(f);
  const opt=f.sql.prepare("SELECT name FROM products WHERE code='BPO-12'").get();
  const setup=await f.dispatch('/api/module-records','POST',{...f.payload('',''),recordMode:'operational',inventoryPolicy:undefined,
   activityType:'support',activityName:'پلیسه‌گیری',healthyCount:0,totalCount:0,
   supportWork:{partName:'قطعهٔ آزمون',quantity:1,size:'12',productName:opt.name}});
  assert.equal(setup.status,201,await setup.clone().text());
  const receipt=f.sql.prepare('SELECT * FROM production_consumption_receipts WHERE record_id=?');
  const counts=f.sql.prepare('SELECT total_count,record_mode FROM module_records WHERE id=?');
  const old=[];
  for(const label of valves){
   const payload=f.payload(opt.name,label),key=crypto.randomUUID();
   const created=await f.seedLegacy(payload,key);
   assert.equal(created.status,201,await created.clone().text());
   const {record}=await created.json();
   assert.equal(record.consumption.status,'skipped');
   old.push({id:record.id,payload,key,receipt:receipt.all(record.id)});
  }
  f.sql.exec("UPDATE inventory_items SET current_qty=10 WHERE id='LOCAL-VALVE-STOCK'");
  const before=f.snapshot();
  for(const record of old){
   const replay=await f.dispatch('/api/module-records','POST',record.payload,record.key);
   assert.equal(replay.status,200,await replay.clone().text());
   assert.equal((await replay.json()).record.id,record.id);
   const edit=await f.dispatch('/api/module-records','POST',{...record.payload,action:'update',id:record.id,expectedRevision:0,
    reason:'اصلاح شمارش اپتیک در آزمون محلی',totalCount:3,healthyCount:3});
   assert.equal(edit.status,200,await edit.clone().text());
   assert.deepEqual({...counts.get(record.id)},{total_count:3,record_mode:'statistics_only'});
   assert.deepEqual(receipt.all(record.id),record.receipt);
  }
  assert.equal(new Set(old.map(row=>row.id)).size,2);
  assert.deepEqual(f.snapshot(),before);
 }finally{f.sql.close();}
});
