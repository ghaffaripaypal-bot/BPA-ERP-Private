import * as localeFormat from '../app/lib/locale-format.mjs';
import {ensureBomRuntimeColumns} from './helpers/bom-runtime-columns.mjs';
import * as alertRead from '../app/lib/system-alerts-read.mjs';
import * as outboundStockQuantity from '../app/lib/outbound-stock-quantity.mjs';
import * as physical from '../app/lib/physical-packaging.mjs';
import test from 'node:test';import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';import {readFileSync,readdirSync} from 'node:fs';
import ts from 'typescript';import vm from 'node:vm';
import * as ready from '../app/lib/ready-product-packaging.mjs';
import * as qcPolicy from '../app/lib/qc-receipt-policy.mjs';
import * as operations from '../app/lib/operation-guard.mjs';
import * as stockGuard from '../app/lib/stock-transaction-guard.mjs';
import * as integrity from '../app/lib/factory-integrity.mjs';
import * as processing from '../app/lib/component-processing-ledger.mjs';
import * as warehouseTransferExact from '../app/lib/warehouse-transfer-exact.mjs';
import * as transferReturn from '../app/lib/warehouse-transfer-return.mjs';
import * as injectionOutputStock from '../app/lib/injection-output-stock.mjs';
import * as injectionReturnStockOriginGuards from '../app/lib/injection-return-stock-origin-guards.mjs';
import * as warehouseSettings from '../app/lib/warehouse-settings.mjs';
import * as warehouseDiagnostics from '../app/lib/warehouse-diagnostics.mjs';
import * as inboundInvoice from '../app/lib/inbound-invoice.mjs';
import * as productionPeriod from '../app/lib/production-period.mjs';
import * as rawPartsCleanroom from '../app/lib/raw-parts-cleanroom.mjs';
import * as warehouseAccessNames from '../app/lib/jk4-access-names.mjs';
import {readyPackingData,recordReadyPacking,receiveReadyTransfer,ensureReadyPackingSchema} from '../app/lib/ready-product-packaging.mjs';
import {READY_BOM_VERSION,READY_PACKING_VERSION} from '../app/lib/ready-product-packaging-policy.mjs';
import {createOperationClient} from '../app/lib/operation-request.mjs';
import {payloadHash} from '../app/lib/operation-payload.mjs';
import {PHYSICAL_PACKAGING_VERSION} from '../app/lib/physical-packaging-policy.mjs';
const root=new URL('../',import.meta.url),user={id:'usr-danesh',displayName:'دانش',roleTitle:'مسئول بسته‌بندی'};

test('AUD04 ready packaging rejects nonpositive or malformed primary count without a new Lot',async t=>{
 const f=fixture(t);await ensureReadyPackingSchema(f.db);const route=api(f,'ready-product-packaging'),before=f.snapshot();
 for(const packedQty of [0,-1,'0','',null,false,[],{},'NaN','Infinity']){
  const response=await route.POST(new Request('http://localhost/api/ready-product-packaging',{method:'POST',headers:{'Content-Type':'application/json','Idempotency-Key':crypto.randomUUID()},body:JSON.stringify(body({packedQty,widths:undefined}))}));
  assert.equal(response.status,400,JSON.stringify(packedQty)+': '+await response.clone().text());assert.equal(f.snapshot(),before);
 }
});
function fixture(t){const sql=new DatabaseSync(':memory:');t.after(()=>sql.close());for(const f of readdirSync(new URL('drizzle/',root)).filter(f=>/^\d{4}_.*\.sql$/.test(f)).sort())sql.exec(readFileSync(new URL('drizzle/'+f,root),'utf8'));ensureBomRuntimeColumns(sql);let beforeBatch,batchMatch='';
 const db={prepare(q){let a=[];return{sql:q,bind(...v){a=v;return this;},async first(){return sql.prepare(q).get(...a)||null;},async all(){return{results:sql.prepare(q).all(...a)};},async run(){return{meta:{changes:sql.prepare(q).run(...a).changes}};},args:()=>a};},async batch(st){if(beforeBatch&&(!batchMatch||st.some(s=>s.sql.includes(batchMatch)))){const h=beforeBatch;beforeBatch=null;h();}sql.exec('BEGIN');try{const r=st.map(s=>{const stmt=sql.prepare(s.sql);return stmt.columns().length?{results:stmt.all(...s.args()),meta:{changes:0}}:{meta:{changes:stmt.run(...s.args()).changes}};});sql.exec('COMMIT');return r;}catch(e){sql.exec('ROLLBACK');throw e;}}};
 sql.exec("INSERT INTO warehouses(id,code,name,is_active) VALUES('P','WH-PACK','بسته‌بندی',1),('F','WH-FP','نهایی',1),('CR','WH-CLEAN','کلین‌روم',1)");
 sql.exec("INSERT OR IGNORE INTO factory_users(id,username,display_name,role_title) VALUES('usr-danesh','danesh','دانش','مسئول بسته‌بندی');UPDATE warehouses SET keeper_user_id='usr-danesh' WHERE id='P'");
 const mats=[['PA-BF-18','فورسپس سایز 18','عدد'],['EL009','لیبل هشت در ده','رول'],['EL012','لیبل چهار تکه','رول'],['EO863','اندیکاتور چسب‌دار','عدد'],['EP002','رول بسته‌بندی','رول'],['EP049','جعبه فورسپس','عدد'],['EP042','کارتن فورسپس','عدد'],['EHL001','هندل بالک','عدد'],['HPB-L','هندل نهایی','عدد']];
 for(const [code,name,unit] of mats){sql.prepare('INSERT INTO inventory_catalog(id,code,name,base_unit,is_active) VALUES(?,?,?,?,1)').run('C-'+code,code,name,unit);sql.prepare('INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,unit,lot_number,current_qty) VALUES(?,?,?,?,?,?,?)').run('I-'+code,'P','C-'+code,name,unit,'LOT-'+code,code==='PA-BF-18'?200:1000);}
 sql.exec("INSERT INTO products(id,code,name) VALUES('READY-18','PA-BF-18','فورسپس سایز 18');INSERT INTO bom_revisions(id,product_id,revision_no) VALUES('BOM-TEST-18','READY-18',1)");
 for(const [code,q] of [['PA-BF-18','1'],['EP002','0.30/200'],['EP049','1/10'],['EP042','1/100'],['EL009','1.1'],['EL012','1'],['EO863','1']]){const c=sql.prepare('SELECT * FROM inventory_catalog WHERE code=?').get(code);sql.prepare('INSERT INTO bom_lines(id,bom_revision_id,section,item_name,item_code,catalog_item_id,quantity,unit) VALUES(?,?,?,?,?,?,?,?)').run('L-'+code,'BOM-TEST-18','بسته‌بندی',c.name,c.code,c.id,q,c.base_unit);}
 sql.exec("INSERT INTO bom_lines(id,bom_revision_id,section,item_name,quantity,unit) VALUES('AUTH','BOM-TEST-18','بسته‌بندی','برچسب اصالت','1','عدد')");
 return{sql,db,race:(h,match='')=>{beforeBatch=h;batchMatch=match;},snapshot:()=>JSON.stringify(['inventory_items','inventory_movements','packaging_batches','ready_packaging_evidence','packaging_consumptions','quality_releases','audit_events','operation_requests'].map(tab=>sql.prepare('SELECT * FROM '+tab+' ORDER BY rowid').all()))};
}
const body=(extra={})=>({flowVersion:PHYSICAL_PACKAGING_VERSION,productCode:'PA-BF-18',ruleVersion:READY_BOM_VERSION,bomRevisionId:'BOM-TEST-18',bomRevisionNo:1,sourceInventoryItemId:'I-PA-BF-18',packedQty:101,packagingDate:'1405/08/01',finalLot:'LOT-PA-BF-18',widths:{width15:60,width20:41},materials:Object.fromEntries(['EL009','EL012','EO863','EP002','EP049'].map(c=>['L-'+c,'I-'+c])),...extra});
const request=key=>new Request('http://localhost/api/ready-product-packaging',{method:'POST',headers:{'Idempotency-Key':key||crypto.randomUUID()}});

test('Danesh packs ready goods once without a production order/module, preserves widths and creates pending final warehouse handoff',async t=>{
 const f=fixture(t);await ensureReadyPackingSchema(f.db);const input=body(),key=crypto.randomUUID();let r=await recordReadyPacking(f.db,user,input,request(key));assert.equal(r.status,201,await r.clone().text());const id=(await r.json()).documentId;
 assert.equal(f.sql.prepare("SELECT current_qty n FROM inventory_items WHERE id='I-PA-BF-18'").get().n,99);
 assert.equal(f.sql.prepare("SELECT current_qty n FROM inventory_items WHERE id='I-EP002'").get().n,999.8485);
 assert.equal(f.sql.prepare("SELECT current_qty n FROM inventory_items WHERE id='I-EL009'").get().n,888.9);
 const q=f.sql.prepare("SELECT * FROM quality_releases WHERE source_type='packaging'").get();assert.equal(q.source_record_id,id);assert.equal(q.target_warehouse_id,'F');assert.equal(q.quantity,101);assert.equal(q.lot_number,'LOT-PA-BF-18');assert.equal(q.status,'pending_carton');assert.equal(f.sql.prepare("SELECT current_qty n FROM inventory_items WHERE id='I-EP042'").get().n,1000);
 const evidence=f.sql.prepare('SELECT * FROM ready_packaging_evidence').get();assert.equal(evidence.width15_count,60);assert.equal(evidence.width20_count,41);assert.equal(evidence.authenticity_label_count,101);assert.equal(evidence.rule_version,READY_BOM_VERSION);
 assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM workflow_records').get().n,0);assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM module_records').get().n,0);
 const saved=f.snapshot();r=await recordReadyPacking(f.db,user,input,request(key));assert.equal(r.status,201);assert.equal(r.headers.get('Idempotency-Status'),'replayed');assert.equal(f.snapshot(),saved);
});
test('stock, catalog, LOT and audit race fences roll back every ready packing mutation',async t=>{
 for(const kind of ['stock','catalog','lot','audit']){const f=fixture(t);await ensureReadyPackingSchema(f.db);f.race(()=>{if(kind==='stock')f.sql.exec("UPDATE inventory_items SET current_qty=0 WHERE id='I-EL009'");if(kind==='catalog')f.sql.exec("UPDATE inventory_catalog SET is_active=0 WHERE code='EL009'");if(kind==='lot')f.sql.exec("UPDATE inventory_items SET lot_number='CHANGED' WHERE id='I-PA-BF-18'");if(kind==='audit')f.sql.exec("CREATE TRIGGER stop_audit BEFORE INSERT ON audit_events BEGIN SELECT RAISE(ABORT,'LOCAL_AUDIT_FAILURE');END");});
  const r=await recordReadyPacking(f.db,user,body(),request()).catch(e=>e);if(r instanceof Response)assert.equal(r.status,409,kind);else assert.match(String(r),/LOCAL_AUDIT_FAILURE/);
  assert.equal(f.sql.prepare('SELECT count(*) n FROM packaging_batches').get().n,0,kind);assert.equal(f.sql.prepare('SELECT count(*) n FROM inventory_movements').get().n,0,kind);assert.equal(f.sql.prepare("SELECT current_qty n FROM inventory_items WHERE id='I-PA-BF-18'").get().n,200,kind);
 }
});
test('deleting EL009 line policy after preflight aborts packing before stock or audit writes',async t=>{
 const f=fixture(t);await ensureReadyPackingSchema(f.db);const before=f.snapshot();
 f.race(()=>f.sql.exec("DELETE FROM el009_line_policy WHERE line_id='L-EL009'"));
 const result=await recordReadyPacking(f.db,user,body(),request()).catch(e=>e);assert.equal(result.status,409);assert.equal(f.snapshot(),before);
});
test('ready packing rejects unsupported actor, Handle gaps, wrong material, bad date and missing BOM without writes',async t=>{
 const f=fixture(t);await ensureReadyPackingSchema(f.db);const before=f.snapshot();
 for(const [actor,extra] of [[{...user,id:'usr-yazdan'},{}],[user,{productCode:'HPB-L',sourceInventoryItemId:'I-EHL001',widths:{}}],[user,{materials:{...body().materials,'L-EL009':'I-EO863'}}],[user,{packagingDate:'1499/01/01'}],[user,{bomRevisionId:''}],[user,{packedQty:201,authenticityLabelCount:201,widths:{width15:201,width20:0}}]]){const r=await recordReadyPacking(f.db,actor,body(extra),request()).catch(e=>e);assert.ok(r.status>=400&&r.status<500,String(r));assert.equal(f.snapshot(),before);}
});
test('only dispatched approved ready-product transfer to WH-PACK can be counted and received by Danesh, once',async t=>{
 const f=fixture(t);await ensureReadyPackingSchema(f.db);f.sql.exec("UPDATE inventory_items SET warehouse_id='CR',current_qty=0 WHERE id='I-PA-BF-18';INSERT INTO warehouse_transfers(id,transfer_no,source_warehouse_id,target_warehouse_id,item_id,item_name,unit,quantity,lot_number,status,qc_status,requested_by_user_id,requested_by_name) VALUES('T','T-LOCAL','CR','P','I-PA-BF-18','فورسپس سایز 18','عدد',10,'LOT-PA-BF-18','dispatched','not_required','usr-vahedi','واحدی')");
 const input={transferId:'T',receivedQty:10,movementDate:'1405/08/01'},key=crypto.randomUUID();let r=await receiveReadyTransfer(f.db,user,input,request(key));assert.equal(r.status,201,await r.clone().text());assert.equal(f.sql.prepare("SELECT status FROM warehouse_transfers WHERE id='T'").get().status,'received');
 assert.equal(f.sql.prepare("SELECT current_qty n FROM inventory_items WHERE warehouse_id='P' AND catalog_item_id='C-PA-BF-18'").get().n,10);assert.equal(f.sql.prepare("SELECT current_qty n FROM inventory_items WHERE id='I-PA-BF-18'").get().n,0);
 const saved=f.snapshot();r=await receiveReadyTransfer(f.db,user,input,request(key));assert.equal(r.status,201);assert.equal(r.headers.get('Idempotency-Status'),'replayed');assert.equal(f.snapshot(),saved);
 f.sql.exec("UPDATE warehouses SET keeper_user_id='usr-ghavamzadeh' WHERE id='P'");
 await assert.rejects(receiveReadyTransfer(f.db,user,input,request(key)),e=>e.status===403);assert.equal(f.snapshot(),saved);
});
test('ready transfer count mismatch still blocks but rejected QC permits one physical receipt',async t=>{
 const f=fixture(t);await ensureReadyPackingSchema(f.db);f.sql.exec("UPDATE inventory_items SET warehouse_id='CR' WHERE id='I-PA-BF-18';INSERT INTO warehouse_transfers(id,transfer_no,source_warehouse_id,target_warehouse_id,item_id,item_name,unit,quantity,lot_number,status,qc_status,requested_by_user_id,requested_by_name) VALUES('T','T-LOCAL','CR','P','I-PA-BF-18','فورسپس سایز 18','عدد',10,'LOT-PA-BF-18','dispatched','not_required','usr-vahedi','واحدی')");
 for(const extra of [{receivedQty:9},{receivedQty:11}]){const r=await receiveReadyTransfer(f.db,user,{transferId:'T',movementDate:'1405/08/01',...extra},request()).catch(e=>e);assert.ok(r.status>=400&&r.status<500);}
 f.sql.exec("UPDATE warehouse_transfers SET qc_status='rejected'");const r=await receiveReadyTransfer(f.db,user,{transferId:'T',receivedQty:10,movementDate:'1405/08/01'},request()).catch(e=>e);assert.equal(r.status,201);assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM inventory_movements").get().n,1);assert.equal(f.sql.prepare("SELECT qc_status FROM warehouse_transfers WHERE id='T'").get().qc_status,'rejected');
});

function api(f,name,actor=user,denied=new Set()){
 const mod={exports:{}},mocks={'../../lib/locale-format.mjs':localeFormat,'../../lib/system-alerts-read.mjs':alertRead,'../../lib/warehouse-transfer-exact.mjs':warehouseTransferExact,'../../../db':{getD1:()=>f.db},'../../../db/auth':{requireSessionUser:async()=>actor,hasRolePermission:async(_u,v,a='view')=>!denied.has(v+':'+a),requireRolePermission:async(_u,v,a='view')=>{if(denied.has(v+':'+a))throw Error('ROLE_PERMISSION_DENIED');},isProductionManager:()=>actor.id==='usr-milad-zamani'},'../../../db/warehouse-access':{warehouseActionScope:async(_db,_u,id)=>(['usr-danesh','delegate'].includes(actor.id)&&id==='P')||(actor.id==='usr-ghavamzadeh'&&id==='F')||(actor.id==='usr-vahedi'&&id==='CR'),transferCapabilities:async()=>({recordWarehouseIds:actor.id==='usr-vahedi'?['CR']:[],approveWarehouseIds:[],canQc:actor.id==='usr-milad-zamani'})},'../../lib/physical-packaging.mjs':physical,'../../lib/ready-product-packaging.mjs':ready,'../../lib/qc-receipt-policy.mjs':qcPolicy,'../../lib/operation-guard.mjs':operations,'../../lib/stock-transaction-guard.mjs':stockGuard,'../../lib/factory-integrity.mjs':integrity,'../../lib/component-processing-ledger.mjs':processing};
 mocks['../../lib/warehouse-transfer-return.mjs']=transferReturn;
 mocks['../../lib/injection-output-stock.mjs']=injectionOutputStock;
 mocks['../../lib/outbound-stock-quantity.mjs']=outboundStockQuantity;
 mocks['../../lib/injection-return-stock-origin-guards.mjs']=injectionReturnStockOriginGuards;
 mocks['../../lib/warehouse-settings.mjs']=warehouseSettings;
 mocks['../../lib/warehouse-diagnostics.mjs']=warehouseDiagnostics;
 mocks['../../lib/inbound-invoice.mjs']=inboundInvoice;
 mocks['../../lib/production-period.mjs']=productionPeriod;
 mocks['../../lib/raw-parts-cleanroom.mjs']=rawPartsCleanroom;
 mocks['../../lib/jk4-access-names.mjs']=warehouseAccessNames;
 vm.runInNewContext(ts.transpileModule(readFileSync(new URL('app/api/'+name+'/route.ts',root),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{module:mod,exports:mod.exports,require:id=>{if(!(id in mocks))throw Error('Unexpected import '+id);return mocks[id];},Request,Response,Date,Intl,crypto,console,Error,URL});return mod.exports;
}
test('HTTP ready packing checks exact actor, both grants and origin before writes and returns scoped choices',async t=>{
 const f=fixture(t);await ensureReadyPackingSchema(f.db);const actor={...user},denied=new Set(),route=api(f,'ready-product-packaging',actor,denied),post=(p=body(),origin='http://localhost')=>route.POST(new Request('http://localhost/api/ready-product-packaging',{method:'POST',headers:{'Idempotency-Key':crypto.randomUUID(),origin},body:JSON.stringify(p)}));
 const before=f.snapshot();actor.id='usr-milad-zamani';assert.equal((await post()).status,403);actor.id='usr-danesh';
 for(const grant of ['packaging:record','packaging:batches:record']){denied.add(grant);assert.equal((await post()).status,403);denied.clear();}
 assert.equal((await post(body(),'https://foreign.invalid')).status,403);assert.equal((await post({...body(),productCode:'EFC02'})).status,400);assert.equal(f.snapshot(),before);
 let r=await route.GET(new Request('http://localhost/api/ready-product-packaging'));assert.equal(r.status,200);const data=await r.json();assert.equal(data.products.length,3);assert.ok(data.products[0].blockers.some(s=>/BOM فعال/.test(s)));assert.equal(data.products[1].sources.length,1);assert.equal(data.canRecord,true);
 denied.add('packaging:view');r=await route.GET(new Request('http://localhost/api/ready-product-packaging'));assert.equal(r.status,403);
});
test('legacy final warehouse keeper receives the existing ready packing release once without crediting historical finished stock again',async t=>{
 const f=fixture(t);await ensureReadyPackingSchema(f.db);const made=await recordReadyPacking(f.db,user,body(),request());assert.equal(made.status,201);f.sql.exec('DELETE FROM packaging_carton_stages');const release=f.sql.prepare("SELECT id FROM quality_releases WHERE source_type='packaging'").get();
 f.sql.exec("UPDATE quality_releases SET status='qc_approved',qc_status='qc_approved'");
 const keeper={id:'usr-ghavamzadeh',displayName:'قوام‌زاده',roleTitle:'مسئول انبار'},route=api(f,'quality-releases',keeper),call=(receiptDate='1405/08/02')=>route.POST(new Request('http://localhost/api/quality-releases',{method:'POST',body:JSON.stringify({action:'receive',id:release.id,receiptDate})}));
 assert.equal((await call('1405/07/30')).status,400,'final warehouse receipt cannot precede the actual packing date');
 let r=await call();assert.equal(r.status,200,await r.clone().text());assert.equal(f.sql.prepare("SELECT current_qty n FROM inventory_items WHERE warehouse_id='F' AND catalog_item_id='C-PA-BF-18'").get().n,101);
 r=await call();assert.equal(r.status,200);assert.equal(f.sql.prepare("SELECT current_qty n FROM inventory_items WHERE warehouse_id='F' AND catalog_item_id='C-PA-BF-18'").get().n,101);
});
test('inactive and ambiguous catalog identities never become packaging choices or allow writes',async t=>{
 const f=fixture(t);await ensureReadyPackingSchema(f.db);f.sql.exec("DROP INDEX idx_inventory_catalog_code;INSERT INTO inventory_catalog(id,code,name,base_unit,is_active) VALUES('DUP','EL009','دیگر','رول',1)");
 const data=await readyPackingData(f.db,user,{canRecord:true});assert.ok(data.products[1].boms.some(b=>b.blockers.some(s=>s.includes('لیبل'))));const before=f.snapshot();const r=await recordReadyPacking(f.db,user,body(),request()).catch(e=>e);assert.equal(r.status,400);assert.equal(f.snapshot(),before);
});
test('ready packing never silently substitutes another finished warehouse when WH-FP is inactive',async t=>{
 const f=fixture(t);await ensureReadyPackingSchema(f.db);f.sql.exec("UPDATE warehouses SET is_active=0 WHERE id='F';INSERT INTO warehouses(id,code,name,warehouse_type,is_active) VALUES('OTHER','OTHERFIN','دیگر','finished',1)");
 const before=f.snapshot(),r=await recordReadyPacking(f.db,user,body(),request()).catch(e=>e);assert.ok(r.status>=400&&r.status<500,'must refuse a different target warehouse');assert.equal(f.snapshot(),before);
});
test('legacy final receipt pins the packed output catalog and rejects preflight or concurrent identity drift atomically',async t=>{
 for(const mode of ['renamed','race','wrong-target-stock']){const f=fixture(t);await ensureReadyPackingSchema(f.db);assert.equal((await recordReadyPacking(f.db,user,body(),request())).status,201);f.sql.exec('DELETE FROM packaging_carton_stages');const release=f.sql.prepare("SELECT id FROM quality_releases WHERE source_type='packaging'").get();f.sql.exec("UPDATE quality_releases SET status='qc_approved',qc_status='qc_approved'");
  if(mode==='renamed')f.sql.exec("UPDATE inventory_catalog SET name='نام جدید' WHERE code='PA-BF-18'");
  if(mode==='race')f.race(()=>f.sql.exec("UPDATE inventory_catalog SET name='تغییر هم‌زمان' WHERE code='PA-BF-18'"),'INSERT INTO inventory_movements');
  if(mode==='wrong-target-stock')f.sql.exec("INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,unit,lot_number,current_qty) VALUES('WRONG','F','C-EO863','فورسپس سایز 18','عدد','LOT-PA-BF-18',9)");
  const route=api(f,'quality-releases',{id:'usr-ghavamzadeh',displayName:'انباردار',roleTitle:'مسئول انبار'}),r=await route.POST(new Request('http://localhost/api/quality-releases',{method:'POST',body:JSON.stringify({action:'receive',id:release.id,receiptDate:'1405/08/02'})}));
  assert.equal(r.status,409,mode+':'+await r.clone().text());assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM inventory_items WHERE warehouse_id='F' AND catalog_item_id='C-PA-BF-18'").get().n,0);assert.equal(f.sql.prepare('SELECT status FROM quality_releases WHERE id=?').get(release.id).status,'qc_approved');
 }
});
test('Vahedi dispatch to Danesh follows the real transfer API and preserves its QC decision before ready packing',async t=>{
 const f=fixture(t);await ensureReadyPackingSchema(f.db);f.sql.exec("UPDATE warehouses SET keeper_user_id='usr-vahedi' WHERE id='CR';UPDATE inventory_items SET warehouse_id='CR' WHERE id='I-PA-BF-18'");
 const actor={id:'usr-vahedi',displayName:'واحدی',roleTitle:'مسئول انبار کلین‌روم'},transfers=api(f,'warehouse-transfers',actor),post=p=>transfers.POST(new Request('http://localhost/api/warehouse-transfers',{method:'POST',headers:{'Idempotency-Key':crypto.randomUUID()},body:JSON.stringify(p)}));
 let r=await post({action:'create',sourceWarehouseId:'CR',targetWarehouseId:'P',itemId:'I-PA-BF-18',quantity:10,movementDate:'1405/08/01'});assert.equal(r.status,200,await r.clone().text());const id=f.sql.prepare('SELECT id FROM warehouse_transfers').get().id;
 r=await post({action:'dispatch',id,movementDate:'1405/08/01'});assert.equal(r.status,200,await r.clone().text());assert.equal(f.sql.prepare("SELECT current_qty n FROM inventory_items WHERE id='I-PA-BF-18'").get().n,190);
 const input={transferId:id,receivedQty:10,movementDate:'1405/08/01'};r=await receiveReadyTransfer(f.db,user,input,request()).catch(e=>e);assert.equal(r.status,201,'pending QC does not block a physical receipt');
 actor.id='usr-milad-zamani';r=await post({action:'qc-approve',id,comment:'درخواست قدیمی تأیید مرحله'});assert.equal(r.status,409,await r.clone().text());assert.equal(f.sql.prepare('SELECT qc_status FROM warehouse_transfers WHERE id=?').get(id).qc_status,'pending');
 const source=f.sql.prepare("SELECT id FROM inventory_items WHERE warehouse_id='P' AND catalog_item_id='C-PA-BF-18'").get();
 r=await recordReadyPacking(f.db,user,body({sourceInventoryItemId:source.id,packedQty:10,authenticityLabelCount:10,widths:{width15:10,width20:0}}),request());assert.equal(r.status,201,await r.clone().text());assert.equal(f.sql.prepare('SELECT current_qty n FROM inventory_items WHERE id=?').get(source.id).n,0);assert.equal(f.sql.prepare("SELECT current_qty n FROM inventory_items WHERE id='I-PA-BF-18'").get().n,190);
});
test('legacy packaging releases without a batch retain their previous workflow date boundary',async t=>{
 const f=fixture(t);await ensureReadyPackingSchema(f.db);f.sql.exec("INSERT INTO workflow_records(id,form_type,plan_id,plan_code,work_order_code,product_name,work_date,created_by_user_id,created_by_name) VALUES('LEGACY','production','','','','فورسپس سایز 18','1405/08/01','old','قدیمی');INSERT INTO quality_releases(id,release_no,source_type,source_record_id,target_warehouse_id,item_name,unit,quantity,lot_number,status,qc_status,created_by_user_id,created_by_name) VALUES('QL','QL-OLD','packaging','LEGACY','F','فورسپس سایز 18','عدد',1,'OLDLOT','qc_approved','qc_approved','old','قدیمی')");
 const route=api(f,'quality-releases',{id:'usr-ghavamzadeh',displayName:'انباردار',roleTitle:'مسئول انبار'}),r=await route.POST(new Request('http://localhost/api/quality-releases',{method:'POST',body:JSON.stringify({action:'receive',id:'QL',receiptDate:'1405/07/30'})}));
 assert.equal(r.status,400);assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM inventory_items WHERE warehouse_id='F'").get().n,0);
});

test('selected BOM changes new consumption and freezes real revision/lines/source once without fixed authenticity requirement',async t=>{
 const f=fixture(t);await ensureReadyPackingSchema(f.db);f.sql.exec("UPDATE bom_lines SET quantity='2' WHERE id='L-EO863';UPDATE bom_lines SET quantity='2' WHERE id='AUTH'");
 const r=await recordReadyPacking(f.db,user,body({authenticityLabelCount:999}),request());assert.equal(r.status,201);const b=f.sql.prepare('SELECT * FROM packaging_batches').get(),e=JSON.parse(f.sql.prepare('SELECT snapshot_json FROM ready_packaging_evidence').get().snapshot_json);
 assert.equal(b.bom_revision_id,'BOM-TEST-18');assert.equal(b.bom_revision_no,1);assert.equal(e.authenticityLabelCount,202);assert.equal(f.sql.prepare("SELECT current_qty n FROM inventory_items WHERE id='I-EO863'").get().n,798);assert.equal(f.sql.prepare("SELECT count(*) n FROM inventory_movements WHERE item_id='I-PA-BF-18'").get().n,1);assert.equal(e.bom.lines.length,8);assert.equal(e.sourceLines[0].quantity,101);assert.throws(()=>f.sql.exec("UPDATE bom_lines SET quantity='9' WHERE id='L-EO863'"),/BOM_REVISION_USED/);
});
test('known BOM rejection gives matching receipt and corrected client quantity retries; unknown commit failure stays pending',async t=>{
 const f=fixture(t);await ensureReadyPackingSchema(f.db);const route=api(f,'ready-product-packaging'),client=createOperationClient(),storage=new Map(),store={getItem:k=>storage.get(k)||null,setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)},fetcher=(_url,init)=>route.POST(new Request('http://localhost/api/ready-product-packaging',init));
 const send=p=>client('/api/ready-product-packaging',{method:'POST',body:JSON.stringify({...p,action:'create'})},user.id,fetcher,store);
 let r=await send(body({bomRevisionId:'missing'}));assert.equal(r.status,400);assert.equal(r.headers.get('Idempotency-Status'),'rejected');assert.equal(await client.getPending('/api/ready-product-packaging',user.id,store),null);
 r=await send(body({packedQty:9999,widths:undefined}));assert.equal(r.status,400);assert.equal(r.headers.get('Idempotency-Status'),'rejected');r=await send(body({packedQty:2,widths:undefined}));assert.equal(r.status,201);assert.equal(await client.getPending('/api/ready-product-packaging',user.id,store),null);
 f.sql.exec("CREATE TRIGGER unknown_failure BEFORE INSERT ON audit_events BEGIN SELECT RAISE(ABORT,'UNKNOWN_COMMIT_FAILURE');END");r=await send(body({packedQty:3,widths:undefined}));assert.equal(r.status,500);assert.equal(r.headers.get('Idempotency-Status'),null);assert.ok(await client.getPending('/api/ready-product-packaging',user.id,store));assert.equal(f.sql.prepare('SELECT count(*) n FROM packaging_batches').get().n,1);
});
test('BOM revision, amount, inserted line and catalog/LOT races abort all effects',async t=>{
 for(const change of ["UPDATE bom_revisions SET status='archived' WHERE id='BOM-TEST-18'","UPDATE bom_lines SET quantity='2' WHERE id='L-EO863'","INSERT INTO bom_lines(id,bom_revision_id,item_name,quantity,unit) VALUES('ADDED','BOM-TEST-18','مجهول','1','عدد')","UPDATE inventory_items SET lot_number='OTHER' WHERE id='I-EO863'"]){const f=fixture(t);await ensureReadyPackingSchema(f.db);f.race(()=>f.sql.exec(change));const r=await recordReadyPacking(f.db,user,body(),request());assert.equal(r.status,409,change);assert.equal(f.sql.prepare('SELECT count(*) n FROM packaging_batches').get().n,0);assert.equal(f.sql.prepare('SELECT count(*) n FROM inventory_movements').get().n,0);assert.equal(f.sql.prepare("SELECT current_qty n FROM inventory_items WHERE id='I-PA-BF-18'").get().n,200);}
});
test('legacy committed request replays without BOM fields and does not reinterpret its immutable evidence',async t=>{
 const f=fixture(t);await ensureReadyPackingSchema(f.db);const old={productCode:'PA-BF-18',ruleVersion:READY_PACKING_VERSION,packedQty:2},key=crypto.randomUUID();f.sql.prepare('INSERT INTO operation_requests(user_id,scope,request_key,payload_hash,entity_id) VALUES(?,?,?,?,?)').run(user.id,'packaging:ready-create',key,await payloadHash(old),'HISTORICAL');const before=f.snapshot();const r=await recordReadyPacking(f.db,user,old,request(key));assert.equal(r.status,201);assert.equal(r.headers.get('Idempotency-Status'),'replayed');assert.equal((await r.json()).documentId,'HISTORICAL');assert.equal(f.snapshot(),before);
});

test('distinct BOM purposes sharing stock round before aggregation and shortage preserves every record',async t=>{
 const f=fixture(t);await ensureReadyPackingSchema(f.db);f.sql.exec("DELETE FROM bom_lines WHERE id NOT IN ('L-PA-BF-18','L-EP049','L-EP042');UPDATE bom_lines SET quantity='1/10' WHERE id='L-EP049';INSERT INTO bom_lines(id,bom_revision_id,section,item_name,item_code,catalog_item_id,quantity,unit) SELECT 'EXTRA',bom_revision_id,'جعبه جدا',item_name,item_code,catalog_item_id,'1/10',unit FROM bom_lines WHERE id='L-EP049';UPDATE inventory_items SET current_qty=1 WHERE id='I-EP049'");
 const input=body({packedQty:1,widths:undefined,materials:{'L-EP049':'I-EP049',EXTRA:'I-EP049'}}),before=f.snapshot();let r=await recordReadyPacking(f.db,user,input,request());assert.equal(r.status,400);assert.equal(f.snapshot(),before);
 f.sql.exec("UPDATE inventory_items SET current_qty=2 WHERE id='I-EP049'");r=await recordReadyPacking(f.db,user,input,request());assert.equal(r.status,201);assert.equal(f.sql.prepare("SELECT current_qty n FROM inventory_items WHERE id='I-EP049'").get().n,0);assert.deepEqual(f.sql.prepare('SELECT bom_line_id id,quantity FROM packaging_consumptions ORDER BY bom_line_id').all().map(x=>({...x})),[{id:'EXTRA',quantity:1},{id:'L-EP049',quantity:1}]);
});
test('legacy batch/evidence/history stays immutable alongside new selected-BOM packing and replay',async t=>{
 const f=fixture(t);await ensureReadyPackingSchema(f.db);f.sql.exec("INSERT INTO packaging_batches(id,batch_no,source_release_id,source_workflow_record_id,source_inventory_item_id,product_name,bom_revision_id,bom_revision_no,source_lot,final_lot,packed_qty,packaging_date,created_by_user_id,created_by_name) VALUES('OLD','OLD','ready-stock:I-PA-BF-18','','I-PA-BF-18','فورسپس سایز 18','',0,'OLD-SOURCE','OLD-FINAL',7,'1405/07/30','usr-danesh','دانش')");const historical=JSON.stringify({ruleVersion:READY_PACKING_VERSION,productCode:'PA-BF-18',materials:[{code:'EL009',quantity:9.99}],marker:'immutable-legacy'});f.sql.prepare('INSERT INTO ready_packaging_evidence(packaging_batch_id,product_code,rule_version,authenticity_label_count,snapshot_json) VALUES(?,?,?,?,?)').run('OLD','PA-BF-18',READY_PACKING_VERSION,7,historical);const before=f.sql.prepare("SELECT * FROM packaging_batches WHERE id='OLD'").get();assert.equal((await recordReadyPacking(f.db,user,body(),request())).status,201);const data=await readyPackingData(f.db,user,{canRecord:true});assert.equal(data.history.find(h=>h.id==='OLD').packedQty,7);assert.equal(f.sql.prepare("SELECT snapshot_json FROM ready_packaging_evidence WHERE packaging_batch_id='OLD'").get().snapshot_json,historical);assert.deepEqual(f.sql.prepare("SELECT * FROM packaging_batches WHERE id='OLD'").get(),before);
});


test('new staged release cannot bypass counted carton custody through generic receive or its GET action',async t=>{
 const f=fixture(t);await ensureReadyPackingSchema(f.db);assert.equal((await recordReadyPacking(f.db,user,body(),request())).status,201);
 const route=api(f,'quality-releases',{id:'usr-ghavamzadeh',displayName:'قوام‌زاده',roleTitle:'سرپرست انبارها'}),q=f.sql.prepare("SELECT id FROM quality_releases WHERE source_type='packaging'").get();
 const r=await route.POST(new Request('http://localhost/api/quality-releases',{method:'POST',body:JSON.stringify({action:'receive',id:q.id,receiptDate:'1405/08/02'})}));assert.equal(r.status,409);assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM inventory_items WHERE warehouse_id='F'").get().n,0);
 const read=await route.GET(new Request('http://localhost/api/quality-releases'));assert.equal(read.status,200);assert.equal((await read.json()).releases.find(r=>r.id===q.id).canReceive,0);
});

test('Danesh cannot consume reserved stock in the prospective product stage',async t=>{
 const f=fixture(t);await ensureReadyPackingSchema(f.db);f.sql.exec("INSERT INTO stock_reservations(id,warehouse_id,catalog_item_id,item_name,source_type,source_id,source_line_id,quantity,created_by_user_id,created_by_name) VALUES('R','P','C-EP049','جعبه فورسپس','manual','REF','LINE',1000,'test','آزمون')");
 const before=f.snapshot(),response=await recordReadyPacking(f.db,user,body(),request());assert.equal(response.status,409);assert.equal(f.snapshot(),before);
});


test('ready packing refuses missing carton BOM or changed custody before consumption and rolls back custody races',async t=>{
 for(const kind of ['carton','keeper','race']){const f=fixture(t);await ensureReadyPackingSchema(f.db);if(kind==='carton')f.sql.exec("DELETE FROM bom_lines WHERE id='L-EP042'");if(kind==='keeper')f.sql.exec("UPDATE warehouses SET keeper_user_id='usr-ghavamzadeh' WHERE id='P'");if(kind==='race')f.race(()=>f.sql.exec("UPDATE warehouses SET keeper_user_id='usr-ghavamzadeh' WHERE id='P'"));const response=await recordReadyPacking(f.db,user,body(),request());assert.equal(response.status,kind==='keeper'?403:409);assert.equal(f.sql.prepare("SELECT current_qty n FROM inventory_items WHERE id='I-PA-BF-18'").get().n,200);assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM packaging_batches').get().n,0);}
});


test('invalid deferred ready carton and carton label definitions preserve source, materials, and stage evidence',async t=>{
 for(const kind of ['zero','unit','label']){const f=fixture(t);await ensureReadyPackingSchema(f.db);if(kind==='zero')f.sql.exec("UPDATE bom_lines SET quantity='0' WHERE id='L-EP042'");if(kind==='unit')f.sql.exec("UPDATE bom_lines SET unit='گرم' WHERE id='L-EP042'");if(kind==='label')f.sql.exec("INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES('LABEL-C','LABEL-C','لیبل کارتن','عدد');INSERT INTO bom_lines(id,bom_revision_id,section,item_name,item_code,catalog_item_id,quantity,unit) VALUES('LABEL-C','BOM-TEST-18','بسته‌بندی','لیبل کارتن','LABEL-C','LABEL-C','invalid','عدد')");const response=await recordReadyPacking(f.db,user,body(),request());assert.ok(response.status>=400&&response.status<500);assert.equal(f.sql.prepare("SELECT current_qty n FROM inventory_items WHERE id='I-PA-BF-18'").get().n,200);assert.equal(f.sql.prepare("SELECT current_qty n FROM inventory_items WHERE id='I-EP049'").get().n,1000);assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM packaging_carton_stages').get().n,0);}
});

test('ready carton recipe must be executable by Ghavam before Danesh consumes any source or material',async t=>{
 for(const unit of ['رول','کیلوگرم']){
  const f=fixture(t);await ensureReadyPackingSchema(f.db);
  f.sql.prepare("UPDATE inventory_catalog SET base_unit=? WHERE id='C-EP042'").run(unit);
  f.sql.prepare("UPDATE inventory_items SET unit=? WHERE id='I-EP042'").run(unit);
  f.sql.prepare("UPDATE bom_lines SET unit=? WHERE id='L-EP042'").run(unit==='کیلوگرم'?'گرم':unit);
  const data=await readyPackingData(f.db,user,{canRecord:true});
  assert.ok(data.products.find(p=>p.code==='PA-BF-18').boms[0].blockers.length,'unexecutable deferred carton must be visible before recording: '+unit);
  const before=f.snapshot(),r=await recordReadyPacking(f.db,user,body(),request());
  assert.equal(r.status,400,unit+': '+await r.clone().text());assert.equal(f.snapshot(),before);
  assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM packaging_carton_stages').get().n,0);
 }
});

test('ready carton validation cannot be bypassed by posting directly to consume Danesh stock',async t=>{
 for(const unit of ['رول','کیلوگرم']){
  const f=fixture(t);await ensureReadyPackingSchema(f.db);
  f.sql.prepare("UPDATE inventory_catalog SET base_unit=? WHERE id='C-EP042'").run(unit);
  f.sql.prepare("UPDATE inventory_items SET unit=? WHERE id='I-EP042'").run(unit);
  f.sql.prepare("UPDATE bom_lines SET unit=? WHERE id='L-EP042'").run(unit==='کیلوگرم'?'گرم':unit);
  const before=f.snapshot(),r=await recordReadyPacking(f.db,user,body(),request());
  assert.equal(r.status,400,unit+': '+await r.clone().text());assert.equal(f.snapshot(),before);
  assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM packaging_carton_stages').get().n,0);
 }
});

test('Forceps18 and23 consume selected product, box and carton BOM purposes at their own custody stage exactly once',async t=>{
 for(const code of ['PA-BF-18','PA-BF-23']){
  const f=fixture(t);await ensureReadyPackingSchema(f.db);
  const sourceCatalogId=code==='PA-BF-23'?'CAT-FD96CD1D-2':'C-PA-BF-18';
  if(code==='PA-BF-23'){
   f.sql.exec("UPDATE products SET code='PA-BF-23',name='فورسپس سایز 23' WHERE id='READY-18';UPDATE inventory_catalog SET id='CAT-FD96CD1D-2',code='PA-BF-23',name='فورسپس سایز 23' WHERE id='C-PA-BF-18';UPDATE inventory_items SET catalog_item_id='CAT-FD96CD1D-2',item_name='فورسپس سایز 23' WHERE id='I-PA-BF-18';UPDATE bom_lines SET catalog_item_id='CAT-FD96CD1D-2',item_code='ITM-E72434FC',item_name='فورسپس سایز 23' WHERE id='L-PA-BF-18'");
  }
  f.sql.exec("UPDATE warehouses SET keeper_user_id='usr-ghavamzadeh' WHERE id='F';INSERT INTO warehouses(id,code,name,keeper_user_id) VALUES('RAW','WH-RAW','مواد اولیه','usr-ghavamzadeh');UPDATE inventory_items SET warehouse_id='RAW' WHERE id='I-EP042';INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,unit,lot_number,current_qty) SELECT 'CARTON-LABEL','RAW',catalog_item_id,item_name,unit,'LOCAL-CARTON',50 FROM inventory_items WHERE id='I-EL009';UPDATE bom_lines SET quantity='2' WHERE id='L-EL009';UPDATE bom_lines SET quantity='1/5' WHERE id='L-EP049';UPDATE bom_lines SET quantity='1/25' WHERE id='L-EP042';INSERT INTO bom_lines(id,bom_revision_id,section,item_name,item_code,catalog_item_id,quantity,unit,notes) SELECT 'BOX-LABEL',bom_revision_id,'لیبل جعبه',item_name,item_code,catalog_item_id,'1/5',unit,'packingStage:product' FROM bom_lines WHERE id='L-EL009';INSERT INTO bom_lines(id,bom_revision_id,section,item_name,item_code,catalog_item_id,quantity,unit,notes) SELECT 'CARTON-LABEL',bom_revision_id,'لیبل کارتن',item_name,item_code,catalog_item_id,'1/25',unit,'packingStage:carton' FROM bom_lines WHERE id='L-EL009'");
  const input=body({productCode:code,packedQty:100,widths:undefined,materials:{...body().materials,'BOX-LABEL':'I-EL009'}}),key=crypto.randomUUID();
  if(code==='PA-BF-23'){
   const saved=f.snapshot();
   f.race(()=>f.sql.exec("INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES('COLLISION','pa-bf-23','ابهام آزمون','عدد')"),'INSERT INTO packaging_batches');
   const collision=await recordReadyPacking(f.db,user,input,request());
   assert.equal(collision.status,409,await collision.clone().text());
   assert.equal(f.snapshot(),saved);
   f.sql.exec("DELETE FROM inventory_catalog WHERE id='COLLISION'");
  }
  let r=await recordReadyPacking(f.db,user,input,request(key));assert.equal(r.status,201,code+': '+await r.clone().text());const id=(await r.json()).documentId;
  assert.equal(f.sql.prepare("SELECT current_qty n FROM inventory_items WHERE id='I-PA-BF-18'").get().n,100);
  assert.equal(f.sql.prepare("SELECT current_qty n FROM inventory_items WHERE id='I-EL009'").get().n,780);
  assert.equal(f.sql.prepare("SELECT current_qty n FROM inventory_items WHERE id='I-EP049'").get().n,980);
  assert.equal(f.sql.prepare("SELECT current_qty n FROM inventory_items WHERE id='I-EP042'").get().n,1000);
  assert.equal(f.sql.prepare("SELECT current_qty n FROM inventory_items WHERE id='CARTON-LABEL'").get().n,50);
  const evidence=f.sql.prepare('SELECT snapshot_json FROM ready_packaging_evidence WHERE packaging_batch_id=?').get(id).snapshot_json;
  if(code==='PA-BF-23')assert.equal(f.sql.prepare("SELECT item_code FROM bom_lines WHERE id='L-PA-BF-18'").get().item_code,'ITM-E72434FC');
  const recipe=JSON.parse(f.sql.prepare('SELECT recipe_json FROM packaging_carton_stages WHERE packaging_batch_id=?').get(id).recipe_json);
  assert.equal(recipe.productCode,code);assert.equal(recipe.bomRevisionId,'BOM-TEST-18');assert.equal(recipe.lines.find(l=>l.id==='CARTON-LABEL').quantity,'1/25');
  assert.throws(()=>f.sql.exec("UPDATE bom_lines SET quantity='9' WHERE id='CARTON-LABEL'"),/BOM_REVISION_USED/);
  r=await recordReadyPacking(f.db,user,input,request(key));assert.equal(r.headers.get('Idempotency-Status'),'replayed');
  const actor={id:'usr-ghavamzadeh',displayName:'قوام‌زاده'},options={canUseWarehouse:async id=>['RAW','F'].includes(id)};
  r=await physical.recordPhysicalPackaging(f.db,actor,{action:'receive-carton',flowVersion:PHYSICAL_PACKAGING_VERSION,batchId:id,receivedQty:100},request(),options);assert.equal(r.status,201,await r.clone().text());
  const finish={action:'complete-carton',flowVersion:PHYSICAL_PACKAGING_VERSION,batchId:id,completionDate:'1405/08/02',materials:{'L-EP042':'I-EP042','CARTON-LABEL':'CARTON-LABEL'}},finishKey=crypto.randomUUID();
  r=await physical.recordPhysicalPackaging(f.db,actor,finish,request(finishKey),options);assert.equal(r.status,201,await r.clone().text());
  assert.equal(f.sql.prepare("SELECT current_qty n FROM inventory_items WHERE id='I-EP042'").get().n,996);
  assert.equal(f.sql.prepare("SELECT current_qty n FROM inventory_items WHERE id='CARTON-LABEL'").get().n,46);
  assert.equal(f.sql.prepare("SELECT current_qty n FROM inventory_items WHERE warehouse_id='F' AND catalog_item_id=?").get(sourceCatalogId).n,100);
  const saved=f.snapshot();r=await physical.recordPhysicalPackaging(f.db,actor,finish,request(finishKey),options);assert.equal(r.headers.get('Idempotency-Status'),'replayed');assert.equal(f.snapshot(),saved);
  assert.equal(f.sql.prepare('SELECT snapshot_json FROM ready_packaging_evidence WHERE packaging_batch_id=?').get(id).snapshot_json,evidence);
  assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM module_records').get().n,0);assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM workflow_records').get().n,0);
 }
});

 test('missing Handle BOM reports its actual prerequisite without claiming absent catalog definitions',async t=>{
 const f=fixture(t);await ensureReadyPackingSchema(f.db);
 assert.equal(f.sql.prepare("SELECT base_unit FROM inventory_catalog WHERE code='EP020'").get().base_unit,'عدد');
 const before=f.snapshot(),data=await readyPackingData(f.db,user,{canRecord:true});
 const handle=data.products.find(p=>p.code==='HPB-L');
 assert.ok(handle.blockers.some(s=>s.includes('BOM فعال')));
 assert.ok(!handle.blockers.some(s=>/EP020|بلیستر اختصاصی|کارتن مادر هندل/.test(s)),JSON.stringify(handle.blockers));
 assert.equal(f.snapshot(),before);
});


test('ready product inherits the selected input lot and rejects a replacement without any business write',async t=>{
 for(const mode of ['omitted','mismatch','blank-source']){
  const f=fixture(t);await ensureReadyPackingSchema(f.db);const input=body();if(mode==='omitted')delete input.finalLot;else if(mode==='mismatch')input.finalLot='REPLACEMENT';else f.sql.exec("UPDATE inventory_items SET lot_number='' WHERE id='I-PA-BF-18'");
  const before=f.snapshot(),key=crypto.randomUUID(),r=await recordReadyPacking(f.db,user,input,request(key));
  if(mode==='omitted'){assert.equal(r.status,201,await r.clone().text());const saved=f.sql.prepare('SELECT source_lot,final_lot FROM packaging_batches').get();assert.equal(saved.source_lot,'LOT-PA-BF-18');assert.equal(saved.final_lot,saved.source_lot);assert.equal(f.sql.prepare("SELECT lot_number FROM quality_releases WHERE source_type='packaging'").get().lot_number,saved.source_lot);const after=f.snapshot();assert.equal((await recordReadyPacking(f.db,user,input,request(key))).headers.get('Idempotency-Status'),'replayed');assert.equal(f.snapshot(),after);}
  else {assert.equal(r.status,400,await r.clone().text());assert.match((await r.json()).error,/لات|Lot/);assert.equal(f.snapshot(),before);}
 }
});

test('ready-product HTTP grants the same options only with an explicit physical-custody delegation',async t=>{
 const f=fixture(t);await ensureReadyPackingSchema(f.db);
 const actor={id:'delegate',displayName:'آزمون',roleTitle:'مسئول بسته‌بندی'};
 f.sql.exec("INSERT INTO factory_users(id,username,display_name,role_title) VALUES('delegate','delegate','آزمون','مسئول بسته‌بندی'); INSERT INTO warehouse_user_access(id,warehouse_id,user_id,can_view,can_record) VALUES('WA','P','delegate',1,1)");
 const route=api(f,'ready-product-packaging',actor),url='http://localhost/api/ready-product-packaging',get=()=>route.GET(new Request(url)),
 key=crypto.randomUUID(),post=()=>route.POST(new Request(url,{method:'POST',headers:{'Idempotency-Key':key},body:JSON.stringify(body())}));
 const before=f.snapshot();assert.equal((await (await get()).json()).canRecord,false);assert.equal((await post()).status,403);assert.equal(f.snapshot(),before);
 f.sql.exec("INSERT INTO user_permission_overrides(user_id,view_id,can_view,can_record,can_edit,can_approve,updated_by_user_id) VALUES('delegate','packaging:physical-custody',1,1,0,0,'owner')");
 assert.equal((await (await get()).json()).canRecord,true);
 const response=await post();assert.equal(response.status,201,await response.clone().text());
 assert.equal(f.sql.prepare('SELECT created_by_user_id FROM packaging_batches').get().created_by_user_id,'delegate');
 f.sql.exec("DELETE FROM user_permission_overrides WHERE user_id='delegate'");
 const saved=f.snapshot();assert.equal((await post()).status,403);assert.equal(f.snapshot(),saved);
});
