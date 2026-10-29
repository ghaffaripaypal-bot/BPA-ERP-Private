import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync,mkdirSync,writeFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {parityApi} from './fixtures/production-mode-parity-api.mjs';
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
test('real permission overrides revoke statistics record from both authorized actors and third actor remains denied',{skip:!available?'Private restored DB unavailable':false},async t=>{
 const f=await parityApi(t),payload={formType:'production',recordMode:'statistics_only',inventoryPolicy:'if_available',productId:f.context.daily.products[0].id,workDate:'1405/08/04',totalCount:1,acceptedCount:1};
 for(const id of ['usr-azizi','usr-yazdan']){
  for(const view of ['forms','module'])f.sql.prepare("INSERT INTO user_permission_overrides(user_id,view_id,can_view,can_record,can_edit,can_approve,updated_by_user_id) VALUES(?,?,1,0,0,0,'usr-milad-zamani') ON CONFLICT(user_id,view_id) DO UPDATE SET can_record=0").run(id,view);
  const actor=await f.actor(id);assert.equal(actor.permissions.find(p=>p.viewId==='forms').canRecord,0);
  for(const kind of ['module','workflow'])assert.equal((await f.post(id,kind,payload)).status,403);
 }
 for(const kind of ['module','workflow'])assert.equal((await f.post('usr-milad-zamani',kind,payload)).status,403);
 assert.equal(f.sourceHash(),f.sourceSha256);
});
test('both actors edit skipped statistics on real SQLite copy without retroactive consumption after stock arrives',{skip:!available?'Private restored DB unavailable':false},async t=>{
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
