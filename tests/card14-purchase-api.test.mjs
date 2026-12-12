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
async function openPurchase(row) {
 const {purchaseRequest:{id,items}}=await expect(await post(purchase,draft(row,10)),201);
 const {lineId}=JSON.parse(items)[0];
 await expect(await post(purchase,{action:'approve',id}));
 stage('buy');
 await expect(await post(purchase,{action:'start-purchase',id}));
 await expect(await post(purchase,{action:'mark-purchased',id,purchasedItems:[{lineId,quantity:10}]}));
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
