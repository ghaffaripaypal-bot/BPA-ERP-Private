import test from 'node:test';
import assert from 'node:assert/strict';
import {modulePayload,parityApi} from './fixtures/production-mode-parity-api.mjs';
import {moduleBootstrapFixture,sourceAvailable} from './fixtures/module-statistics-bootstrap-api.mjs';
import {canRecordIndependentStatistics,productionRecordModeForUser} from '../app/lib/production-record-mode.mjs';

if(sourceAvailable)test('actual catalog DTO retains all3canonical codes for actual manager and the generic mode policy stays operational',async()=>{
 const f=await moduleBootstrapFixture({codeRef:process.env.BPA_K34_CODE_REF});try{const before=f.businessSnapshot();assert.deepEqual(f.readyProducts.map(p=>p.code),['HPB-L','PA-BF-18','PA-BF-23']);assert.equal(await f.state.auth.hasRolePermission(f.state.user,'module','record'),true);assert.equal(canRecordIndependentStatistics(f.state.user),false);assert.equal(productionRecordModeForUser(f.state.user),'operational');assert.deepEqual(f.businessSnapshot(),before);assert.equal(f.sourceHash(),f.sourceSha256);}finally{f.close();}
});

if(sourceAvailable)test('approved manager can save replay and revise only canonical ready packaging using actual catalog DTO',async()=>{
 const f=await moduleBootstrapFixture({codeRef:process.env.BPA_K34_CODE_REF});try{const before=f.protectedSnapshot();for(const product of f.readyProducts){const p=f.payload(product),headers={'Idempotency-Key':crypto.randomUUID()},created=await f.dispatch('/api/module-records','POST',p,headers);assert.equal(created.status,201,product.code+' '+await created.clone().text());const record=(await created.json()).record;assert.equal(record.consumption.status,'not_required');const replay=await f.dispatch('/api/module-records','POST',p,headers);assert.equal(replay.status,200);assert.equal((await replay.json()).record.id,record.id);const edited=await f.dispatch('/api/module-records','POST',{action:'update',id:record.id,expectedRevision:0,reason:'اصلاح آمار آماده توسط مدیر در کپی',totalCount:4,healthyCount:4,repairedCount:0,repairPendingCount:0,washingCount:0,downtimeMinutes:0});assert.equal(edited.status,200,await edited.clone().text());assert.equal(f.sql.prepare('SELECT total_count FROM module_records WHERE id=?').get(record.id).total_count,4);const beforeStale=f.businessSnapshot(),stale=await f.dispatch('/api/module-records','POST',{action:'update',id:record.id,expectedRevision:0,reason:'ویرایش نسخه قدیمی مدیر روی کپی',totalCount:4,healthyCount:4,repairedCount:0,repairPendingCount:0,washingCount:0,downtimeMinutes:0});assert.equal(stale.status,409);assert.deepEqual(f.businessSnapshot(),beforeStale);}assert.deepEqual(f.protectedSnapshot(),before);assert.equal(f.sourceHash(),f.sourceSha256);}finally{f.close();}
});

if(sourceAvailable)test('owner purpose cannot authorize ordinary products client flags other actors or revoked module actions',async()=>{
 const f=await moduleBootstrapFixture();try{const ordinary=f.catalog.products.find(p=>p.code==='STP-60P'),before=f.businessSnapshot();
  for(const patch of [{productName:ordinary.name,moduleName:'تمیزکاری'},{moduleName:'چاپ قطعات'},{moduleName:'ربات پوشر'},{productName:'محصول نامعتبر',productCode:'HPB-L'},{action:'cancel-duplicate',id:'not-a-ready-record'}]){const r=await f.dispatch('/api/module-records','POST',f.payload(f.readyProducts[0],{...patch,managerReadyPackaging:true,purpose:'ready_packaging'}));assert.equal(r.status,403,JSON.stringify(patch)+' '+await r.clone().text());}
  for(const patch of [{totalCount:1.5},{healthyCount:4},{operatorPersonnelId:'invalid-person'},{workDate:'1499/01/01'},{printedPart:{code:'ES024'}},{inventoryPolicy:'always'},{workOrder:'unapproved-order'}]){const r=await f.dispatch('/api/module-records','POST',f.payload(f.readyProducts[0],patch));assert.equal(r.status,400,JSON.stringify(patch)+' '+await r.clone().text());}
  f.sql.prepare('UPDATE products SET is_active=0 WHERE code=?').run('HPB-L');assert.equal((await f.dispatch('/api/module-records','POST',f.payload())).status,403);f.sql.prepare('UPDATE products SET is_active=1 WHERE code=?').run('HPB-L');
  const actualOther=f.sql.prepare("SELECT id FROM factory_users WHERE is_active=1 AND id NOT IN('usr-milad-zamani','usr-azizi','usr-yazdan') ORDER BY id LIMIT 1").get();assert.ok(actualOther);await f.useActor(actualOther.id);assert.equal((await f.dispatch('/api/module-records','POST',f.payload(f.readyProducts[0],{managerReadyPackaging:true}))).status,403);
  await f.useActor('usr-milad-zamani');const original=f.state.user.permissions;for(const key of ['canView','canRecord']){f.state.user.permissions=original.map(p=>p.viewId==='module'?{...p,[key]:false}:p);assert.equal((await f.dispatch('/api/module-records','POST',f.payload())).status,403);}f.state.user.permissions=original;assert.deepEqual(f.businessSnapshot(),before);
  const created=await f.dispatch('/api/module-records','POST',f.payload());assert.equal(created.status,201);const id=(await created.json()).record.id,saved=f.businessSnapshot();f.state.user.permissions=original.map(p=>p.viewId==='module'?{...p,canEdit:false}:p);const edit=await f.dispatch('/api/module-records','POST',{action:'update',id,expectedRevision:0,reason:'تلاش بدون مجوز ویرایش',totalCount:4,healthyCount:4,repairedCount:0,repairPendingCount:0,washingCount:0,downtimeMinutes:0});assert.equal(edit.status,403);assert.deepEqual(f.businessSnapshot(),saved);assert.equal(f.sourceHash(),f.sourceSha256);
 }finally{f.close();}
});

if(sourceAvailable)test('owner update requires both stored and target ready packaging even without inventory policy and cannot cancel ordinary statistics',async()=>{
 const f=await moduleBootstrapFixture();try{await f.useActor('usr-azizi');const ordinary=f.catalog.products.find(p=>p.code==='STP-60P'),pure=f.payload(ordinary,{moduleName:'تمیزکاری'});delete pure.inventoryPolicy;
  const create=async payload=>{const r=await f.dispatch('/api/module-records','POST',payload);assert.equal(r.status,201,await r.clone().text());return(await r.json()).record;};
  const ready=await create(f.payload()),noReceipt=await create(pure),notRequired=await create(f.payload(f.readyProducts[0],{activityType:'support',activityName:'نظافت',productName:'',moduleName:'',totalCount:0,healthyCount:0}));assert.equal(noReceipt.consumption,null);assert.equal(notRequired.consumption.status,'not_required');await f.useActor('usr-milad-zamani');
  const before=f.businessSnapshot(),cases=[{id:ready.id,product:ordinary,patch:{moduleName:'تمیزکاری'}},{id:ready.id,product:f.readyProducts[0],patch:{activityType:'support',activityName:'نظافت',productName:'',moduleName:'',totalCount:0,healthyCount:0}},{id:noReceipt.id,product:f.readyProducts[0],patch:{}},{id:notRequired.id,product:f.readyProducts[0],patch:{}}];
  for(const row of cases)for(const policy of [false,true]){const payload={...f.payload(row.product,row.patch),action:'update',id:row.id,expectedRevision:0,reason:'تلاش تغییر بیرون دامنه در کپی',managerReadyPackaging:true};delete payload.recordMode;if(!policy)delete payload.inventoryPolicy;const r=await f.dispatch('/api/module-records','POST',payload);assert.equal(r.status,403,JSON.stringify({id:row.id,policy})+' '+await r.clone().text());assert.deepEqual(f.businessSnapshot(),before);}
  const cancel=await f.dispatch('/api/module-records','POST',{...pure,action:'cancel-duplicate',id:noReceipt.id,duplicateOfId:noReceipt.id,managerReadyPackaging:true});assert.equal(cancel.status,403);const workflow=f.sql.prepare("SELECT id FROM workflow_records WHERE form_type='production' ORDER BY created_at LIMIT 1").get();assert.ok(workflow);const workflowCancel=await f.dispatch('/api/workflow-records','POST',{action:'cancel-duplicate',id:workflow.id,duplicateOfId:workflow.id,recordMode:'statistics_only',inventoryPolicy:'if_available',managerReadyPackaging:true,expectedRevision:0,reason:'تلاش ابطال بیرون دامنه در کپی'});assert.equal(workflowCancel.status,403);assert.deepEqual(f.businessSnapshot(),before);assert.equal(f.sourceHash(),f.sourceSha256);
 }finally{f.close();}
});

function ownerBusinessSnapshot(f){
 const fields=['module_records','workflow_records','production_record_revisions',
  'production_consumption_receipts','production_consumption_lines','record_operation_details'];
 return {protected:f.snapshot(),records:fields.map(table=>f.sql.prepare('SELECT * FROM '+table+' ORDER BY rowid').all())};
}

test('owner packing purpose remains bounded by active products, validators and each module grant',async t=>{
 const f=await parityApi(t,{synthetic:true}), owner='usr-milad-zamani';
 const product=f.sql.prepare("SELECT id,name FROM products WHERE code='HPB-L'").get();
 const ready=modulePayload(f,product.name,'بسته‌بندی');
 const before=ownerBusinessSnapshot(f);
 for(const patch of [
  {productName:'استپلر 60P',moduleName:'تمیزکاری'},
  {moduleName:'چاپ قطعات'},{moduleName:'ربات پوشر'},
  {productName:'محصول آزمونی نامعتبر',productCode:'HPB-L'},
  {action:'cancel-duplicate',id:'LOCAL-UNKNOWN',duplicateOfId:'LOCAL-UNKNOWN'},
 ]){
  const r=await f.post(owner,'module',{...ready,...patch,managerReadyPackaging:true,purpose:'ready_packaging'});
  assert.equal(r.status,403,await r.clone().text());
 }
 for(const patch of [
  {totalCount:1.5},{healthyCount:4},{operatorPersonnelId:'LOCAL-INVALID-PERSON'},
  {workDate:'1499/01/01'},{printedPart:{code:'ES024'}},{inventoryPolicy:'always'},{workOrder:'LOCAL-UNAPPROVED'},
 ]){
  const r=await f.post(owner,'module',{...ready,...patch});
  assert.equal(r.status,400,await r.clone().text());
 }
 const markProduct=f.sql.prepare('UPDATE products SET is_active=? WHERE id=?');
 markProduct.run(0,product.id);
 assert.equal((await f.post(owner,'module',ready)).status,403);
 markProduct.run(1,product.id);
 const setModuleGrant=f.sql.prepare(`INSERT INTO user_permission_overrides
  (user_id,view_id,can_view,can_record,can_edit,can_approve,updated_by_user_id)
  VALUES(?,'module',?,?,?,0,?) ON CONFLICT(user_id,view_id) DO UPDATE SET
    can_view=excluded.can_view,can_record=excluded.can_record,can_edit=excluded.can_edit`);
 setModuleGrant.run(owner,0,1,1,owner);
 assert.equal((await f.get(owner,'module','?optionsFor='+encodeURIComponent(product.name))).status,403);
 assert.equal((await f.post(owner,'module',ready)).status,403);
 setModuleGrant.run(owner,1,0,1,owner);
 assert.equal((await f.get(owner,'module','?optionsFor='+encodeURIComponent(product.name))).status,200);
 assert.equal((await f.post(owner,'module',ready)).status,403);
 assert.deepEqual(ownerBusinessSnapshot(f),before);
 setModuleGrant.run(owner,1,1,0,owner);
 const created=await f.post(owner,'module',ready);
 assert.equal(created.status,201,await created.clone().text());
 const {record}=await created.json();
 const saved=ownerBusinessSnapshot(f);
 const edited=await f.post(owner,'module',{...ready,action:'update',id:record.id,expectedRevision:0,
  reason:'تلاش ویرایش بدون مجوز فردی',totalCount:3,healthyCount:3});
 assert.equal(edited.status,403,await edited.clone().text());
 assert.deepEqual(ownerBusinessSnapshot(f),saved);
});

test('owner packing scope denies stored and target mismatches with either receipt policy and cannot cancel unrelated statistics',async t=>{
 const f=await parityApi(t,{synthetic:true}), owner='usr-milad-zamani', legacyActor='usr-yazdan';
 const product=f.sql.prepare("SELECT id,name FROM products WHERE code='HPB-L'").get();
 const ready=modulePayload(f,product.name,'بسته‌بندی');
 const ordinary={...modulePayload(f),inventoryPolicy:undefined};
 const support={...ready,activityType:'support',activityName:'نظافت',productName:'',moduleName:'',totalCount:0,healthyCount:0};
 const create=async(kind,payload)=>{
  const r=await f.post(legacyActor,kind,payload);
  assert.equal(r.status,201,await r.clone().text());
  return (await r.json()).record;
 };
 const packageRecord=await create('module',ready);
 const ordinaryRecord=await create('module',ordinary);
 const supportRecord=await create('module',support);
 const daily=await create('workflow',{formType:'production',recordMode:'statistics_only',productId:product.id,
  workDate:ready.workDate,totalCount:1,acceptedCount:1,outputLotNumber:'LOCAL-OWNER-SCOPE'});
 assert.equal(ordinaryRecord.consumption,null);
 assert.equal(supportRecord.consumption.status,'not_required');
 const before=ownerBusinessSnapshot(f);
 for(const [id,target] of [[packageRecord.id,ordinary],[packageRecord.id,support],
  [ordinaryRecord.id,ready],[supportRecord.id,ready]]){
  for(const inventoryPolicy of [undefined,'if_available']){
   const payload={...target,recordMode:undefined,inventoryPolicy,action:'update',id,expectedRevision:0,
    reason:'تلاش تغییر خارج از دامنه',managerReadyPackaging:true};
   const r=await f.post(owner,'module',payload);
   assert.equal(r.status,403,await r.clone().text());
   assert.deepEqual(ownerBusinessSnapshot(f),before);
  }
 }
 for(const [kind,id] of [['module',ordinaryRecord.id],['workflow',daily.id]]){
  const canceled=await f.post(owner,kind,{action:'cancel-duplicate',id,duplicateOfId:id,recordMode:'statistics_only',
   inventoryPolicy:'if_available',managerReadyPackaging:true,expectedRevision:0,reason:'تلاش ابطال بیرون دامنه'});
  assert.equal(canceled.status,403,await canceled.clone().text());
 }
 assert.deepEqual(ownerBusinessSnapshot(f),before);
});
