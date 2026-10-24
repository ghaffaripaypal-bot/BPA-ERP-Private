import test from 'node:test';import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';import {readFileSync,readdirSync} from 'node:fs';
import ts from 'typescript';import vm from 'node:vm';
import * as ready from '../app/lib/ready-product-packaging.mjs';
import * as qcPolicy from '../app/lib/qc-receipt-policy.mjs';
import * as operations from '../app/lib/operation-guard.mjs';
import * as integrity from '../app/lib/factory-integrity.mjs';
import * as processing from '../app/lib/component-processing-ledger.mjs';
import {readyPackingData,recordReadyPacking,receiveReadyTransfer,ensureReadyPackingSchema} from '../app/lib/ready-product-packaging.mjs';
import {READY_PACKING_VERSION} from '../app/lib/ready-product-packaging-policy.mjs';
const root=new URL('../',import.meta.url),user={id:'usr-danesh',displayName:'دانش',roleTitle:'مسئول بسته‌بندی'};
function fixture(t){const sql=new DatabaseSync(':memory:');t.after(()=>sql.close());for(const f of readdirSync(new URL('drizzle/',root)).filter(f=>/^\d{4}_.*\.sql$/.test(f)).sort())sql.exec(readFileSync(new URL('drizzle/'+f,root),'utf8'));let beforeBatch,batchMatch='';
 const db={prepare(q){let a=[];return{sql:q,bind(...v){a=v;return this;},async first(){return sql.prepare(q).get(...a)||null;},async all(){return{results:sql.prepare(q).all(...a)};},async run(){return{meta:{changes:sql.prepare(q).run(...a).changes}};},args:()=>a};},async batch(st){if(beforeBatch&&(!batchMatch||st.some(s=>s.sql.includes(batchMatch)))){const h=beforeBatch;beforeBatch=null;h();}sql.exec('BEGIN');try{const r=st.map(s=>{const stmt=sql.prepare(s.sql);return stmt.columns().length?{results:stmt.all(...s.args()),meta:{changes:0}}:{meta:{changes:stmt.run(...s.args()).changes}};});sql.exec('COMMIT');return r;}catch(e){sql.exec('ROLLBACK');throw e;}}};
 sql.exec("INSERT INTO warehouses(id,code,name,is_active) VALUES('P','WH-PACK','بسته‌بندی',1),('F','WH-FP','نهایی',1),('CR','WH-CLEAN','کلین‌روم',1)");
 const mats=[['PA-BF-18','فورسپس سایز 18','عدد'],['EL009','لیبل هشت در ده','رول'],['EL012','لیبل چهار تکه','رول'],['EO863','اندیکاتور چسب‌دار','عدد'],['EP002','رول بسته‌بندی','رول'],['EP049','جعبه فورسپس','عدد'],['EP042','کارتن فورسپس','عدد'],['EHL001','هندل بالک','عدد'],['HPB-L','هندل نهایی','عدد']];
 for(const [code,name,unit] of mats){sql.prepare('INSERT INTO inventory_catalog(id,code,name,base_unit,is_active) VALUES(?,?,?,?,1)').run('C-'+code,code,name,unit);sql.prepare('INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,unit,lot_number,current_qty) VALUES(?,?,?,?,?,?,?)').run('I-'+code,'P','C-'+code,name,unit,'LOT-'+code,code==='PA-BF-18'?200:1000);}
 return{sql,db,race:(h,match='')=>{beforeBatch=h;batchMatch=match;},snapshot:()=>JSON.stringify(['inventory_items','inventory_movements','packaging_batches','ready_packaging_evidence','packaging_consumptions','quality_releases','audit_events','operation_requests'].map(tab=>sql.prepare('SELECT * FROM '+tab+' ORDER BY rowid').all()))};
}
const body=(extra={})=>({productCode:'PA-BF-18',ruleVersion:READY_PACKING_VERSION,sourceInventoryItemId:'I-PA-BF-18',packedQty:101,packagingDate:'1405/08/01',finalLot:'FINAL-LOCAL',authenticityLabelCount:101,widths:{width15:60,width20:41},materials:Object.fromEntries(['EL009','EL012','EO863','EP002','EP049','EP042'].map(c=>[c,'I-'+c])),...extra});
const request=key=>new Request('http://localhost/api/ready-product-packaging',{method:'POST',headers:{'Idempotency-Key':key||crypto.randomUUID()}});

test('Danesh packs ready goods once without a production order/module, preserves widths and creates pending final warehouse handoff',async t=>{
 const f=fixture(t);await ensureReadyPackingSchema(f.db);const input=body(),key=crypto.randomUUID();let r=await recordReadyPacking(f.db,user,input,request(key));assert.equal(r.status,201,await r.clone().text());const id=(await r.json()).documentId;
 assert.equal(f.sql.prepare("SELECT current_qty n FROM inventory_items WHERE id='I-PA-BF-18'").get().n,99);
 assert.equal(f.sql.prepare("SELECT current_qty n FROM inventory_items WHERE id='I-EP002'").get().n,999.8485);
 assert.equal(f.sql.prepare("SELECT current_qty n FROM inventory_items WHERE id='I-EL009'").get().n,886);
 const q=f.sql.prepare("SELECT * FROM quality_releases WHERE source_type='packaging'").get();assert.equal(q.source_record_id,id);assert.equal(q.target_warehouse_id,'F');assert.equal(q.quantity,101);assert.equal(q.lot_number,'FINAL-LOCAL');assert.equal(q.status,'pending_qc');
 const evidence=f.sql.prepare('SELECT * FROM ready_packaging_evidence').get();assert.equal(evidence.width15_count,60);assert.equal(evidence.width20_count,41);assert.equal(evidence.authenticity_label_count,101);assert.equal(evidence.rule_version,READY_PACKING_VERSION);
 assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM workflow_records').get().n,0);assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM module_records').get().n,0);
 const saved=f.snapshot();r=await recordReadyPacking(f.db,user,input,request(key));assert.equal(r.status,201);assert.equal(r.headers.get('Idempotency-Status'),'replayed');assert.equal(f.snapshot(),saved);
});
test('stock, catalog, LOT and audit race fences roll back every ready packing mutation',async t=>{
 for(const kind of ['stock','catalog','lot','audit']){const f=fixture(t);await ensureReadyPackingSchema(f.db);f.race(()=>{if(kind==='stock')f.sql.exec("UPDATE inventory_items SET current_qty=0 WHERE id='I-EL009'");if(kind==='catalog')f.sql.exec("UPDATE inventory_catalog SET is_active=0 WHERE code='EL009'");if(kind==='lot')f.sql.exec("UPDATE inventory_items SET lot_number='CHANGED' WHERE id='I-PA-BF-18'");if(kind==='audit')f.sql.exec("CREATE TRIGGER stop_audit BEFORE INSERT ON audit_events BEGIN SELECT RAISE(ABORT,'LOCAL_AUDIT_FAILURE');END");});
  const r=await recordReadyPacking(f.db,user,body(),request()).catch(e=>e);if(r instanceof Response)assert.equal(r.status,409,kind);else assert.match(String(r),/LOCAL_AUDIT_FAILURE/);
  assert.equal(f.sql.prepare('SELECT count(*) n FROM packaging_batches').get().n,0,kind);assert.equal(f.sql.prepare('SELECT count(*) n FROM inventory_movements').get().n,0,kind);assert.equal(f.sql.prepare("SELECT current_qty n FROM inventory_items WHERE id='I-PA-BF-18'").get().n,200,kind);
 }
});
test('ready packing rejects unsupported actor, Handle gaps, wrong material, bad date and missing authenticity count without writes',async t=>{
 const f=fixture(t);await ensureReadyPackingSchema(f.db);const before=f.snapshot();
 for(const [actor,extra] of [[{...user,id:'usr-yazdan'},{}],[user,{productCode:'HPB-L',sourceInventoryItemId:'I-EHL001',widths:{}}],[user,{materials:{...body().materials,EL009:'I-EO863'}}],[user,{packagingDate:'1499/01/01'}],[user,{authenticityLabelCount:100}],[user,{packedQty:201,authenticityLabelCount:201,widths:{width15:201,width20:0}}]]){const r=await recordReadyPacking(f.db,actor,body(extra),request()).catch(e=>e);assert.ok(r.status>=400&&r.status<500,String(r));assert.equal(f.snapshot(),before);}
});
test('only dispatched approved ready-product transfer to WH-PACK can be counted and received by Danesh, once',async t=>{
 const f=fixture(t);await ensureReadyPackingSchema(f.db);f.sql.exec("UPDATE inventory_items SET warehouse_id='CR',current_qty=0 WHERE id='I-PA-BF-18';INSERT INTO warehouse_transfers(id,transfer_no,source_warehouse_id,target_warehouse_id,item_id,item_name,unit,quantity,lot_number,status,qc_status,requested_by_user_id,requested_by_name) VALUES('T','T-LOCAL','CR','P','I-PA-BF-18','فورسپس سایز 18','عدد',10,'LOT-PA-BF-18','dispatched','not_required','usr-vahedi','واحدی')");
 const input={transferId:'T',receivedQty:10,movementDate:'1405/08/01'},key=crypto.randomUUID();let r=await receiveReadyTransfer(f.db,user,input,request(key));assert.equal(r.status,201,await r.clone().text());assert.equal(f.sql.prepare("SELECT status FROM warehouse_transfers WHERE id='T'").get().status,'received');
 assert.equal(f.sql.prepare("SELECT current_qty n FROM inventory_items WHERE warehouse_id='P' AND catalog_item_id='C-PA-BF-18'").get().n,10);assert.equal(f.sql.prepare("SELECT current_qty n FROM inventory_items WHERE id='I-PA-BF-18'").get().n,0);
 const saved=f.snapshot();r=await receiveReadyTransfer(f.db,user,input,request(key));assert.equal(r.status,201);assert.equal(r.headers.get('Idempotency-Status'),'replayed');assert.equal(f.snapshot(),saved);
});
test('ready transfer count mismatch and quarantine do not credit stock or consume a receipt',async t=>{
 const f=fixture(t);await ensureReadyPackingSchema(f.db);f.sql.exec("UPDATE inventory_items SET warehouse_id='CR' WHERE id='I-PA-BF-18';INSERT INTO warehouse_transfers(id,transfer_no,source_warehouse_id,target_warehouse_id,item_id,item_name,unit,quantity,lot_number,status,qc_status,requested_by_user_id,requested_by_name) VALUES('T','T-LOCAL','CR','P','I-PA-BF-18','فورسپس سایز 18','عدد',10,'LOT-PA-BF-18','dispatched','not_required','usr-vahedi','واحدی')");
 for(const extra of [{receivedQty:9},{receivedQty:11}]){const r=await receiveReadyTransfer(f.db,user,{transferId:'T',movementDate:'1405/08/01',...extra},request()).catch(e=>e);assert.ok(r.status>=400&&r.status<500);}
 f.sql.exec("UPDATE warehouse_transfers SET qc_status='rejected'");const r=await receiveReadyTransfer(f.db,user,{transferId:'T',receivedQty:10,movementDate:'1405/08/01'},request()).catch(e=>e);assert.ok(r.status>=400&&r.status<500);assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM inventory_movements").get().n,0);
});

function api(f,name,actor=user,denied=new Set()){
 const module={exports:{}},mocks={'../../../db':{getD1:()=>f.db},'../../../db/auth':{requireSessionUser:async()=>actor,hasRolePermission:async(_u,v,a='view')=>!denied.has(v+':'+a),requireRolePermission:async(_u,v,a='view')=>{if(denied.has(v+':'+a))throw Error('ROLE_PERMISSION_DENIED');},isProductionManager:()=>actor.id==='usr-milad-zamani'},'../../../db/warehouse-access':{warehouseActionScope:async(_db,_u,id)=>(actor.id==='usr-ghavamzadeh'&&id==='F')||(actor.id==='usr-vahedi'&&id==='CR'),transferCapabilities:async()=>({recordWarehouseIds:actor.id==='usr-vahedi'?['CR']:[],approveWarehouseIds:[],canQc:actor.id==='usr-milad-zamani'})},'../../lib/ready-product-packaging.mjs':ready,'../../lib/qc-receipt-policy.mjs':qcPolicy,'../../lib/operation-guard.mjs':operations,'../../lib/factory-integrity.mjs':integrity,'../../lib/component-processing-ledger.mjs':processing};
 vm.runInNewContext(ts.transpileModule(readFileSync(new URL('app/api/'+name+'/route.ts',root),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{module,exports:module.exports,require:id=>{if(!(id in mocks))throw Error('Unexpected import '+id);return mocks[id];},Request,Response,Date,Intl,crypto,console,Error,URL});return module.exports;
}
test('HTTP ready packing checks exact actor, both grants and origin before writes and returns scoped choices',async t=>{
 const f=fixture(t);await ensureReadyPackingSchema(f.db);const actor={...user},denied=new Set(),route=api(f,'ready-product-packaging',actor,denied),post=(p=body(),origin='http://localhost')=>route.POST(new Request('http://localhost/api/ready-product-packaging',{method:'POST',headers:{'Idempotency-Key':crypto.randomUUID(),origin},body:JSON.stringify(p)}));
 const before=f.snapshot();actor.id='usr-milad-zamani';assert.equal((await post()).status,403);actor.id='usr-danesh';
 for(const grant of ['packaging:record','packaging:batches:record']){denied.add(grant);assert.equal((await post()).status,403);denied.clear();}
 assert.equal((await post(body(),'https://foreign.invalid')).status,403);assert.equal((await post({...body(),productCode:'EFC02'})).status,400);assert.equal(f.snapshot(),before);
 let r=await route.GET(new Request('http://localhost/api/ready-product-packaging'));assert.equal(r.status,200);const data=await r.json();assert.equal(data.products.length,3);assert.ok(data.products[0].blockers.some(s=>/بلیستر/.test(s)));assert.equal(data.products[1].sources.length,1);assert.equal(data.canRecord,true);
 denied.add('packaging:view');r=await route.GET(new Request('http://localhost/api/ready-product-packaging'));assert.equal(r.status,403);
});
test('final warehouse keeper receives the existing ready packing release once without crediting historical finished stock again',async t=>{
 const f=fixture(t);await ensureReadyPackingSchema(f.db);const made=await recordReadyPacking(f.db,user,body(),request());assert.equal(made.status,201);const release=f.sql.prepare("SELECT id FROM quality_releases WHERE source_type='packaging'").get();
 f.sql.exec("UPDATE quality_releases SET status='qc_approved',qc_status='qc_approved'");
 const keeper={id:'usr-ghavamzadeh',displayName:'قوام‌زاده',roleTitle:'مسئول انبار'},route=api(f,'quality-releases',keeper),call=(receiptDate='1405/08/02')=>route.POST(new Request('http://localhost/api/quality-releases',{method:'POST',body:JSON.stringify({action:'receive',id:release.id,receiptDate})}));
 assert.equal((await call('1405/07/30')).status,400,'final warehouse receipt cannot precede the actual packing date');
 let r=await call();assert.equal(r.status,200,await r.clone().text());assert.equal(f.sql.prepare("SELECT current_qty n FROM inventory_items WHERE warehouse_id='F' AND catalog_item_id='C-PA-BF-18'").get().n,101);
 r=await call();assert.equal(r.status,200);assert.equal(f.sql.prepare("SELECT current_qty n FROM inventory_items WHERE warehouse_id='F' AND catalog_item_id='C-PA-BF-18'").get().n,101);
});
test('inactive and ambiguous catalog identities never become packaging choices or allow writes',async t=>{
 const f=fixture(t);await ensureReadyPackingSchema(f.db);f.sql.exec("DROP INDEX idx_inventory_catalog_code;INSERT INTO inventory_catalog(id,code,name,base_unit,is_active) VALUES('DUP','EL009','دیگر','رول',1)");
 const data=await readyPackingData(f.db,user,{canRecord:true});assert.ok(data.products[1].blockers.some(s=>s.includes('لیبل')));const before=f.snapshot();const r=await recordReadyPacking(f.db,user,body(),request()).catch(e=>e);assert.equal(r.status,400);assert.equal(f.snapshot(),before);
});
test('ready packing never silently substitutes another finished warehouse when WH-FP is inactive',async t=>{
 const f=fixture(t);await ensureReadyPackingSchema(f.db);f.sql.exec("UPDATE warehouses SET is_active=0 WHERE id='F';INSERT INTO warehouses(id,code,name,warehouse_type,is_active) VALUES('OTHER','OTHERFIN','دیگر','finished',1)");
 const before=f.snapshot(),r=await recordReadyPacking(f.db,user,body(),request()).catch(e=>e);assert.ok(r.status>=400&&r.status<500,'must refuse a different target warehouse');assert.equal(f.snapshot(),before);
});
test('final receipt pins the packed output catalog and rejects preflight or concurrent identity drift atomically',async t=>{
 for(const mode of ['renamed','race','wrong-target-stock']){const f=fixture(t);await ensureReadyPackingSchema(f.db);assert.equal((await recordReadyPacking(f.db,user,body(),request())).status,201);const release=f.sql.prepare("SELECT id FROM quality_releases WHERE source_type='packaging'").get();f.sql.exec("UPDATE quality_releases SET status='qc_approved',qc_status='qc_approved'");
  if(mode==='renamed')f.sql.exec("UPDATE inventory_catalog SET name='نام جدید' WHERE code='PA-BF-18'");
  if(mode==='race')f.race(()=>f.sql.exec("UPDATE inventory_catalog SET name='تغییر هم‌زمان' WHERE code='PA-BF-18'"),'INSERT INTO inventory_movements');
  if(mode==='wrong-target-stock')f.sql.exec("INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,unit,lot_number,current_qty) VALUES('WRONG','F','C-EO863','فورسپس سایز 18','عدد','FINAL-LOCAL',9)");
  const route=api(f,'quality-releases',{id:'usr-ghavamzadeh',displayName:'انباردار',roleTitle:'مسئول انبار'}),r=await route.POST(new Request('http://localhost/api/quality-releases',{method:'POST',body:JSON.stringify({action:'receive',id:release.id,receiptDate:'1405/08/02'})}));
  assert.equal(r.status,409,mode+':'+await r.clone().text());assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM inventory_items WHERE warehouse_id='F' AND catalog_item_id='C-PA-BF-18'").get().n,0);assert.equal(f.sql.prepare('SELECT status FROM quality_releases WHERE id=?').get(release.id).status,'qc_approved');
 }
});
test('Vahedi dispatch to Danesh follows the real transfer API and preserves its QC decision before ready packing',async t=>{
 const f=fixture(t);await ensureReadyPackingSchema(f.db);f.sql.exec("UPDATE warehouses SET keeper_user_id='usr-vahedi' WHERE id='CR';UPDATE inventory_items SET warehouse_id='CR' WHERE id='I-PA-BF-18'");
 const actor={id:'usr-vahedi',displayName:'واحدی',roleTitle:'مسئول انبار کلین‌روم'},transfers=api(f,'warehouse-transfers',actor),post=p=>transfers.POST(new Request('http://localhost/api/warehouse-transfers',{method:'POST',headers:{'Idempotency-Key':crypto.randomUUID()},body:JSON.stringify(p)}));
 let r=await post({action:'create',sourceWarehouseId:'CR',targetWarehouseId:'P',itemId:'I-PA-BF-18',quantity:10,movementDate:'1405/08/01'});assert.equal(r.status,200,await r.clone().text());const id=f.sql.prepare('SELECT id FROM warehouse_transfers').get().id;
 r=await post({action:'dispatch',id,movementDate:'1405/08/01'});assert.equal(r.status,200,await r.clone().text());assert.equal(f.sql.prepare("SELECT current_qty n FROM inventory_items WHERE id='I-PA-BF-18'").get().n,190);
 const input={transferId:id,receivedQty:10,movementDate:'1405/08/01'};r=await receiveReadyTransfer(f.db,user,input,request()).catch(e=>e);assert.equal(r.status,409,'pending transfer QC must not be bypassed');
 actor.id='usr-milad-zamani';r=await post({action:'qc-approve',id,comment:'تصمیم کنترل کیفیت در آزمون مصنوعی'});assert.equal(r.status,200,await r.clone().text());
 r=await receiveReadyTransfer(f.db,user,input,request());assert.equal(r.status,201,await r.clone().text());const source=f.sql.prepare("SELECT id FROM inventory_items WHERE warehouse_id='P' AND catalog_item_id='C-PA-BF-18'").get();
 r=await recordReadyPacking(f.db,user,body({sourceInventoryItemId:source.id,packedQty:10,authenticityLabelCount:10,widths:{width15:10,width20:0}}),request());assert.equal(r.status,201,await r.clone().text());assert.equal(f.sql.prepare('SELECT current_qty n FROM inventory_items WHERE id=?').get(source.id).n,0);assert.equal(f.sql.prepare("SELECT current_qty n FROM inventory_items WHERE id='I-PA-BF-18'").get().n,190);
});
test('legacy packaging releases without a batch retain their previous workflow date boundary',async t=>{
 const f=fixture(t);await ensureReadyPackingSchema(f.db);f.sql.exec("INSERT INTO workflow_records(id,form_type,plan_id,plan_code,work_order_code,product_name,work_date,created_by_user_id,created_by_name) VALUES('LEGACY','production','','','','فورسپس سایز 18','1405/08/01','old','قدیمی');INSERT INTO quality_releases(id,release_no,source_type,source_record_id,target_warehouse_id,item_name,unit,quantity,lot_number,status,qc_status,created_by_user_id,created_by_name) VALUES('QL','QL-OLD','packaging','LEGACY','F','فورسپس سایز 18','عدد',1,'OLDLOT','qc_approved','qc_approved','old','قدیمی')");
 const route=api(f,'quality-releases',{id:'usr-ghavamzadeh',displayName:'انباردار',roleTitle:'مسئول انبار'}),r=await route.POST(new Request('http://localhost/api/quality-releases',{method:'POST',body:JSON.stringify({action:'receive',id:'QL',receiptDate:'1405/07/30'})}));
 assert.equal(r.status,400);assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM inventory_items WHERE warehouse_id='F'").get().n,0);
});
