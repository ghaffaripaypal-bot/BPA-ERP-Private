import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import ts from 'typescript';
import {setup} from './helpers/production-supply-db.mjs';

// Real routes and migrations. Isolate only the session, SQLite binding and external side effects.
const root = new URL('../', import.meta.url);
const data = source => 'data:text/javascript;base64,' + Buffer.from(source).toString('base64');
const auth = data(`
 import {permissionAllows,purchaseStageAssigned} from '${new URL('app/lib/access-policy.mjs',root)}';
 export const requireSessionUser=async()=>globalThis.card14.user;
 export const hasRolePermission=async(u,v,a)=>permissionAllows(u,v,a);
 export const requireRolePermission=async(u,v,a)=>{if(!await hasRolePermission(u,v,a))throw Error('ROLE_PERMISSION_DENIED')};
 export const permissionsForUser=async u=>u.permissions;
 export const canCreatePurchaseRequest=()=>true;
 export const isProductionManager=u=>u.id==='usr-milad-zamani';
 export const isProductionPlanner=isProductionManager;
 export const isPurchaser=u=>purchaseStageAssigned(u,'buy');
 export const isPurchaseWarehouseReceiver=u=>purchaseStageAssigned(u,'receive');`);
function compile(path, imports) {
 const file = new URL(path,root);
 const source = readFileSync(file,'utf8').replace(/from (['"])([^'"]+)\1/g,
  (_,q,name)=>'from '+JSON.stringify(imports[name]??new URL(name,file).href));
 return data(ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText);
}
const imports = {
 '../../../db/auth':auth,
 '../../../db/purchase-access':compile('db/purchase-access.ts',{'./auth':auth}),
 '../../../db/runtime-schema':data('export const getRuntimeD1=()=>globalThis.card14.db; export const runtimeSchemaErrorMessage=()=>null;'),
 '../../../db/files':data('export const storePrivateAttachment=()=>{throw Error("unexpected attachment")};'),
 '../../../db/sms':data('export const sendWorkflowSms=async()=>({sent:false}); export const workflowSmsDateTime=()=>"test";'),
 'cloudflare:workers':data('export const env={};')
};
const purchase=await import(compile('app/api/purchase-requests/route.ts',imports));
const material=await import(compile('app/api/material-needs/route.ts',imports));
const supply=await import(compile('app/api/production-supply/route.ts',imports));
function stage(part='decision') {
 const id={decision:'usr-milad-zamani',buy:'usr-saghian',receive:'usr-ghavamzadeh'}[part];
 const permissions=[{viewId:'purchase',canView:1,canRecord:1,canEdit:Number(part==='decision'),canApprove:Number(part==='decision')},{viewId:'purchase:'+part,canView:1}];
 if(part==='decision') for(const viewId of ['plan','plan:monthly','work-orders','material-needs'])permissions.push({viewId,canView:1,canEdit:1,canRecord:1});
 globalThis.card14.user={id,displayName:'Fixture',roleTitle:part==='decision'?'مدیر تولید':'آزمایشی',permissions,accessResolved:true};
}
function fixture(t) {
 const {sql,db}=setup();
 t.after(()=>{sql.close();delete globalThis.card14;});
 sql.exec(`UPDATE production_orders SET target_count=60 WHERE id='O1';
 UPDATE inventory_items SET lot_number='INITIAL' WHERE id='S';
 INSERT INTO stock_reservations(id,warehouse_id,catalog_item_id,item_name,source_type,source_id,source_line_id,quantity,created_by_user_id,created_by_name)
 VALUES('H','clean','C','قطعه واقعی','cleanroom_request','OTHER','OTHER-LINE',20,'fixture','Fixture');`);
 let tail=Promise.resolve();
 const batch=db.batch.bind(db);
 db.batch=ss=>{
  const result=tail.then(()=>batch(ss));
  tail=result.catch(()=>{});
  return result;
 };
 globalThis.card14={db};
 stage();
 return sql;
}
const post=(route,payload,key=crypto.randomUUID())=>route.POST(new Request('http://localhost/api/'+(route===supply?'production-supply':'purchase-requests'),
 {method:'POST',headers:{'Idempotency-Key':key},body:JSON.stringify(payload)}));
async function expect(response,status=200) {
 const value=await response.json();
 assert.equal(response.status,status,JSON.stringify(value).slice(0,400));
 return value;
}
const supplyRequest=()=>new Request('http://localhost/api/production-supply');
const read=async()=>expect(await supply.GET(supplyRequest()));
const priority=(priority,expectedRevision)=>post(supply,{action:'set-priority',orderId:'O2',priority,expectedRevision});
const draft=({catalogItemId,itemName,unit,workOrderIds,expectedShortage,readRevision},quantity)=>({
 action:'create',sourceType:'production_shortage',items:[{sourceType:'production_shortage',warehouseId:'assembly',
 catalogItemId,itemName,unit,workOrderIds,expectedShortage,readRevision,quantity}]
});
async function openPurchase(row,quantity=10) {
 const {purchaseRequest:{id,items}}=await expect(await post(purchase,draft(row,quantity)),201);
 const {lineId}=JSON.parse(items)[0];
 await expect(await post(purchase,{action:'approve',id}));
 stage('buy');
 await expect(await post(purchase,{action:'start-purchase',id}));
 await expect(await post(purchase,{action:'mark-purchased',id,purchasedItems:[{lineId,quantity}]}));
 stage();
 return {action:'mark-received',id,receiptLines:[{lineId,quantity:4,lotNumber:'LOT-4'}]};
}

test('two orders share 80 free pieces once, partial receipt and retries leave exactly one fresh purchase',async t=>{
 const sql=fixture(t);
 const before=await read();
 const allocation=result=>result.orders.map(o=>[o.id,o.lines[0].allocated,o.lines[0].shortage]);
 assert.deepEqual(allocation(before),[['O1',60,0],['O2',20,30]]);
 assert.deepEqual([before.rows[0].allocated,before.rows[0].shortage],[80,30]);
 await expect(await priority(1,0));
 assert.deepEqual(allocation(await read()),[['O2',50,0],['O1',30,30]]);
 await expect(await priority(null,0),409);
 await expect(await priority(null,1));
 const receipt=await openPurchase((await read()).rows[0]);
 const open=(await read()).rows[0];
 assert.deepEqual([open.shortage,open.purchaseUncoveredQuantity],[30,20]);
 stage('receive');
 await expect(await post(purchase,draft(open,20)),403);
 const key=crypto.randomUUID();
 // Commit the physical receipt between the projection and purchase reads.
 const {db}=globalThis.card14, prepare=db.prepare;
 let injected=false;
 db.prepare=query=>{
  const statement=prepare(query);
  if(!injected && query.includes('FROM purchase_shortage_claims c JOIN purchase_requests')) {
   const all=statement.all;
   statement.all=async()=>{
    injected=true;
    stage('receive');
    await expect(await post(purchase,receipt,key));
    stage();
    return all();
   };
  }
  return statement;
 };
 stage();
 await expect(await supply.GET(supplyRequest()),409);
 db.prepare=prepare;
 assert.equal(injected,true);
 stage('receive');
 const again=await post(purchase,receipt,key);
 assert.equal(again.headers.get('Idempotency-Status'),'replayed');
 await expect(again);
 assert.deepEqual(sql.prepare(`SELECT m.movement_type,m.quantity,m.lot_number,m.unit,i.current_qty
 FROM inventory_movements m JOIN purchase_receipt_lines r ON r.movement_id=m.id
 JOIN inventory_items i ON i.id=r.inventory_item_id WHERE r.request_id=?`).all(receipt.id).map(Object.values),[['in',4,'LOT-4','عدد',4]]);
 assert.equal(sql.prepare('SELECT sum(current_qty) q FROM inventory_items').get().q,104);
 assert.equal(sql.prepare('SELECT quantity_text-received_quantity_text q FROM purchase_shortage_coverage').get().q,6);
 assert.equal(sql.prepare("SELECT count(*) n FROM purchase_request_history WHERE purchase_request_id=?").get(receipt.id).n,5);
 stage();
 const fresh=(await read()).rows[0];
 assert.deepEqual([fresh.allocated,fresh.shortage,fresh.purchaseUncoveredQuantity],[84,26,20]);
 await expect(await post(purchase,draft(open,20)),409);
 const next=draft(fresh,20), keys=[crypto.randomUUID(),crypto.randomUUID()];
 const results=await Promise.all(keys.map(id=>post(purchase,next,id)));
 assert.deepEqual(results.map(r=>r.status).sort(),[201,409]);
 const replay=await post(purchase,next,keys[results.findIndex(r=>r.status===201)]);
 assert.equal(replay.headers.get('Idempotency-Status'),'replayed');
 assert.equal(sql.prepare('SELECT count(*) n FROM purchase_requests').get().n,2);
 assert.equal(sql.prepare('SELECT count(*) n FROM inventory_movements').get().n,1);
 assert.equal(sql.prepare("SELECT status FROM stock_reservations WHERE id='H'").get().status,'active');
 assert.equal((await read()).rows[0].purchaseUncoveredQuantity,0);
});

test('factory-wide open purchase still caps the proposal after priority shifts the shortage to another order',async t=>{
 fixture(t);
 await openPurchase((await read()).rows[0]);
 await expect(await priority(1,0));
 const row=(await read()).rows[0];
 assert.deepEqual(row.workOrderIds,['O1']);
 await expect(await post(purchase,draft(row,21)),409);
 assert.equal(row.purchaseUncoveredQuantity,20);
 const materialRead=await expect(await material.GET(new Request('http://localhost/api/material-needs',{headers:{'X-BPA-Material-Projection':'workspace'}})));
 const line=materialRead.supplyOrders.find(order=>order.id==='O1').lines[0];
 assert.equal(line.purchaseGlobalUncoveredQuantity,20);
 assert.equal(line.purchaseUncoveredQuantity,20);
 const {purchaseRequest:{id}}=await expect(await post(purchase,draft(row,20)),201);
 await expect(await post(purchase,{action:'approve',id}));
 assert.equal((await read()).rows[0].purchaseUncoveredQuantity,0);
});

test('unproven split stays unknown even when priority moves the shortage to another order',async t=>{
 const sql=fixture(t);
 const {purchaseRequest:{id}}=await expect(await post(purchase,draft((await read()).rows[0],10)),201);
 sql.prepare('DELETE FROM purchase_shortage_coverage WHERE request_id=?').run(id);
 await expect(await priority(1,0));
 const row=(await read()).rows[0];
 assert.equal(row.shortage,30);
 assert.equal(row.purchaseCoverageLegacyBlocked,true);
 assert.equal(row.purchaseUncoveredQuantity,null);
 assert.equal(row.purchaseEligible,false);
 await expect(await post(purchase,draft({...row,expectedShortage:30,workOrderIds:['O1']},1)),409);
 assert.equal(sql.prepare('SELECT count(*) n FROM purchase_requests').get().n,1);
});

test('server refuses a new linked purchase against an ambiguous shared commitment',async t=>{
 const sql=fixture(t);
 const {purchaseRequest:{id}}=await expect(await post(purchase,draft((await read()).rows[0],10)),201);
 await expect(await priority(1,0));
 const row=(await read()).rows[0];
 sql.prepare('DELETE FROM purchase_shortage_coverage WHERE request_id=?').run(id);
 const conflict=await expect(await post(purchase,draft(row,1)),409);
 assert.match(conflict.error,/قدیمی/);
 assert.equal(sql.prepare('SELECT count(*) n FROM purchase_requests').get().n,1);
});

test('filtered shares respect one factory cap without assigning a split to competing orders',async t=>{
 const sql=fixture(t);
 sql.exec(`INSERT INTO production_orders(id,order_code,plan_id,plan_code,product_name,bom_revision_id,bom_revision_no,work_date,target_count,responsible_name,created_by_user_id,created_by_name)
 SELECT 'O3','DT3',plan_id,plan_code,product_name,bom_revision_id,bom_revision_no,work_date,60,responsible_name,created_by_user_id,created_by_name
 FROM production_orders WHERE id='O1'`);
 const filtered=async order=> (await expect(await supply.GET(new Request('http://localhost/api/production-supply?orderId='+order)))).rows[0];
 await expect(await post(purchase,draft(await filtered('O3'),50)),201);
 await expect(await post(supply,{action:'set-priority',orderId:'O3',priority:1,expectedRevision:0}));
 const row=(await read()).rows[0];
 assert.deepEqual([row.shortage,row.purchaseUncoveredQuantity],[90,40]);
 assert.deepEqual(row.workOrderIds,['O1','O2']);
 // Both orders can use up to 40 individually, but only 40 can be requested in total.
 for(const id of row.workOrderIds)assert.equal((await filtered(id)).purchaseUncoveredQuantity,40);
 const payload=draft(row,40);
 payload.items[0].orderQuantities=[{orderId:'O1',quantity:15},{orderId:'O2',quantity:25}];
 const {purchaseRequest:{id}}=await expect(await post(purchase,payload),201);
 assert.deepEqual(sql.prepare('SELECT order_id,quantity_text FROM purchase_shortage_coverage WHERE request_id=? ORDER BY order_id').all(id).map(Object.values),
  [['O1','15'],['O2','25']]);
 const refreshed=await expect(await purchase.GET(new Request('http://localhost/api/purchase-requests?requestId='+id+'&refreshSource=1')));
 assert.equal(refreshed.sourceDraft.items[0].purchaseGlobalUncoveredQuantity,40);
 assert.equal((await read()).rows[0].purchaseUncoveredQuantity,0);
});

test('filtering out the order with ambiguous preproduction cannot authorize buying shared stock',async t=>{
 const sql=fixture(t);
 await openPurchase((await read()).rows[0]);
 sql.exec(`INSERT INTO assembly_flow_versions(id,manifest_hash,cutoff,reason,actor_id,actor_name) VALUES('V','HASH','1405/08/01','test','T','test');
  INSERT INTO assembly_flow_entities(version_id,entity_key,family,name,kind,catalog_id,catalog_code,unit,stock_status)
   VALUES('V','raw','trocar','قطعه','raw','C','ET-REAL','عدد','linked'),('V','mod','trocar','ماژول','module','','','عدد','linked');
  INSERT INTO assembly_flow_inputs(version_id,parent_key,component_key,quantity,source_row) VALUES('V','mod','raw',1,1);
  INSERT INTO inventory_items(id,warehouse_id,item_name,item_category,unit,current_qty,lot_number) VALUES('M','assembly','ماژول','assembly_module','رول',30,'M1');
  INSERT INTO assembly_flow_stock_entities(item_id,version_id,entity_key) VALUES('M','V','mod');
  INSERT INTO stock_reservations(id,warehouse_id,item_name,source_type,source_id,source_line_id,quantity,created_by_user_id,created_by_name)
   VALUES('H2','assembly','ماژول','production_order','O1','H2',30,'fixture','Fixture');
  INSERT INTO production_stock_allocations(reservation_id,item_id,bom_revision_id,kind,entity_key,unit) VALUES('H2','M','R1','module','mod','رول');`);
 const all=await read();
 assert.equal(all.orders[0].unresolvedPreproduction,true);
 assert.equal(all.orders[1].unresolvedPreproduction,false);
 assert.equal(all.rows[0].purchaseUncoveredQuantity,null);
 const row=(await expect(await supply.GET(new Request('http://localhost/api/production-supply?orderId=O2')))).rows[0];
 assert.equal(row.purchaseUncoveredQuantity,null);
 assert.equal(row.purchaseEligible,false);
 await expect(await post(purchase,draft({...row,expectedShortage:30,workOrderIds:['O2']},20)),409);
});

test('open source line missing both claim and coverage cannot fund another purchase or refreshed draft',async t=>{
 const sql=fixture(t);
 const original=(await read()).rows[0];
 const create=async quantity=>(await expect(await post(purchase,draft(original,quantity)),201)).purchaseRequest;
 const first=await create(10),second=await create(5);
 sql.prepare('DELETE FROM purchase_shortage_coverage WHERE request_id=?').run(first.id);
 sql.prepare('DELETE FROM purchase_shortage_claims WHERE request_id=?').run(first.id);
 const row=(await read()).rows[0];
 assert.equal(row.shortage,30);
 assert.equal(row.purchaseUncoveredQuantity,null);
 assert.equal(row.purchaseCoverageLegacyBlocked,true);
 assert.equal(row.purchaseEligible,false);
 await expect(await purchase.GET(new Request('http://localhost/api/purchase-requests?requestId='+second.id+'&refreshSource=1')),409);
 const rejected=await expect(await post(purchase,draft(original,25)),409);
 assert.match(rejected.error,/قدیمی/);
 assert.equal(sql.prepare('SELECT count(*) n FROM purchase_requests').get().n,2);
 await expect(await post(purchase,{action:'reject',id:first.id,approvalComment:'آزمون'}));
 assert.equal((await read()).rows[0].purchaseUncoveredQuantity,25);
});

test('archived cancelled coverage cannot hide the shortage or block a new linked purchase',async t=>{
 const sql=fixture(t);
 const {purchaseRequest:{id,requestNo}}=await expect(await post(purchase,draft((await read()).rows[0],10)),201);
 assert.equal((await read()).rows[0].purchaseUncoveredQuantity,20);
 // Historical archive fixture only. There is no cancel transition in the purchase API.
 sql.prepare("UPDATE purchase_requests SET status='cancelled' WHERE id=?").run(id);
 sql.prepare('UPDATE purchase_shortage_claims SET active=0 WHERE request_id=?').run(id);
 const row=(await read()).rows[0];
 t.diagnostic(JSON.stringify({requestNo,status:'cancelled',shortage:row.shortage,proposal:row.purchaseUncoveredQuantity}));
 const open=(await read()).orders.find(o=>o.id==='O2').lines[0].openPurchases;
 const accepted=await post(purchase,draft(row,30));
 t.diagnostic(JSON.stringify({open,create:accepted.status}));
 await expect(accepted,201);
 assert.equal(row.purchaseUncoveredQuantity,30);
 assert.deepEqual(open,[]);
 assert.equal((await read()).rows[0].purchaseUncoveredQuantity,0);
 assert.equal(sql.prepare('SELECT count(*) n FROM inventory_movements').get().n,0);
});

test('archived cancelled minimum request leaves no commitment in either proposal',async t=>{
 const sql=fixture(t);
 const api=await import(compile('app/api/purchase-minimum/route.ts',imports));
 sql.exec("UPDATE inventory_items SET min_qty=110 WHERE id='S'");
 const minimum=async()=>(await expect(await api.GET(new Request('http://localhost/api/purchase-minimum')))).rows[0];
 const {catalogItemId,warehouseId,itemName,unit,minimumSource}=await minimum();
 const {purchaseRequest:{id,requestNo}}=await expect(await post(purchase,{action:'create',items:[{catalogItemId,warehouseId,itemName,unit,minimumSource,quantity:10}]}),201);
 assert.equal((await read()).rows[0].purchaseUncoveredQuantity,20);
 sql.prepare("UPDATE purchase_requests SET status='cancelled' WHERE id=?").run(id);
 const row=(await read()).rows[0];
 const suggestion=await minimum();
 t.diagnostic(JSON.stringify({requestNo,proposal:row.purchaseUncoveredQuantity,minimum:suggestion.quantity,open:suggestion.openPurchaseQuantity}));
 const accepted=await post(purchase,{action:'create',items:[{catalogItemId,warehouseId,itemName,unit,minimumSource:suggestion.minimumSource,quantity:30}]});
 t.diagnostic(JSON.stringify({minimumCreate:accepted.status}));
 await expect(accepted,201);
 assert.deepEqual([row.purchaseUncoveredQuantity,suggestion.quantity,suggestion.openPurchaseQuantity],[30,30,0]);
 assert.equal((await read()).rows[0].purchaseUncoveredQuantity,0);
});

test('manager rejection releases only the pending purchase, without a receipt or a stock movement',async t=>{
 const sql=fixture(t);
 const {purchaseRequest:{id,requestNo}}=await expect(await post(purchase,draft((await read()).rows[0],10)),201);
 assert.equal((await read()).rows[0].purchaseUncoveredQuantity,20);
 await expect(await post(purchase,{action:'reject',id,approvalComment:'آزمون'}));
 const row=(await read()).rows[0];
 t.diagnostic(JSON.stringify({requestNo,status:'rejected',shortage:row.shortage,proposal:row.purchaseUncoveredQuantity}));
 assert.deepEqual([row.shortage,row.purchaseUncoveredQuantity],[30,30]);
 assert.equal(sql.prepare("SELECT count(*) n FROM purchase_request_history WHERE purchase_request_id=? AND action='reject' AND created_by_user_id=?").get(id,globalThis.card14.user.id).n,1);
 assert.equal(sql.prepare('SELECT active FROM purchase_shortage_claims WHERE request_id=?').get(id).active,0);
 assert.equal(sql.prepare('SELECT count(*) n FROM purchase_receipts').get().n,0);
 assert.equal(sql.prepare('SELECT sum(current_qty) q FROM inventory_items').get().q,100);
});

test('incoming QC rejection and ordinary warehouse return keep the purchase receipt intact',async t=>{
 const sql=fixture(t);
 const binding=data('export const getD1=()=>globalThis.card14.db;');
 const warehouse=await import(compile('app/api/warehouses/route.ts',{...imports,
  '../../../db':binding,'../../../db/audit':compile('db/audit.ts',{'.':binding})}));
 const qc=await import(compile('app/api/qc-inspections/route.ts',{...imports,
  '../../../db/qc-definitions':data('export class QcDefinitionError extends Error {};export const handleQcDefinition=()=>{throw Error("unexpected template edit")}')}));
 const request=await openPurchase((await read()).rows[0]);
 stage('receive');
 const {receipt,purchaseRequest:{id,requestNo}}=await expect(await post(purchase,{...request,invoiceNo:'00127-A'}));
 const {movementId,inventoryItemId,itemName,unit,lotNumber,warehouseId,catalogItemId}=receipt.lines[0];
 const trace=async event=>{
  stage();
  globalThis.card14.user.permissions.push(...['warehouse','warehouse:history','warehouse:return'].map(viewId=>({viewId,canView:1,canRecord:1})));
  const {cardex}=await expect(await warehouse.GET(new Request('http://localhost/api/warehouses?'+new URLSearchParams({warehouseId,catalogItemId}))));
  const {requests:[{receiptState}]}=await expect(await purchase.GET(new Request('http://localhost/api/purchase-requests?requestId='+id)));
  const line=receiptState.lines[0], row=(await read()).rows[0];
  const {balance,ledgerBalance,reconciliationDifference,entries}=cardex;
  const stock=sql.prepare('SELECT sum(current_qty) q FROM inventory_items').get().q;
  t.diagnostic(JSON.stringify({event,requestNo,receiptNo:receipt.receiptNo,stock,balance,received:line.receivedQuantity,open:line.remainingQuantity,proposal:row.purchaseUncoveredQuantity}));
  assert.deepEqual([receiptState.receipts.length,line.receivedQuantity,line.remainingQuantity],[1,4,6]);
  assert.deepEqual([ledgerBalance,reconciliationDifference,stock],[balance,0,100+balance]);
  const m=entries.find(x=>x.id===movementId);
  assert.deepEqual([m.referenceNo,m.invoiceNo,m.lotNumber,m.incomingQty,m.outgoingQty],[requestNo,receipt.invoiceNo,lotNumber,4,0]);
  assert.equal(sql.prepare('SELECT count(*) n FROM purchase_request_history WHERE purchase_request_id=?').get(id).n,5);
  return [balance,row.shortage,row.purchaseUncoveredQuantity,entries.length];
 };
 assert.deepEqual(await trace('partial'),[4,26,20,1]);
 const before=(await read()).rows[0];
 // Unsupported commands must not reverse the receipt. Manager rejection is pre-approval only.
 for(const action of ['cancel','void-receipt','return-receipt'])await expect(await post(purchase,{action,id,receiptId:receipt.id}),400);
 assert.ok([400,409].includes((await post(purchase,{action:'reject',id,approvalComment:'آزمون'})).status));
 assert.deepEqual(await trace('unsupported reversal'),[4,26,20,1]);

 sql.prepare("INSERT INTO qc_templates(id,name,stage,source_type,product_pattern) VALUES('T','آزمون','incoming','incoming',?)").run(itemName);
 sql.exec(`INSERT INTO qc_template_items(id,template_id,criterion,specification) VALUES('Q','T','آزمون','آزمون');
 INSERT INTO qc_template_versions(template_id,source_reference,approved_by_user_id) VALUES('T','Fixture','fixture');
 UPDATE qc_templates SET governance_status='Official Controlled Current',erp_ready=1 WHERE id='T';`);
 const inspect=()=>qc.POST(new Request('http://localhost/api/qc-inspections',{method:'POST',body:JSON.stringify({
  action:'inspect-incoming',templateId:'T',productName:itemName,unit,lotNumber,invoiceNo:receipt.invoiceNo,traceReference:receipt.receiptNo,
  receivedQty:4,sampleSize:4,rejectedQty:1,productionDate:receipt.movementDate,inspectionTime:'10:00',results:[{templateItemId:'Q',status:'fail'}]})}));
 await expect(await inspect(),403);
 globalThis.card14.user={id:'fixture-qc',roleTitle:'مسئول QC',displayName:'Fixture',accessResolved:true,permissions:[{viewId:'qc-inspections',canView:1,canRecord:1}]};
 await expect(await inspect(),201);
 const rejection=sql.prepare(`SELECT q.inspection_no,q.invoice_no,q.trace_reference,q.lot_number,q.result,n.ncr_no,n.rejected_qty,n.status
 FROM qc_inspections q JOIN quality_nonconformities n ON n.inspection_id=q.id WHERE q.inspected_by_user_id=?`).get(globalThis.card14.user.id);
 t.diagnostic(JSON.stringify(rejection));
 assert.deepEqual([rejection.result,rejection.invoice_no,rejection.trace_reference,rejection.lot_number,rejection.rejected_qty],['fail',receipt.invoiceNo,receipt.receiptNo,lotNumber,1]);
 assert.deepEqual(await trace('incoming rejected'),[4,26,20,1]);

 // Ordinary return is inbound to the warehouse, not a supplier debit.
 stage('receive');
 globalThis.card14.user.roleTitle='سرپرست انبارها';
 globalThis.card14.user.permissions.push(...['warehouse','warehouse:return'].map(viewId=>({viewId,canView:1,canRecord:1})));
 await expect(await warehouse.POST(new Request('http://localhost/api/warehouses',{method:'POST',body:JSON.stringify({
  action:'record-movement',movementType:'return',warehouseId,itemId:inventoryItemId,quantity:2,
  movementDate:receipt.movementDate,referenceNo:'RETURN-2',lotNumber,unit})})),201);
 const returned=sql.prepare(`SELECT m.id,m.reference_no,m.quantity,m.lot_number,m.unit FROM inventory_movements m
 JOIN audit_events a ON a.entity_id=m.id AND a.action='record_movement' WHERE m.movement_type='return' AND m.item_id=?`).get(inventoryItemId);
 t.diagnostic(JSON.stringify(returned));
 assert.deepEqual([returned.reference_no,returned.quantity,returned.lot_number,returned.unit],['RETURN-2',2,lotNumber,unit]);
 assert.deepEqual(await trace('ordinary return'),[6,24,18,2]);
 await expect(await post(purchase,draft(before,20)),409);
 assert.equal(sql.prepare('SELECT count(*) n FROM purchase_requests').get().n,1);
});

test('cancelled source with an active claim or a receipt stays unresolved and cannot authorize a duplicate',async t=>{
 const sql=fixture(t);
 const original=(await read()).rows[0];
 const {purchaseRequest:{id,items}}=await expect(await post(purchase,draft(original,10)),201);
 const receipt={action:'mark-received',id,receiptLines:[{lineId:JSON.parse(items)[0].lineId,quantity:4,lotNumber:'LOT-4'}]};
 const setStatus=status=>sql.prepare('UPDATE purchase_requests SET status=? WHERE id=?').run(status,receipt.id);
 const blocked=async()=>{
  const row=(await read()).rows[0];
  const response=await post(purchase,draft({...row,expectedShortage:row.shortage,workOrderIds:['O2']},1));
  t.diagnostic(JSON.stringify({proposal:row.purchaseUncoveredQuantity,create:response.status}));
  assert.deepEqual([row.purchaseUncoveredQuantity,row.purchaseEligible,response.status],[null,false,409]);
 };
 setStatus('cancelled');
 await blocked();
 setStatus('pending');
 await expect(await post(purchase,{action:'approve',id}));
 stage('buy');
 await expect(await post(purchase,{action:'start-purchase',id}));
 await expect(await post(purchase,{action:'mark-purchased',id}));
 stage('receive');
 await expect(await post(purchase,receipt));
 stage();
 sql.prepare('UPDATE purchase_shortage_claims SET active=0 WHERE request_id=?').run(receipt.id);
 setStatus('cancelled');
 await blocked();
 sql.exec("UPDATE inventory_items SET min_qty=30 WHERE warehouse_id='assembly'");
 const api=await import(compile('app/api/purchase-minimum/route.ts',imports));
 const {rows:[minimum]}=await expect(await api.GET(new Request('http://localhost/api/purchase-minimum')));
 assert.deepEqual([minimum.known,minimum.eligible],[false,false]);
 assert.equal(sql.prepare('SELECT count(*) n FROM inventory_movements').get().n,1);
});

test('linked purchase of 100 covers a shortage of 120 exactly once through receipts of 40, 35 and 25',async t=>{
 const sql=fixture(t);
 sql.exec("UPDATE production_orders SET target_count=140 WHERE id='O2'");
 const original=(await read()).rows[0];
 assert.equal(original.shortage,120);
 const payload=await openPurchase(original,100);
 assert.equal((await read()).rows[0].purchaseUncoveredQuantity,20);
 const seen=[];
 for(const [quantity,remaining] of [[40,60],[35,25],[25,0]]){
  stage('receive');
  const invoiceNo='00'+quantity;
  const {receipt,purchaseRequest:{requestNo,receiptState}}=await expect(await post(purchase,{...payload,invoiceNo,
   receiptLines:[{...payload.receiptLines[0],quantity,lotNumber:'LOT-'+quantity}]}));
  const line=receiptState.lines[0];
  stage();
  const row=(await read()).rows[0];
  const movement=sql.prepare(`SELECT m.id,m.reference_no,m.invoice_no,m.quantity,m.lot_number,m.movement_type,r.receipt_no
   FROM purchase_receipt_lines l JOIN purchase_receipts r ON r.id=l.receipt_id JOIN inventory_movements m ON m.id=l.movement_id
   WHERE l.request_id=? AND l.request_line_id=? AND r.id=?`).get(payload.id,line.lineId,receipt.id);
  t.diagnostic(JSON.stringify({movement,received:line.receivedQuantity,remaining:line.remainingQuantity,shortage:row.shortage,proposal:row.purchaseUncoveredQuantity}));
  assert.deepEqual(Object.values(movement),[receipt.lines[0].movementId,requestNo,invoiceNo,quantity,'LOT-'+quantity,'in',receipt.receiptNo]);
  assert.deepEqual([line.orderedQuantity,line.purchasedQuantity,line.receivedQuantity,line.remainingQuantity],[100,100,100-remaining,remaining]);
  assert.deepEqual([row.shortage,row.purchaseUncoveredQuantity],[20+remaining,20]);
  seen.push(receipt.receiptNo);
  assert.deepEqual(receiptState.receipts.map(r=>r.receiptNo),seen);
 }
 assert.equal(sql.prepare('SELECT count(*) n FROM inventory_movements').get().n,3);
 assert.equal(sql.prepare('SELECT sum(current_qty) q FROM inventory_items').get().q,200);
 await expect(await post(purchase,draft((await read()).rows[0],21)),409);
});

test('unlinked cancelled archive with unreadable items cannot break unrelated suggestions',async t=>{
 const sql=fixture(t);
 sql.exec("UPDATE inventory_items SET min_qty=110 WHERE id='S'");
 const api=await import(compile('app/api/purchase-minimum/route.ts',imports));
 for(const items of ['malformed','["no item"]','[null]']){
  sql.prepare("INSERT INTO purchase_requests(id,request_no,status,subject,items,requested_by_user_id,requested_by_name) VALUES(?,?,'cancelled','archive',?,'T','T')").run(items,items,items);
  const {rows:[minimum]}=await expect(await api.GET(new Request('http://localhost/api/purchase-minimum')));
  assert.equal(minimum.quantity,30);
  assert.equal((await read()).rows[0].purchaseUncoveredQuantity,30);
 }
});

test('legacy schema without linked purchases still supports unrelated minimum reads',async t=>{
 const sql=fixture(t);
 sql.exec(`DROP TABLE purchase_shortage_receipt_coverage; DROP TABLE purchase_shortage_coverage;
  DROP TABLE purchase_shortage_claims; DROP TABLE purchase_request_sources;
  UPDATE inventory_items SET min_qty=110 WHERE id='S'`);
 const api=await import(compile('app/api/purchase-minimum/route.ts',imports));
 const {rows:[minimum]}=await expect(await api.GET(new Request('http://localhost/api/purchase-minimum')));
 assert.equal(minimum.quantity,30);
 assert.equal((await read()).rows[0].purchaseUncoveredQuantity,30);
});

test('cancelled inactive allocation with unexplained received quantity cannot free a minimum purchase',async t=>{
 const sql=fixture(t);
 sql.exec(`INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,unit,current_qty,min_qty,lot_number)
  VALUES('M','assembly','C','قطعه واقعی','عدد',0,30,'LOT-4')`);
 const original=(await read()).rows[0];
 const {purchaseRequest:{id}}=await expect(await post(purchase,draft(original,10)),201);
 sql.prepare("UPDATE purchase_requests SET status='cancelled' WHERE id=?").run(id);
 sql.prepare("UPDATE purchase_shortage_claims SET active=0 WHERE request_id=?").run(id);
 sql.prepare("UPDATE purchase_shortage_coverage SET received_quantity_text='1' WHERE request_id=?").run(id);
 const api=await import(compile('app/api/purchase-minimum/route.ts',imports));
 const {rows:[minimum]}=await expect(await api.GET(new Request('http://localhost/api/purchase-minimum')));
 assert.deepEqual([minimum.known,minimum.eligible],[false,false]);
 const response=await post(purchase,draft(original,1));
 t.diagnostic(JSON.stringify({create:response.status,minimumKnown:minimum.known}));
 await expect(response,409);
 const supplies=await supply.GET(supplyRequest());
 const needs=await material.GET(new Request('http://localhost/api/material-needs',{headers:{'X-BPA-Material-Projection':'workspace'}}));
 t.diagnostic(JSON.stringify({supply:supplies.status,material:needs.status}));
 await expect(supplies,409);
 await expect(needs,409);
});

test('cancelled source retains independent claim evidence even if archived items are missing or changed',async t=>{
 const sql=fixture(t);
 sql.exec(`INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,unit,current_qty,min_qty,lot_number)
  VALUES('M','assembly','C','قطعه واقعی','عدد',0,30,'LOT-4')`);
 const api=await import(compile('app/api/purchase-minimum/route.ts',imports));
 const original=(await read()).rows[0];
 const {purchaseRequest:{id,items}}=await expect(await post(purchase,draft(original,10)),201);
 const item=JSON.parse(items)[0];
 const malformed=['[]','malformed','["no item"]',JSON.stringify([null,{...item,minimumSource:{warehouseId:'assembly'}}]),
  JSON.stringify([{...item,catalogItemId:'other'}]),JSON.stringify([{...item,unit:'رول'}])];
 for(const active of [1,0]){
  sql.prepare('UPDATE purchase_shortage_claims SET active=? WHERE request_id=?').run(active,id);
  for(const body of malformed){
   sql.prepare("UPDATE purchase_requests SET status='cancelled',items=? WHERE id=?").run(body,id);
   const row=(await read()).rows[0];
   const {rows:[minimum]}=await expect(await api.GET(new Request('http://localhost/api/purchase-minimum')));
   const status=active?(await post(purchase,draft(original,30))).status:null;
   t.diagnostic(JSON.stringify({active,proposal:row.purchaseUncoveredQuantity,minimumKnown:minimum.known,status}));
   assert.deepEqual([row.purchaseUncoveredQuantity,minimum.known,status],active?[null,false,409]:[30,true,null]);
  }
 }
 assert.equal(sql.prepare('SELECT count(*) n FROM purchase_requests').get().n,1);
});
