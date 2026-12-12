import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
import ts from 'typescript';
import {loadWorkbench} from '../app/lib/workbench-data.mjs';
const root=new URL('../',import.meta.url),data=s=>'data:text/javascript;base64,'+Buffer.from(s).toString('base64');let db,actor,denied='',beforeCommit,batchTail=Promise.resolve();
const adapter={prepare(sql){let args=[];return{sql,bind(...v){args=v;return this},async first(){return db.prepare(sql).get(...args)||null},async all(){return{results:db.prepare(sql).all(...args)}},async run(){return db.prepare(sql).run(...args)}}},async batch(ss){const prior=batchTail;let release;batchTail=new Promise(r=>{release=r});await prior;try{if(beforeCommit&&ss.some(s=>s.sql.includes('INSERT INTO operation_requests'))){let f=beforeCommit;beforeCommit=null;f()}db.exec('BEGIN');try{let out=[];for(const s of ss)out.push(await (/^\s*(SELECT|PRAGMA)/.test(s.sql)?s.all():s.run()));db.exec('COMMIT');return out}catch(e){db.exec('ROLLBACK');throw e}}finally{release()}}};
globalThis.__shortagePurchase={adapter,get actor(){return actor},allow:(v,a)=>`${v}:${a}`!==denied};
const accessPolicy=new URL('app/lib/access-policy.mjs',root).href;
const auth=data(`import {permissionAllows,purchaseStageAssigned} from ${JSON.stringify(accessPolicy)};export const requireSessionUser=async()=>{if(!globalThis.__shortagePurchase.actor)throw Error('AUTH_REQUIRED');return globalThis.__shortagePurchase.actor};export const hasRolePermission=async(u,v,a)=>globalThis.__shortagePurchase.allow(v,a)&&(!(v==='purchase'||v.startsWith('purchase:'))||permissionAllows(u,v,a));export const requireRolePermission=async(u,v,a)=>{if(!await hasRolePermission(u,v,a))throw Error('ROLE_PERMISSION_DENIED')};export const permissionsForUser=async u=>u.roleTitle==='خرید'?[{viewId:'purchase',canView:1,canRecord:1},{viewId:'purchase:buy',canView:1}]:u.id==='usr-milad-zamani'||u.roleTitle==='مدیر کارخانه'?[{viewId:'purchase',canView:1},{viewId:'purchase:decision',canView:1}]:[];export const canCreatePurchaseRequest=()=>true;export const isProductionManager=u=>u.id==='usr-milad-zamani'||u.roleTitle.includes('مدیر تولید');export const isPurchaser=u=>purchaseStageAssigned(u,'buy');export const isPurchaseWarehouseReceiver=u=>purchaseStageAssigned(u,'receive');`);
const scope=data(ts.transpileModule(readFileSync(new URL('db/purchase-access.ts',root),'utf8').replace("'./auth'",JSON.stringify(auth)),{compilerOptions:{module:ts.ModuleKind.ESNext}}).outputText);
async function load(path){let s=readFileSync(new URL(path,root),'utf8').replace(/(['"])cloudflare:workers\1/,JSON.stringify(data('export const env={}'))).replace(/(['"])\.\.\/\.\.\/\.\.\/db\/auth\1/,JSON.stringify(auth)).replace(/(['"])\.\.\/\.\.\/\.\.\/db\/purchase-access\1/,JSON.stringify(scope)).replace(/(['"])\.\.\/\.\.\/\.\.\/db(?:\/runtime-schema)?\1/,JSON.stringify(data('export const getD1=()=>globalThis.__shortagePurchase.adapter;export const getRuntimeD1=getD1;export const runtimeSchemaErrorMessage=()=>null;'))).replace(/(['"])\.\.\/\.\.\/\.\.\/db\/files\1/,JSON.stringify(data('export const storePrivateAttachment=async(c,n,t,d)=>d;'))).replace(/(['"])\.\.\/\.\.\/\.\.\/db\/sms\1/,JSON.stringify(data('export const sendWorkflowSms=async(...args)=>globalThis.__shortagePurchase.sendSms?.(...args)??({sent:false});export const workflowSmsDateTime=()=>"test";'))).replace(/(['"])(\.\.\/\.\.\/lib\/[^'"\n]+\.mjs)\1/g,(_,q,p)=>JSON.stringify(new URL(p,new URL(path,root)).href));return import(data(ts.transpileModule(s,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText))}
// Explicit test-only authenticated actor; no session or original data is used.
const api=await load('app/api/purchase-requests/route.ts');
function assignStage(stage,id,canView=1,overrides={}){const caps={record:Number(stage!=='decision'),edit:Number(!stage),approve:Number(stage==='decision'),...overrides};actor.id=id;actor.permissions=[{viewId:'purchase',canView:1,canRecord:caps.record,canEdit:caps.edit,canApprove:caps.approve},...(stage?[{viewId:`purchase:${stage}`,canView}]:[])];actor.accessResolved=true;}
function fixture(){db?.close();db=new DatabaseSync(':memory:');for(const f of readdirSync(new URL('drizzle/',root)).filter(f=>/^\d{4}_.+\.sql$/.test(f)).sort())db.exec(readFileSync(new URL('drizzle/'+f,root),'utf8'));db.exec(`INSERT INTO warehouses(id,code,name) VALUES('W','W','انبار');INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES('C','EC1','قطعه','عدد'),('D','EC2','دیگر','عدد');`);actor={id:'usr-milad-zamani',displayName:'test manager (mock authenticated)',roleTitle:'مدیر تولید'};assignStage('decision','usr-milad-zamani',1,{record:1,edit:1});denied='';beforeCommit=null}
const line={catalogItemId:'C',itemName:'قطعه',unit:'عدد',quantity:2,warehouseId:'W'};
const post=(payload,key=crypto.randomUUID())=>api.POST(new Request('http://localhost/api/purchase-requests',{method:'POST',headers:{'Idempotency-Key':key},body:JSON.stringify(payload)}));

test('purchase root permission must be present and visible for GET and write',async()=>{
 for(const permissions of [[],[{viewId:'purchase:receive',canView:1}],[{viewId:'purchase',canView:0,canRecord:1},{viewId:'purchase:receive',canView:1}]]){
  fixture();actor.permissions=permissions;actor.accessResolved=true;
  const before=db.prepare('SELECT total_changes() AS n').get().n;
  const read=await api.GET(new Request('http://localhost/api/purchase-requests'));
  assert.equal(read.status,403,await read.clone().text());
  const write=await post({action:'create',items:[line]});
  assert.equal(write.status,403,await write.clone().text());
  assert.equal(db.prepare('SELECT total_changes() AS n').get().n,before);
 }
});
async function create(items=[line],key){const r=await post({action:'create',items},key);assert.equal(r.status,201,await r.clone().text());return (await r.json()).purchaseRequest}
const stored=id=>JSON.parse(db.prepare('SELECT items FROM purchase_requests WHERE id=?').get(id).items);

async function purchased(items=[{...line,quantity:.3},{...line,catalogItemId:'D',itemName:'دیگر',quantity:2}]){fixture();let doc;
 if(items.some(item=>!item.catalogItemId||['عدد','کارتن','بسته','ست'].includes(item.unit)&&!Number.isInteger(item.quantity))){
  // Historical text/fractional-count originals are DB fixtures, not new CREATE requests.
  const id='OLD-'+crypto.randomUUID(),originals=items.map(item=>({...item,lineId:crypto.randomUUID(),...(item.catalogItemId?{itemCode:item.catalogItemId==='C'?'EC1':'EC2',snapshotVersion:1}:{})}));
  db.prepare('INSERT INTO purchase_requests(id,request_no,subject,items,receipt_tracking_version,requested_by_user_id,requested_by_name) VALUES(?,?,?,?,1,?,?)').run(id,id,'historical fixture',JSON.stringify(originals),actor.id,actor.displayName);doc={id,requestNo:id};
 }else doc=await create(items);
 db.prepare("UPDATE purchase_requests SET status='purchased',buyer_user_id='usr-saghian',buyer_name='mock buyer' WHERE id=?").run(doc.id);assignStage('receive','usr-ghavamzadeh');return doc}
const receive=(doc,values,key)=>post({action:'mark-received',id:doc.id,receiptLines:stored(doc.id).map((item,i)=>({lineId:item.lineId||`legacy:${i}`,quantity:values[i]??0,lotNumber:'LOT-'+i}))},key);
const n=t=>db.prepare(`SELECT COUNT(*) n FROM ${t}`).get().n;

async function buying(items=[{...line,quantity:10}]){fixture();const doc=await create(items);let r=await post({action:'approve',id:doc.id});assert.equal(r.status,200,await r.clone().text());assignStage('buy','usr-saghian');r=await post({action:'start-purchase',id:doc.id});assert.equal(r.status,200,await r.clone().text());return doc;}
test('buyer records actual fewer quantities without rewriting approval and receiver completes only actual purchase',async()=>{
 const doc=await buying(),original=stored(doc.id),key=crypto.randomUUID();const body={action:'mark-purchased',id:doc.id,purchasedItems:[{lineId:original[0].lineId,quantity:6}]};let r=await post(body,key);assert.equal(r.status,200,await r.clone().text());let result=await r.json();assert.equal(result.purchaseRequest.receiptState.lines[0].remainingQuantity,6);assert.equal(stored(doc.id)[0].quantity,10);assert.equal(stored(doc.id)[0].purchasedQuantity,6);assert.equal(n('inventory_movements'),0);assert.equal(n('finance_transactions'),0);r=await post(body,key);assert.equal(r.headers.get('Idempotency-Status'),'replayed');assert.equal(n('purchase_request_history'),4);
 assignStage('receive','usr-ghavamzadeh');r=await receive(doc,[-1]);assert.equal(r.status,400);assert.equal(n('inventory_movements'),0);r=await receive(doc,[6]);assert.equal(r.status,200,await r.clone().text());result=await r.json();assert.equal(result.purchaseRequest.status,'received');assert.equal(result.purchaseRequest.receiptState.lines[0].remainingQuantity,0);assert.equal(n('inventory_movements'),1);assert.equal(stored(doc.id)[0].quantity,10);
});
test('receiving seven after buying six records one overage receipt and replays without another movement',async()=>{
 const doc=await buying(),original=stored(doc.id),lineId=original[0].lineId;
 let response=await post({action:'mark-purchased',id:doc.id,purchasedItems:[{lineId,quantity:6}]});
 assert.equal(response.status,200,await response.clone().text());
 assignStage('receive','different-authorized-receiver');
 const body={action:'mark-received',id:doc.id,receiptLines:[{lineId,quantity:7,lotNumber:'OVERAGE'}]},key=crypto.randomUUID();
 response=await post(body,key);assert.equal(response.status,200,await response.clone().text());
 const request=(await response.json()).purchaseRequest,received=request.receiptState.lines[0];
 assert.equal(request.status,'received');assert.equal(received.purchasedQuantity,6);assert.equal(received.receivedQuantity,7);
 assert.equal(received.remainingQuantity,0);assert.equal(received.overageQuantityText,'1');
 assert.equal(stored(doc.id)[0].quantity,10);assert.equal(stored(doc.id)[0].purchasedQuantity,6);
 assert.equal(n('purchase_receipts'),1);assert.equal(n('purchase_receipt_lines'),1);assert.equal(n('inventory_movements'),1);
 const receipt=db.prepare('SELECT quantity,overage_quantity_text FROM purchase_receipt_lines').get();
 assert.equal(receipt.quantity,7);assert.equal(receipt.overage_quantity_text,'1');
 const history=db.prepare("SELECT comment FROM purchase_request_history WHERE purchase_request_id=? AND action='mark-received'").get(doc.id);
 assert.match(history.comment,/مازاد نسبت به خرید 1/);
 assert.equal(db.prepare("SELECT SUM(current_qty) AS qty FROM inventory_items WHERE catalog_item_id='C'").get().qty,7);
 const before={receipts:n('purchase_receipts'),lines:n('purchase_receipt_lines'),movements:n('inventory_movements'),history:n('purchase_request_history')};
 response=await post(body,key);assert.equal(response.status,200,await response.clone().text());assert.equal(response.headers.get('Idempotency-Status'),'replayed');
 assert.deepEqual({receipts:n('purchase_receipts'),lines:n('purchase_receipt_lines'),movements:n('inventory_movements'),history:n('purchase_request_history')},before);
});
test('explicit purchase stages allow different accounts equally, retain buyer ownership and deny revoked replay',async()=>{
 fixture();
 const doc=await create();
 const setStage=(id,stage,canView=1)=>{actor={id,displayName:id,roleTitle:'ثبت آزمایشی'};assignStage(stage,id,canView);};
 setStage('approve-peer','decision');denied='purchase:approve';
 assert.equal((await post({action:'approve',id:doc.id})).status,200);
 denied='';
 setStage('buyer-peer','buy');
 assert.equal((await post({action:'start-purchase',id:doc.id})).status,200);
 setStage('another-buyer','buy');
 assert.equal((await post({action:'mark-purchased',id:doc.id})).status,409);
 setStage('buyer-peer','buy');
 const action={action:'mark-purchased',id:doc.id},key=crypto.randomUUID();
 assert.equal((await post(action,key)).status,200);
 setStage('buyer-peer','buy',0);
 assert.equal((await post(action,key)).status,403);
 setStage('receiver-peer','receive');
 assert.equal((await receive(doc,[2])).status,200);
 assert.equal(n('inventory_movements'),1);
 assert.equal(db.prepare('SELECT approved_by_user_id,buyer_user_id FROM purchase_requests WHERE id=?').get(doc.id).buyer_user_id,'buyer-peer');
});
test('actual purchase validates complete stable line IDs count integers finite nonnegative values and a positive total',async()=>{
 for(const values of [[0,0],[-1,1],[1.5,1],['2',1],[null,1],[1]]){const doc=await buying([{...line,quantity:10},{...line,catalogItemId:'D',itemName:'دیگر',quantity:2}]),old=stored(doc.id);const rows=values.map((quantity,index)=>({lineId:old[index].lineId,quantity}));const r=await post({action:'mark-purchased',id:doc.id,purchasedItems:rows});assert.equal(r.status,400,await r.clone().text());assert.deepEqual(stored(doc.id),old);assert.equal(n('purchase_request_history'),3);}
 const doc=await buying(),old=stored(doc.id);for(const rows of [[{lineId:'wrong',quantity:2}],[{lineId:old[0].lineId,quantity:2},{lineId:old[0].lineId,quantity:2}]])assert.equal((await post({action:'mark-purchased',id:doc.id,purchasedItems:rows})).status,400);
});
test('zero actual line closes with positive companion and overbuy reaches receiver',async()=>{
 const doc=await buying([{...line,quantity:10},{...line,catalogItemId:'D',itemName:'دیگر',quantity:2}]),items=stored(doc.id);let r=await post({action:'mark-purchased',id:doc.id,purchasedItems:items.map((item,index)=>({lineId:item.lineId,quantity:index?4:0}))});assert.equal(r.status,200,await r.clone().text());assignStage('receive','usr-ghavamzadeh');r=await receive(doc,[0,4]);assert.equal(r.status,200,await r.clone().text());assert.equal((await r.json()).purchaseRequest.status,'received');assert.equal(n('inventory_movements'),1);
});
test('manual buyer waiting persists until explicit buyer resume and cannot bypass manager approval',async()=>{
 const doc=await buying(),items=stored(doc.id),key=crypto.randomUUID();let r=await post({action:'await-confirmation',id:doc.id},key);assert.equal(r.status,200,await r.clone().text());assert.equal((await r.json()).purchaseRequest.status,'awaiting_confirmation');r=await api.GET(new Request('http://localhost/api/purchase-requests?requestId='+doc.id));assert.equal((await r.json()).requests[0].status,'awaiting_confirmation');r=await post({action:'await-confirmation',id:doc.id},key);assert.equal(r.headers.get('Idempotency-Status'),'replayed');r=await post({action:'mark-purchased',id:doc.id,purchasedItems:[{lineId:items[0].lineId,quantity:8}]});assert.equal(r.status,200,await r.clone().text());assert.equal(n('purchase_request_history'),5);
 fixture();assignStage('buy','usr-saghian');const pending=await create();assert.equal((await post({action:'await-confirmation',id:pending.id})).status,409);assert.equal((await post({action:'mark-purchased',id:pending.id})).status,409);assert.equal(n('purchase_request_history'),1);
});
test('legacy named original accepts actual quantity with stable fallback identity and no catalog matching',async()=>{
 fixture();const original={itemName:'قطعه قدیمی',unit:'عدد',quantity:10,warehouseId:'W',supplierName:'تأمین‌کننده قدیمی'};db.prepare("INSERT INTO purchase_requests(id,request_no,status,subject,requested_by_user_id,requested_by_name,items,buyer_user_id,receipt_tracking_version) VALUES('LEGACY','LEGACY','purchasing','legacy','test','test',?,'usr-saghian',0)").run(JSON.stringify([original]));assignStage('buy','usr-saghian');let r=await post({action:'mark-purchased',id:'LEGACY',purchasedItems:[{lineId:'legacy:0',quantity:12,catalogItemId:'D',itemName:'جعلی'}]});assert.equal(r.status,200,await r.clone().text());assert.equal(stored('LEGACY')[0].itemName,original.itemName);assert.equal(stored('LEGACY')[0].catalogItemId,undefined);assignStage('receive','usr-ghavamzadeh');r=await post({action:'mark-received',id:'LEGACY',receiptLines:[{lineId:'legacy:0',quantity:12,lotNumber:'OLD'}]});assert.equal(r.status,200,await r.clone().text());assert.equal((await r.json()).purchaseRequest.status,'received');assert.equal(db.prepare('SELECT catalog_item_id FROM inventory_items').get().catalog_item_id,'');
});
test('weight actual has no added decimal precision cap and canonical unit changes fail closed',async()=>{
 fixture();db.exec("UPDATE inventory_catalog SET base_unit='کیلوگرم' WHERE id='C'");const doc=await create([{...line,unit:'کیلوگرم',quantity:1}]);await post({action:'approve',id:doc.id});assignStage('buy','usr-saghian');await post({action:'start-purchase',id:doc.id});const item=stored(doc.id)[0],body={action:'mark-purchased',id:doc.id,purchasedItems:[{lineId:item.lineId,quantity:1.000000001}]};db.exec("UPDATE inventory_catalog SET base_unit='گرم' WHERE id='C'");let r=await post(body);assert.equal(r.status,409);db.exec("UPDATE inventory_catalog SET base_unit='کیلوگرم' WHERE id='C'");r=await post(body);assert.equal(r.status,200,await r.clone().text());assignStage('receive','usr-ghavamzadeh');r=await receive(doc,[1.000000001]);assert.equal(r.status,200,await r.clone().text());assert.equal((await r.json()).purchaseRequest.status,'received');
});
test('concurrent actual writes admit one immutable result and buyer CAS includes ownership and approval snapshot',async()=>{
 let doc=await buying(),item=stored(doc.id)[0];let results=await Promise.all([4,8].map(quantity=>post({action:'mark-purchased',id:doc.id,purchasedItems:[{lineId:item.lineId,quantity}]})));assert.deepEqual(results.map(r=>r.status).sort(),[200,409]);assert.equal(db.prepare("SELECT count(*) n FROM purchase_request_history WHERE action='mark-purchased'").get().n,1);
 for(const sql of ["UPDATE purchase_requests SET buyer_user_id='someone-else'","UPDATE purchase_requests SET approved_by_user_id='someone-else'","UPDATE purchase_requests SET approved_at='different'"]){doc=await buying();item=stored(doc.id)[0];beforeCommit=()=>db.exec(sql);const r=await post({action:'mark-purchased',id:doc.id,purchasedItems:[{lineId:item.lineId,quantity:4}]});assert.equal(r.status,409,await r.clone().text());assert.equal(stored(doc.id)[0].purchasedQuantity,undefined);assert.equal(db.prepare("SELECT count(*) n FROM purchase_request_history WHERE action='mark-purchased'").get().n,0);}
});
test('either authorized actor can approve once and a concurrent approval cannot repeat the buyer handoff',async()=>{
 const owner={id:'usr-milad-zamani',displayName:'test owner',roleTitle:'ممیز جامع سامانه'};
 const manager={id:'test-factory-manager',displayName:'test factory manager',roleTitle:'مدیر کارخانه'};
 const permissions=[{viewId:'purchase',canView:1},{viewId:'purchase:decision',canView:1}];
 const can=(scope,action='view')=>action==='view'&&permissions.some(row=>row.viewId===scope);
 const queueFor=user=>loadWorkbench(adapter,{...user,permissions,accessResolved:true},can,{group:'purchase-approve'});
 for(const [first,second] of [[owner,manager],[manager,owner]]){
  fixture();
  const doc=await create();
  db.prepare('INSERT INTO factory_users(id,username,display_name,role_title,mobile) VALUES(?,?,?,?,?)').run('usr-saghian','test-buyer','test buyer','خرید','fixture-sms-destination');
  for(const approver of [owner,manager])assert.deepEqual((await queueFor(approver)).groups[0].tasks.map(task=>task.id),[doc.id]);
  const approve=(approver)=>{
   actor={...approver};
   assignStage('decision',approver.id,1,{approve:Number(approver===owner)});
   return post({action:'approve',id:doc.id});
  };
  const approvers=[first,second];
  const responses=await Promise.all(approvers.map(approve));
  assert.deepEqual(responses.map(response=>response.status).sort(),[200,409]);
  const winner=approvers[responses.findIndex(response=>response.status===200)];
  const request=db.prepare('SELECT status,approved_by_user_id AS approvedBy,approved_at AS approvedAt FROM purchase_requests WHERE id=?').get(doc.id);
  assert.equal(request.status,'approved');
  assert.equal(request.approvedBy,winner.id);
  assert.ok(request.approvedAt);
  const history=db.prepare("SELECT created_by_user_id AS actor FROM purchase_request_history WHERE purchase_request_id=? AND action='approve'").all(doc.id);
  assert.deepEqual(history.map(row=>row.actor),[winner.id]);
  const receipt=db.prepare('SELECT count(*) AS total FROM user_notifications WHERE dedupe_key=?').get(`purchase-buy-${doc.id}-usr-saghian`);
  assert.equal(receipt.total,1);
  const sms=db.prepare("SELECT count(*) AS total FROM purchase_request_history WHERE purchase_request_id=? AND action='sms_buyer'").get(doc.id);
  assert.equal(sms.total,1);
  for(const approver of [owner,manager])assert.equal((await queueFor(approver)).totalTasks,0);
 }
});
test('factory-manager decision can revise a pending or reviewed purchase without root edit powers',async()=>{
 fixture();
 const doc=await create();
 const manager={id:'other-factory-manager',roleTitle:'مدیر کارخانه',displayName:'fixture manager'};
 actor=manager;
 assignStage('decision',manager.id,1,{edit:0});
 const edit=async quantity=>post({action:'edit-request',id:doc.id,items:[{...stored(doc.id)[0],quantity}],notes:'مدل را هماهنگ کنید',editComment:'اصلاح مقدار'});
 let response=await edit(5);
 assert.equal(response.status,200,await response.clone().text());
 assert.equal((await response.json()).purchaseRequest.notes,'مدل را هماهنگ کنید');
 assert.equal(stored(doc.id)[0].quantity,5);
 assert.equal((await post({action:'under-review',id:doc.id})).status,200);
 assert.equal((await edit(1)).status,200);
 assert.equal(stored(doc.id)[0].quantity,1);
 assignStage('decision',manager.id,0,{edit:0});
 assert.equal((await edit(6)).status,403);
 assignStage('decision',manager.id,1,{edit:0});
 assert.equal((await post({action:'approve',id:doc.id})).status,200);
 assert.equal((await edit(6)).status,409);
 assert.equal(stored(doc.id)[0].quantity,1);
});
test('purchase notes reach the effective buyer for the exact request and are absent from other scopes',async()=>{
 fixture();
 const doc=await create([{...line,itemName:'مانیتور',catalogItemId:undefined}]);
 db.exec(`INSERT INTO factory_users(id,username,display_name,role_title,is_active)
 VALUES('buyer-role-peer','another-buyer','Buyer fixture','خرید',1),('usr-saghian','saghian','Historic account','کارمند اداری',1),
 ('inactive-buyer','inactive-buyer','Inactive buyer fixture','خرید',0)`);
 actor.roleTitle='مدیر کارخانه';
 assignStage('decision','other-factory-manager',1,{edit:0});
 const pendingNote='مدل مانیتور را با مدیر هماهنگ کنید';
 let response=await post({action:'under-review',id:doc.id,approvalComment:pendingNote});
 assert.equal(response.status,200,await response.clone().text());
 assert.equal(n('user_notifications'),0);
 const read=()=>api.GET(new Request('http://localhost/api/purchase-requests?requestId='+doc.id));
 assignStage('buy','buyer-role-peer');
 assert.equal((await (await read()).json()).requests.length,0);
 assignStage('decision','other-factory-manager',1,{edit:0});
 const approvalComment='قبل از خرید مدل نهایی را بپرسید';
 response=await post({action:'approve',id:doc.id,approvalComment});
 assert.equal(response.status,200,await response.clone().text());
 const handoff=db.prepare('SELECT user_id,detail FROM user_notifications').all();
 assert.deepEqual(handoff.map(row=>row.user_id),['buyer-role-peer']);
 assert.match(handoff[0].detail,/توضیحات/);
 assert.doesNotMatch(handoff[0].detail,/مدل نهایی/);
 actor.roleTitle='ممیز جامع سامانه';
 assignStage('decision','another-owner');
 actor.permissions.push({viewId:'admin',canView:1},{viewId:'admin:system-owner',canView:1});
 const key=crypto.randomUUID(),followup='مدل نهایی با نمونه تطبیق داده شود',body={action:'buyer-note',id:doc.id,comment:followup};
 response=await post(body,key);
 assert.equal(response.status,200,await response.clone().text());
 assert.equal((await post(body,key)).headers.get('Idempotency-Status'),'replayed');
 const notices=db.prepare("SELECT user_id,dedupe_key,detail FROM user_notifications WHERE dedupe_key LIKE 'purchase-buyer-note:%'").all();
 assert.equal(notices.length,1);
 assert.equal(notices[0].user_id,'buyer-role-peer');
 assert.doesNotMatch(notices[0].detail,/مدل نهایی/);
 assignStage('buy','buyer-role-peer');
 let purchase=(await (await read()).json()).requests[0];
 assert.equal(purchase.approvalComment,approvalComment);
 assert.deepEqual(purchase.buyerNotes.map(note=>note.comment),[followup,pendingNote]);
 assert.equal((await post(body)).status,403);
 db.prepare("UPDATE purchase_requests SET buyer_user_id='buyer-role-peer' WHERE id=?").run(doc.id);
 assignStage('buy','another-buyer');
 assert.equal((await (await read()).json()).requests[0].buyerNotes,undefined);
 assignStage(null,'usr-milad-zamani');
 const ownerRequest=await (await read()).json();
 assert.equal(ownerRequest.requests[0].buyerNotes,undefined);
 assert.equal(ownerRequest.history.some(row=>row.action==='buyer-note'||row.comment===pendingNote),false);
});
test('manual waiting and actual writes enforce actor record role and assigned buyer while legacy payload remains compatible',async()=>{
 let doc=await buying(),items=stored(doc.id);for(const [id,stage] of [['usr-milad-zamani','decision'],['usr-ghavamzadeh','receive'],['someone',null]]){assignStage(stage,id);for(const action of ['await-confirmation','mark-purchased'])assert.equal((await post({action,id:doc.id,purchasedItems:[{lineId:items[0].lineId,quantity:2}]})).status,403);}
 assignStage('buy','usr-saghian');denied='purchase:record';assert.equal((await post({action:'await-confirmation',id:doc.id})).status,403);denied='';db.exec("UPDATE purchase_requests SET buyer_user_id='someone'");assert.equal((await post({action:'await-confirmation',id:doc.id})).status,409);
 doc=await buying();items=stored(doc.id);const r=await post({action:'mark-purchased',id:doc.id});assert.equal(r.status,200,await r.clone().text());assert.deepEqual(stored(doc.id),items);
});
test('manual waiting remains an open purchase for factory integrity without a new approval episode',async()=>{
 const doc=await buying(),before=db.prepare('SELECT approved_by_user_id,approved_at FROM purchase_requests WHERE id=?').get(doc.id);const r=await post({action:'await-confirmation',id:doc.id});assert.equal(r.status,200,await r.clone().text());const {openStateSql}=await import('../app/lib/factory-integrity.mjs');assert.equal(db.prepare('SELECT count(*) n FROM purchase_requests WHERE '+openStateSql('purchase')).get().n,1);assert.deepEqual(db.prepare('SELECT approved_by_user_id,approved_at FROM purchase_requests WHERE id=?').get(doc.id),before);assert.equal(db.prepare("SELECT count(*) n FROM purchase_request_history WHERE action='approve'").get().n,1);assert.equal((await post({action:'start-purchase',id:doc.id})).status,200);
});
test('create and editable pending requests cannot inject buyer actual metadata',async()=>{
 for(const patch of [{actualPurchaseVersion:1},{purchasedQuantity:3},{purchasedOrderQuantities:[]},{purchasedUnallocatedQuantity:1}]){fixture();let r=await post({action:'create',items:[{...line,...patch}]});assert.equal(r.status,400,await r.clone().text());assert.equal(n('purchase_requests'),0);const doc=await create(),before=stored(doc.id);r=await post({action:'edit-request',id:doc.id,items:[{...before[0],...patch}]});assert.equal(r.status,400,await r.clone().text());assert.deepEqual(stored(doc.id),before);}
});
test('versioned actual purchase readback rejects incomplete vector all zero or misplaced lifecycle metadata',async()=>{
 for(const mutate of [items=>{for(const key of ['actualPurchaseVersion','purchasedQuantity','purchasedOrderQuantities','purchasedUnallocatedQuantity'])delete items[1][key]},items=>{for(const item of items)item.purchasedQuantity=0},()=>db.exec("UPDATE purchase_requests SET status='pending'")]){const doc=await buying([{...line,quantity:10},{...line,catalogItemId:'D',itemName:'دیگر',quantity:2}]),items=stored(doc.id);let r=await post({action:'mark-purchased',id:doc.id,purchasedItems:items.map(item=>({lineId:item.lineId,quantity:1}))});assert.equal(r.status,200,await r.clone().text());const changed=stored(doc.id);mutate(changed);db.prepare('UPDATE purchase_requests SET items=? WHERE id=?').run(JSON.stringify(changed),doc.id);assignStage('decision','usr-milad-zamani',1,{record:1,edit:1});r=await api.GET(new Request('http://localhost/api/purchase-requests?requestId='+doc.id));assert.equal(r.status,409,await r.clone().text());}
});
test('purchase receipt cannot merge into a protected injection target and rejects a receipt linked after preflight',async()=>{
 for(const race of [false,true]){const doc=await purchased([{...line,quantity:2}]);db.exec("UPDATE warehouses SET code='WH-INJECTION' WHERE id='W';INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,unit,current_qty,lot_number) VALUES('INJOUT-WF','W','C','قطعه','عدد',8,'LOT-0');INSERT INTO workflow_records(id,form_type,plan_id,plan_code,work_order_code,work_date,product_name,total_count,accepted_count,created_by_user_id,created_by_name) VALUES('WF','injection','','','','1405/08/09','قطعه',8,8,'usr-arefnia','mock')");const link=()=>db.exec("INSERT INTO injection_output_receipts(workflow_record_id,warehouse_id,catalog_item_id,inventory_item_id,quantity,created_by_user_id,created_by_name) VALUES('WF','W','C','INJOUT-WF',8,'usr-arefnia','mock')");if(race)beforeCommit=link;else link();const operations=n('operation_requests'),history=n('purchase_request_history'),r=await receive(doc,[2]);assert.equal(r.status,409,await r.clone().text());assert.equal(db.prepare("SELECT current_qty FROM inventory_items WHERE id='INJOUT-WF'").get().current_qty,8);assert.equal(n('purchase_receipts'),0);assert.equal(n('purchase_receipt_lines'),0);assert.equal(n('inventory_movements'),0);assert.equal(n('operation_requests'),operations);assert.equal(n('purchase_request_history'),history);assert.equal(db.prepare('SELECT status FROM purchase_requests WHERE id=?').get(doc.id).status,'purchased');}
});
test('purchase receipts still credit ordinary legacy injection stock and create separate unprotected rows',async()=>{
 for(const existing of [false,true]){const doc=await purchased([{...line,quantity:2}]);db.exec("UPDATE warehouses SET code='WH-INJECTION' WHERE id='W'");if(existing)db.exec("INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,unit,current_qty,lot_number) VALUES('LEGACY','W','C','قطعه','عدد',8,'LOT-0')");const r=await receive(doc,[2]);assert.equal(r.status,200,await r.clone().text());assert.equal((await r.json()).purchaseRequest.status,'received');assert.equal(db.prepare("SELECT current_qty FROM inventory_items WHERE warehouse_id='W'").get().current_qty,existing?10:2);assert.equal(n('inventory_movements'),1);}
});

test('an approved decision remains a reminder episode after the approver changes role',async()=>{
 fixture();const doc=await create();
 actor={id:'former-manager',displayName:'fixture',roleTitle:'مدیر کارخانه'};assignStage('decision',actor.id);
 db.prepare('INSERT INTO factory_users(id,username,display_name,role_title) VALUES(?,?,?,?)').run(actor.id,actor.id,'fixture',actor.roleTitle);
 const response=await post({action:'approve',id:doc.id});assert.equal(response.status,200,await response.text());
 db.prepare("UPDATE factory_users SET role_title='former-role',is_active=0 WHERE id=?").run(actor.id);
 const {purchaseStageEpisodeSql}=await import('../db/purchase-stage-reminders.mjs');
 const read=()=>db.prepare('SELECT ('+purchaseStageEpisodeSql+') AS episode FROM purchase_requests p WHERE id=?').get(doc.id).episode;
 const history=db.prepare("SELECT id FROM purchase_request_history WHERE purchase_request_id=? AND action='approve'").get(doc.id).id;
 assert.equal(read(),history);
 db.prepare("UPDATE purchase_request_history SET after_data=json_remove(after_data,'$.decisionAuthorized') WHERE id=?").run(history);
 assert.equal(read(),history,'existing approvals can use their matching operation receipt');
 db.prepare("UPDATE purchase_request_history SET created_by_user_id='unrelated' WHERE id=?").run(history);
 assert.equal(read(),null);
});

test('purchase approval retains an unknown SMS receipt and never resends on request replay',async()=>{
 fixture();const doc=await create();
 db.prepare('INSERT INTO factory_users(id,username,display_name,role_title,mobile) VALUES(?,?,?,?,?)').run('usr-saghian','buyer','buyer','خرید','fixture');
 let calls=0;globalThis.__shortagePurchase.sendSms=async()=>{calls++;throw Error('synthetic timeout');};
 try {
  const key=crypto.randomUUID(),body={action:'approve',id:doc.id};
  const result=await post(body,key);assert.equal(result.status,200);assert.equal((await result.json()).smsStatus,'unknown');
  const sms=db.prepare("SELECT comment,after_data FROM purchase_request_history WHERE purchase_request_id=? AND action='sms_buyer'").get(doc.id);
  assert.equal(JSON.parse(sms.after_data).outcome,'unknown');assert.match(sms.comment,/نامشخص/);
  const replay=await post(body,key);assert.equal(replay.status,200);assert.equal(calls,1);
 }finally{delete globalThis.__shortagePurchase.sendSms;}
});

async function openHundred() {
 const {id,requestNo}=await buying([{...line,quantity:100}]);
 const [{lineId}]=stored(id);
 const purchase=await post({action:'mark-purchased',id,purchasedItems:[{lineId,quantity:100,unit:line.unit}]});
 assert.equal(purchase.status,200,await purchase.clone().text());
 assignStage('receive','usr-ghavamzadeh');
 const delivery=(quantity,remaining,lotNumber,invoiceNo)=>({
  action:'mark-received',id,invoiceNo,
  receiptLines:[{lineId,quantity,lotNumber,unit:line.unit,expectedRemainingQuantityText:String(remaining)}],
 });
 return {id,requestNo,lineId,delivery};
}

test('receipt trace: actual purchase cannot reinterpret packages as individual pieces',async()=>{
 const {id}=await buying();
 const original=stored(id);
 const response=await post({action:'mark-purchased',id,purchasedItems:[{lineId:original[0].lineId,quantity:2,unit:'بسته'}]});
 assert.equal(response.status,409);
 assert.match((await response.json()).error,/واحد/);
 assert.deepEqual(stored(id),original);
 assert.equal(db.prepare('SELECT status FROM purchase_requests WHERE id=?').get(id).status,'purchasing');
});

test('receipt trace: explicitly inconsistent unit is never converted or added to stock',async()=>{
 const {delivery}=await openHundred();
 const payload=delivery(2,100,'A','001');
 payload.receiptLines[0].unit='بسته';
 const response=await post(payload);
 assert.equal(response.status,409);
 assert.match((await response.json()).error,/واحد/);
 for(const table of ['purchase_receipts','purchase_receipt_lines','inventory_movements','inventory_items'])assert.equal(n(table),0);
});

test('receipt trace: stale 100 after 40 is rejected, deliberately receiving 61 against refreshed 60 records one extra',async()=>{
 const {delivery}=await openHundred();
 const stale=delivery(100,100,'B','002');
 assert.equal((await post(delivery(40,100,'A','001'))).status,200);
 const snapshot=()=>['purchase_receipts','purchase_receipt_lines','inventory_movements','inventory_items','purchase_request_history','operation_requests']
  .map(table=>db.prepare('SELECT * FROM '+table+' ORDER BY rowid').all());
 const before=snapshot();
 const response=await post(stale);
 assert.equal(response.status,409);
 assert.equal(response.headers.get('Idempotency-Status'),'rejected');
 assert.match((await response.json()).error,/مانده/);
 assert.deepEqual(snapshot(),before);
 const corrected=await post(delivery(61,60,'B','002'));
 assert.equal(corrected.status,200);
 const {purchaseRequest,receipt}=await corrected.json();
 assert.equal(receipt.lines[0].overageQuantityText,'1');
 assert.equal(purchaseRequest.receiptState.lines[0].remainingQuantity,0);
 assert.equal(db.prepare('SELECT SUM(current_qty) AS qty FROM inventory_items').get().qty,101);
});

test('receipt trace: 40 plus 35 plus competing final 25, replay, same-name stock, history and invoice per lot',async()=>{
 const {delivery,id,lineId,requestNo}=await openHundred();
 const original=stored(id);
 db.exec("INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,unit,lot_number,current_qty) VALUES('OTHER','W','D','قطعه','عدد','A',7)");
 const first=delivery(40,100,'A','001'),second=delivery(35,60,'B','002'),last=delivery(25,25,'A','003');
 assignStage('buy','usr-saghian');
 assert.equal((await post(first)).status,403);
 assignStage('receive','usr-ghavamzadeh');
 assert.equal((await api.POST(new Request('http://localhost/api/purchase-requests',{method:'POST',body:JSON.stringify(first)}))).status,400);
 assert.equal(n('inventory_movements'),0);
 assert.equal((await post(first)).status,200);
 const progress=await post(second);
 assert.equal(progress.status,200);
 const partial=(await progress.json()).purchaseRequest.receiptState.lines[0];
 assert.deepEqual([partial.orderedQuantity,partial.purchasedQuantity,partial.receivedQuantity,partial.remainingQuantity],[100,100,75,25]);
 const attempts=await Promise.all([post(last),post(last)]);
 assert.deepEqual(attempts.map(r=>r.status).sort(),[200,409]);
 const accepted=attempts.find(r=>r.ok);
 const key=accepted.headers.get('Idempotency-Key');
 assert.equal(accepted.headers.get('Idempotency-Status'),'committed');
 const {receipt,purchaseRequest}=await accepted.json();
 const final=purchaseRequest.receiptState.lines[0];
 assert.deepEqual([final.orderedQuantity,final.purchasedQuantity,final.receivedQuantity,final.remainingQuantity],[100,100,100,0]);
 assert.equal(purchaseRequest.status,'received');
 const replay=await post(last,key);
 assert.equal(replay.headers.get('Idempotency-Status'),'replayed');
 assert.equal((await replay.json()).receipt.id,receipt.id);
 assert.equal((await post({...last,invoiceNo:'004'},key)).status,409);
 assert.equal((await post(last)).status,409);
 assignStage('receive','usr-ghavamzadeh',0);
 assert.equal((await post(last,key)).status,403);
 assignStage('buy','usr-saghian');
 const reverse=await api.GET(new Request('http://localhost/api/purchase-requests?movementId='+receipt.lines[0].movementId));
 assert.equal(reverse.status,200);
 const {requests}=await reverse.json();
 assert.deepEqual(requests.map(r=>r.id),[id]);
 const receipts=requests[0].receiptState.receipts;
 assert.deepEqual(receipts.map(r=>r.invoiceNo),['001','002','003']);
 assert.deepEqual(stored(id),original);
 assert.equal(n('inventory_movements'),3);
 assert.equal(n('purchase_receipt_lines'),3);
 const history=db.prepare("SELECT comment,created_by_user_id FROM purchase_request_history WHERE action='mark-received' ORDER BY rowid").all();
 assert.equal(history.length,3);
 for(const [index,r] of receipts.entries()){
  assert.ok(history[index].comment.includes(r.receiptNo));
  assert.equal(history[index].created_by_user_id,'usr-ghavamzadeh');
  const [detail]=r.lines;
  assert.equal(detail.requestLineId,lineId);
  const movement=db.prepare('SELECT * FROM inventory_movements WHERE id=?').get(detail.movementId);
  assert.deepEqual([movement.warehouse_id,detail.warehouseId,detail.catalogItemId],[line.warehouseId,line.warehouseId,line.catalogItemId]);
  assert.deepEqual([movement.reference_no,movement.invoice_no,movement.item_id,movement.requester_user_id],
   [requestNo,r.invoiceNo,detail.inventoryItemId,original[0].requesterUserId]);
  assert.deepEqual([movement.movement_type,movement.quantity,movement.unit,movement.lot_number],
   ['in',[40,35,25][index],line.unit,['A','B','A'][index]]);
 }
 const stock=db.prepare('SELECT catalog_item_id,lot_number,current_qty FROM inventory_items ORDER BY catalog_item_id,lot_number').all();
 assert.deepEqual(stock.map(row=>Object.values(row)),[['C','A',65],['C','B',35],['D','A',7]]);
});
