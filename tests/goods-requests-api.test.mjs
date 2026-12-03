import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import ts from 'typescript';
import {factoryManagerAccountId} from '../app/lib/factory-hr-approval.mjs';
import {factoryManagerRole} from '../app/lib/jk4-access-names.mjs';
import {dispatchGoodsApprovalSms,drainGoodsApprovalSms} from '../db/goods-approval-sms.mjs';
import {setup} from './helpers/production-supply-db.mjs';
import {goodsKeeperId,isGoodsKeeper,materialsKeeperRole} from '../app/lib/jk4-access-names.mjs';
import {applyPublisherReleaseMigrations,releaseMigrations} from '../deployment/node-host/release-migrations.mjs';

const root=new URL('../',import.meta.url);
const keeper={id:goodsKeeperId,roleTitle:materialsKeeperRole,displayName:'انباردار آزمایش'};
const employee={id:'fixture-employee',roleTitle:'کارمند آزمایش',displayName:'متقاضی آزمایش'};
const manager={id:factoryManagerAccountId,roleTitle:factoryManagerRole,displayName:'مدیر آزمون'};
function seedManager(sql){
 sql.prepare('INSERT OR IGNORE INTO factory_users(id,username,display_name,role_title) VALUES(?,?,?,?)').run(manager.id,'fixture.manager',manager.displayName,manager.roleTitle);
 sql.prepare('UPDATE factory_users SET role_title=?,mobile=?,is_active=1 WHERE id=?').run(factoryManagerRole,'fixture-mobile',manager.id);
}
function routes(d1,sms=async()=>({sent:true})){
 let user=employee;
 const auth={requireSessionUser:async()=>user,requireRolePermission:async()=>{},hasRolePermission:async()=>true,
  permissionsForUser:async()=>[],isProductionManager:()=>false,canCreatePurchaseRequest:isGoodsKeeper};
 const mocks={'cloudflare:workers':{env:{}},'../../../db/auth':auth,'../../../db':{getD1:()=>d1},
  '../../../db/runtime-schema':{getRuntimeD1:()=>d1,runtimeSchemaErrorMessage:()=>null},'../../../db/audit':{writeAudit:async()=>{}},
  '../../../db/files':{},'../../../db/sms':{sendGoodsApprovalSms:sms,sendWorkflowSms:async()=>({sent:false}),workflowSmsDateTime:()=>''},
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
 const {db,sql}=setup();t.after(()=>sql.close());seedManager(sql);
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
 api.actor(keeper);await result(await api.post('warehouses',delivery(0,6)),404);await result(await api.post('purchase-requests',buy(0,10)),404);
 assert.equal(sql.prepare("SELECT current_qty FROM inventory_items WHERE id='fixture-row'").get().current_qty,6);
 api.actor(manager);await result(await api.post('goods-requests',{action:'approve',id,revision:0}),200);
 api.actor(keeper);assert.equal((await result(await api.get(''),200)).rows[0].requesterName,employee.displayName);
 const catalogRequest=await result(await api.post('goods-requests',{...body,catalogItemId:'C'}),201);
 await result(await api.post('purchase-requests',{...buy(0,10),goodsRequestId:catalogRequest.id}),409);
 api.actor(manager);await result(await api.post('goods-requests',{action:'approve',id:catalogRequest.id,revision:0}),200);api.actor(keeper);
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
 api.actor(manager);await result(await api.post('goods-requests',{action:'approve',id:fresh.id,revision:0}),200);api.actor(keeper);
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
 const purchaseState=async()=>[(await result(await api.get('?id='+id),200)).row.purchaseAction,
  (await result(await api.get(''),200)).rows.find(row=>row.id===id).purchaseAction];
 sql.prepare("INSERT INTO purchase_receipts(id,request_id,receipt_no,operation_key,received_by_user_id,received_by_name,movement_date) VALUES('rc',?,'rc','key','fixture','fixture','1405/09/10')").run(purchaseRequest.id);
 sql.prepare(`INSERT INTO purchase_receipt_lines(id,receipt_id,request_id,request_line_id,item_name,unit,warehouse_id,quantity,quantity_text,inventory_item_id,movement_id)
  VALUES('rc-line','rc',?,'line','قطعه واقعی','عدد','fixture-wh',4,'4','fixture-row','fixture-receipt')`).run(purchaseRequest.id);
 const state=sql.prepare('UPDATE purchase_requests SET status=? WHERE id=?');
 for(const [status,action] of [['rejected','buy'],['cancelled','buy'],['partially_received','open'],['received','deliver']]){
  state.run(status,purchaseRequest.id);assert.deepEqual(await purchaseState(),[action,action]);
 }
 const blocked=await result(await api.post('purchase-requests',buy(2,4)),409);
 assert.match(blocked.error,/خرید قبلی را به درخواست‌کننده تحویل/);
 // The supplier can finish with less than requested. Once those units have been delivered,
 // only the true unreceived shortage may be repurchased.
 sql.exec("UPDATE purchase_receipt_lines SET quantity=2,quantity_text='2' WHERE id='rc-line'; UPDATE goods_requests SET delivered=delivered+2 WHERE id=(SELECT goods_request_id FROM goods_request_purchases WHERE purchase_id=(SELECT request_id FROM purchase_receipts WHERE id='rc'))");
 assert.deepEqual(await purchaseState(),['buy','buy']);
 sql.prepare('UPDATE goods_requests SET delivered=6 WHERE id=?').run(id);
 sql.exec("UPDATE purchase_receipt_lines SET quantity=4,quantity_text='4' WHERE id='rc-line'");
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

test('approval migration installs only empty linked tables, recognizes its exact replay and rejects schema drift',async t=>{
 const {sql}=setup();t.after(()=>sql.close());
 sql.exec("DROP TABLE goods_approval_sms; DROP TABLE goods_request_approvals; INSERT INTO goods_requests(id,requester_id,requester_name,item_name,unit,quantity) VALUES('older','r','ر','قلم','عدد',1)");
 const migration=releaseMigrations.find(row=>row.id==='0164-goods-request-approvals');
 const opts={environment:'liara-production',productionEnabled:'0',backupVerified:true,migrations:[migration]};
 await applyPublisherReleaseMigrations(sql,opts);await applyPublisherReleaseMigrations(sql,opts);
 assert.equal(sql.prepare("SELECT count(*) n FROM goods_request_approvals").get().n,0);
 assert.equal(sql.prepare("SELECT count(*) n FROM goods_approval_sms").get().n,0);
 assert.equal(sql.prepare("SELECT quantity FROM goods_requests WHERE id='older'").get().quantity,1);
 sql.exec('ALTER TABLE goods_request_approvals ADD COLUMN invalid TEXT');
 await assert.rejects(applyPublisherReleaseMigrations(sql,opts),/GOODS_REQUESTS_SCHEMA_MISMATCH/);
});

test('manager review is scoped, final, audited and idempotent; historical requests keep their old route',async t=>{
 const {db,sql}=setup();t.after(()=>sql.close());seedManager(sql);
 const sms=[];const api=routes(db,async(...args)=>{sms.push(args);return {sent:true};});
 const payload={itemName:'کالای آزمایشی',unit:'عدد',quantity:1};
 sql.prepare("INSERT INTO goods_requests(id,requester_id,requester_name,item_name,unit,quantity) VALUES('legacy',?,?,'قدیمی','عدد',1)").run(employee.id,employee.displayName);
 const key=crypto.randomUUID();const {id}=await result(await api.post('goods-requests',payload,key),201);
 await result(await api.post('goods-requests',payload,key),201);
 assert.equal(sms.length,1);assert.equal(sms[0][0],'fixture-mobile');
 assert.deepEqual(sql.prepare('SELECT state FROM goods_approval_sms').all().map(row=>row.state),['accepted']);
 assert.equal(sql.prepare("SELECT COUNT(*) AS n FROM user_notifications WHERE user_id=?").get(keeper.id).n,0);
 const reject={action:'reject',id,revision:0,reason:'به درخواست قبلی ارجاع شد'};
 for(const user of [keeper,employee,{...manager,id:'other-manager'},{...manager,roleTitle:'کارمند'}]){
  api.actor(user);await result(await api.post('goods-requests',reject),403);
 }
 api.actor(manager);assert.equal((await result(await api.get(''),200)).rows.some(row=>row.id==='legacy'),false);
 await result(await api.post('goods-requests',{...reject,reason:'  '}),400);
 await result(await api.post('goods-requests',{...reject,revision:1}),409);
 const rejectKey=crypto.randomUUID();await result(await api.post('goods-requests',reject,rejectKey),200);
 await result(await api.post('goods-requests',reject,rejectKey),200);
 await result(await api.post('goods-requests',{action:'approve',id,revision:0}),409);
 api.actor(employee);const detail=await result(await api.get('?id='+id),200);
 assert.equal(detail.row.approvalStatus,'rejected');assert.equal(detail.row.decidedName,manager.displayName);
 assert.ok(detail.row.decidedAt);assert.equal(detail.row.decisionReason,reject.reason);
 assert.equal(sql.prepare("SELECT COUNT(*) n FROM user_notifications WHERE user_id=? AND detail LIKE '%'||?").get(employee.id,reject.reason).n,1);
 api.actor(keeper);assert.deepEqual((await result(await api.get(''),200)).rows.map(x=>x.id),['legacy']);
 assert.equal((await result(await api.get('?id=legacy'),200)).row.approvalStatus,'legacy');
 api.actor(manager);const own=await result(await api.post('goods-requests',payload),201);
 const approved=(await result(await api.get('?id='+own.id),200)).row;assert.equal(approved.approvalStatus,'approved');assert.equal(approved.decidedName,manager.displayName);
 assert.equal(sql.prepare("SELECT COUNT(*) n FROM goods_approval_sms WHERE goods_request_id IN ('legacy',?)").get(own.id).n,0);
 api.actor(keeper);assert.ok((await result(await api.get(''),200)).rows.some(x=>x.id===own.id));assert.equal(sms.length,1);
});

test('one claim survives concurrent SMS recovery, network uncertainty, and stale manager decisions',async t=>{
 const {db,sql}=setup();t.after(()=>sql.close());seedManager(sql);
 sql.prepare('UPDATE factory_users SET mobile=? WHERE id=?').run('',manager.id);
 let calls=0;const sms=async()=>{calls++;throw Error('test network timeout');};
 const api=routes(db,sms),payload={itemName:'آزمون هم‌زمانی',unit:'عدد',quantity:1};
 const {id}=await result(await api.post('goods-requests',payload),201);
 assert.equal(calls,0);
 sql.prepare('UPDATE factory_users SET mobile=? WHERE id=?').run('fixture-mobile',manager.id);
 await Promise.all([dispatchGoodsApprovalSms(db,id,sms),dispatchGoodsApprovalSms(db,id,sms)]);
 await drainGoodsApprovalSms(db,sms);assert.equal(calls,1);
 assert.equal(sql.prepare('SELECT state FROM goods_approval_sms WHERE goods_request_id=?').get(id).state,'unconfirmed');
 api.actor(manager);
 const commit=db.batch.bind(db);let race=true;
 db.batch=async(ss)=>{if(race){race=false;sql.prepare("UPDATE goods_request_approvals SET status='rejected',decided_by=reviewer_id,decided_name='مدیر',decided_at=CURRENT_TIMESTAMP,reason='تصمیم موازی' WHERE goods_request_id=?").run(id);}return commit(ss);};
 await result(await api.post('goods-requests',{action:'approve',id,revision:0}),409);
 assert.equal(sql.prepare('SELECT count(*) n FROM user_notifications WHERE user_id=?').get(keeper.id).n,0);
 const next=await result(await api.post('goods-requests',payload),201);assert.ok(next.id);
 api.actor(employee);
 sql.prepare('UPDATE factory_users SET is_active=0 WHERE id=?').run(manager.id);
 const held=await result(await api.post('goods-requests',payload),201);
 api.actor(manager);await result(await api.post('goods-requests',{action:'approve',id:held.id,revision:0}),409);
 await drainGoodsApprovalSms(db,sms);assert.equal(calls,1);
});

test('explicit rate limit defers the same event, new credentials and approval never revive a closed request',async t=>{
 const {db,sql}=setup();t.after(()=>sql.close());seedManager(sql);
 const sms=[];const sender=async()=>{
  sms.push(1);return sms.length<3?{sent:false,reason:'webservice_http_429'}:{sent:true};
 };
 const api=routes(db,sender),payload={itemName:'درخواست آزمایشی',unit:'عدد',quantity:1};
 const {id}=await result(await api.post('goods-requests',payload),201);
 await drainGoodsApprovalSms(db,sender);assert.equal(sms.length,1);
 const due=()=>sql.prepare("UPDATE goods_approval_sms SET next_attempt_at='' WHERE goods_request_id=?").run(id);
 due();await drainGoodsApprovalSms(db,sender);due();await drainGoodsApprovalSms(db,sender);
 assert.equal(sql.prepare('SELECT state FROM goods_approval_sms WHERE goods_request_id=?').get(id).state,'accepted');
 await drainGoodsApprovalSms(db,sender);assert.equal(sms.length,3);
 sql.prepare('UPDATE factory_users SET mobile=? WHERE id=?').run('',manager.id);
 const pending=await result(await api.post('goods-requests',payload),201);
 api.actor(manager);await result(await api.post('goods-requests',{action:'approve',id:pending.id,revision:0}),200);
 sql.prepare('UPDATE factory_users SET mobile=? WHERE id=?').run('fixture-mobile',manager.id);
 await drainGoodsApprovalSms(db,sender);assert.equal(sms.length,3);
 assert.equal(sql.prepare('SELECT state FROM goods_approval_sms WHERE goods_request_id=?').get(pending.id).state,'cancelled');
});

test('goods SMS uses one direct server-side webservice call and only confirms provider outbox receipts',async()=>{
 const compiler=ts.transpileModule(readFileSync(new URL('../db/sms.ts',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 const calls=[];let reply;
 const mock=async(url,init)=>{calls.push({url,init});return Response.json(reply);};
 const smsApi={};new Function('require','exports','fetch',compiler)(()=>({env:{IP_PANEL_API_TOKEN:'stub',IP_PANEL_SENDER:'00000',SMS_RELAY_URL:'https://unreachable.invalid',SMS_RELAY_SECRET:'stub'}}),smsApi,mock);
 reply={data:{message_outbox_ids:[99]}};
 assert.equal((await smsApi.sendGoodsApprovalSms('00000','آزمون محلی')).sent,true);
 reply={};assert.equal((await smsApi.sendGoodsApprovalSms('00000','آزمون محلی')).reason,'webservice_unconfirmed');
 assert.equal(calls.length,2);
 for(const call of calls){
  assert.equal(call.url,'https://edge.ippanel.com/v1/api/send');assert.equal(call.init.redirect,'error');
  const body=JSON.parse(call.init.body);assert.equal(body.sending_type,'webservice');assert.equal(body.params.recipients.length,1);
 }
});

test('approval racing an unsent rate-limited message leaves no queued SMS',async t=>{
 const {db,sql}=setup();t.after(()=>sql.close());seedManager(sql);
 sql.prepare('UPDATE factory_users SET mobile=? WHERE id=?').run('',manager.id);
 const api=routes(db),{id}=await result(await api.post('goods-requests',{itemName:'کالای محلی',unit:'عدد',quantity:1}),201);
 sql.prepare('UPDATE factory_users SET mobile=? WHERE id=?').run('fixture-mobile',manager.id);api.actor(manager);
 await dispatchGoodsApprovalSms(db,id,async()=>{
  await result(await api.post('goods-requests',{action:'approve',id,revision:0}),200);
  return {sent:false,reason:'webservice_http_429'};
 });
 assert.equal(sql.prepare('SELECT state FROM goods_approval_sms WHERE goods_request_id=?').get(id).state,'cancelled');
});
