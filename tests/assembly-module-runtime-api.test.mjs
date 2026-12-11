import test from 'node:test';
import assert from 'node:assert/strict';
import {assemblyRuntimeFixture} from './fixtures/assembly-module-runtime-api.mjs';
import {STAPLER_STAGES} from '../app/lib/stapler-pilot.mjs';
import {importAssemblyFlow} from '../app/lib/assembly-flow.mjs';

const setup=t=>{const fixture=assemblyRuntimeFixture();t.after(()=>fixture.close());return fixture;};
const success=async(response,status=201)=>{assert.equal(response.status,status,await response.clone().text());return response.json();};

test('a module source link reads one historical receipt under existing module view permission',async t=>{
 const f=setup(t);f.pushers();
 const {record}=await success(await f.post(await f.payload()));
 const receipt=f.sql.prepare('SELECT id FROM assembly_module_receipts WHERE record_id=?').get(record.id);
 f.sql.prepare("UPDATE module_records SET created_at='2024-01-01' WHERE id=?").run(record.id);
 const insert=f.sql.prepare(`INSERT INTO module_records
  (id,work_date,operator_name,module_name,product_name,work_order,total_count,healthy_count,start_time,end_time,actual_minutes,created_at)
  VALUES(?,'1405/08/16','آزمون','ثبت تازه','محصول آزمون','',1,1,'08:00','09:00',60,'2026-01-01')`);
 for(let i=0;i<101;i++)insert.run('NEW-MODULE-'+i);
 f.sql.exec("UPDATE role_permissions SET can_view=0 WHERE id='TEST-test-deniedmodule'");
 const before=f.snapshot();
 const list=await success(await f.recordList('usr-yazdan'),200);
 assert.equal(list.records.some(row=>row.id===record.id),false);
 assert.ok(list.nextCursor);
 const exact='?recordId='+encodeURIComponent(record.id);
 const response=await f.recordList('usr-milad-zamani',exact);
 const result=await success(response,200);
 assert.equal(response.headers.get('Cache-Control'),'private, no-store');
 assert.equal(result.nextCursor,null);
 assert.deepEqual(result.records.map(row=>row.id),[record.id]);
 assert.equal(result.records[0].consumption.receiptId,receipt.id);
 assert.ok(result.records[0].consumption.allocations.some(line=>line.quantity>0));
 assert.equal(result.records[0].canCancel,false);
 assert.equal((await f.recordList('usr-yazdan','?recordId=UNKNOWN-MODULE')).status,404);
 assert.equal((await f.recordList('usr-yazdan',exact+'&cursor='+encodeURIComponent(list.nextCursor))).status,400);
 assert.equal((await f.recordList('test-denied',exact)).status,403);
 assert.equal(f.snapshot(),before);
});

test('operational recipe setting permission, stale user preview and real module create use the same published version',async t=>{
 const f=setup(t),productName='تروکار 12',moduleName='کانولا شیرخورده سایز 12',valve='شیر',cannula='کانولا سایز 12';
 f.sql.exec("UPDATE role_permissions SET can_edit=1 WHERE id='TEST-usr-milad-zamanimaster-definitions'");
 for(const [code,name] of [['VALVE',valve],['CAN12',cannula]])
  f.sql.prepare("INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES(?,?,?,'عدد')").run(code,code,name);
 const {id:flowVersionId}=await importAssemblyFlow(f.db,{
  cutoff:'1405/07/29',reason:'آزمون مبنای نصب شده',
  rows:[{family:'trocar',name:valve,quantity:8},{family:'trocar',name:cannula,quantity:6},{family:'trocar',name:moduleName,quantity:0}],
  recipes:[{family:'trocar',parent:moduleName,component:valve,quantity:1,sourceRow:1},{family:'trocar',parent:moduleName,component:cannula,quantity:1,sourceRow:2}],
  codeMap:{'trocar:شیر':'VALVE','trocar:کانولا سایز 12':'CAN12'},
 },{id:'usr-milad-zamani',displayName:'آزمون محلی'});
 const owner=await success(await f.operationalRecipes(productName),200);
 assert.deepEqual(owner.editableStageKeys,['trocar:'+moduleName]);
 assert.equal(owner.canEdit,true);
 const operator=await success(await f.operationalRecipes(productName,'usr-yazdan'),200);
 assert.equal(operator.canEdit,false);
 const payload={productName,flowVersionId,baseRevisionId:'',reason:'تصحیح دستور امروز',changes:[{parentKey:'trocar:'+moduleName,
  inputs:[{componentKey:'trocar:'+valve,quantity:2},{componentKey:'trocar:'+cannula,quantity:1}]}]};
 assert.equal((await f.saveOperationalRecipes(payload,'usr-yazdan')).status,403);
 const {preview}=await success(await f.post({action:'preview-inventory',productName,moduleName,totalCount:1,healthyCount:1}),200);
 assert.equal(preview.operationalRecipeRevisionId,'');
 const published=await success(await f.saveOperationalRecipes(payload),200);
 const body=await f.payload({recordMode:'operational',definitionRevisionId:undefined,productName,moduleName,totalCount:1,healthyCount:1,operationalRecipeRevisionId:''});
 const stale=await f.post(body);
 assert.equal(stale.status,409,await stale.clone().text());
 assert.equal(stale.headers.get('Idempotency-Status'),'rejected');
 assert.equal(f.qty(valve),8);
 const {preview:previewAfter}=await success(await f.post({action:'preview-inventory',productName,moduleName,totalCount:1,healthyCount:1}),200);
 assert.equal(previewAfter.operationalRecipeRevisionId,published.revisionId);
 assert.equal(previewAfter.inputs.find(input=>input.name===valve).requiredQty,2);
 const key=crypto.randomUUID(),current={...body,operationalRecipeRevisionId:previewAfter.operationalRecipeRevisionId};
 const {record}=await success(await f.post(current,{key}));
 const {replayed}=await success(await f.post(current,{key}),200);
 assert.equal(replayed,true);
 assert.equal(f.qty(valve),6);
 assert.equal(f.qty(cannula),5);
 assert.equal(f.sql.prepare("SELECT json_extract(details_json,'$.assemblyRecipeRevisionId') revision FROM record_operation_details WHERE record_id=?").get(record.id).revision,published.revisionId);
 await success(await f.saveOperationalRecipes({...payload,baseRevisionId:published.revisionId,changes:[
  {...payload.changes[0],inputs:[{componentKey:'trocar:'+valve,quantity:3},payload.changes[0].inputs[1]]},
 ]}),200);
 await success(await f.post({...current,action:'update',id:record.id,expectedRevision:0,totalCount:2,healthyCount:2,reason:'اصلاح شمارش ردیف قبلی'}),200);
 assert.equal(f.qty(valve),4);
 assert.equal(f.qty(cannula),4);
 assert.equal(f.sql.prepare("SELECT json_extract(details_json,'$.assemblyRecipeRevisionId') revision FROM record_operation_details WHERE record_id=?").get(record.id).revision,published.revisionId);
});
test('operational preview and create report both material shortages without consuming stock',async t=>{
 const f=setup(t),productName='تروکار 12',moduleName='کانولا شیرخورده سایز 12',valve='شیر',cannula='کانولا سایز 12';
 for(const [code,name] of [['VALVE',valve],['CAN12',cannula]])
  f.sql.prepare("INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES(?,?,?,'عدد')").run(code,code,name);
 await importAssemblyFlow(f.db,{
  cutoff:'1405/07/29',reason:'آزمون تجمیع کسری مواد',
  rows:[{family:'trocar',name:valve,quantity:8},{family:'trocar',name:cannula,quantity:6},{family:'trocar',name:moduleName,quantity:0}],
  recipes:[{family:'trocar',parent:moduleName,component:valve,quantity:1,sourceRow:1},{family:'trocar',parent:moduleName,component:cannula,quantity:1,sourceRow:2}],
  codeMap:{'trocar:شیر':'VALVE','trocar:کانولا سایز 12':'CAN12'},
 },{id:'usr-milad-zamani',displayName:'آزمون محلی'});
 const before=f.snapshot();
 const body=await f.payload({recordMode:'operational',definitionRevisionId:undefined,productName,moduleName,totalCount:10,healthyCount:10});
 const {preview,ready}=await success(await f.post({...body,action:'preview-inventory'}),200);
 assert.equal(ready,false);
 assert.deepEqual(preview.inputs.map(line=>[line.name,line.shortage]).sort(),[[valve,2],[cannula,4]].sort());
 assert.equal(preview.issues.length,2);
 const response=await f.post(body);
 assert.equal(response.status,400,await response.clone().text());
 assert.equal(response.headers.get('Idempotency-Status'),'rejected');
 const rejected=await response.json();
 assert.equal(rejected.issues?.length,2,rejected.error);
 for(const name of [valve,cannula]){
  assert.ok(rejected.issues.some(issue=>issue.includes(name)));
  assert.ok(rejected.error.includes(name));
 }
 assert.equal(f.snapshot(),before);
 f.sql.prepare("UPDATE inventory_items SET unit='متر' WHERE catalog_item_id=? AND warehouse_id='TEST-AM'").run('VALVE');
 const beforeInvalidUnit=f.snapshot();
 const independent=await success(await f.post({...body,action:'preview-inventory'}),200);
 assert.equal(independent.ready,false);
 assert.equal(independent.preview.issues.length,2);
 assert.ok(independent.preview.issues.some(issue=>issue.includes('واحد موجودی')&&issue.includes(valve)));
 assert.deepEqual(independent.preview.inputs.map(line=>[line.name,line.shortage]),[[cannula,4]]);
 const invalidUnit=await f.post(body);
 assert.equal(invalidUnit.status,400,await invalidUnit.clone().text());
 assert.equal((await invalidUnit.json()).issues.length,2);
 assert.equal(f.snapshot(),beforeInvalidUnit);
});

test('authorized correction reclassifies a pristine direct receipt without erasing stock history',async t=>{
 const f=setup(t);f.pushers();
 const original=await f.payload(),{record}=await success(await f.post(original));
 const old=f.sql.prepare('SELECT * FROM assembly_module_receipts WHERE record_id=?').get(record.id);
 const {productName,moduleName,partName,definitionRevisionId}=await f.correctionTarget();
 const edit={...original,action:'update',id:record.id,expectedRevision:0,productName,moduleName,definitionRevisionId,reason:'اصلاح مرحله اشتباه'};
 const key=crypto.randomUUID();
 const denied=await f.post(edit,{actor:'test-denied'});assert.equal(denied.status,403);
 await success(await f.post(edit,{key}),200);
 await success(await f.post(edit,{key}),200);
 assert.deepEqual([f.qty('کارتریج استپلر'),f.qty('پوشر زرد'),f.qty('پوشر نارنجی'),f.qty('ربات پوشر'),f.qty(partName),f.qty(moduleName)],[10,150,150,0,0,10]);
 const receipts=f.sql.prepare('SELECT * FROM assembly_module_receipts WHERE record_id=? ORDER BY revision_no').all(record.id);
 assert.equal(receipts.length,2);assert.deepEqual(receipts[0],old);assert.equal(receipts[1].definition_revision_id,definitionRevisionId);
 const linked=JSON.parse(receipts[1].receipt_json).identityCorrection;assert.equal(linked.previousReceiptId,old.id);assert.equal(linked.compensationAllocations.reduce((sum,row)=>sum+row.quantity,0),310);assert.equal(linked.compensationOutputs[0].quantity,10);
 const audit=f.sql.prepare('SELECT * FROM production_record_revisions WHERE source_id=?').all(record.id);
 assert.equal(audit.length,1);assert.equal(JSON.parse(audit[0].before_data).module_name,original.moduleName);assert.equal(JSON.parse(audit[0].after_data).module_name,moduleName);assert.equal(JSON.parse(audit[0].after_data).product_name,productName);assert.equal(audit[0].reason,edit.reason);
});
test('identity correction cannot consume its own retiring output or use a stale definition',async t=>{
 const f=setup(t);f.pushers();const original=await f.payload(),{record}=await success(await f.post(original));
 const target=await f.correctionTarget({fromPreviousOutput:true});
 const edit={...original,...target,action:'update',id:record.id,expectedRevision:0,reason:'اصلاح هویت ثبت آزمایشی'};
 const snapshot=()=>f.sql.prepare('SELECT id,current_qty FROM inventory_items ORDER BY id').all(),before=snapshot();
 const stale=await f.post({...edit,definitionRevisionId:original.definitionRevisionId});assert.equal(stale.status,409,await stale.clone().text());assert.equal((await stale.json()).code,'MODULE_REVISION_CONFLICT');
 const shortage=await f.post(edit);assert.equal(shortage.status,422,await shortage.clone().text());const error=await shortage.json();assert.equal(error.code,'INSUFFICIENT_STOCK');assert.equal(error.shortages[0].available,0);
 assert.deepEqual(snapshot(),before);assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM production_record_revisions').get().n,0);assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM assembly_module_receipts').get().n,1);
});
test('identity correction rolls back when the old output picks up a downstream wash',async t=>{
 const f=setup(t);f.pushers();const original=await f.payload(),{record}=await success(await f.post(original));
 const target=await f.correctionTarget(),item=f.sql.prepare("SELECT item_id AS id FROM assembly_module_output_links WHERE output_name='ربات پوشر'").get();
 const edit={...original,...target,action:'update',id:record.id,expectedRevision:0,reason:'اصلاح هویت با رقابت شست‌وشو'};
 f.raceNextWrite(()=>f.sql.prepare(`INSERT INTO assembly_module_washes(id,item_id,source_quantity,good,scrap,source_product,source_module,source_work_date,work_date,reason,actor_id,actor_name) VALUES('wash-race',?,10,10,0,?,?,?,?, 'شست‌وشوی آزمون','test','آزمون')`).run(item.id,original.productName,original.moduleName,original.workDate,original.workDate),queries=>queries.includes('UPDATE module_records SET'));
 const raced=await f.post(edit);assert.equal(raced.status,409,await raced.clone().text());
 const held=await f.post(edit);assert.equal(held.status,409,await held.clone().text());assert.equal((await held.json()).code,'MODULE_OUTPUT_IN_USE');
 assert.equal(f.qty(original.moduleName),10);assert.equal(f.qty(target.moduleName),0);assert.equal(f.qty(target.partName),20);assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM production_record_revisions').get().n,0);
});
test('separate and combined operational lock opening and tube pressing persist different operators and never double-consume material',async t=>{
 const f=setup(t);
 f.sql.exec(`INSERT OR REPLACE INTO factory_users(id,username,display_name,role_title,is_active) VALUES('usr-azizi','local-activity','آزمون','کمک‌سرپرست تولید',1);
 INSERT INTO app_sessions(id,user_id,expires_at) VALUES('test-session-usr-azizi','usr-azizi',datetime('now','+1 day'));
 INSERT INTO role_permissions(id,role_title,view_id,can_view,can_record) VALUES('TEST-ACTIVITY','کمک‌سرپرست تولید','module',1,1)
 ON CONFLICT(role_title,view_id) DO UPDATE SET can_view=1,can_record=1;
 INSERT INTO personnel(id,personnel_no,full_name,is_active) VALUES('TEST-SECOND','TEST-SECOND','اپراتور دوم آزمایشی',1)`);
 const base=await f.payload({recordMode:'operational',totalCount:1,healthyCount:1});
 delete base.definitionRevisionId;
 const stages=[['بازکردن قفل','TEST-PERSON'],['پرس لوله','TEST-SECOND'],['پرس لوله و باز کردن قفل','TEST-PERSON']];
 for(const [moduleName,operatorPersonnelId] of stages){
  const body={...base,moduleName,operatorPersonnelId},options={actor:'usr-azizi',key:crypto.randomUUID()};
  const {record}=await success(await f.post(body,options));
  assert.equal((await success(await f.post(body,options),200)).record.id,record.id);
 }
 const stored=f.sql.prepare("SELECT module_name,operator_user_id FROM module_records ORDER BY rowid").all();
 assert.deepEqual(stored.map(row=>[row.module_name,row.operator_user_id]),stages);
 assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM inventory_movements').get().n,0);
});
test('needle QC is retired for new Stapler module registrations and remains replayable and readable in history',async t=>{
 const f=setup(t);
 const base=await f.payload({recordMode:'operational',moduleName:'پرس لوله',totalCount:1,healthyCount:1});
 delete base.definitionRevisionId;
 const actor='usr-yazdan';
 const legacy=await success(await f.post(base,{actor})),legacyId=legacy.record.id;
 const old={...base,moduleName:'QC سوزن',needleType:'final'},key=crypto.randomUUID();
 f.sql.prepare("UPDATE module_records SET module_name='QC سوزن' WHERE id=?").run(legacyId);
 const {payloadHash}=await import('../app/lib/operation-payload.mjs');
 f.sql.prepare("INSERT INTO operation_requests(user_id,scope,request_key,payload_hash,entity_id) VALUES(?,'module:create',?,?,?)")
  .run(actor,key,await payloadHash(old),legacyId);
 for(const mode of ['operational','statistics_only']){
  const options=await success(await f.options('استپلر 60P',mode),200);
  assert.equal(options.routes.some(row=>row.label==='QC سوزن'),false);
 }
 const historical=await success(await f.recordList(actor,'?optionsFor='+encodeURIComponent('استپلر 60P')+'&forRevision=1'),200);
 assert.ok(historical.routes.some(row=>row.label==='QC سوزن'));
 assert.equal((await success(await f.recordList(actor),200)).records.find(row=>row.id===legacyId).moduleName,'QC سوزن');
 const denied=await f.post(old,{actor});
 assert.equal(denied.status,422,await denied.clone().text());
 const preview=await f.post({...old,action:'preview-inventory'},{actor});
 assert.equal(preview.status,422,await preview.clone().text());
 const replay=await success(await f.post(old,{actor,key}),200);
 assert.equal(replay.record.id,legacyId);
 await success(await f.post({...old,action:'update',id:legacyId,expectedRevision:0,reason:'بازبینی سابقهٔ آزمون',notes:'یادداشت جدید آزمون'},{actor}),200);
 assert.equal(f.sql.prepare("SELECT notes FROM module_records WHERE id=?").get(legacyId).notes,'یادداشت جدید آزمون');
 assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM module_records').get().n,1);
 assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM inventory_movements').get().n,0);
});
test('legacy operational without either marker still consumes direct parts, stops shortage, and never consumes pusher parts twice',async t=>{const f=setup(t);for(const stage of STAPLER_STAGES.slice(0,2))for(const input of stage.inputs.filter(i=>i.kind!=='wip')){const id='TEST-CAT-'+crypto.randomUUID();f.sql.prepare("INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES(?,?,?,'عدد')").run(id,id,input.name);f.stock(input.name,input.quantity*10);}const body=await f.payload();delete body.definitionRevisionId;delete body.recordMode;await success(await f.post(body));assert.equal(f.qty('ربات پوشر'),10);assert.equal(f.qty('پوشر سه دندانه چپ'),0);const before=f.snapshot();const shortage=await f.post(body);assert.equal(shortage.status,400,await shortage.clone().text());assert.match((await shortage.json()).error,/موجودی قابل مصرف/);assert.equal(f.snapshot(),before);await success(await f.post({...body,moduleName:'ربات سوزن',needleType:'final'}));assert.equal(f.qty('ربات پوشر'),0);assert.equal(f.qty('ربات سوزن'),10);assert.equal(f.sql.prepare("SELECT count(*) n FROM inventory_movements WHERE item_name='پوشر سه دندانه چپ' AND movement_type='production_consume'").get().n,1);assert.equal(f.sql.prepare('SELECT count(*) n FROM assembly_module_receipts').get().n,0);});
test('legacy operational preparation lists known shortages and an independent catalog issue with no write',async t=>{
 const f=setup(t);
 const inputs=STAPLER_STAGES[0].inputs;
 for(const [index,input] of inputs.entries()){
  if(index!==0)f.sql.prepare("INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES(?,?,?,'عدد')").run('LEGACY-'+index,'LEGACY-'+index,input.name);
  f.stock(input.name,index===1?10:1);
 }
 const body=await f.payload({recordMode:undefined,definitionRevisionId:undefined});
 const before=f.snapshot(),{preview,ready}=await success(await f.post({...body,action:'preview-inventory'}),200);
 assert.equal(ready,false);
 assert.deepEqual(preview.inputs.map(line=>[line.name,line.shortage]),[[inputs[1].name,0],[inputs[2].name,149]]);
 assert.equal(preview.issues.length,2);
 assert.ok(preview.issues.some(issue=>issue.includes(inputs[0].name)));
 assert.ok(preview.issues.some(issue=>issue.includes(inputs[2].name)));
 const response=await f.post(body);
 assert.equal(response.status,400,await response.clone().text());
 assert.deepEqual((await response.json()).issues,preview.issues);
 assert.equal(f.snapshot(),before);
});
test('actual module-records API consumes pusher recipe once and same-key replay has no new movements',async t=>{const f=setup(t);f.pushers();const body=await f.payload(),key=crypto.randomUUID(),created=await success(await f.post(body,{key}));assert.ok(created.record.id);assert.equal(created.record.consumption?.status,'applied');assert.equal(created.record.consumption?.sourceKind,'assembly_direct');assert.equal(f.qty('کارتریج استپلر'),0);assert.equal(f.qty('پوشر زرد'),0);assert.equal(f.qty('پوشر نارنجی'),0);assert.equal(f.qty('ربات پوشر'),10);assert.equal(f.sql.prepare("SELECT count(*) n FROM inventory_movements WHERE movement_type='production_consume'").get().n,3);assert.equal(f.sql.prepare("SELECT count(*) n FROM inventory_movements WHERE movement_type='production_output'").get().n,1);const before=f.snapshot();const replay=await success(await f.post(body,{key}),200);assert.equal(replay.replayed,true);assert.equal(replay.record.id,created.record.id);assert.equal(f.snapshot(),before);});
test('missing revision and record-mode bypasses fail without new operational records',async t=>{const f=setup(t);f.pushers();for(const change of[body=>delete body.definitionRevisionId,body=>delete body.recordMode,body=>body.recordMode='operational',body=>body.productName='تروکار 12']){const body=await f.payload();change(body);const before=f.snapshot(),response=await f.post(body);assert.ok([400,409,422].includes(response.status),await response.text());assert.equal(f.snapshot(),before);}});
test('yellow pusher shortage422 is exact with optional policy or without any policy and creates no stock',async t=>{const f=setup(t);f.pushers(10,149);for(const extra of[{}, {inventoryPolicy:'if_available'}]){const body=await f.payload(extra),before=f.snapshot(),response=await f.post(body);assert.equal(response.status,422,await response.clone().text());const error=await response.json();assert.equal(error.code,'INSUFFICIENT_STOCK');assert.ok(error.shortages.some(row=>row.available===149&&row.required===150&&row.shortage===1));assert.match(error.error,/پوشر/);assert.equal(f.snapshot(),before);}});
test('direct module preview and create keep both shortages as distinct issues next to a sufficient input',async t=>{
 const f=setup(t);f.pushers(10,149);
 f.sql.prepare("UPDATE inventory_items SET current_qty=148 WHERE item_name=?").run('پوشر نارنجی');
 const before=f.snapshot(),body=await f.payload();
 const {preview,ready}=await success(await f.post({...body,action:'preview-inventory'}),200);
 assert.equal(ready,false);
 assert.deepEqual(preview.inputs.map(line=>[line.name,line.shortage]).sort(),[['پوشر سه دندانه چپ',1],['پوشر سه دندانه راست',2],['کارتریج استپلر',0]].sort());
 const response=await f.post(body);
 assert.equal(response.status,422,await response.clone().text());
 const result=await response.json();
 assert.equal(result.code,'INSUFFICIENT_STOCK');
 assert.equal(result.issues.length,2);
 assert.deepEqual(result.issues,preview.issues);
 assert.deepEqual(result.shortages.map(line=>line.shortage).sort(),[1,2]);
 assert.equal(f.snapshot(),before);
});
test('permissions and unknown actions cannot create a module record',async t=>{const f=setup(t);f.pushers();const body=await f.payload(),before=f.snapshot();assert.equal((await f.post(body,{actor:'test-denied'})).status,403);assert.equal((await f.post({...body,action:'arbitrary-operation'})).status,400);assert.equal(f.snapshot(),before);});
test('preview reports fresh full availability rather than only the allocated quantity',async t=>{const f=setup(t);f.pushers(20);const before=f.snapshot(),response=await success(await f.post(await f.payload({action:'preview-inventory'})),200);assert.ok(response.preview.inputs.some(r=>r.requiredQty===150&&r.availableQty===300));assert.equal(f.snapshot(),before);});
test('actual API laser uses one stable pair across both markings and tube brand is nonunique without stock',async t=>{const f=setup(t),holder=f.stock('هولدر کارتریج استپلر',1),anvil=f.stock('انویل',1),body=await f.payload({moduleName:'لیزر کارتریج',totalCount:1,healthyCount:1,traceHolderSourceId:holder,traceAnvilSourceId:anvil,tracePairRows:'CODE-1 | CODE-1',traceReason:'ثبت واقعی شماره جفت'});await success(await f.post(body));const pair=f.sql.prepare('SELECT pair_code FROM assembly_module_trace_pairs').get().pair_code;await success(await f.post({...body,moduleName:'لیزر فک فلزی'}));assert.equal(f.sql.prepare('SELECT count(*) n FROM assembly_module_trace_pairs').get().n,1);assert.equal(f.sql.prepare('SELECT count(*) n FROM assembly_module_trace_uses WHERE pair_code=?').get(pair).n,2);for(let n=0;n<2;n++)await success(await f.post(await f.payload({moduleName:'لیزر لوله',totalCount:1,healthyCount:1,traceBrandText:'برند آزمون'})));assert.equal(f.sql.prepare('SELECT count(*) n FROM assembly_module_brand_marks').get().n,2);assert.equal(f.sql.prepare('SELECT count(*) n FROM inventory_movements').get().n,0);});
test('optical module consumes only its three direct parts and clips montage press glue preserve prior consumption',async t=>{const f=setup(t);f.sql.prepare("INSERT INTO products(id,code,name,family,is_active) VALUES('TEST-OPT','TEST-OPT','تروکار اپتیکال سینگل','تروکار',1)").run();for(const name of ['U اپتیکال','کانولا اپتیکال','آپرکپ اپتیکال'])f.stock(name,10);await success(await f.post(await f.payload({productName:'تروکار اپتیکال سینگل',moduleName:'ماژول 1 اپتیکال'})));assert.equal(f.qty('ماژول 1 اپتیکال'),10);for(const name of ['U اپتیکال','کانولا اپتیکال','آپرکپ اپتیکال'])assert.equal(f.qty(name),0);const state=await(await f.definitions()).json(),montage=state.modules.find(m=>m.name==='ماژول مونتاژ لارج');for(const input of montage.inputs)f.stock(input.name,input.quantity*10);f.sql.exec("INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES('CLIP-GLUE','ec013','چسب کلیپس','رول'); INSERT INTO inventory_items(id,warehouse_id,item_name,unit,current_qty,catalog_item_id) VALUES('CLIP-GLUE-LOT','TEST-AM','چسب کلیپس','رول',0.001,'CLIP-GLUE')");for(const moduleName of ['ماژول مونتاژ لارج','ماژول پرس لارج','ماژول چسب لارج'])await success(await f.post(await f.payload({productName:'کلیپس L',moduleName})));assert.equal(f.qty('ماژول مونتاژ لارج'),0);assert.equal(f.qty('ماژول پرس لارج'),0);assert.equal(f.qty('ماژول چسب لارج'),10);assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM inventory_movements WHERE item_name='کارتریج لارج' AND movement_type='production_consume'").get().n,1);});
test('legacy fallback cannot consume a new repair-only output as healthy WIP',async t=>{const f=setup(t);f.pushers();await success(await f.post(await f.payload({healthyCount:0,repairPendingCount:10})));for(const input of STAPLER_STAGES[1].inputs.filter(i=>i.kind!=='wip')){const id='TEST-CAT-'+crypto.randomUUID();f.sql.prepare("INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES(?,?,?,'عدد')").run(id,id,input.name);f.stock(input.name,input.quantity*10);}const body=await f.payload({moduleName:'ربات سوزن',needleType:'final'});delete body.definitionRevisionId;delete body.recordMode;const before=f.snapshot(),response=await f.post(body);assert.equal(response.status,400,await response.clone().text());assert.match((await response.json()).error,/موجودی قابل مصرف/);assert.equal(f.snapshot(),before);});
test('notes-only correction creates no movements; quantity correction keeps original recipe after settings edit',async t=>{const f=setup(t);f.pushers(30);const body=await f.payload(),created=await success(await f.post(body)),id=created.record.id;const movements=f.sql.prepare('SELECT * FROM inventory_movements ORDER BY id').all();const edit={...body,action:'update',id,expectedRevision:0,reason:'اصلاح توضیح ثبت',notes:'شرح تازه'};await success(await f.post(edit),200);assert.deepEqual(f.sql.prepare('SELECT * FROM inventory_movements ORDER BY id').all(),movements);const state=await(await f.definitions()).json(),modules=structuredClone(state.modules);modules.find(row=>row.name==='ربات پوشر').inputs.find(row=>row.name==='پوشر سه دندانه چپ').quantity=20;await success(await f.saveDefinitions({baseRevisionId:state.revisionId,modules,reason:'ضریب جدید برای آینده'}),200);await success(await f.post({...edit,expectedRevision:1,totalCount:12,healthyCount:12}),200);assert.equal(f.qty('پوشر زرد'),450-12*15);assert.equal(f.qty('ربات پوشر'),12);const receipt=f.sql.prepare('SELECT definition_json FROM assembly_module_receipts WHERE record_id=? ORDER BY revision_no DESC LIMIT 1').get(id);assert.equal(JSON.parse(receipt.definition_json).inputs.find(row=>row.name==='پوشر سه دندانه چپ').quantity,15);});
test('generic warehouse out of WIP prevents correction and does not reverse consumed output',async t=>{const f=setup(t);f.pushers();const body=await f.payload(),created=await success(await f.post(body)),id=created.record.id,item=f.sql.prepare("SELECT * FROM inventory_items WHERE item_name='ربات پوشر'").get();f.sql.prepare('UPDATE inventory_items SET current_qty=current_qty-1 WHERE id=?').run(item.id);f.sql.prepare("INSERT INTO inventory_movements(id,movement_type,warehouse_id,item_id,item_name,unit,quantity,lot_number,movement_date,reference_no,notes,created_by_user_id,created_by_name) VALUES(?,'out','TEST-AM',?,'ربات پوشر','عدد',1,'','1405/08/14','TEST-WAREHOUSE-OUT','خروج عمومی آزمون','usr-yazdan','آزمون')").run(crypto.randomUUID(),item.id);const before=f.snapshot(),response=await f.post({...body,action:'update',id,expectedRevision:0,totalCount:9,healthyCount:9,reason:'اصلاح پس از خروج'});assert.equal(response.status,409,await response.clone().text());assert.equal(f.snapshot(),before);});
test('self-service module definition appears in selector API and consumes only its direct existing component',async t=>{const f=setup(t);const state=await(await f.definitions()).json(),modules=structuredClone(state.modules),name='مونتاژ آزمون تنظیمات';f.sql.exec("INSERT INTO inventory_catalog(id,code,name,base_unit,is_active) VALUES('test-part','TEST-PART','قطعه تعریف تست','عدد',1)");modules.push({id:'stapler:'+name,family:'stapler',name,displayName:name,code:'TEST-STP-MODULE',kind:'module',inputs:[{name:'قطعه تعریف تست',catalogItemId:'test-part',quantity:2,unit:'عدد',source:'manual'}],references:[],source:'manual'});const saved=await success(await f.saveDefinitions({baseRevisionId:state.revisionId,modules,reason:'افزودن مرحله از تنظیمات'}),200);const options=await success(await f.options('استپلر 60P'),200);assert.equal(options.definitionRevisionId,saved.revisionId);assert.ok(options.routes.some(row=>row.label===name));const part=f.stock('کارتریج استپلر',20);f.sql.prepare("UPDATE inventory_items SET catalog_item_id='test-part' WHERE id=?").run(part);await success(await f.post(await f.payload({moduleName:name,totalCount:4,healthyCount:4})));assert.equal(f.qty('کارتریج استپلر'),12);assert.equal(f.qty(name),4);assert.equal(f.sql.prepare("SELECT count(*) n FROM inventory_movements WHERE movement_type='production_consume'").get().n,1);});
test('editable clips graph includes a new predecessor in existing module inputs and does not consume its raw parts twice',async t=>{const f=setup(t);const state=await(await f.definitions()).json(),modules=structuredClone(state.modules),name='مرحله جدید کارتریج لارج',assembly=modules.find(row=>row.family==='clips'&&row.name==='ماژول مونتاژ لارج');const sourceInput=assembly.inputs.find(row=>row.name==='کارتریج لارج');assert.ok(sourceInput);f.sql.exec("INSERT INTO inventory_catalog(id,code,name,base_unit,is_active) VALUES('test-part','TEST-PART','کارتریج لارج','عدد',1)");assembly.inputs=assembly.inputs.map(row=>row===sourceInput?{...row,name,moduleId:'clips:'+name,quantity:1}:row);modules.push({id:'clips:'+name,family:'clips',name,code:'TEST-CLIPS-MODULE',kind:'module',inputs:[{...sourceInput,catalogItemId:'test-part',quantity:2,source:'manual'}],references:[],source:'manual'});await success(await f.saveDefinitions({baseRevisionId:state.revisionId,modules,reason:'افزودن پیش‌مرحله به مونتاژ'}),200);const options=await success(await f.options('کلیپس L'),200);assert.ok(options.routes.some(row=>row.label===name),'new reachable predecessor must be selectable');const part=f.stock('کارتریج لارج',20);f.sql.prepare("UPDATE inventory_items SET catalog_item_id='test-part' WHERE id=?").run(part);for(const row of assembly.inputs.filter(row=>row.name!==name&&row.quantity>0))f.stock(row.name,row.quantity*10);await success(await f.post(await f.payload({productName:'کلیپس L',moduleName:name})));await success(await f.post(await f.payload({productName:'کلیپس L',moduleName:assembly.name})));assert.equal(f.qty('کارتریج لارج'),0);assert.equal(f.qty(name),0);assert.equal(f.qty(assembly.name),10);assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM inventory_movements WHERE item_name='کارتریج لارج' AND movement_type='production_consume'").get().n,1);});

test('module reset DELETE and POST atomically reject a brand record arriving after preflight',async t=>{for(const method of ['DELETE','POST']){const f=setup(t);f.sql.exec("INSERT INTO access_operation_grants(subject_type,subject_id,scope,action,allowed) VALUES('user','usr-milad-zamani','module','delete',1)");const payload=await f.payload({moduleName:'لیزر لوله',totalCount:1,healthyCount:1,traceBrandText:'برند آزمون رقابت'});f.raceNextWrite(async()=>{await success(await f.post(payload));});const response=method==='DELETE'?await f.deleteModules():await f.post({action:'reset-test-data',resetKey:'LOCAL-RESET-KEY'},{actor:'usr-milad-zamani'});assert.equal(response.status,409,await response.clone().text());assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM assembly_module_brand_marks b JOIN module_records r ON r.id=b.record_id').get().n,1);assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM module_records').get().n,1);}});
test('final rivet shortage preview still shows available holder and raw pins without consuming either',async t=>{
 const f=setup(t);
 f.sql.exec("INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES('PIN','ES018','پرچ بغل','عدد'); INSERT INTO assembly_flow_versions(id,manifest_hash,cutoff,reason,actor_id,actor_name) VALUES('V','V','1405/07/29','آزمون','TEST','TEST')");
 const raw=f.stock('پین خام',5962);
 f.sql.prepare("UPDATE inventory_items SET catalog_item_id='PIN' WHERE id=?").run(raw);
 for(const [stage,quantity] of [['پرچ بغل',52],['مونتاژ هولدر فلزی محصول نهایی',321]]){
  const id=f.stock(stage,quantity);
  f.sql.prepare("UPDATE inventory_items SET item_category='assembly_module',catalog_item_id=? WHERE id=?").run(stage==='پرچ بغل'?'PIN':'',id);
  f.sql.prepare("INSERT INTO assembly_flow_entities(version_id,entity_key,family,name,kind,unit,stock_status) VALUES('V',?,'stapler',?,'module','عدد','linked')").run('stapler:'+stage,stage);
  f.sql.prepare("INSERT INTO assembly_flow_stock_entities VALUES(?,'V',?)").run(id,'stapler:'+stage);
 }
 const before=f.snapshot(),result=await success(await f.post(await f.payload({action:'preview-inventory',moduleName:'پرچ نهایی هولدر و فک فلزی',totalCount:245,healthyCount:245})),200);
 assert.equal(result.ready,false);
 assert.deepEqual(result.preview.inputs.map(i=>[i.name,i.requiredQty,i.availableQty,i.shortage]).sort(),[['پرچ بغل',245,52,193],['مونتاژ هولدر فلزی محصول نهایی',245,321,0],['پین پرچ کارتریج',490,5962,0]].sort());
 assert.equal(f.snapshot(),before);
});
