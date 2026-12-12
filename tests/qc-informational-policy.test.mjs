import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import ts from 'typescript';
import {ensureQcReceiptSchema} from '../app/lib/qc-receipt-policy.mjs';
import {loadWorkbench} from '../app/lib/workbench-data.mjs';
import {pendingAssignments} from '../app/lib/assigned-notifications.mjs';
import {buildMonthlyProductionReport} from '../app/lib/monthly-production-report.mjs';
import {recordProcessing} from '../app/lib/component-processing-ledger.mjs';

const root=new URL('../',import.meta.url),url=s=>'data:text/javascript;base64,'+Buffer.from(s).toString('base64');
let db,hook,deny=false;
const user={id:'QC-GRACE-TEST',displayName:'آزمون محلی',roleTitle:'سرپرست QC'};

const adapter={prepare(sql){let args=[];return {sql,bind(...a){args=a;return this;},async first(){return db.prepare(sql).get(...args)||null;},async all(){return {results:db.prepare(sql).all(...args)};},run(){return {meta:{changes:db.prepare(sql).run(...args).changes}};}};},async batch(ss){if(hook&&ss.some(s=>/QUALITY_RECEIVE_CONFLICT|QC_MOVEMENT_BLOCKED|QC_SOURCE_CHANGED|INSERT INTO quality_releases|UPDATE quality_nonconformities/.test(s.sql))){const fn=hook;hook=null;await fn();}db.exec('BEGIN');try{const out=[];for(const s of ss)out.push(/^\s*(SELECT|PRAGMA)/.test(s.sql)?await s.all():s.run());db.exec('COMMIT');return out;}catch(e){db.exec('ROLLBACK');throw e;}}};
globalThis.__qcGrace={adapter,user,permission(){if(deny)throw Error('ROLE_PERMISSION_DENIED');}};
async function fixture(type='packaging',status='pending_qc'){
 db?.close();db=new DatabaseSync(':memory:');hook=null;deny=false;
 for(const f of readdirSync(new URL('drizzle/',root)).filter(f=>/^\d{4}_.+\.sql$/.test(f)).sort())db.exec(readFileSync(new URL('drizzle/'+f,root),'utf8'));
 db.exec(`INSERT INTO warehouses(id,code,name,keeper_user_id) VALUES('P','WH-PACK','بسته‌بندی','QC-GRACE-TEST'),('F','WH-FIN','نهایی','QC-GRACE-TEST');
 INSERT INTO quality_releases(id,release_no,source_type,source_record_id,target_warehouse_id,item_name,unit,quantity,lot_number,status,created_by_user_id,created_by_name) VALUES('Q','Q','${type}','WF','F','محصول آزمون','عدد',10,'SOURCE-LOT','${status}','QC-GRACE-TEST','تست');`);
 await ensureQcReceiptSchema(adapter);return route('quality-releases');
}
async function route(name){
 const auth=url('export const requireSessionUser=async()=>globalThis.__qcGrace.user;export const requireRolePermission=async()=>globalThis.__qcGrace.permission();export const hasRolePermission=async()=>{try{globalThis.__qcGrace.permission();return true;}catch{return false;}};export const isProductionManager=()=>true;');
 let source=readFileSync(new URL(`app/api/${name}/route.ts`,root),'utf8').replaceAll('"../../../db"',JSON.stringify(url('export const getD1=()=>globalThis.__qcGrace.adapter;'))).replaceAll('"../../../db/runtime-schema"',JSON.stringify(url('export const getRuntimeD1=()=>globalThis.__qcGrace.adapter;export {runtimeSchemaErrorMessage,RUNTIME_SCHEMA_MISSING} from '+JSON.stringify(new URL('tests/helpers/runtime-schema-errors.mjs',root).href)+';'))).replaceAll('"../../../db/auth"',JSON.stringify(auth));
 const access=url(ts.transpileModule(readFileSync(new URL('db/warehouse-access.ts',root),'utf8').replace('"./auth"',JSON.stringify(auth)).replace('"../app/lib/cleanroom-custody.mjs"',JSON.stringify(new URL('app/lib/cleanroom-custody.mjs',root).href)),{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText);
 source=source.replaceAll('"cloudflare:workers"',JSON.stringify(url('export const env={};')));
 source=source.replaceAll('"../../../db/warehouse-access"',JSON.stringify(access)).replaceAll('"../../../db/qc-definitions"',JSON.stringify(url('export class QcDefinitionError extends Error{};export const handleQcDefinition=async()=>({});'))).replaceAll('"../../../db/audit"',JSON.stringify(url('export const writeAudit=async()=>{};')));
 source=source.replace(/(['"])(\.\.\/\.\.\/lib\/[^'"\n]+\.mjs)\1/g,(_,q,p)=>JSON.stringify(new URL(p,new URL(`app/api/${name}/route.ts`,root)).href));
 return import(url(ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText));
}
function activate(expired=false){db.exec(`INSERT OR REPLACE INTO qc_receipt_policies(id,starts_at,expires_at) VALUES('finished-products-7-days',datetime('now','-1 day'),datetime('now','${expired?'-1 minute':'+6 days'}'))`);}
const post=(api,p)=>api.POST(new Request('http://test.invalid/api',{method:'POST',headers:{'content-type':'application/json','Idempotency-Key':crypto.randomUUID()},body:JSON.stringify(p)}));
const receive=api=>post(api,{action:'receive',id:'Q'});

test('all QC outcomes and absent or expired grace allow receipt without inventing a test result',async()=>{
 for(const [type,status,qc] of [['production','pending_qc',''],['injection','pending_qc',''],['production','qc_rejected',''],['packaging','quarantine',''],['production','hold',''],['ncr_rework','pending_qc',''],['production','pending_qc','unknown-result']]){
  const api=await fixture(type,status);activate(true);db.prepare('UPDATE quality_releases SET qc_status=?').run(qc);
  const r=await receive(api);assert.equal(r.status,200,type+':'+status+':'+await r.clone().text());
  const row=db.prepare('SELECT status,qc_status FROM quality_releases').get();assert.equal(row.status,'received');assert.equal(row.qc_status,qc||status);assert.equal(db.prepare('SELECT COUNT(*) n FROM qc_inspections').get().n,0);assert.equal(db.prepare('SELECT current_qty q FROM inventory_items').get().q,10);
 }
});
test('cancelled voided and unknown document states never credit stock even though QC is informational',async()=>{for(const status of ['cancelled','voided','unknown-document']){const api=await fixture('production',status);assert.equal((await receive(api)).status,400);assert.equal(db.prepare('SELECT COUNT(*) n FROM inventory_movements').get().n,0);}});
test('concurrent rejection survives receipt atomically while concurrent cancellation still aborts',async()=>{for(const status of ['qc_rejected','cancelled']){const api=await fixture();hook=()=>db.prepare('UPDATE quality_releases SET status=?').run(status);const r=await receive(api);assert.equal(r.status,status==='cancelled'?409:200,await r.clone().text());assert.equal(db.prepare('SELECT COUNT(*) n FROM inventory_movements').get().n,status==='cancelled'?0:1);if(status==='qc_rejected')assert.equal(db.prepare('SELECT qc_status FROM quality_releases').get().qc_status,'qc_rejected');}});
function ncr(){db.exec("INSERT INTO quality_nonconformities(id,ncr_no,inspection_id,source_release_id,product_name,lot_number,source_type,unit,rejected_qty,status,created_by_user_id,created_by_name) VALUES('N','N','I','Q','محصول آزمون','SOURCE-LOT','packaging','عدد',1,'quarantined','QC-GRACE-TEST','test')");}

for(const kind of ['ncr_disposal','ncr_rework'])test(kind+' credited child prevents later double credit of original physical batch',async()=>{
 const api=await fixture('production','qc_rejected');ncr();
 db.prepare("INSERT INTO quality_releases(id,release_no,source_type,source_record_id,target_warehouse_id,item_name,unit,quantity,lot_number,status,created_by_user_id,created_by_name) SELECT 'CHILD','CHILD',?,'N',target_warehouse_id,item_name,unit,1,lot_number,'pending_qc',created_by_user_id,created_by_name FROM quality_releases WHERE id='Q'").run(kind);
 db.exec("UPDATE quality_nonconformities SET followup_release_id='CHILD' WHERE id='N'");
 const child=await post(api,{action:'receive',id:'CHILD'});assert.equal(child.status,200,await child.clone().text());
 const original=await receive(api);assert.equal(original.status,409,await original.clone().text());
 assert.equal(db.prepare('SELECT SUM(current_qty) n FROM inventory_items').get().n,1);
 assert.equal(db.prepare("SELECT status FROM quality_releases WHERE id='Q'").get().status,'qc_rejected');
});

test('concurrent NCR child receipt is fenced before the original credits any stock',async()=>{
 const api=await fixture('production','qc_rejected');ncr();
 db.exec("INSERT INTO quality_releases(id,release_no,source_type,source_record_id,target_warehouse_id,item_name,unit,quantity,lot_number,status,created_by_user_id,created_by_name) SELECT 'CHILD','CHILD','ncr_rework','N',target_warehouse_id,item_name,unit,1,lot_number,'pending_qc',created_by_user_id,created_by_name FROM quality_releases WHERE id='Q';UPDATE quality_nonconformities SET followup_release_id='CHILD' WHERE id='N'");
 hook=()=>db.exec("UPDATE quality_releases SET status='received' WHERE id='CHILD'");
 const result=await receive(api);assert.equal(result.status,409,await result.clone().text());
 assert.equal(db.prepare('SELECT count(*) n FROM inventory_movements').get().n,0);
 assert.equal(db.prepare("SELECT status FROM quality_releases WHERE id='Q'").get().status,'qc_rejected');
});
test('open NCR and rejected QC permit transfer dispatch and receipt without changing their history',async()=>{const q=await fixture('packaging','qc_rejected');ncr();assert.equal((await receive(q)).status,200);const before=db.prepare('SELECT * FROM quality_nonconformities').get();const item=db.prepare('SELECT id FROM inventory_items').get().id,api=await route('warehouse-transfers');const made=await post(api,{action:'create',sourceWarehouseId:'F',targetWarehouseId:'P',itemId:item,quantity:3,movementDate:'1405/07/30'});assert.equal(made.status,200,await made.clone().text());const id=(await made.json()).documentId;assert.equal((await post(api,{action:'dispatch',id})).status,200);db.prepare("UPDATE warehouse_transfers SET qc_status='rejected' WHERE id=?").run(id);const r=await post(api,{action:'receive',id});assert.equal(r.status,200,await r.clone().text());assert.equal(db.prepare('SELECT SUM(current_qty) n FROM inventory_items').get().n,10);assert.equal(db.prepare('SELECT qc_status FROM warehouse_transfers').get().qc_status,'rejected');assert.deepEqual(db.prepare('SELECT * FROM quality_nonconformities').get(),before);assert.equal((await post(api,{action:'receive',id})).status,400);});
test('informational QC does not bypass role or insufficient-stock checks',async()=>{const q=await fixture();deny=true;assert.equal((await receive(q)).status,403);deny=false;assert.equal((await receive(q)).status,200);const item=db.prepare('SELECT id FROM inventory_items').get().id;const api=await route('warehouses');const r=await post(api,{action:'record-movement',movementType:'out',warehouseId:'F',itemId:item,quantity:11,movementDate:'1405/07/30'});assert.ok(r.status>=400&&r.status<500,await r.clone().text());assert.equal(db.prepare('SELECT current_qty n FROM inventory_items').get().n,10);});
test('legacy received blank QC is unknown rather than synthetic pass',async()=>{const api=await fixture('production','received');const r=await api.GET(new Request('http://test.invalid/api'));assert.equal((await r.json()).releases[0].qcStatus,'unknown');assert.equal(db.prepare('SELECT qc_status FROM quality_releases').get().qc_status,'');});
test('actual rejection permits physical processing but receipt still requires completed stages',async()=>{const api=await fixture('injection','qc_rejected');user.id='usr-vahedi';db.exec("INSERT OR IGNORE INTO factory_users(id,username,display_name,role_title,is_active) VALUES('usr-vahedi','fixture-vahedi','واحدی','انبار',1)");db.exec("INSERT INTO warehouses(id,code,name,keeper_user_id) VALUES('C','WH-CLEAN','کلین','usr-vahedi');INSERT INTO inventory_catalog(id,code,name,base_unit,is_active) VALUES('CAT','ET014','آپرکپ سایز 5','عدد',1);UPDATE component_processing_policy SET activated_at='2000-01-01';UPDATE quality_releases SET target_warehouse_id='C',item_name='آپرکپ سایز 5'");assert.equal((await receive(api)).status,409);await recordProcessing(adapter,{id:'P',releaseId:'Q',stage:'print',expectedVersion:0,good:8,scrap:2,context:{},reason:'آزمون عملیات واقعی',workDate:'1405/07/30'},{id:'usr-yazdan',displayName:'یزدان'});assert.equal((await receive(api)).status,200);assert.equal(db.prepare('SELECT current_qty n FROM inventory_items').get().n,8);assert.equal(db.prepare('SELECT qc_status FROM quality_releases').get().qc_status,'qc_rejected');});

test('warehouse tasks and notices include rejected receipts without any mandatory QC approval queue',async()=>{user.id='QC-GRACE-TEST';await fixture('production','qc_rejected');const can=()=>true;let w=await loadWorkbench(adapter,user,can);assert.equal(w.groups.find(g=>g.id==='quality-receive')?.total,1);const notices=await pendingAssignments(adapter,user,async()=>true,null,true);assert.equal(notices.filter(n=>n.dedupeKey.startsWith('quality-receive-')).length,1);db.exec("UPDATE quality_releases SET status='pending_qc'");w=await loadWorkbench(adapter,user,can);assert.equal(w.groups.some(g=>g.id==='quality-review'||g.id==='transfer-quality'),false);assert.equal((await pendingAssignments(adapter,user,async()=>true,null,true)).some(n=>/quality-review-|transfer-quality-/.test(n.dedupeKey)),false);});
test('open NCR alone is informational for monthly close while physical unreceived goods remain a blocker',async()=>{await fixture('production','received');db.exec("INSERT INTO workflow_records(id,form_type,plan_id,plan_code,work_order_code,product_name,work_date,accepted_count,created_by_user_id,created_by_name) VALUES('WF','production','','','','محصول آزمون','1405/07/02',10,'QC-GRACE-TEST','آزمون')");ncr();let r=await buildMonthlyProductionReport(adapter,'مهر 1405');assert.equal(r.blockers.openNcr,1);assert.equal(r.readyToClose,true);db.exec("UPDATE quality_releases SET status='qc_rejected'");r=await buildMonthlyProductionReport(adapter,'مهر 1405');assert.equal(r.readyToClose,false);assert.equal(r.blockers.pendingReceipt,1);});

test('stale stage approval actions cannot fabricate approval or change an operational document',async()=>{const q=await fixture();const before=db.prepare('SELECT * FROM quality_releases').get();for(const action of ['approve','reject'])assert.equal((await post(q,{action,id:'Q',comment:'old client'})).status,409);assert.deepEqual(db.prepare('SELECT * FROM quality_releases').get(),before);db.exec("INSERT INTO warehouse_transfers(id,transfer_no,source_warehouse_id,target_warehouse_id,item_id,item_name,unit,quantity,status,qc_status,requested_by_user_id,requested_by_name) VALUES('T','T','F','P','I','محصول آزمون','عدد',1,'dispatched','pending','QC-GRACE-TEST','test')");const api=await route('warehouse-transfers'),saved=db.prepare('SELECT * FROM warehouse_transfers').get();for(const action of ['qc-approve','qc-reject'])assert.equal((await post(api,{action,id:'T',comment:'old client'})).status,409);assert.deepEqual(db.prepare('SELECT * FROM warehouse_transfers').get(),saved);});
test('NCR disposal records a disposition without manufacturing a passed inspection',async()=>{await fixture();ncr();db.exec("INSERT INTO warehouses(id,code,name) VALUES('S','WH-SCRAP','ضایعات')");const api=await route('nonconformities'),r=await post(api,{action:'set-disposition',id:'N',disposition:'scrap',reason:'آزمون تعیین تکلیف'});assert.equal(r.status,201,await r.clone().text());const q=db.prepare("SELECT status FROM quality_releases WHERE source_type='ncr_disposal'").get();assert.equal(q.status,'pending_qc');assert.equal(db.prepare('SELECT COUNT(*) n FROM qc_inspections').get().n,0);});

test('physical receipt preserves the authoritative rejected result when legacy qc_status disagrees',async()=>{const api=await fixture('packaging','qc_rejected');db.exec("UPDATE quality_releases SET qc_status='qc_approved',qc_comment='original comment',qc_by_name='original inspector',qc_at='2026-10-21'");const r=await receive(api);assert.equal(r.status,200);assert.deepEqual({...db.prepare('SELECT qc_status,qc_comment,qc_by_name,qc_at FROM quality_releases').get()},{qc_status:'qc_rejected',qc_comment:'original comment',qc_by_name:'original inspector',qc_at:'2026-10-21'});});

async function reworkCase(quantity=4) {
 const stock=await fixture('production'), cases=await route('nonconformities'), qc=await route('qc-inspections');
 db.prepare('UPDATE quality_releases SET quantity=?').run(quantity);
 db.exec(`INSERT INTO warehouses(id,code,name,keeper_user_id) VALUES('S','WH-SCRAP','ضایعات','QC-GRACE-TEST');
 INSERT INTO factory_users(id,username,display_name,role_title,is_active) VALUES('PROD','fixture-prod','مسئول آزمون','تولید',1);
 INSERT INTO products(id,code,name,family,variant) VALUES('PR','TEST','محصول آزمون','test','');
 INSERT INTO workflow_records(id,form_type,plan_id,plan_code,work_order_code,product_name,module_name,work_date,accepted_count,created_by_user_id,created_by_name)
 SELECT 'WF','production','','','',item_name,'test-module','1405/07/30',quantity,'PROD','آزمون' FROM quality_releases;
 INSERT INTO qc_templates(id,name,stage,source_type,product_pattern,module_pattern,product_id,product_family)
 VALUES('T','قالب آزمون','in_process','production','محصول آزمون','test-module','PR','test');
 INSERT INTO qc_template_items(id,template_id,criterion,specification,result_type) VALUES('I','T','آزمون','آزمون','pass_fail');
 INSERT INTO qc_template_versions(template_id,source_reference,approved_by_user_id) VALUES('T','LOCAL-TEST','QC-GRACE-TEST');
 UPDATE qc_templates SET governance_status='Official Controlled Current',erp_ready=1 WHERE id='T';`);
 async function inspect(sourceReleaseId,sampleSize,rejectedQty=0,finalizeRelease=true) {
  user.roleTitle='مسئول QC';
  try {return await post(qc,{action:'inspect-release',sourceReleaseId,templateId:'T',finalizeRelease,sampleSize,rejectedQty,
   inspectionDate:sourceReleaseId==='Q'?'1405/07/30':'1405/08/01',inspectionTime:'08:00',
   results:[{templateItemId:'I',status:rejectedQty?'fail':'pass'}]});}
  finally {user.roleTitle='سرپرست QC';}
 }
 const first=await inspect('Q',quantity,4);
 assert.equal(first.status,201,await first.clone().text());
 const id=db.prepare('SELECT id FROM quality_nonconformities').get().id;
 const read=()=>db.prepare('SELECT * FROM quality_nonconformities WHERE id=?').get(id);
 const decide=(disposition,reason='علت آزمون')=>post(cases,{action:'set-disposition',id,disposition,assignedToUserId:'PROD',reason,ackOnly:true});
 const complete=async (quantity=3,role='سرپرست تولید')=>{
  user.roleTitle=role;
  try {return await post(cases,{action:'complete-rework',id,quantity,ackOnly:true});}
  finally {user.roleTitle='سرپرست QC';}
 };
 const credit=id=>post(stock,{action:'receive',id});
 return {stock,cases,qc,read,inspect,decide,complete,credit};
}

test('NCR rework keeps product identity through final partial inspection, 90 + 6 + 4 becomes 93 + 7 once',async()=>{
 const f=await reworkCase();
 db.exec(`INSERT INTO quality_releases(id,release_no,source_type,source_record_id,target_warehouse_id,item_name,quantity,lot_number,created_by_user_id,created_by_name)
 VALUES('OK','OK','production','WF-OK','F','محصول آزمون',90,'SOURCE-LOT','PROD','آزمون'),
 ('LOSS','LOSS','production','WF-LOSS','F','محصول آزمون',6,'SOURCE-LOT','PROD','آزمون');
 INSERT INTO workflow_records(id,form_type,plan_id,plan_code,work_order_code,product_name,module_name,work_date,accepted_count,created_by_user_id,created_by_name)
 SELECT source_record_id,'production','','','',item_name,'test-module','1405/07/30',quantity,'PROD','آزمون' FROM quality_releases WHERE id IN ('OK','LOSS');`);
 assert.equal((await f.credit('OK')).status,200);
 assert.equal((await f.inspect('LOSS',6,6)).status,201);
 const loss=db.prepare("SELECT id FROM quality_nonconformities WHERE source_release_id='LOSS'").get().id;
 assert.equal((await post(f.cases,{action:'set-disposition',id:loss,disposition:'scrap',reason:'اتلاف اولیه'})).status,201);
 assert.equal((await f.credit(db.prepare('SELECT followup_release_id id FROM quality_nonconformities WHERE id=?').get(loss).id)).status,200);
 const balances=()=>db.prepare("SELECT warehouse_id,current_qty,unit,lot_number FROM inventory_items ORDER BY warehouse_id").all().map(row=>Object.values(row));
 assert.deepEqual(balances(),[['F',90,'عدد','SOURCE-LOT'],['S',6,'عدد','SOURCE-LOT']]);
 assert.equal((await f.decide('rework','')).status,400);
 assert.equal((await f.decide('rework')).status,201);
 assert.equal((await f.complete(3,'انبار')).status,403);
 assert.equal((await f.complete(5)).status,400);
 assert.equal((await f.complete(-1)).status,400);
 assert.equal((await f.complete()).status,201);
 const child=f.read().followup_release_id;
 assert.equal((await f.complete()).status,400);
 assert.equal(f.read().status,'awaiting_reinspection');
 assert.equal(f.read().rejected_qty,4);
 const queue=await (await f.qc.GET(new Request('http://test.invalid/api'))).json();
 assert.equal(queue.releases.find(q=>q.id===child)?.productId,'PR');
 assert.equal((await f.inspect(child,3,0,false)).status,201);
 assert.equal(f.read().rejected_qty,4);
 const pass=await f.inspect(child,3);
 assert.equal(pass.status,201,await pass.clone().text());
 assert.equal((await f.inspect(child,3)).status,400);
 assert.equal(f.read().rejected_qty,1);
 assert.equal(f.read().status,'awaiting_disposition');
 assert.equal((await f.credit(child)).status,200);
 assert.equal((await f.decide('scrap')).status,201);
 const disposal=f.read().followup_release_id;
 assert.equal((await f.credit(disposal)).status,200);
 assert.equal(f.read().status,'closed_disposed');
 assert.equal((await f.credit('Q')).status,409);
 assert.equal((await f.credit('LOSS')).status,409);
 assert.equal((await (await f.credit(child)).json()).replayed,true);
 assert.equal((await (await f.credit(disposal)).json()).replayed,true);
 assert.deepEqual(balances(),[['F',93,'عدد','SOURCE-LOT'],['S',7,'عدد','SOURCE-LOT']]);
 assert.deepEqual(db.prepare('SELECT movement_type,quantity FROM inventory_movements ORDER BY rowid').all().map(r=>Object.values(r)),[['in',90],['in',6],['in',3],['in',1]]);
 assert.deepEqual(db.prepare('SELECT action FROM quality_nonconformity_history WHERE ncr_id=? ORDER BY rowid').all(f.read().id).map(r=>r.action),
  ['created','disposition','rework_completed','reinspection','disposition','warehouse_received']);
 assert.equal(db.prepare("SELECT rejected_qty FROM qc_inspections WHERE source_release_id='Q'").get().rejected_qty,4);
});

test('NCR concurrent assignments cannot create duplicate decisions or notifications',async()=>{
 const f=await reworkCase();
 hook=async()=>assert.equal((await f.decide('rework')).status,201);
 const first=await f.decide('rework');
 assert.equal(first.status,409,await first.clone().text());
 assert.equal(db.prepare("SELECT count(*) n FROM user_notifications WHERE dedupe_key LIKE 'ncr-assigned:%'").get().n,1);
 assert.equal(db.prepare("SELECT count(*) n FROM quality_nonconformity_history").get().n,2);
});

test('NCR partial rework receipt still fences original 94 after the active followup pointer is cleared',async()=>{
 const f=await reworkCase(94);
 assert.equal((await f.decide('rework')).status,201);
 assert.equal((await f.complete()).status,201);
 const child=f.read().followup_release_id;
 assert.equal((await f.credit(child)).status,200);
 assert.equal((await f.credit('Q')).status,409);
 assert.equal((await f.inspect(child,3)).status,201);
 assert.equal(f.read().followup_release_id,'');
 const original=await f.credit('Q');
 assert.equal(original.status,409,await original.clone().text());
 assert.equal(db.prepare('SELECT SUM(current_qty) n FROM inventory_items').get().n,3);
});

test('NCR original already received before partial acceptance cannot be credited again through an old followup',async()=>{
 const f=await reworkCase(94);
 assert.equal((await f.credit('Q')).status,200);
 assert.equal((await f.decide('rework')).status,201);
 assert.equal((await f.complete()).status,201);
 const child=f.read().followup_release_id;
 assert.equal((await f.inspect(child,3)).status,201);
 assert.equal(f.read().followup_release_id,'');
 const result=await f.credit(child);
 assert.equal(result.status,200,await result.clone().text());
 assert.equal((await result.json()).reinspectionOnly,true);
 assert.equal((await f.decide('scrap')).status,201);
 assert.equal((await f.credit(f.read().followup_release_id)).status,409);
 assert.equal(db.prepare('SELECT SUM(current_qty) n FROM inventory_items').get().n,94);
 assert.equal(db.prepare('SELECT COUNT(*) n FROM inventory_movements').get().n,1);
});

test('NCR stale edited, cancelled or voided source cannot supply new children',async()=>{
 const f=await reworkCase();
 assert.equal((await f.decide('rework')).status,201);
 for(const patch of ["status='cancelled'","status='voided'","unit='kg'","item_name='other'","lot_number='another'","quantity=5"]){
  db.exec("UPDATE quality_releases SET "+patch+" WHERE id='Q'");
  const result=await f.complete();
  assert.equal(result.status,409,patch);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM quality_releases').get().n,1);
  db.exec("UPDATE quality_releases SET status='qc_rejected',unit='عدد',item_name='محصول آزمون',lot_number='SOURCE-LOT',quantity=4 WHERE id='Q'");
 }
});

test('NCR two completions of the same rework at the commit boundary yield only one child',async()=>{
 const f=await reworkCase();
 assert.equal((await f.decide('rework')).status,201);
 hook=async()=>assert.equal((await f.complete()).status,201);
 const result=await f.complete();
 assert.equal(result.status,409,await result.clone().text());
 assert.equal(db.prepare('SELECT count(*) n FROM quality_releases WHERE source_record_id=?').get(f.read().id).n,1);
});

test('NCR failed partial reinspection cannot inflate inventory after another disposition',async()=>{
 const f=await reworkCase();
 assert.equal((await f.decide('rework')).status,201);
 assert.equal((await f.complete()).status,201);
 const child=f.read().followup_release_id;
 assert.equal((await f.inspect(child,3,1)).status,201);
 assert.equal(f.read().status,'reopened');
 assert.equal(f.read().rejected_qty,4);
 assert.equal((await f.decide('scrap')).status,201);
 const scrap=f.read().followup_release_id;
 assert.equal((await f.credit(child)).status,409);
 assert.equal((await f.credit(scrap)).status,200);
 const snapshot=f.read();
 assert.equal(snapshot.status,'closed_disposed');
 assert.equal((await f.inspect(scrap,4)).status,400);
 assert.deepEqual(f.read(),snapshot);
 assert.equal(db.prepare('SELECT SUM(current_qty) n FROM inventory_items').get().n,4);
});

test('NCR two final inspections or concurrent remaining dispositions cannot both commit',async()=>{
 const f=await reworkCase();
 assert.equal((await f.decide('rework')).status,201);
 assert.equal((await f.complete()).status,201);
 const child=f.read().followup_release_id;
 hook=async()=>assert.equal((await f.inspect(child,3)).status,201);
 assert.equal((await f.inspect(child,3)).status,409);
 assert.equal(db.prepare('SELECT COUNT(*) n FROM qc_inspections WHERE source_release_id=?').get(child).n,1);
 assert.equal(f.read().rejected_qty,1);
 hook=async()=>assert.equal((await f.decide('scrap')).status,201);
 assert.equal((await f.decide('scrap')).status,409);
 const disposal=f.read().followup_release_id;
 assert.equal((await f.credit(disposal)).status,200);
 assert.equal((await f.credit(child)).status,200);
 assert.equal(db.prepare('SELECT SUM(current_qty) n FROM inventory_items').get().n,4);
 assert.equal(db.prepare("SELECT COUNT(*) n FROM quality_releases WHERE source_type='ncr_disposal'").get().n,1);
});

test('NCR closed prior month rolls back new work, including the followup and history',async()=>{
 const f=await reworkCase();
 assert.equal((await f.decide('rework')).status,201);
 const before=f.read();
 db.exec("INSERT INTO monthly_closings(id,close_no,plan_month,status,closed_by_user_id,closed_by_name) VALUES('CM','CM','مهر ۱۴۰۵','closed','owner','owner')");
 assert.equal((await f.complete()).status,409);
 assert.deepEqual(f.read(),before);
 assert.equal(db.prepare('SELECT COUNT(*) n FROM quality_releases').get().n,1);
 assert.equal(db.prepare('SELECT COUNT(*) n FROM quality_nonconformity_history').get().n,2);
});

test('NCR separate cases for an unsplit source and obsolete links require reconciliation',async()=>{
 const f=await reworkCase(94);
 assert.equal((await f.decide('rework')).status,201);
 assert.equal((await f.complete()).status,201);
 const child=f.read().followup_release_id;
 assert.equal((await f.inspect(child,3)).status,201);
 assert.equal((await f.credit(child)).status,200);
 ncr();
 assert.equal((await post(f.cases,{action:'set-disposition',id:'N',disposition:'scrap',reason:'آزمون'})).status,201);
 const other=db.prepare("SELECT followup_release_id id FROM quality_nonconformities WHERE id='N'").get().id;
 assert.equal((await f.credit(other)).status,409);
 db.exec("UPDATE quality_nonconformities SET source_release_id='MISSING' WHERE id='N'");
 assert.equal((await f.credit(other)).status,409);
 db.exec("UPDATE quality_nonconformities SET followup_release_id='' WHERE id='N'");
 assert.equal((await f.credit(other)).status,409);
 assert.equal(db.prepare('SELECT SUM(current_qty) n FROM inventory_items').get().n,3);
});

test('NCR received portions never exceed the original four rejected units of a larger release',async()=>{
 const f=await reworkCase(94);
 assert.equal((await f.decide('rework')).status,201);
 assert.equal((await f.complete()).status,201);
 const child=f.read().followup_release_id;
 assert.equal((await f.inspect(child,3)).status,201);
 assert.equal((await f.credit(child)).status,200);
 assert.equal((await f.decide('scrap')).status,201);
 const scrap=f.read().followup_release_id;
 db.prepare('UPDATE quality_releases SET quantity=2 WHERE id=?').run(scrap);
 assert.equal((await f.credit(scrap)).status,409);
 db.exec('UPDATE quality_nonconformities SET rejected_qty=2');
 assert.equal((await f.credit(scrap)).status,409);
 assert.equal(db.prepare('SELECT SUM(current_qty) n FROM inventory_items').get().n,3);
});

test('NCR legacy invalid balances, ambiguous references and non-QC roles cannot authorize new physical work',async()=>{
 const f=await reworkCase(94);
 user.roleTitle='سرپرست تولید';
 try {assert.equal((await f.decide('scrap')).status,403);}
 finally {user.roleTitle='سرپرست QC';}
 for(const quantity of [-1,0,5]){
  db.prepare('UPDATE quality_nonconformities SET rejected_qty=?').run(quantity);
  const response=await f.decide('rework');
  assert.ok([400,409].includes(response.status),quantity+':'+response.status);
 }
 db.exec("UPDATE quality_nonconformities SET rejected_qty=4,source_release_id=''");
 assert.equal((await f.decide('rework')).status,409);
 assert.equal(db.prepare('SELECT COUNT(*) n FROM quality_nonconformity_history').get().n,1);
 assert.equal(db.prepare('SELECT COUNT(*) n FROM quality_releases').get().n,1);
});

test('NCR rework assignment uses the active register list and rechecks eligibility at commit',async()=>{
 const f=await reworkCase(), before=f.read();
 const list=async()=>await (await f.cases.GET(new Request('http://test.invalid/api/nonconformities?register=cases'))).json();
 for(const patch of ["role_title='انبار'", "is_active=0"]){
  const change=()=>db.exec("UPDATE factory_users SET "+patch+" WHERE id='PROD'");
  hook=change;
  assert.equal((await f.decide('rework')).status,409);
  assert.ok(!(await list()).people.some(row=>row.id==='PROD'));
  assert.equal((await f.decide('rework')).status,400);
  assert.deepEqual(f.read(),before);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM user_notifications WHERE user_id='PROD'").get().n,0);
  db.exec("UPDATE factory_users SET role_title='تولید',is_active=1 WHERE id='PROD'");
 }
 assert.ok((await list()).people.some(row=>row.id==='PROD'));
 assert.equal((await f.decide('rework')).status,201);
});

test('NCR legacy assignment and stale session cannot retain completion after transfer or deactivation',async()=>{
 const f=await reworkCase();
 assert.equal((await f.decide('rework')).status,201);
 const before=f.read(),oldId=user.id;
 try {
  user.id='PROD';
  for(const patch of ["role_title='انبار'", "is_active=0"]){
   hook=()=>db.exec("UPDATE factory_users SET "+patch+" WHERE id='PROD'");
   assert.equal((await f.complete(2,'تولید')).status,409);
   assert.equal((await f.complete(2,'انبار')).status,403);
   user.roleTitle='انبار';
   const {permissions}=await (await f.cases.GET(new Request('http://test.invalid/api/nonconformities?register=cases'))).json();
   assert.equal(permissions.canCompleteAny,false);
   assert.notEqual(permissions.currentUserId,before.assigned_to_user_id);
   assert.equal(db.prepare("SELECT COUNT(*) n FROM quality_releases").get().n,1);
   assert.deepEqual(f.read(),before);
   db.exec("UPDATE factory_users SET role_title='تولید',is_active=1 WHERE id='PROD'");
  }
  assert.equal((await f.complete(2,'تولید')).status,201);
 } finally {user.id=oldId;user.roleTitle='سرپرست QC';}
});

test('NCR supervisor can still complete a case assigned to a transferred worker',async()=>{
 const f=await reworkCase();
 assert.equal((await f.decide('rework')).status,201);
 db.exec("UPDATE factory_users SET role_title='انبار' WHERE id='PROD'");
 assert.equal((await f.complete()).status,201);
 assert.equal(f.read().status,'awaiting_reinspection');
});
