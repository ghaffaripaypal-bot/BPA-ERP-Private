import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import ts from 'typescript';
import {setup} from './helpers/production-supply-db.mjs';
import {goodsKeeperId,isGoodsKeeper,materialsKeeperRole} from '../app/lib/jk4-access-names.mjs';
import {applyPublisherReleaseMigrations,releaseMigrations} from '../deployment/node-host/release-migrations.mjs';

const root=new URL('../',import.meta.url);
const keeper={id:goodsKeeperId,roleTitle:materialsKeeperRole,displayName:'انباردار آزمایش'};
const employee={id:'fixture-employee',roleTitle:'کارمند آزمایش',displayName:'متقاضی آزمایش'};
function routes(d1){
 let user=employee;
 const auth={requireSessionUser:async()=>user,requireRolePermission:async()=>{},hasRolePermission:async()=>true,
  permissionsForUser:async()=>[],isProductionManager:()=>false,canCreatePurchaseRequest:isGoodsKeeper};
 const mocks={'cloudflare:workers':{env:{}},'../../../db/auth':auth,'../../../db':{getD1:()=>d1},
  '../../../db/runtime-schema':{getRuntimeD1:()=>d1,runtimeSchemaErrorMessage:()=>null},'../../../db/audit':{writeAudit:async()=>{}},
  '../../../db/files':{},'../../../db/sms':{sendWorkflowSms:async()=>({sent:false}),workflowSmsDateTime:()=>''},
  '../../../db/purchase-access':{purchaseReadScope:async()=>({sql:'1=1',args:[]})}};
 function load(name){
  const filename=fileURLToPath(new URL('app/api/'+name+'/route.ts',root)),require=createRequire(filename);
  const compiled=ts.transpileModule(readFileSync(filename,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
  const exports={};
  new Function('require','exports',compiled)(id=>Object.hasOwn(mocks,id)?mocks[id]:require(id),exports);
  return exports;
 }
 const apis=Object.fromEntries(['goods-requests','purchase-requests','warehouses'].map(name=>[name,load(name)]));
 return {actor:actor=>{user=actor;},get:query=>apis['goods-requests'].GET(new Request('https://erp.test/api/goods-requests'+query)),
  post:(name,body,key=crypto.randomUUID())=>apis[name].POST(new Request('https://erp.test/api/'+name,{method:'POST',headers:{'Idempotency-Key':key},body:JSON.stringify(body)}))};
}
async function result(response,status){
 const data=await response.json();assert.equal(response.status,status,JSON.stringify(data));return data;
}
test('requester, keeper and real ledger: issue six, buy four, receive goods and close on final delivery',async t=>{
 const {db,sql}=setup();t.after(()=>sql.close());
 sql.exec(`INSERT INTO warehouses(id,code,name,keeper_user_id,is_active) VALUES('fixture-wh','WH-FIXTURE','انبار نمونه','usr-ghavamzadeh',1);
  INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,unit,current_qty,lot_number) VALUES('fixture-row','fixture-wh','C','قطعه واقعی','عدد',6,'fixture-lot');
  INSERT INTO inventory_movements(id,movement_type,item_id,warehouse_id,item_name,unit,quantity,lot_number,movement_date,created_by_user_id,created_by_name) VALUES('fixture-move','in','fixture-row','fixture-wh','قطعه واقعی','عدد',6,'fixture-lot','1405/09/10','fixture','fixture');`);
 const api=routes(db),body={itemName:'شرح آزاد که امانتدار تطبیق داد',unit:'عدد',quantity:'۱۰',notes:'لطفا تحویل شود'},key=crypto.randomUUID();
 const {id}=await result(await api.post('goods-requests',body,key),201);
 assert.equal((await result(await api.post('goods-requests',body,key),201)).id,id);
 const delivery=(rev,quantity)=>({goodsRequestId:id,goodsRevision:rev,action:'record-movement',movementType:'out',warehouseId:'fixture-wh',itemId:'fixture-row',confirmCatalogId:'C',quantity,movementDate:'1405/09/10'});
 const buy=(rev,quantity)=>({action:'create',goodsRequestId:id,goodsRevision:rev,confirmShortage:true,items:[{catalogItemId:'C',itemName:'قطعه واقعی',unit:'عدد',warehouseId:'fixture-wh',quantity}]});
 await result(await api.post('purchase-requests',buy(0,10)),403);
 api.actor({...employee,id:'fixture-other'});assert.deepEqual((await result(await api.get(''),200)).rows,[]);await result(await api.get('?id='+id),404);
 api.actor(keeper);assert.equal((await result(await api.get(''),200)).rows[0].requesterName,employee.displayName);
 const catalogRequest=await result(await api.post('goods-requests',{...body,catalogItemId:'C'}),201);
 await result(await api.post('purchase-requests',{...buy(0,10),goodsRequestId:catalogRequest.id}),409);
 await result(await api.post('warehouses',{...delivery(0,6),confirmCatalogId:'wrong'}),409);
 await result(await api.post('warehouses',delivery(0,7)),422);
 const deliveryKey=crypto.randomUUID();
 const issued=await result(await api.post('warehouses',delivery(0,6),deliveryKey),201);
 const repeated=await result(await api.post('warehouses',delivery(0,6),deliveryKey),201);
 assert.equal(issued.movementId,repeated.movementId);
 assert.equal(sql.prepare("SELECT current_qty FROM inventory_items WHERE id='fixture-row'").get().current_qty,0);
 await result(await api.post('purchase-requests',buy(1,10)),409);
 const tx=db.batch.bind(db);
 let newReceipt=true;
 db.batch=async statements=>{
  if(newReceipt){newReceipt=false;sql.exec("UPDATE inventory_items SET current_qty=1 WHERE id='fixture-row'");}
  return tx(statements);
 };
 await result(await api.post('purchase-requests',buy(1,4)),409);
 assert.equal(sql.prepare('SELECT count(*) n FROM purchase_requests').get().n,0);
 db.batch=tx;sql.exec("UPDATE inventory_items SET current_qty=0 WHERE id='fixture-row'");
 const {purchaseRequest}=await result(await api.post('purchase-requests',buy(1,4)),201);
 assert.equal(JSON.parse(purchaseRequest.items)[0].quantity,4);
 api.actor({...employee,accessResolved:true});
 const edit={id:purchaseRequest.id,action:'edit-request',items:JSON.parse(purchaseRequest.items),editComment:'اصلاح شرح'};
 await result(await api.post('purchase-requests',{...edit,items:edit.items.map(i=>({...i,quantity:8}))}),409);
 api.actor(keeper);
 await result(await api.post('purchase-requests',buy(1,4)),409);
 await result(await api.post('purchase-requests',buy(2,4)),409);
 assert.equal(sql.prepare('SELECT count(*) n FROM purchase_requests').get().n,1);
 const fresh=await result(await api.post('goods-requests',{itemName:'کالای جدید برای اولین خرید',unit:'بسته',quantity:1}),201);
 const freeBuy={action:'create',goodsRequestId:fresh.id,goodsRevision:0,confirmShortage:true,items:[{itemName:'کالای جدید برای اولین خرید',unit:'بسته',warehouseId:'fixture-wh',quantity:1}]};
 await result(await api.post('purchase-requests',{...freeBuy,items:[{...freeBuy.items[0],warehouseId:'clean'}]}),403);
 await result(await api.post('purchase-requests',freeBuy),201);
 let detail=await result(await api.get('?id='+id),200);assert.equal(detail.row.delivered,6);assert.equal(detail.purchases.length,1);assert.equal(detail.deliveries[0].lot,'fixture-lot');
 sql.prepare("UPDATE purchase_requests SET status='rejected',approval_comment='private-buyer-note' WHERE id=?").run(purchaseRequest.id);
 const event=sql.prepare("INSERT INTO purchase_request_history(id,purchase_request_id,request_no,action,comment,created_by_user_id,created_by_name) VALUES(?,?,?,?,?,'fixture','fixture')");
 event.run('reject-fixture',purchaseRequest.id,'fixture','reject','public-decision');
 event.run('note-fixture',purchaseRequest.id,'fixture','buyer-note','private-buyer-note');
 api.actor(employee);const rejected=await result(await api.get('?id='+id),200);
 assert.equal(rejected.purchases[0].rejectionReason,'public-decision');assert.ok(!JSON.stringify(rejected).includes('private-buyer-note'));api.actor(keeper);
 // Purchase receipt is independently covered in purchase-receipts-api. Seed the result at this integration boundary.
 sql.prepare("UPDATE purchase_requests SET status='received',approval_comment='private-buyer-note' WHERE id=?").run(purchaseRequest.id);
 sql.exec("UPDATE inventory_items SET current_qty=4 WHERE id='fixture-row';INSERT INTO inventory_movements(id,movement_type,item_id,warehouse_id,item_name,unit,quantity,lot_number,movement_date,created_by_user_id,created_by_name) VALUES('fixture-receipt','in','fixture-row','fixture-wh','قطعه واقعی','عدد',4,'fixture-lot','1405/09/10','fixture','fixture')");
 await result(await api.post('warehouses',delivery(0,4)),409);
 await result(await api.post('warehouses',delivery(2,4)),201);
 api.actor(employee);detail=await result(await api.get('?id='+id),200);
 assert.ok(!JSON.stringify(detail).includes('private-buyer-note'));
 assert.ok(!JSON.stringify(await result(await api.get(''),200)).includes('private-buyer-note'));
 assert.equal(detail.row.delivered,detail.row.quantity);assert.equal(detail.deliveries.length,2);
 assert.equal(sql.prepare("SELECT count(*) n FROM inventory_movements WHERE reference_no=? AND requester_user_id=? AND deliverer_user_id=?").get(id,employee.id,keeper.id).n,2);
});
test('migration accepts its exact schema on replay and refuses a malformed existing goods table',async t=>{
 const {sql}=setup();t.after(()=>sql.close());
 const migration=releaseMigrations.find(row=>row.id==='0163-goods-requests');
 const options={environment:'liara-production',productionEnabled:'0',backupVerified:true,migrations:[migration]};
 await applyPublisherReleaseMigrations(sql,options);await applyPublisherReleaseMigrations(sql,options);
 sql.exec('ALTER TABLE goods_requests ADD COLUMN unexpected TEXT');
 await assert.rejects(applyPublisherReleaseMigrations(sql,options),/GOODS_REQUESTS_SCHEMA_MISMATCH/);
});
