import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync,mkdirSync,writeFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {modulePayload,parityApi} from './fixtures/production-mode-parity-api.mjs';
import {canRecordIndependentStatistics,productionRecordModeForUser} from '../app/lib/production-record-mode.mjs';
const available=existsSync(new URL('../output/liara-migration/release-0.22.71-offinstance-1792990285238/restored/erp.sqlite',import.meta.url));
test('real cookie authentication on SQLite copy allows both actors statistics and retains operational stock/order guards',{skip:!available?'Private restored DB unavailable':false},async t=>{
 const f=await parityApi(t);const evidence=[];
 const p=f.context.daily.products.find(p=>p.code==='STP-60P')||f.context.daily.products[0];
 const daily={formType:'production',productId:p.id,productName:p.name,workDate:'1405/08/04',totalCount:2,acceptedCount:2,repairedCount:0,scrapCount:0,rejectedCount:0,outputLotNumber:'LOCAL-PARITY'};
 const revision=f.sql.prepare('SELECT id,revision_no FROM bom_revisions WHERE product_id=? ORDER BY revision_no DESC LIMIT 1').get(p.id);assert.ok(revision);
 const plan=f.sql.prepare('SELECT id FROM production_plans LIMIT 1').get();assert.ok(plan);
 const dailyOperational={...daily,planId:plan.id,bomRevisionId:revision.id,bomRevisionNo:revision.revision_no};
 const m={activityType:'production',productName:'استپلر 60P',moduleName:'ربات سوزن',needleType:'final',operatorPersonnelId:f.context.module.personnel[0].id,operatorName:f.context.module.personnel[0].fullName,workDate:'1405/08/04',shift:'1',totalCount:2,healthyCount:2,repairedCount:0,repairPendingCount:0,washingCount:0,returnedCount:0,downtimeMinutes:0,startTime:'08:00',endTime:'09:00',wasteRows:[],previousModuleReturnDetails:[],helpers:[],workOrder:''};
 // Empty stock is an isolated local precondition; source backup is never changed.
 f.sql.exec('UPDATE inventory_items SET current_qty=0');const before=f.snapshot();
 for(const id of ['usr-azizi','usr-yazdan']){
  const actor=await f.actor(id);assert.equal(actor.id,id);assert.equal(actor.accessResolved,true);assert.ok(actor.permissions.find(p=>p.viewId==='forms').canRecord);
  for(const [kind,payload]of [['module',m],['workflow',daily]]){
   const key=randomUUID(),stats={...payload,recordMode:'statistics_only',inventoryPolicy:'if_available'};
   let r=await f.post(id,kind,stats,key);assert.equal(r.status,201,`${id}/${kind}: ${await r.clone().text()}`);const saved=await r.json();assert.equal(saved.record.record_mode??saved.record.recordMode,'statistics_only');assert.equal(saved.record.consumption.status,'skipped');
   const unchanged=f.snapshot();r=await f.post(id,kind,stats,key);assert.ok(r.ok);assert.equal((await r.json()).record.id,saved.record.id);assert.deepEqual(f.snapshot(),unchanged);
   // An operational request cannot borrow the statistics permission to bypass physical prerequisites.
   r=await f.post(id,kind,{...(kind==='workflow'?dailyOperational:payload),recordMode:'operational'});const rejection=await r.json();assert.ok([400,409].includes(r.status),`${id}/${kind}: ${JSON.stringify(rejection)}`);assert.match(rejection.error,kind==='module'?/موجودی|کسری|قطعه|مواد/:/دستور تولید/);assert.deepEqual(f.snapshot(),before);
   evidence.push({id,kind,realCookieSession:true,statisticsCreated:true,skippedReceiptReplayedOnce:true,operationalRejectedWithoutPhysicalPrerequisites:true,operationalError:rejection.error});
  }
 }
 assert.deepEqual(f.snapshot(),before);assert.equal(f.sourceHash(),f.sourceSha256);
 const out=new URL('../output/production-package-20261027/mode-parity/',import.meta.url);mkdirSync(out,{recursive:true});writeFileSync(new URL('copy-api-report.json',out),JSON.stringify({sourceSha256:f.sourceSha256,sourceUnchanged:true,protectedTables:Object.keys(before).length,evidence},null,2)+'\n');
});
if(available)test('real permission overrides revoke statistics record from both authorized actors and third actor remains denied',async t=>{
 const f=await parityApi(t),payload={formType:'production',recordMode:'statistics_only',inventoryPolicy:'if_available',productId:f.context.daily.products[0].id,workDate:'1405/08/04',totalCount:1,acceptedCount:1};
 for(const id of ['usr-azizi','usr-yazdan']){
  for(const view of ['forms','module'])f.sql.prepare("INSERT INTO user_permission_overrides(user_id,view_id,can_view,can_record,can_edit,can_approve,updated_by_user_id) VALUES(?,?,1,0,0,0,'usr-milad-zamani') ON CONFLICT(user_id,view_id) DO UPDATE SET can_record=0").run(id,view);
  const actor=await f.actor(id);assert.equal(actor.permissions.find(p=>p.viewId==='forms').canRecord,0);
  for(const kind of ['module','workflow'])assert.equal((await f.post(id,kind,payload)).status,403);
 }
 for(const kind of ['module','workflow'])assert.equal((await f.post('usr-milad-zamani',kind,payload)).status,403);
 assert.equal(f.sourceHash(),f.sourceSha256);
});
if(available)test('both actors edit skipped statistics on real SQLite copy without retroactive consumption after stock arrives',async t=>{
 const f=await parityApi(t);f.sql.exec('UPDATE inventory_items SET current_qty=0');
 for(const id of ['usr-azizi','usr-yazdan']){
  const payload={formType:'production',recordMode:'statistics_only',inventoryPolicy:'if_available',productId:f.context.daily.products[0].id,workDate:'1405/08/04',totalCount:1,acceptedCount:1,repairedCount:0,scrapCount:0,rejectedCount:0,outputLotNumber:'LOCAL-SKIPPED'};
  const r=await f.post(id,'workflow',payload);assert.equal(r.status,201,await r.clone().text());const saved=await r.json();assert.equal(saved.record.consumption.status,'skipped');
  const receipt=f.sql.prepare('SELECT * FROM production_consumption_receipts WHERE record_id=?').all(saved.record.id);
  f.sql.exec('UPDATE inventory_items SET current_qty=10000');const before=f.snapshot();
  const edit=await f.post(id,'workflow',{action:'update',id:saved.record.id,expectedRevision:0,reason:'اصلاح آمار پس از رسیدن مواد در کپی',totalCount:2,acceptedCount:2});assert.equal(edit.status,200,await edit.clone().text());
  assert.deepEqual(f.snapshot(),before);assert.deepEqual(f.sql.prepare('SELECT * FROM production_consumption_receipts WHERE record_id=?').all(saved.record.id),receipt);
 }
 assert.equal(f.sourceHash(),f.sourceSha256);
});

test('real cookie and effective grants enforce current production-statistics rules on both routes',async t=>{
 const f=await parityApi(t,{synthetic:true});
 f.sql.exec(`INSERT INTO factory_users(id,username,display_name,role_title)
  VALUES('LOCAL-OTHER','test-other','آزمون هم‌نقش','سرپرست تولید')`);
 const moduleRequest=modulePayload(f);
 const operationalModule={...modulePayload(f,'استپلر 60P','ربات سوزن'),needleType:'final',
  recordMode:'operational',inventoryPolicy:undefined};
 const product=f.sql.prepare("SELECT id FROM products WHERE code='STP-60P'").get();
 const daily={formType:'production',recordMode:'statistics_only',inventoryPolicy:'if_available',
  productId:product.id,workDate:moduleRequest.workDate,totalCount:2,acceptedCount:2,repairedCount:0,scrapCount:0,rejectedCount:0,outputLotNumber:"LOCAL-PARITY"};
 const businessCounts=()=>['module_records','workflow_records'].map(table=>f.sql.prepare('SELECT COUNT(*) AS n FROM '+table).get().n);
 f.sql.prepare("INSERT INTO bom_revisions(id,product_id,revision_no) VALUES('LOCAL-PARITY-BOM',?,1)").run(product.id);
 const warehouse=f.sql.prepare("SELECT id FROM warehouses WHERE code='WH-ASSEMBLY'").get().id;
 const partNames=['ربات پوشر','منگنه استپلر سایز 3','منگنه استپلر سایز 3.5','منگنه استپلر سایز 4'];
 const insertCatalog=f.sql.prepare("INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES(?,?,?,'عدد')");
 const insertStock=f.sql.prepare("INSERT INTO inventory_items(id,warehouse_id,item_name,catalog_item_id,unit,current_qty) VALUES(?,?,?,?,'عدد',?)");
 for(const [index,name] of partNames.entries()){
  const catalogId='LOCAL-PARITY-CAT-'+index;
  insertCatalog.run(catalogId,index===0?'WIP-STP-PUSHER':'LOCAL-PARITY-RAW-'+index,name);
  insertStock.run('LOCAL-PARITY-STOCK-'+index,warehouse,name,catalogId,index===0?0:100);
 }
 const moduleWriteTables=['module_records','module_record_helpers','record_operation_details',
  'production_consumption_receipts','production_consumption_lines','assembly_module_receipts',
  'production_record_revisions','operation_requests','audit_events'];
 const moduleWriteState=()=>({physical:f.snapshot(),tables:Object.fromEntries(moduleWriteTables.map(
  name=>[name,f.sql.prepare('SELECT * FROM '+name+' ORDER BY rowid').all()]))});
 const before=f.snapshot();
 for(const id of ['usr-azizi','usr-yazdan']){
  const actor=await f.actor(id);
  assert.equal(actor.id,id);
  for(const view of ['forms','module'])assert.ok(actor.permissions.find(p=>p.viewId===view)?.canRecord);
  const key=randomUUID(), response=await f.post(id,'workflow',daily,key);
  assert.equal(response.status,201,await response.clone().text());
  const saved=(await response.json()).record;
  assert.equal(saved.recordMode,'statistics_only');
  assert.equal(saved.consumption.status,'skipped');
  const replay=await f.post(id,'workflow',daily,key);
  assert.equal(replay.status,201);
  assert.equal((await replay.json()).record.id,saved.id);
  const operational=await f.post(id,'workflow',{...daily,recordMode:'operational',inventoryPolicy:undefined,
   productName:moduleRequest.productName,planId:'LOCAL-PLAN',bomRevisionId:'LOCAL-PARITY-BOM',bomRevisionNo:1});
  assert.equal(operational.status,400);
  assert.match((await operational.json()).error,/دستور تولید/);
  const beforeModuleWrites=moduleWriteState();
  const stockDenial=await f.post(id,'module',operationalModule);
  assert.equal(stockDenial.status,400,await stockDenial.clone().text());
  assert.equal((await stockDenial.json()).error,
   'موجودی قابل مصرف «ربات پوشر» در انبار مونتاژ 0 عدد است؛ نیاز این ثبت 2 عدد، کسری ۲ عدد. ابتدا تحویل به مونتاژ یا تولید مرحله قبل را ثبت کنید.');
  assert.deepEqual(moduleWriteState(),beforeModuleWrites);

  const moduleKey=randomUUID();
  const moduleResponse=await f.post(id,'module',moduleRequest,moduleKey);
  assert.equal(moduleResponse.status,id==='usr-azizi'?403:201,await moduleResponse.clone().text());
  if(id==='usr-azizi'){
   assert.equal((await moduleResponse.json()).code,'MODULE_OPERATIONAL_REQUIRED');
   assert.deepEqual(moduleWriteState(),beforeModuleWrites);
  }else{
   const {record}=await moduleResponse.json();
   assert.equal(record.record_mode,'statistics_only');
   assert.equal(record.consumption.status,'skipped');
   assert.equal(record.consumption.reason,'authority_unavailable');
   assert.equal(f.sql.prepare('SELECT COUNT(*) AS n FROM production_consumption_receipts WHERE record_id=?').get(record.id).n,1);
   const afterSave=moduleWriteState();
   assert.deepEqual(afterSave.physical,beforeModuleWrites.physical);
   const moduleReplay=await f.post(id,'module',moduleRequest,moduleKey);
   assert.equal(moduleReplay.status,200,await moduleReplay.clone().text());
   const {record:replayedModule}=await moduleReplay.json();
   assert.equal(replayedModule.id,record.id);
   assert.equal(replayedModule.consumption.status,'skipped');
   assert.deepEqual(moduleWriteState(),afterSave);
  }
 }
 assert.deepEqual(f.snapshot(),before);
 const counts=businessCounts();
 for(const id of ['usr-azizi','usr-yazdan']){
  for(const view of ['forms','module'])f.sql.prepare(`INSERT INTO user_permission_overrides(user_id,view_id,can_view,can_record,can_edit,can_approve,updated_by_user_id)
   VALUES(?,?,1,0,0,0,'usr-milad-zamani')`).run(id,view);
  const actor=await f.actor(id);
  for(const view of ['forms','module'])assert.equal(Number(actor.permissions.find(p=>p.viewId===view)?.canRecord),0);
  assert.equal((await f.post(id,'module',moduleRequest)).status,403);
  assert.equal((await f.post(id,'workflow',daily)).status,403);
 }
 assert.ok((await f.actor('LOCAL-OTHER')).permissions.find(p=>p.viewId==='module')?.canRecord);
 for(const [kind,payload] of [['module',moduleRequest],['workflow',daily]]){
  assert.equal((await f.post('LOCAL-OTHER',kind,payload)).status,403);
  assert.equal((await f.post(null,kind,payload)).status,401);
 }
 assert.deepEqual(businessCounts(),counts);
 assert.deepEqual(f.snapshot(),before);
});

test('real owner cookie limits statistics to authorized ready packing across create, replay, and edit',async t=>{
 const f=await parityApi(t,{synthetic:true}), owner='usr-milad-zamani';
 f.sql.exec("INSERT INTO factory_users(id,username,display_name,role_title) VALUES('LOCAL-OTHER-AUDITOR','test-auditor','ممیز آزمون','ممیز جامع سامانه')");
 const actor=await f.actor(owner);
 assert.ok(actor.permissions.find(p=>p.viewId==='module')?.canRecord);
 assert.equal(canRecordIndependentStatistics(actor),false);
 assert.equal(productionRecordModeForUser(actor),'operational');
 const before=f.snapshot();
 const response=await f.get(owner,'catalog');
 assert.equal(response.status,200,await response.clone().text());
 const catalog=await response.json();
 const codes=['HPB-L','PA-BF-18','PA-BF-23'];
 const ready=codes.map(code=>catalog.products.find(product=>product.code===code&&product.isActive));
 assert.ok(ready.every(Boolean));
 const ordinary=modulePayload(f);
 const twin=await f.actor('LOCAL-OTHER-AUDITOR');
 assert.ok(twin.permissions.find(p=>p.viewId==='module')?.canRecord);
 for(const product of ready){
  const payload=modulePayload(f,product.name,'بسته‌بندی');
  assert.equal((await f.post(twin.id,'module',{...payload,managerReadyPackaging:true})).status,403);
  assert.equal((await f.post(owner,'module',{...payload,moduleName:'چاپ قطعات'})).status,403);
 }
 const posted=[];
 const revisionCounts={totalCount:3,healthyCount:3,repairedCount:0,repairPendingCount:0,washingCount:0,downtimeMinutes:0};
 for(const product of ready){
  const payload=modulePayload(f,product.name,'بسته‌بندی'), key=randomUUID();
  const created=await f.post(owner,'module',payload,key);
  assert.equal(created.status,201,await created.clone().text());
  const record=(await created.json()).record;
  posted.push(record.id);
  assert.equal(record.consumption.status,'not_required');
  const replay=await f.post(owner,'module',payload,key);
  assert.equal(replay.status,200,await replay.clone().text());
  assert.equal((await replay.json()).record.id,record.id);
  const edit={action:'update',id:record.id,expectedRevision:0,reason:'اصلاح آمار آزمون',...revisionCounts};
  const revised=await f.post(owner,'module',edit);
  assert.equal(revised.status,200,await revised.clone().text());
  const stored=f.sql.prepare('SELECT product_name,record_mode,total_count,healthy_count FROM module_records WHERE id=?').get(record.id);
  assert.deepEqual({...stored},{product_name:product.name,record_mode:'statistics_only',total_count:3,healthy_count:3});
  assert.equal(f.sql.prepare('SELECT COUNT(*) AS n FROM production_record_revisions WHERE source_id=?').get(record.id).n,1);
  assert.equal((await f.post(owner,'module',edit)).status,409);
 }
 assert.equal(new Set(posted).size,codes.length);
 const old=await f.post('usr-yazdan','module',ordinary);
 assert.equal(old.status,201,await old.clone().text());
 const ordinaryId=(await old.json()).record.id;
 const scopePatch={action:'update',expectedRevision:0,reason:'تلاش تغییر خارج از دامنه',...revisionCounts,managerReadyPackaging:true};
 assert.equal((await f.post(owner,'module',{...ordinary,managerReadyPackaging:true})).status,403);
 for(const patch of [
  {...scopePatch,id:ordinaryId,productName:ready[0].name,moduleName:'بسته‌بندی'},
  {...scopePatch,id:posted[0],expectedRevision:1,productName:ordinary.productName,moduleName:ordinary.moduleName},
  {action:'cancel-duplicate',id:ordinaryId,duplicateOfId:ordinaryId,managerReadyPackaging:true},
 ])assert.equal((await f.post(owner,'module',patch)).status,403);
 f.sql.prepare(`INSERT INTO user_permission_overrides(user_id,view_id,can_view,can_record,can_edit,can_approve,updated_by_user_id)
  VALUES(?,'module',1,0,0,0,?)`).run(owner,owner);
 assert.equal((await f.post(owner,'module',modulePayload(f,ready[0].name,'بسته‌بندی'))).status,403);
 assert.deepEqual(f.snapshot(),before);
});

test('both real-cookie actors can edit skipped daily statistics after its nominated stock becomes available',async t=>{
 const f=await parityApi(t,{synthetic:true});
 const p=f.sql.prepare("SELECT id,name FROM products WHERE code='STP-60P'").get();
 const itemId='ASMOUT-LOCAL-ARRIVAL';
 f.sql.exec(`
  INSERT INTO assembly_flow_versions(id,manifest_hash,cutoff,reason,actor_id,actor_name)
    VALUES('LOCAL-ARRIVAL-FLOW','local-arrival-hash','1405/08/01','آزمون رسید','usr-azizi','آزمون محلی');
  INSERT INTO assembly_flow_entities(version_id,entity_key,family,name,kind)
    VALUES('LOCAL-ARRIVAL-FLOW','stapler:بسته بندی','stapler','بسته بندی','ready');
  INSERT INTO assembly_record_routes(record_id,version_id,entity_key)
    VALUES('LOCAL-ARRIVAL','LOCAL-ARRIVAL-FLOW','stapler:بسته بندی');
 `);
 f.sql.prepare(`INSERT INTO module_records(id,work_date,operator_name,module_name,product_name,
  work_order,total_count,healthy_count,start_time,end_time,actual_minutes,record_mode)
  VALUES('LOCAL-ARRIVAL','1405/08/04','آزمون محلی','بسته بندی',?,'',10,10,'08:00','09:00',60,'operational')`).run(p.name);
 f.sql.prepare(`INSERT INTO inventory_items(id,warehouse_id,item_name,unit,lot_number,current_qty)
  VALUES(?,'SYN-WH-ASSEMBLY','بسته بندی','عدد','LOCAL-LOT',0)`).run(itemId);
 f.sql.prepare(`INSERT INTO assembly_flow_stock_entities(item_id,version_id,entity_key)
  VALUES(?,'LOCAL-ARRIVAL-FLOW','stapler:بسته بندی')`).run(itemId);
 const payload={recordMode:'statistics_only',inventoryPolicy:'if_available',formType:'production',
  productId:p.id,workDate:'1405/08/04',totalCount:1,acceptedCount:1,repairedCount:0,scrapCount:0,rejectedCount:0,
  outputLotNumber:'LOCAL-STAT',actualConsumptionSource:'LOCAL-ARRIVAL'};
 const receipts=f.sql.prepare('SELECT * FROM production_consumption_receipts WHERE record_id=?');
 const records=[];
 for(const actor of ['usr-azizi','usr-yazdan']){
  const response=await f.post(actor,'workflow',payload);
  assert.equal(response.status,201,await response.clone().text());
  const {record}=await response.json();
  assert.equal(record.consumption.status,'skipped');
  assert.equal(record.consumption.reason,'source_unavailable');
  records.push({actor,id:record.id,receipt:receipts.all(record.id)});
 }
 f.sql.prepare('UPDATE inventory_items SET current_qty=10 WHERE id=?').run(itemId);
 const protectedBefore=f.snapshot();
 for(const {actor,id,receipt} of records){
  const sources=await f.get(actor,'workflow','?statisticsConsumptionProductId='+encodeURIComponent(p.id));
  assert.equal(sources.status,200,await sources.clone().text());
  assert.equal((await sources.json()).consumptionSources[0]?.id,'LOCAL-ARRIVAL');
  const edited=await f.post(actor,'workflow',{action:'update',id,expectedRevision:0,reason:'اصلاح شمارش در آزمون محلی',
   totalCount:2,acceptedCount:2,repairedCount:0,scrapCount:0,rejectedCount:0});
  assert.equal(edited.status,200,await edited.clone().text());
  assert.equal(f.sql.prepare('SELECT total_count FROM workflow_records WHERE id=?').get(id).total_count,2);
  assert.deepEqual(receipts.all(id),receipt);
 }
 assert.deepEqual(f.snapshot(),protectedBefore);
});
