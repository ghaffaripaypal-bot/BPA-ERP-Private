import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
import ts from 'typescript';
const root=new URL('../',import.meta.url),data=s=>'data:text/javascript;base64,'+Buffer.from(s).toString('base64');let db,actor,denied='',beforeCommit,batchTail=Promise.resolve();
const adapter={prepare(sql){let args=[];return{sql,bind(...v){args=v;return this},async first(){return db.prepare(sql).get(...args)||null},async all(){return{results:db.prepare(sql).all(...args)}},async run(){return db.prepare(sql).run(...args)}}},async batch(ss){const prior=batchTail;let release;batchTail=new Promise(r=>{release=r});await prior;try{if(beforeCommit&&ss.some(s=>s.sql.includes('INSERT INTO operation_requests'))){let f=beforeCommit;beforeCommit=null;f()}db.exec('BEGIN');try{let out=[];for(const s of ss)out.push(await (/^\s*(SELECT|PRAGMA)/.test(s.sql)?s.all():s.run()));db.exec('COMMIT');return out}catch(e){db.exec('ROLLBACK');throw e}}finally{release()}}};
const fixtureStages=new Map([['usr-milad-zamani','decision'],['usr-saghian','buy'],['usr-ghavamzadeh','receive'],['usr-buyer-two','buy']]);
globalThis.__shortagePurchase={adapter,stageRows:id=>id==='usr-milad-zamani'?[{viewId:'purchase',canView:1},{viewId:'purchase:decision',canView:1}]:fixtureStages.has(id)?[{viewId:'purchase:'+fixtureStages.get(id),canView:1}]:[],get actor(){
 const stage=fixtureStages.get(actor?.id);
 return actor?{...actor,accessResolved:true,permissions:stage?[{viewId:'purchase:'+stage,canView:1}]:[]}:null;
},allow:(v,a)=>!(Array.isArray(denied)?denied.includes(`${v}:${a}`):`${v}:${a}`===denied)};
const auth=data(`export const requireSessionUser=async()=>{if(!globalThis.__shortagePurchase.actor)throw Error('AUTH_REQUIRED');return globalThis.__shortagePurchase.actor};export const hasRolePermission=async(u,v,a)=>globalThis.__shortagePurchase.allow(v,a);export const requireRolePermission=async(u,v,a)=>{if(!globalThis.__shortagePurchase.allow(v,a))throw Error('ROLE_PERMISSION_DENIED')};export const permissionsForUser=async u=>globalThis.__shortagePurchase.stageRows(u.id);export const canCreatePurchaseRequest=()=>true;export const isProductionManager=u=>u.id==='usr-milad-zamani'||u.roleTitle.includes('مدیر تولید');export const isPurchaser=u=>u.id==='usr-saghian';export const isPurchaseWarehouseReceiver=u=>u.id==='usr-ghavamzadeh';`);
const scope=data(ts.transpileModule(readFileSync(new URL('db/purchase-access.ts',root),'utf8').replace("'./auth'",JSON.stringify(auth)),{compilerOptions:{module:ts.ModuleKind.ESNext}}).outputText);
async function load(path){let s=readFileSync(new URL(path,root),'utf8').replace(/(['"])cloudflare:workers\1/,JSON.stringify(data('export const env={}'))).replace(/(['"])\.\.\/\.\.\/\.\.\/db\/auth\1/,JSON.stringify(auth)).replace(/(['"])\.\.\/\.\.\/\.\.\/db\/purchase-access\1/,JSON.stringify(scope)).replace(/(['"])\.\.\/\.\.\/\.\.\/db(?:\/runtime-schema)?\1/,JSON.stringify(data('export const getD1=()=>globalThis.__shortagePurchase.adapter;export const getRuntimeD1=getD1;export const runtimeSchemaErrorMessage=()=>null;'))).replace(/(['"])\.\.\/\.\.\/\.\.\/db\/files\1/,JSON.stringify(data('export const storePrivateAttachment=async(c,n,t,d)=>d;'))).replace(/(['"])\.\.\/\.\.\/\.\.\/db\/sms\1/,JSON.stringify(data('export const sendWorkflowSms=async(mobile,message,kind)=>{(globalThis.__shortagePurchase.sms??=[]).push({mobile,kind});return {sent:false,reason:"test"}};export const workflowSmsDateTime=()=>"test";'))).replace(/(['"])(\.\.\/\.\.\/lib\/[^'"\n]+\.mjs)\1/g,(_,q,p)=>JSON.stringify(new URL(p,new URL(path,root)).href));return import(data(ts.transpileModule(s,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText))}
// Explicit test-only authenticated actor; no session or original data is used.
const api=await load('app/api/purchase-requests/route.ts');
function fixture(){db?.close();db=new DatabaseSync(':memory:');for(const f of readdirSync(new URL('drizzle/',root)).filter(f=>/^\d{4}_.+\.sql$/.test(f)).sort())db.exec(readFileSync(new URL('drizzle/'+f,root),'utf8'));db.exec(`INSERT INTO warehouses(id,code,name) VALUES('W','W','انبار');INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES('C','EC1','قطعه','عدد'),('D','EC2','دیگر','عدد');`);actor={id:'usr-milad-zamani',displayName:'test manager (mock authenticated)',roleTitle:'مدیر تولید'};denied='';beforeCommit=null}
const line={catalogItemId:'C',itemName:'قطعه',unit:'عدد',quantity:2,warehouseId:'W'};
const post=(payload,key=crypto.randomUUID())=>api.POST(new Request('http://localhost/api/purchase-requests',{method:'POST',headers:{'Idempotency-Key':key},body:JSON.stringify(payload)}));
async function create(items=[line],key){const r=await post({action:'create',items},key);assert.equal(r.status,201,await r.clone().text());return (await r.json()).purchaseRequest}
const stored=id=>JSON.parse(db.prepare('SELECT items FROM purchase_requests WHERE id=?').get(id).items);

async function purchased(items=[{...line,quantity:.3},{...line,catalogItemId:'D',itemName:'دیگر',quantity:2}]){fixture();let doc;
 if(items.some(item=>!item.catalogItemId||['عدد','کارتن','بسته','ست'].includes(item.unit)&&!Number.isInteger(item.quantity))){
  // Historical text/fractional-count originals are DB fixtures, not new CREATE requests.
  const id='OLD-'+crypto.randomUUID(),originals=items.map(item=>({...item,lineId:crypto.randomUUID(),...(item.catalogItemId?{itemCode:item.catalogItemId==='C'?'EC1':'EC2',snapshotVersion:1}:{})}));
  db.prepare('INSERT INTO purchase_requests(id,request_no,subject,items,receipt_tracking_version,requested_by_user_id,requested_by_name) VALUES(?,?,?,?,1,?,?)').run(id,id,'historical fixture',JSON.stringify(originals),actor.id,actor.displayName);doc={id,requestNo:id};
 }else doc=await create(items);
 db.prepare("UPDATE purchase_requests SET status='purchased',buyer_user_id='usr-saghian',buyer_name='mock buyer' WHERE id=?").run(doc.id);actor.id='usr-ghavamzadeh';return doc}
const receive=(doc,values,key)=>post({action:'mark-received',id:doc.id,receiptLines:stored(doc.id).map((item,i)=>({lineId:item.lineId||`legacy:${i}`,quantity:values[i]??0,lotNumber:'LOT-'+i}))},key);
const n=t=>db.prepare(`SELECT COUNT(*) n FROM ${t}`).get().n;

test('assigned buyer saves and revises each receipt discrepancy without changing the purchase or stock', async () => {
 const doc = await purchased([{...line, quantity:10},{...line,catalogItemId:'D',itemName:'دیگر'}]);
 const items = stored(doc.id);
 items[0] = {...items[0],actualPurchaseVersion:1,purchasedQuantity:5,purchasedOrderQuantities:[],purchasedUnallocatedQuantity:0};
 items[1] = {...items[1],actualPurchaseVersion:1,purchasedQuantity:2,purchasedOrderQuantities:[],purchasedUnallocatedQuantity:0};
 db.prepare('UPDATE purchase_requests SET items=? WHERE id=?').run(JSON.stringify(items),doc.id);
 const firstResponse = await receive(doc,[2,0]);
 assert.equal(firstResponse.status,200,await firstResponse.clone().text());
 const {receipt:first} = await firstResponse.json();
 const secondResponse = await receive(doc,[4,2]);
 assert.equal(secondResponse.status,200,await secondResponse.clone().text());
 const {receipt:second} = await secondResponse.json();
 const physical = () => ['purchase_requests','purchase_receipts','purchase_receipt_lines','inventory_items','inventory_movements','user_notifications']
  .map(table=>db.prepare(`SELECT * FROM ${table} ORDER BY id`).all());
 const before = physical(), smsBefore = globalThis.__shortagePurchase.sms?.length;
 const get = async (id=doc.id) => {
  const response = await api.GET(new Request('http://localhost/api/purchase-requests?requestId='+id));
  assert.equal(response.status,200,await response.clone().text());
  return response.json();
 };
 const payload = {action:'receipt-discrepancy-note',id:doc.id,receiptId:first.id,lineId:items[0].lineId,revision:0,comment:'  بخشی از سفارش تحویل شد.  '};
 assert.equal((await post(payload)).status,403);
 actor.id='usr-buyer-two';
 assert.equal((await post(payload)).status,403);
 assert.ok((await get()).requests[0].receiptState.receipts.every(row=>!row.discrepancies));
 actor.id='usr-saghian';
 const firstRead = (await get()).requests[0].receiptState.receipts;
 assert.deepEqual(firstRead.map(receipt=>receipt.discrepancies.map(({lineId,purchasedQuantityText,receiptQuantityText,receivedQuantityText,differenceText,unit})=>
  [lineId,purchasedQuantityText,receiptQuantityText,receivedQuantityText,differenceText,unit])),[
  [[items[0].lineId,'5','2','2','-3','عدد'],[items[1].lineId,'2','0','0','-2','عدد']],
  [[items[0].lineId,'5','4','6','1','عدد']],
 ]);
 denied='purchase:buy:view';
 assert.equal((await post(payload)).status,403);
 denied='';
 assert.equal((await post({...payload,comment:'  '})).status,400);
 assert.equal((await post({...payload,receiptId:second.id,lineId:items[1].lineId})).status,409);
 assert.equal((await post({...payload,receiptId:'wrong-receipt'})).status,404);
 const key = crypto.randomUUID();
 let response = await post(payload,key);
 assert.equal(response.status,200,await response.clone().text());
 response=await post(payload,key);
 assert.equal(response.headers.get('Idempotency-Status'),'replayed');
 assert.equal((await response.json()).purchaseRequest.receiptState.receipts[0].discrepancies[0].note.comment,'بخشی از سفارش تحویل شد.');
 response=await post({...payload,receiptId:second.id,comment:'یک عدد اضافه رسید.'});
 assert.equal(response.status,200,await response.clone().text());
 const edits=await Promise.all(['پیگیری با فروشنده','اصلاح هم‌زمان'].map(comment=>post({...payload,revision:1,comment})));
 assert.deepEqual(edits.map(result=>result.status).sort(),[200,409]);
 const winner=await edits.find(result=>result.ok).json();
 const latest=await get();
 const receipts=latest.requests[0].receiptState.receipts;
 assert.equal(receipts[0].discrepancies[0].note.revision,2);
 assert.equal(receipts[0].discrepancies[0].note.comment,winner.purchaseRequest.receiptState.receipts[0].discrepancies[0].note.comment);
 assert.equal(receipts[0].discrepancies[1].note,null);
 assert.equal(receipts[1].discrepancies[0].note.comment,'یک عدد اضافه رسید.');
 const history=db.prepare("SELECT comment,created_by_user_id,before_data,after_data FROM purchase_request_history WHERE action='receipt-discrepancy-note' ORDER BY rowid").all();
 assert.deepEqual(history.map(entry=>[entry.created_by_user_id,JSON.parse(entry.after_data).receiptId]),[
  ['usr-saghian',first.id],['usr-saghian',second.id],['usr-saghian',first.id],
 ]);
 assert.equal(JSON.parse(history[2].before_data).comment,history[0].comment);
 assert.ok(!latest.history.some(event=>event.action==='receipt-discrepancy-note'));
 assert.deepEqual(physical(),before);
 assert.equal(globalThis.__shortagePurchase.sms?.length,smsBefore);
 actor.id='usr-ghavamzadeh';
 assert.ok((await get()).requests[0].receiptState.receipts.every(row=>!row.discrepancies));
 actor.id='usr-saghian';
 db.prepare(`INSERT INTO purchase_requests(id,request_no,status,subject,items,buyer_user_id,requested_by_user_id,requested_by_name)
  VALUES('OLD-NOTE','OLD-NOTE','received','آزمون',?,'usr-saghian','TEST','آزمون')`).run(JSON.stringify([{...line,lineId:'OLD-LINE'}]));
 const legacy=(await get('OLD-NOTE')).requests[0];
 assert.equal(legacy.receiptState.tracking,'legacy_unlinked');
 assert.deepEqual(legacy.receiptState.receipts,[]);
 assert.equal((await post({...payload,id:legacy.id})).status,404);
});

test('WH-CONS only: mixed purchase needs raw Lot, preserves earlier Lot and posts blank-Lot overage once',async()=>{
 const doc=await purchased([line,{...line,catalogItemId:'D',itemName:'دیگر'}]);
 db.exec(`INSERT INTO warehouses(id,code,name) VALUES('CONSUMABLES','WH-CONS','مصرفی');
 INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,unit,current_qty) VALUES('PROTECTED','CONSUMABLES','C','قطعه','عدد',40);
 INSERT INTO audit_events(id,area,action,entity_type,entity_id,summary,created_by_user_id,created_by_name)
 VALUES('RETURN','injection','confirm_report_return','workflow','TEST-ORIGIN','دفتر منشأ','TEST','آزمون');
 INSERT INTO injection_return_stock_origins(item_id,return_audit_id) VALUES('PROTECTED','RETURN');`);
 const original=stored(doc.id);original[0].warehouseId='CONSUMABLES';
 db.prepare('UPDATE purchase_requests SET items=? WHERE id=?').run(JSON.stringify(original),doc.id);
 const prior=await post({action:'mark-received',id:doc.id,receiptLines:[{lineId:original[0].lineId,quantity:1,lotNumber:'HISTORICAL-CONS-LOT'}]});
 assert.equal(prior.status,200,await prior.clone().text());
 const historical=db.prepare('SELECT * FROM purchase_receipt_lines').get();
 const payload={action:'mark-received',id:doc.id,receiptLines:[
  {lineId:original[0].lineId,quantity:3},{lineId:original[1].lineId,quantity:2,warehouseCode:'WH-CONS'},
 ]};
 const missing=await post(payload);
 assert.equal(missing.status,400);
 assert.match((await missing.json()).error,/Lot.*دیگر/);
 assert.equal(n('purchase_receipt_lines'),1);
 assert.equal(n('inventory_movements'),1);
 payload.receiptLines[1].lotNumber='RAW-LOT';
 actor.id='usr-saghian';
 assert.equal((await post(payload)).status,403);
 actor.id='usr-ghavamzadeh';
 beforeCommit=()=>db.exec("UPDATE warehouses SET code='CHANGED' WHERE id='CONSUMABLES'");
 assert.equal((await post(payload)).status,409);
 assert.equal(n('inventory_movements'),1);
 db.exec("UPDATE warehouses SET code='WH-CONS' WHERE id='CONSUMABLES'");
 const key=crypto.randomUUID(),result=await post(payload,key);
 assert.equal(result.status,200,await result.clone().text());
 assert.equal((await post(payload,key)).status,200);
 assert.equal(n('purchase_receipts'),2);
 assert.equal(n('inventory_movements'),3);
 assert.deepEqual(db.prepare('SELECT * FROM purchase_receipt_lines WHERE id=?').get(historical.id),historical);
 assert.deepEqual(db.prepare('SELECT warehouse_id,lot_number,quantity,overage_quantity_text FROM purchase_receipt_lines ORDER BY rowid').all().map(r=>[r.warehouse_id,r.lot_number,r.quantity,r.overage_quantity_text]),[
  ['CONSUMABLES','HISTORICAL-CONS-LOT',1,'0'],['CONSUMABLES','',3,'2'],['W','RAW-LOT',2,'0'],
 ]);
 assert.deepEqual(db.prepare("SELECT lot_number,current_qty FROM inventory_items WHERE id<>'PROTECTED' ORDER BY lot_number").all().map(r=>[r.lot_number,r.current_qty]),[['',3],['HISTORICAL-CONS-LOT',1],['RAW-LOT',2]]);
 assert.equal(db.prepare("SELECT current_qty FROM inventory_items WHERE id='PROTECTED'").get().current_qty,40);
 assert.equal(db.prepare("SELECT return_audit_id FROM injection_return_stock_origins WHERE item_id='PROTECTED'").get().return_audit_id,'RETURN');
 const blank=db.prepare("SELECT * FROM purchase_receipt_lines WHERE lot_number=''").get();
 const proof=db.prepare("SELECT * FROM audit_events WHERE action='receipt_lot_exemption'").all();
 assert.equal(proof.length,1);
 assert.equal(proof[0].created_by_user_id,'usr-ghavamzadeh');
 assert.deepEqual(JSON.parse(proof[0].after_data),{
  warehouseCode:'WH-CONS',lineId:blank.id,requestLineId:blank.request_line_id,receiptId:blank.receipt_id,
  requestId:doc.id,warehouseId:'CONSUMABLES',inventoryItemId:blank.inventory_item_id,movementId:blank.movement_id,quantityText:'3',
 });
 assert.deepEqual(stored(doc.id),original);
});

test('PUR08 server archive uses terminal statuses after complete receipt and never rewrites legacy purchases',async()=>{
 const doc=await purchased([{...line,quantity:2}]);
 let response=await receive(doc,[1]);assert.equal(response.status,200);assert.equal((await response.json()).purchaseRequest.status,'partially_received');
 actor.id='usr-milad-zamani';
 let body=await (await api.GET(new Request('http://localhost/api/purchase-requests?section=history'))).json();assert.equal(body.requests.length,0);
 actor.id='usr-ghavamzadeh';response=await receive(doc,[1]);assert.equal(response.status,200);assert.equal((await response.json()).purchaseRequest.status,'received');
 actor.id='usr-milad-zamani';
 for(const status of ['purchased','rejected','cancelled','approved','pending'])db.prepare("INSERT INTO purchase_requests(id,request_no,status,subject,items,requested_by_user_id,requested_by_name,received_at) VALUES(?,?,?,'old request',?,'usr-saghian','owner','old date without linked receipt')").run(status,status,status,JSON.stringify([{itemName:'old text',unit:'عدد',quantity:2,warehouseId:'W'}]));
 const before=JSON.stringify(db.prepare('SELECT * FROM purchase_requests ORDER BY id').all());
 for(const paged of ['', '&pageSize=20']){
  body=await (await api.GET(new Request('http://localhost/api/purchase-requests?section=history'+paged))).json();assert.deepEqual(body.requests.map(row=>row.status).sort(),['cancelled','received','rejected']);
  body=await (await api.GET(new Request('http://localhost/api/purchase-requests?section=requests'+paged))).json();assert.deepEqual(body.requests.map(row=>row.status).sort(),['approved','pending','purchased']);
 }
 actor.id='usr-saghian';const previousAllow=globalThis.__shortagePurchase.allow;
 globalThis.__shortagePurchase.allow=(view,action)=>view!=='purchase'||!['edit','approve'].includes(action);
 try{
  body=await (await api.GET(new Request('http://localhost/api/purchase-requests?section=history'))).json();assert.deepEqual(body.requests.map(row=>row.status).sort(),['cancelled','received','rejected']);
  db.prepare("UPDATE purchase_requests SET requested_by_user_id='private-owner' WHERE status IN ('cancelled','rejected')").run();
  body=await (await api.GET(new Request('http://localhost/api/purchase-requests?section=history'))).json();assert.deepEqual(body.requests.map(row=>row.status),['received']);
  db.prepare("UPDATE purchase_requests SET requested_by_user_id='usr-saghian' WHERE status IN ('cancelled','rejected')").run();
 }finally{globalThis.__shortagePurchase.allow=previousAllow;}
 assert.equal(JSON.stringify(db.prepare('SELECT * FROM purchase_requests ORDER BY id').all()),before);
});

test('two partial receipts and completion keep original quantities and replay the exact immutable first receipt',async()=>{
 const doc=await purchased(),original=stored(doc.id),key=crypto.randomUUID();
 let r=await receive(doc,[.1,0],key);assert.equal(r.status,200,await r.clone().text());const first=await r.json();assert.equal(first.purchaseRequest.status,'partially_received');assert.ok(first.receipt?.id);assert.equal(first.receipt.lines.length,1);assert.equal(first.receipt.lines[0].quantity,.1);assert.equal(first.purchaseRequest.receivedAt,'');
 r=await receive(doc,[.2,.5]);assert.equal(r.status,200,await r.clone().text());const second=await r.json();assert.equal(second.purchaseRequest.status,'partially_received');assert.equal(second.purchaseRequest.receiptState.lines[0].receivedQuantity,.3);assert.equal(second.purchaseRequest.receiptState.lines[0].remainingQuantity,0);
 r=await receive(doc,[0,1.5]);assert.equal(r.status,200,await r.clone().text());const final=await r.json();assert.equal(final.purchaseRequest.status,'received');assert.ok(final.purchaseRequest.receivedAt);assert.equal(n('purchase_receipts'),3);assert.equal(n('purchase_receipt_lines'),4);assert.equal(n('inventory_movements'),4);assert.deepEqual(stored(doc.id),original);
 const quantities=db.prepare('SELECT catalog_item_id,current_qty FROM inventory_items ORDER BY catalog_item_id').all();assert.deepEqual(quantities.map(i=>i.current_qty),[.3,2]);
 r=await receive(doc,[.1,0],key);assert.equal(r.status,200,await r.clone().text());const replay=await r.json();assert.equal(r.headers.get('Idempotency-Status'),'replayed');assert.equal(replay.receipt.id,first.receipt.id);assert.equal(replay.smsStatus,'not_requested');assert.equal(replay.receipt.lines[0].movementId,first.receipt.lines[0].movementId);assert.equal(n('purchase_receipts'),3);assert.equal(n('inventory_movements'),4);
 const read=await api.GET(new Request('http://localhost/api/purchase-requests?requestId='+doc.id)),data=await read.json();assert.equal(data.requests[0].receiptState.receipts.length,3);assert.equal(data.requests[0].receiptTrackingVersion,1);
});

test('invoice numbers stay with their own receipt without changing its stock movement or replay', async () => {
 const doc = await purchased([{...line, quantity: 3}]);
 const original = stored(doc.id);
 const payload = {
  action: 'mark-received',
  id: doc.id,
  receiptLines: [{lineId: original[0].lineId, quantity: 1, lotNumber: 'LOT-A'}],
  invoiceNo: ' 00127-A ',
 };
 const key = crypto.randomUUID();

 denied = 'purchase:record';
 assert.equal((await post(payload, key)).status, 403);
 denied = '';
 assert.equal((await post({...payload, invoiceNo: 127})).status, 400);
 assert.equal(n('purchase_receipts'), 0);

 let response = await post(payload, key);
 assert.equal(response.status, 200, await response.clone().text());
 const first = await response.json();
 assert.equal(first.receipt.invoiceNo, '00127-A');
 assert.equal(first.purchaseRequest.receiptState.lines[0].remainingQuantity, 2);

 response = await post({...payload, invoiceNo: '۰۰۲۳/ب', receiptLines: [{...payload.receiptLines[0], lotNumber: 'LOT-B'}]});
 assert.equal(response.status, 200, await response.clone().text());
 const second = await response.json();
 assert.equal(second.purchaseRequest.receiptState.lines[0].remainingQuantity, 1);
 const third = await (await receive(doc, [1])).json();
 assert.equal(third.purchaseRequest.status, 'received');

 response = await post(payload, key);
 assert.equal(response.headers.get('Idempotency-Status'), 'replayed');
 assert.deepEqual((await response.json()).receipt, first.receipt);
 assert.equal((await post({...payload, invoiceNo: 'another invoice'}, key)).status, 409);

 actor.id = 'usr-unrelated';
 denied = 'purchase:view';
 response = await api.GET(new Request('http://localhost/api/purchase-requests?requestId=' + doc.id));
 assert.equal(response.status, 403);
 actor.id = 'usr-ghavamzadeh';
 denied = '';
 response = await api.GET(new Request('http://localhost/api/purchase-requests?requestId=' + doc.id));
 assert.equal(response.status, 200, await response.clone().text());
 const {requests: [readback]} = await response.json();
 const byId = new Map(readback.receiptState.receipts.map(receipt => [receipt.id, receipt]));
 for (const [result, invoiceNo] of [[first, '00127-A'], [second, '۰۰۲۳/ب'], [third, '']]) {
  const receipt = byId.get(result.receipt.id);
  assert.equal(receipt.invoiceNo, invoiceNo);
  assert.equal(receipt.receiptNo, result.receipt.receiptNo);
  const movement = db.prepare('SELECT movement_type, reference_no, lot_number, quantity, unit FROM inventory_movements WHERE id=?').get(receipt.lines[0].movementId);
  assert.deepEqual({...movement}, {movement_type: 'in', reference_no: doc.requestNo, lot_number: receipt.lines[0].lotNumber, quantity: 1, unit: line.unit});
 }
 assert.equal(n('purchase_receipts'), 3);
 assert.equal(n('inventory_movements'), 3);
 assert.equal(db.prepare('SELECT SUM(current_qty) AS qty FROM inventory_items').get().qty, 3);
 assert.deepEqual(stored(doc.id), original);
});

test('an authorized receiver can book two against one and the active buyer gets one discrepancy notification',async()=>{
 const doc=await purchased([{...line,quantity:1},{...line,catalogItemId:'D',itemName:'دیگر',quantity:1}]);
 db.exec("INSERT INTO factory_users(id,username,display_name,role_title) VALUES('usr-saghian','buyer','buyer','buyer')");
 const original=stored(doc.id),key=crypto.randomUUID();
 const response=await receive(doc,[2,0],key);
 assert.equal(response.status,200,await response.clone().text());
 const {purchaseRequest,receipt}=await response.json();
 assert.equal(purchaseRequest.status,'partially_received');
 assert.equal(receipt.lines[0].quantity,2);
 assert.equal(receipt.lines[0].overageQuantityText,'1');
 assert.equal(purchaseRequest.receiptState.lines[0].remainingQuantity,0);
 assert.equal(purchaseRequest.receiptState.lines[1].remainingQuantity,1);
 assert.deepEqual(stored(doc.id),original);
 assert.equal(db.prepare('SELECT current_qty FROM inventory_items').get().current_qty,2);
 assert.equal(db.prepare('SELECT quantity FROM inventory_movements').get().quantity,2);
 const notified=()=>db.prepare("SELECT user_id,detail,dedupe_key FROM user_notifications WHERE dedupe_key LIKE 'purchase-receipt-discrepancy:%'").all();
 assert.deepEqual(notified().map(n=>n.user_id),['usr-saghian']);
 assert.match(notified()[0].detail,/قطعه/);
 assert.match(notified()[0].detail,/دیگر/);
 const {purchaseRecordIdFromNotificationKey}=await import('../app/lib/notification-target.mjs');
 assert.equal(purchaseRecordIdFromNotificationKey(notified()[0].dedupe_key,'usr-saghian'),doc.id);
 assert.equal(purchaseRecordIdFromNotificationKey(notified()[0].dedupe_key,'other'),'');
 const replay=await receive(doc,[2,0],key);
 assert.equal(replay.status,200);
 assert.equal(replay.headers.get('Idempotency-Status'),'replayed');
 assert.equal(notified().length,1);
 assert.equal(n('inventory_movements'),1);
 const exact=await receive(doc,[0,1]);
 assert.equal(exact.status,200,await exact.clone().text());
 assert.equal((await exact.json()).purchaseRequest.status,'received');
 assert.equal(notified().length,1);
});

test('completed physical receipts notify Saghian about original shortages and bought-zero omitted lines once',async()=>{
 const doc=await purchased([{...line,quantity:3},{...line,catalogItemId:'D',itemName:'دیگر',quantity:2}]);
 db.exec("INSERT INTO factory_users(id,username,display_name,role_title) VALUES('usr-saghian','buyer','buyer','buyer')");
 const items=stored(doc.id);
 db.prepare("UPDATE purchase_requests SET status='purchasing' WHERE id=?").run(doc.id);
 actor.id='usr-saghian';
 const actual=await post({action:'mark-purchased',id:doc.id,purchasedItems:items.map((item,index)=>({lineId:item.lineId,quantity:index===0?1:0}))});
 assert.equal(actual.status,200,await actual.clone().text());
 const notices=()=>db.prepare("SELECT user_id,detail FROM user_notifications WHERE dedupe_key LIKE 'purchase-receipt-discrepancy:%'").all();
 assert.deepEqual(notices(),[]);
 actor.id='usr-ghavamzadeh';
 const key=crypto.randomUUID(),payload={action:'mark-received',id:doc.id,receiptLines:[{lineId:items[0].lineId,quantity:1,lotNumber:'LOT'}]};
 const response=await post(payload,key),body=await response.json();
 assert.equal(response.status,200,JSON.stringify(body));
 assert.equal(body.purchaseRequest.status,'received');
 assert.equal(body.purchaseRequest.receiptState.lines[0].remainingQuantity,0);
 assert.equal(db.prepare('SELECT quantity FROM inventory_movements').get().quantity,1);
 assert.deepEqual(stored(doc.id).map(item=>item.quantity),[3,2]);
 assert.deepEqual(notices().map(row=>row.user_id),['usr-saghian']);
 assert.match(notices()[0].detail,/قطعه.*کمبود نسبت به درخواست 2 عدد.*درخواست 3.*خرید 1.*تحویل 1/);
 assert.match(notices()[0].detail,/دیگر.*کمبود نسبت به درخواست 2 عدد.*درخواست 2.*خرید 0.*تحویل 0/);
 assert.equal((await post(payload,key)).headers.get('Idempotency-Status'),'replayed');
 assert.equal(notices().length,1);
});

test('quantity above the original request is reported even if the physical receipt perfectly matches the actual buy',async()=>{
 const doc=await purchased([{...line,quantity:1}]),item=stored(doc.id)[0];
 db.exec("INSERT INTO factory_users(id,username,display_name,role_title) VALUES('usr-saghian','buyer','buyer','buyer')");
 db.prepare("UPDATE purchase_requests SET status='purchasing' WHERE id=?").run(doc.id);
 actor.id='usr-saghian';
 const actual=await post({action:'mark-purchased',id:doc.id,purchasedItems:[{lineId:item.lineId,quantity:2}]});
 assert.equal(actual.status,200,await actual.clone().text());
 actor.id='usr-ghavamzadeh';
 const response=await receive(doc,[2]),body=await response.json();
 assert.equal(response.status,200,JSON.stringify(body));
 assert.equal(body.receipt.lines[0].overageQuantityText,'0','no extra against actual purchased commitment');
 assert.equal(db.prepare('SELECT current_qty FROM inventory_items').get().current_qty,2);
 const notification=db.prepare("SELECT detail FROM user_notifications WHERE dedupe_key LIKE 'purchase-receipt-discrepancy:%'").get();
 assert.match(notification?.detail??'',/مازاد نسبت به درخواست 1 عدد.*درخواست 1.*خرید 2.*تحویل 2/);
});

test('an already reported original shortage is not repeated on a later exact receipt for another line',async()=>{
 const doc=await purchased([{...line,quantity:3},{...line,catalogItemId:'D',itemName:'دیگر',quantity:2}]);
 db.exec("INSERT INTO factory_users(id,username,display_name,role_title) VALUES('usr-saghian','buyer','buyer','buyer')");
 const items=stored(doc.id);
 db.prepare("UPDATE purchase_requests SET status='purchasing' WHERE id=?").run(doc.id);
 actor.id='usr-saghian';
 const actual=await post({action:'mark-purchased',id:doc.id,purchasedItems:items.map((item,index)=>({lineId:item.lineId,quantity:index===0?1:2}))});
 assert.equal(actual.status,200,await actual.clone().text());
 actor.id='usr-ghavamzadeh';
 const notices=()=>db.prepare("SELECT detail FROM user_notifications WHERE dedupe_key LIKE 'purchase-receipt-discrepancy:%'").all();
 const first=await receive(doc,[1,1]);
 assert.equal(first.status,200,await first.clone().text());
 assert.equal((await first.json()).purchaseRequest.status,'partially_received');
 assert.equal(notices().length,1);
 assert.match(notices()[0].detail,/قطعه.*کمبود نسبت به درخواست 2 عدد/);
 assert.match(notices()[0].detail,/دیگر.*تحویل‌نشده 1 عدد/);
 const final=await receive(doc,[0,1]);
 assert.equal(final.status,200,await final.clone().text());
 assert.equal((await final.json()).purchaseRequest.status,'received');
 assert.equal(notices().length,1);
});

for(const legacy of [false,true])test(`receipt notices announce only new line discrepancies and keep ${legacy?'legacy':'per-line'} evidence`,async()=>{
 fixture();
 db.exec("INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES('E','EC3','قلم ج','عدد');INSERT INTO factory_users(id,username,display_name,role_title) VALUES('usr-saghian','buyer','buyer','buyer')");
 const doc=await create([{...line,quantity:10},{...line,catalogItemId:'D',itemName:'دیگر',quantity:10},{...line,catalogItemId:'E',itemName:'قلم ج',quantity:10}]);
 const items=stored(doc.id);
 db.prepare("UPDATE purchase_requests SET status='purchased',buyer_user_id='usr-saghian' WHERE id=?").run(doc.id);
 const notices=()=>db.prepare("SELECT detail,user_id FROM user_notifications WHERE dedupe_key LIKE 'purchase-receipt-discrepancy:%' ORDER BY rowid").all();
 const report=()=>post({action:'report-receipt-discrepancy',id:doc.id});
 actor.id='usr-saghian';assert.equal((await report()).status,403);assert.equal(notices().length,0);
 actor.id='usr-ghavamzadeh';
 const first=await receive(doc,[10,0,0]);assert.equal(first.status,200,await first.clone().text());
 assert.equal(notices().length,1);
 assert.match(notices()[0].detail,/دیگر.*قلم ج/);
 if(legacy)db.exec("UPDATE purchase_request_history SET after_data=json_remove(after_data,'$.receiptDiscrepancyKey','$.receiptDiscrepancies') WHERE action='mark-received'");
 assert.equal((await report()).status,200);
 assert.equal(notices().length,1);
 const second=await receive(doc,[0,10,0]);assert.equal(second.status,200,await second.clone().text());
 assert.equal(notices().length,1,'the untouched third line was already announced');
 assert.equal((await report()).status,200);
 assert.equal(notices().length,1);
 const key=crypto.randomUUID(),third=await receive(doc,[0,0,4],key);
 assert.equal(third.status,200,await third.clone().text());
 assert.equal(notices().length,2);
 assert.match(notices()[1].detail,/قلم ج: تحویل‌نشده 6 عدد/);
 assert.equal((await receive(doc,[0,0,4],key)).headers.get('Idempotency-Status'),'replayed');
 assert.equal((await report()).status,200);
 assert.equal(notices().length,2);
 assert.ok(notices().every(row=>row.user_id==='usr-saghian'));
 assert.deepEqual(stored(doc.id),items);
 assert.equal(n('purchase_receipts'),3);
 assert.equal(n('inventory_movements'),3);
 assert.equal(db.prepare('SELECT SUM(quantity) s FROM inventory_movements').get().s,24);
});

test('a failed discrepancy notice rolls the receipt, audit and stock back as one transaction',async()=>{
 const doc=await purchased([{...line,quantity:10}]);
 db.exec("INSERT INTO factory_users(id,username,display_name,role_title) VALUES('usr-saghian','buyer','buyer','buyer');CREATE TRIGGER fail_notice BEFORE INSERT ON user_notifications WHEN NEW.dedupe_key LIKE 'purchase-receipt-discrepancy:%' BEGIN SELECT RAISE(ABORT,'STOCK_TRANSACTION_CONFLICT'); END");
 const count=()=>['purchase_receipts','purchase_receipt_lines','purchase_request_history','inventory_items','inventory_movements','user_notifications'].map(n);
 const before=count(),response=await receive(doc,[4]);
 assert.equal(response.status,409,await response.clone().text());
 assert.deepEqual(count(),before);
 assert.equal(db.prepare('SELECT status FROM purchase_requests WHERE id=?').get(doc.id).status,'purchased');
});

test('receiver can report already outstanding lines without book entries; repeated reports need no second notice',async()=>{
 const doc=await purchased([{...line,quantity:1},{...line,catalogItemId:'D',itemName:'تحویل‌نشده',quantity:1}]);
 const actual=await receive(doc,[1,0]);
 assert.equal(actual.status,200,await actual.clone().text());
 db.exec("INSERT INTO factory_users(id,username,display_name,role_title) VALUES('usr-saghian','buyer','buyer','buyer')");
 const physical=()=>['purchase_receipts','inventory_movements','inventory_items'].map(n);
 const before=physical(),payload={action:'report-receipt-discrepancy',id:doc.id},key=crypto.randomUUID();
 actor.id='usr-saghian';assert.equal((await post(payload,key)).status,403);
 actor.id='usr-ghavamzadeh';
 const [result,concurrent]=await Promise.all([post(payload,key),post(payload)]);
 assert.equal(result.status,200,await result.clone().text());
 assert.equal(concurrent.status,200,await concurrent.clone().text());
 assert.equal((await result.json()).purchaseRequest.status,'partially_received');
 assert.equal((await post(payload,key)).headers.get('Idempotency-Status'),'replayed');
 assert.equal((await post(payload)).status,200);
 assert.deepEqual(physical(),before);
 assert.equal(db.prepare("SELECT count(*) total FROM purchase_request_history WHERE action=?").get(payload.action).total,1);
 assert.match(db.prepare("SELECT detail FROM user_notifications WHERE dedupe_key LIKE 'purchase-receipt-discrepancy:%'").get().detail,/تحویل‌نشده/);
 assert.equal(db.prepare("SELECT count(*) total FROM user_notifications WHERE dedupe_key LIKE 'purchase-receipt-discrepancy:%'").get().total,1);
});

test('discrepancy notices follow the request buyer by purchase-stage grant, not by a fixed account',async()=>{
 const doc=await purchased([{...line,quantity:1},{...line,catalogItemId:'D',itemName:'تحویل‌نشده',quantity:1}]);
 assert.equal((await receive(doc,[1,0])).status,200);
 db.exec("INSERT INTO factory_users(id,username,display_name,role_title) VALUES('usr-buyer-two','buyer2','buyer2','buyer'),('usr-no-stage','nostage','nostage','buyer')");
 const payload={action:'report-receipt-discrepancy',id:doc.id};
 db.prepare("UPDATE purchase_requests SET buyer_user_id='usr-no-stage' WHERE id=?").run(doc.id);
 actor.id='usr-ghavamzadeh';
 assert.equal((await post(payload)).status,409);
 assert.equal(db.prepare("SELECT count(*) total FROM user_notifications WHERE dedupe_key LIKE 'purchase-receipt-discrepancy:%'").get().total,0);
 db.prepare("UPDATE purchase_requests SET buyer_user_id='usr-buyer-two' WHERE id=?").run(doc.id);
 const ok=await post(payload);assert.equal(ok.status,200,await ok.clone().text());
 assert.deepEqual(db.prepare("SELECT user_id FROM user_notifications WHERE dedupe_key LIKE 'purchase-receipt-discrepancy:%'").all().map(r=>r.user_id),['usr-buyer-two']);
});

test('buyer SMS diagnostic goes to the active buy-stage account, not a fixed user',async()=>{
 fixture();
 db.exec("INSERT INTO factory_users(id,username,display_name,role_title,mobile,is_active) VALUES('usr-nostage','nostage','بدون مرحله','buyer','09110000001',1),('usr-buyer-two','buyer2','خریدار دوم','buyer','09110000002',1),('usr-saghian','buyer','خریدار اول','buyer','09110000003',0)");
 actor.id='usr-milad-zamani';globalThis.__shortagePurchase.sms=[];
 const r=await post({action:'test-buyer-sms'});
 const body=await r.json();
 assert.equal(r.status,502,JSON.stringify(body));// stub provider reports not sent
 assert.deepEqual(globalThis.__shortagePurchase.sms.map(x=>x.mobile),['09110000002']);
 assert.equal(body.recipient,'خریدار دوم');
 db.exec("UPDATE factory_users SET is_active=0 WHERE id='usr-buyer-two'");globalThis.__shortagePurchase.sms=[];
 assert.equal((await post({action:'test-buyer-sms'})).status,502);
 assert.deepEqual(globalThis.__shortagePurchase.sms.map(x=>x.mobile),[''],'no eligible buyer sends to an empty number, never to a fixed account');
});

test('invalid negative nonfinite nonnumeric duplicate and unknown quantities leave every physical and ledger table untouched',async()=>{
 for(const mutate of [rows=>rows.map((r,i)=>({...r,quantity:i===0?-.1:0})),rows=>rows.map(r=>({...r,quantity:0})),rows=>rows.map((r,i)=>({...r,quantity:i===0?'0.1':0})),rows=>rows.map((r,i)=>({...r,quantity:i===0?null:0})),rows=>[rows[0],rows[0]],rows=>[{...rows[0],lineId:'unknown'}]]){
  const doc=await purchased(),before=stored(doc.id),receiptLines=stored(doc.id).map((item,i)=>({lineId:item.lineId,quantity:i===0?.1:0,lotNumber:'LOT'}));const r=await post({action:'mark-received',id:doc.id,receiptLines:mutate(receiptLines)});assert.equal(r.status,400,await r.clone().text());assert.deepEqual(stored(doc.id),before);for(const t of ['purchase_receipts','purchase_receipt_lines','inventory_movements','inventory_items'])assert.equal(n(t),0,t);assert.equal(db.prepare('SELECT status FROM purchase_requests WHERE id=?').get(doc.id).status,'purchased');
 }
});

test('concurrent independent receipt keys cannot exceed remaining and stock failure rolls back all side effects',async()=>{
 let doc=await purchased([{...line,quantity:1}]);const responses=await Promise.all([receive(doc,[.7]),receive(doc,[.7])]);assert.deepEqual(responses.map(r=>r.status).sort(),[200,409],JSON.stringify(await Promise.all(responses.map(r=>r.clone().text()))));assert.equal(n('purchase_receipts'),1);assert.equal(n('inventory_movements'),1);assert.equal(db.prepare('SELECT current_qty FROM inventory_items').get().current_qty,.7);
 doc=await purchased([{...line,quantity:1}]);db.exec("CREATE TRIGGER test_receipt_abort BEFORE INSERT ON inventory_movements BEGIN SELECT RAISE(ABORT,'STOCK_TRANSACTION_CONFLICT');END");const operations=n('operation_requests'),history=n('purchase_request_history');const r=await receive(doc,[.5]);assert.equal(r.status,409,await r.clone().text());for(const t of ['purchase_receipts','purchase_receipt_lines','inventory_movements','inventory_items'])assert.equal(n(t),0,t);assert.equal(n('operation_requests'),operations);assert.equal(n('purchase_request_history'),history);assert.equal(db.prepare('SELECT status,receipt_tracking_version FROM purchase_requests WHERE id=?').get(doc.id).status,'purchased');
});

test('new receipt tracked marker detects missing ledger while historical received originals remain honestly unlinked',async()=>{
 const doc=await purchased();db.prepare("UPDATE purchase_requests SET status='received',received_at='old',receipt_tracking_version=0 WHERE id=?").run(doc.id);let r=await api.GET(new Request('http://localhost/api/purchase-requests?requestId='+doc.id));assert.equal(r.status,200);let data=await r.json();assert.equal(data.requests[0].receiptState.tracking,'legacy_unlinked');assert.deepEqual(data.requests[0].receiptState.receipts,[]);assert.equal((await receive(doc,[.1,0])).status,409);
 db.prepare('UPDATE purchase_requests SET receipt_tracking_version=1 WHERE id=?').run(doc.id);r=await api.GET(new Request('http://localhost/api/purchase-requests?requestId='+doc.id));assert.equal(r.status,409,await r.clone().text());assert.equal(n('purchase_receipts'),0);assert.equal(n('inventory_movements'),0);
});

test('positive receipt keeps incoming Lot required while zero line ignores Lot and MOV identity stays exact',async()=>{
 const doc=await purchased(),receiptLines=stored(doc.id).map((item,i)=>({lineId:item.lineId,quantity:i===0?.1:0,lotNumber:''}));let r=await post({action:'mark-received',id:doc.id,receiptLines});assert.equal(r.status,400,await r.clone().text());assert.match((await r.json()).error,/Lot/);assert.equal(n('purchase_receipts'),0);assert.equal(n('inventory_movements'),0);
 receiptLines[0].lotNumber='LOCAL-LOT';r=await post({action:'mark-received',id:doc.id,receiptLines});assert.equal(r.status,200,await r.clone().text());const {receipt}=await r.json();assert.equal(receipt.lines.length,1);const l=receipt.lines[0],m=db.prepare('SELECT * FROM inventory_movements WHERE id=?').get(l.movementId);assert.equal(m.item_id,l.inventoryItemId);assert.equal(m.quantity,l.quantity);assert.equal(m.reference_no,doc.requestNo);assert.equal(m.lot_number,'LOCAL-LOT');assert.equal(receipt.requestId,doc.id);
});

test('fixed actor policy keeps receipt private and preserves buyer and receiver edit bans',async()=>{
 const doc=await purchased();for(const userId of ['usr-saghian','usr-milad-zamani','other']){actor.id=userId;assert.equal((await receive(doc,[.1,0])).status,403)}actor.id='usr-ghavamzadeh';assert.equal((await receive(doc,[.1,0])).status,200);denied='purchase:view';const r=await api.GET(new Request('http://localhost/api/purchase-requests?requestId='+doc.id));assert.equal(r.status,403);denied='';for(const userId of ['usr-saghian','usr-ghavamzadeh']){actor.id=userId;assert.equal((await post({action:'edit-request',id:doc.id,items:stored(doc.id)})).status,403)}
});


test('exact receipt and MOV reverse queries resolve only their own scoped original with no reference-number guessing',async()=>{
 const doc=await purchased([{...line,quantity:1}]),r=await receive(doc,[.4]),body=await r.json();assert.equal(r.status,200,JSON.stringify(body));const receipt=body.receipt,movementId=receipt.lines[0].movementId;
 for(const query of ['receiptId='+receipt.id,'movementId='+movementId]){const get=await api.GET(new Request('http://localhost/api/purchase-requests?'+query));assert.equal(get.status,200,await get.clone().text());const data=await get.json();assert.equal(data.requests.length,1);assert.equal(data.requests[0].id,doc.id);assert.equal(data.requests[0].receiptState.receipts[0].id,receipt.id)}
 const missing=await api.GET(new Request('http://localhost/api/purchase-requests?movementId=missing'));assert.equal(missing.status,200);assert.deepEqual((await missing.json()).requests,[]);
});

test('zero unreceived line needs no Lot and exact remaining of tiny decimal has no imposed precision cap',async()=>{const doc=await purchased([{...line,quantity:3e-12},{...line,catalogItemId:'D',itemName:'دیگر',quantity:1}]),items=stored(doc.id);let r=await post({action:'mark-received',id:doc.id,receiptLines:[{lineId:items[0].lineId,quantity:1e-12,lotNumber:'TINY'},{lineId:items[1].lineId,quantity:0}]});assert.equal(r.status,200,await r.clone().text());let data=await r.json();assert.equal(data.purchaseRequest.receiptState.lines[0].remainingQuantity,2e-12);r=await post({action:'mark-received',id:doc.id,receiptLines:[{lineId:items[0].lineId,quantity:2e-12,lotNumber:'TINY'},{lineId:items[1].lineId,quantity:0}]});assert.equal(r.status,200,await r.clone().text());data=await r.json();assert.equal(data.purchaseRequest.receiptState.lines[0].remainingQuantity,0);assert.equal(db.prepare("SELECT current_qty FROM inventory_items WHERE lot_number='TINY'").get().current_qty,3e-12)});

test('safe stock headroom catches a subunit overflow at MAX_SAFE and cumulatively shared mixed legacy target',async()=>{
 for(const mixed of [false,true]){const items=mixed?[{...line,quantity:.6},{itemName:'قطعه',unit:'عدد',quantity:.6,warehouseId:'W'}]:[{...line,quantity:.1}],doc=await purchased(items),qty=mixed?Number.MAX_SAFE_INTEGER-1:Number.MAX_SAFE_INTEGER;db.prepare("INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,unit,lot_number,current_qty) VALUES('EXIST','W','C','قطعه','عدد','LOT',?)").run(qty);const rows=stored(doc.id).map(item=>({lineId:item.lineId,quantity:item.quantity,lotNumber:'LOT'})),beforeOperations=n('operation_requests'),r=await post({action:'mark-received',id:doc.id,receiptLines:rows});assert.equal(r.status,409,await r.clone().text());assert.equal(db.prepare("SELECT current_qty FROM inventory_items WHERE id='EXIST'").get().current_qty,qty);assert.equal(n('inventory_movements'),0);assert.equal(n('purchase_receipts'),0);assert.equal(n('operation_requests'),beforeOperations)}
 const doc=await purchased([{...line,quantity:1}]);db.prepare("INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,unit,lot_number,current_qty) VALUES('SAFE','W','C','قطعه','عدد','LOT-0',?)").run(Number.MAX_SAFE_INTEGER-1);const r=await receive(doc,[1]);assert.equal(r.status,200,await r.clone().text());assert.equal(db.prepare("SELECT current_qty FROM inventory_items WHERE id='SAFE'").get().current_qty,Number.MAX_SAFE_INTEGER);
});

test('separate Lots on successive receipts preserve exact line ID while stock and MOV remain distinct',async()=>{const doc=await purchased([{...line,quantity:1}]),item=stored(doc.id)[0];let r=await post({action:'mark-received',id:doc.id,receiptLines:[{lineId:item.lineId,quantity:.4,lotNumber:'ONE'}]});assert.equal(r.status,200,await r.clone().text());r=await post({action:'mark-received',id:doc.id,receiptLines:[{lineId:item.lineId,quantity:.6,lotNumber:'TWO'}]});assert.equal(r.status,200,await r.clone().text());const {purchaseRequest}=await r.json();assert.equal(purchaseRequest.status,'received');assert.deepEqual(db.prepare('SELECT request_line_id,lot_number FROM purchase_receipt_lines ORDER BY lot_number').all().map(l=>[l.request_line_id,l.lot_number]),[[item.lineId,'ONE'],[item.lineId,'TWO']]);assert.equal(n('inventory_items'),2);assert.equal(n('inventory_movements'),2)});

import {productionSupplyProjection} from '../app/lib/production-supply.mjs';
test('PUR04 exact source claims remain active after partial receipt and release only when entire request completes',async()=>{
 fixture();db.exec("INSERT INTO products(id,code,name) VALUES('P','BPD-10','تروکار 10 دوقلو');INSERT INTO bom_revisions(id,product_id,revision_no,status) VALUES('R1','P',1,'active');INSERT INTO bom_lines(id,bom_revision_id,item_name,item_code,unit,quantity) VALUES('L1','R1','قطعه','EC1','عدد','1');INSERT INTO production_orders(id,order_code,plan_id,plan_code,product_name,bom_revision_id,bom_revision_no,work_date,target_count,responsible_name,created_by_user_id,created_by_name) VALUES('O1','DT1','P','P','تروکار 10 دوقلو','R1',1,'1405/08/01',4,'local','local','local')");const p=await productionSupplyProjection(adapter),source={...line,sourceType:'production_shortage',workOrderIds:['O1'],expectedShortage:4,readRevision:p.orders[0].readRevision},response=await post({action:'create',sourceType:'production_shortage',items:[source]});assert.equal(response.status,201,await response.clone().text());const doc=(await response.json()).purchaseRequest,original=stored(doc.id),claims=db.prepare('SELECT * FROM purchase_shortage_claims').all();db.prepare("UPDATE purchase_requests SET status='purchased' WHERE id=?").run(doc.id);actor.id='usr-ghavamzadeh';let r=await receive(doc,[.5]);assert.equal(r.status,200,await r.clone().text());assert.equal((await r.json()).purchaseRequest.status,'partially_received');assert.deepEqual(db.prepare('SELECT * FROM purchase_shortage_claims').all(),claims);r=await receive(doc,[2.5]);assert.equal(r.status,200,await r.clone().text());const completed=await r.json();assert.equal(completed.purchaseRequest.status,'received');assert.equal(completed.receipt.lines[0].overageQuantityText,'1');assert.deepEqual(db.prepare('SELECT quantity_text FROM purchase_shortage_receipt_coverage ORDER BY rowid').all().map(row=>row.quantity_text),['0.5','1.5']);assert.equal(db.prepare('SELECT current_qty FROM inventory_items').get().current_qty,3);const final=db.prepare('SELECT * FROM purchase_shortage_claims').all();assert.deepEqual(final.map(c=>({...c})),claims.map(c=>({...c,active:0})));assert.deepEqual(stored(doc.id),original);
});

test('legacy open original upgrades marker only on successful real receipt without rewriting quantities or line evidence',async()=>{const doc=await purchased([{itemName:'legacy service',unit:'عدد',quantity:2,warehouseId:'W'}]);const items=stored(doc.id).map(({lineId,...item})=>item),serialized=JSON.stringify(items);db.prepare('UPDATE purchase_requests SET items=?,receipt_tracking_version=0 WHERE id=?').run(serialized,doc.id);let r=await post({action:'mark-received',id:doc.id,receiptLines:[{lineId:'legacy:0',quantity:.5,lotNumber:'L'}]});assert.equal(r.status,200,await r.clone().text());let data=await r.json();assert.equal(data.purchaseRequest.receiptTrackingVersion,1);assert.equal(data.receipt.lines[0].requestLineId,'legacy:0');assert.equal(db.prepare('SELECT items FROM purchase_requests WHERE id=?').get(doc.id).items,serialized);r=await post({action:'mark-received',id:doc.id,receiptLines:[{lineId:'legacy:0',quantity:1.5,lotNumber:'L'}]});assert.equal(r.status,200,await r.clone().text());data=await r.json();assert.equal(data.purchaseRequest.status,'received');assert.equal(db.prepare('SELECT items FROM purchase_requests WHERE id=?').get(doc.id).items,serialized)});


test('changed receipt header or line evidence between preflight and commit prevents new receipt side effects',async()=>{
 for(const change of [
  "UPDATE purchase_receipts SET invoice_no='CHANGED'",
  "UPDATE purchase_receipt_lines SET quantity=.2,quantity_text='0.2'",
 ]){
  const doc=await purchased([{...line,quantity:.3}]);
  let r=await receive(doc,[.1]);
  assert.equal(r.status,200,await r.clone().text());
  const operations=n('operation_requests');
  beforeCommit=()=>db.exec(change);
  r=await receive(doc,[.2]);
  assert.equal(r.status,409,await r.clone().text());
  assert.equal(n('purchase_receipts'),1);
  assert.equal(n('inventory_movements'),1);
  assert.equal(n('operation_requests'),operations);
  assert.equal(db.prepare('SELECT current_qty FROM inventory_items').get().current_qty,.1);
 }
});

test('legacy malformed or empty original items remain readable without fabricated receipt lines, but cannot receive stock',async()=>{const doc=await purchased([{...line,quantity:1}]);for(const items of ['[]','malformed']){db.prepare("UPDATE purchase_requests SET items=?,receipt_tracking_version=0 WHERE id=?").run(items,doc.id);const r=await api.GET(new Request('http://localhost/api/purchase-requests?requestId='+doc.id));assert.equal(r.status,200,await r.clone().text());const {requests}=await r.json();assert.equal(requests[0].items,items);assert.deepEqual(requests[0].receiptState,{tracking:'legacy_unlinked',lines:[],receipts:[]});assert.equal((await post({action:'mark-received',id:doc.id,lots:{0:'L'}})).status,409);assert.equal(n('purchase_receipts'),0);assert.equal(n('inventory_movements'),0)}});

test('unequal decimal scales preserve exact remaining and never silently round physical stock',async()=>{const doc=await purchased([{...line,quantity:1}]),item=stored(doc.id)[0],rcv=(quantity,lotNumber)=>post({action:'mark-received',id:doc.id,receiptLines:[{lineId:item.lineId,quantity,lotNumber}]});let r=await rcv(1e-20,'TINY');assert.equal(r.status,200,await r.clone().text());const before=[n('purchase_receipts'),n('inventory_movements'),n('operation_requests')];r=await rcv(.9999999999999999,'TINY');assert.equal(r.status,409,'same physical target sum cannot silently lose tiny quantity');assert.deepEqual([n('purchase_receipts'),n('inventory_movements'),n('operation_requests')],before);r=await rcv(.9999999999999999,'BIG');assert.equal(r.status,200,await r.clone().text());let data=await r.json();assert.equal(data.purchaseRequest.status,'partially_received');assert.equal(data.purchaseRequest.receiptState.lines[0].remainingQuantityText,'0.00000000000000009999');r=await rcv(9.999e-17,'TAIL');assert.equal(r.status,200,await r.clone().text());data=await r.json();assert.equal(data.purchaseRequest.status,'received');assert.equal(data.purchaseRequest.receiptState.lines[0].remainingQuantityText,'0')});

test('receipt refuses unrepresentable physical fractional result below safe ceiling rather than rounding stock up or back',async()=>{for(const delta of [.5,.6]){const doc=await purchased([{...line,quantity:delta}]),qty=Number.MAX_SAFE_INTEGER-1;db.prepare("INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,unit,lot_number,current_qty) VALUES('EXACT','W','C','قطعه','عدد','LOT-0',?)").run(qty);const operations=n('operation_requests'),r=await receive(doc,[delta]);assert.equal(r.status,409,await r.clone().text());assert.match((await r.json()).error,/دقت|موجودی|مقدار/);assert.equal(db.prepare("SELECT current_qty FROM inventory_items WHERE id='EXACT'").get().current_qty,qty);assert.equal(n('purchase_receipts'),0);assert.equal(n('inventory_movements'),0);assert.equal(n('operation_requests'),operations)}});



test('committed receipt replay precedes fresh catalog warehouse and lifecycle checks but still requires current actor and record permission',async()=>{const doc=await purchased([{...line,quantity:1}]),key=crypto.randomUUID();let r=await receive(doc,[.4],key);assert.equal(r.status,200,await r.clone().text());const first=(await r.json()).receipt;db.exec("UPDATE inventory_catalog SET base_unit='changed' WHERE id='C';UPDATE warehouses SET is_active=0 WHERE id='W'");r=await receive(doc,[.4],key);assert.equal(r.status,200,await r.clone().text());assert.equal((await r.json()).receipt.id,first.id);assert.equal(n('purchase_receipts'),1);denied='purchase:record';r=await receive(doc,[.4],key);assert.equal(r.status,403);denied='';actor.id='usr-saghian';assert.equal((await receive(doc,[.4],key)).status,403);actor.id='usr-ghavamzadeh';assert.ok([400,409].includes((await receive(doc,[.1])).status));assert.equal(n('purchase_receipts'),1);assert.equal(n('inventory_movements'),1)});


test('PUR05 actual GET returns proven calendar status age without resetting working-day receipt SLA or writing business data',async()=>{
 const doc=await purchased([{...line,quantity:2}]);
 db.prepare("UPDATE purchase_requests SET purchased_at='2026-10-14 06:00:00' WHERE id=?").run(doc.id);
 db.prepare('INSERT INTO purchase_request_history(id,purchase_request_id,request_no,action,created_by_user_id,created_by_name,created_at,before_data,after_data) VALUES(?,?,?,?,?,?,?,?,?)').run('AGE-'+doc.id,doc.id,doc.requestNo,'mark-purchased','usr-saghian','fixture buyer','2026-10-14 06:00:00','{"status":"purchasing"}','{"status":"purchased"}');
 const changes=()=>db.prepare('SELECT total_changes() n').get().n,before=changes();
 let response=await api.GET(new Request('http://localhost/api/purchase-requests?requestId='+doc.id));assert.equal(response.status,200,await response.clone().text());
 let request=(await response.json()).requests[0];assert.equal(request.delay.statusAge.known,true);assert.equal(request.delay.statusAge.changedAt,'2026-10-14T06:00:00.000Z');assert.equal(request.delay.thresholdDays,10);assert.equal(changes(),before);
 const originalDays=request.delay.workingDays;
 response=await receive(doc,[1]);assert.equal(response.status,200,await response.clone().text());request=(await response.json()).purchaseRequest;
 assert.equal(request.status,'partially_received');assert.equal(request.delay.statusAge.calendarDays,0);assert.equal(request.delay.thresholdDays,10);assert.equal(request.delay.workingDays,originalDays);
 const partialChanges=changes();response=await api.GET(new Request('http://localhost/api/purchase-requests?requestId='+doc.id));assert.equal(response.status,200);assert.equal((await response.json()).requests[0].delay.statusAge.calendarDays,0);assert.equal(changes(),partialChanges);
});

test('purchase receipt never merges into a provenance-marked stock row',async()=>{
 const doc=await purchased([{...line,quantity:2}]);
 db.exec("CREATE TABLE IF NOT EXISTS injection_return_stock_origins(item_id TEXT PRIMARY KEY,return_audit_id TEXT NOT NULL);INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,unit,lot_number,current_qty) VALUES('marked','W','C','قطعه','عدد','LOT-0',7);INSERT INTO audit_events(id,area,action,entity_type,entity_id,summary,created_by_user_id,created_by_name) VALUES('synthetic-marker','injection','confirm_report_return','workflow','synthetic-report','fixture','synthetic','fixture');INSERT INTO injection_return_stock_origins VALUES('marked','synthetic-marker')");
 const reply=await receive(doc,[2]);
 assert.equal(reply.status,200,await reply.clone().text());
 const result=await reply.json();
 assert.notEqual(result.receipt.lines[0].inventoryItemId,'marked');
 assert.equal(db.prepare("SELECT current_qty n FROM inventory_items WHERE id='marked'").get().n,7);
 assert.equal(db.prepare("SELECT current_qty n FROM inventory_items WHERE id=?").get(result.receipt.lines[0].inventoryItemId).n,2);
});

test('personal purchase snapshot is authorized and uses actual partial receipt balances',async()=>{
 const doc=await purchased([{...line,quantity:3}]);
 const receipt=await receive(doc,[1]);
 assert.equal(receipt.status,200,await receipt.clone().text());
 const request=()=>api.GET(new Request('http://localhost/api/purchase-requests?dashboard=1'));
 assert.equal((await request()).status,403);
 actor.id='usr-milad-zamani';
 db.exec("INSERT INTO purchase_requests(id,request_no,subject,status,requested_by_user_id,requested_by_name) VALUES('closed','closed','closed','received','test','test')");
 const before=db.prepare('SELECT status FROM purchase_requests WHERE id=?').get(doc.id);
 const result=await request();
 assert.equal(result.status,200,await result.clone().text());
 assert.match(result.headers.get('cache-control'),/no-store/);
 const body=await result.json();
 assert.equal(body.count,1);
 assert.deepEqual(body.requests.map(row=>[row.id,row.status,row.lines[0].remaining]),[[doc.id,'partially_received','2']]);
 assert.deepEqual(db.prepare('SELECT status FROM purchase_requests WHERE id=?').get(doc.id),before);
});

test('the list, detail and all 301+ journal entries respect purchase scope and private fields across tied timestamps',async()=>{
 fixture();
 const first=await create(),second=await create(),other=await create();
 db.prepare("UPDATE purchase_requests SET requested_by_user_id='reader' WHERE id IN (?,?)").run(first.id,second.id);
 const add=db.prepare(`INSERT INTO purchase_request_history(id,purchase_request_id,request_no,action,comment,before_data,after_data,created_by_user_id,created_by_name,created_at)
  VALUES(?,?,?,?,?,?,?,'fixture','fixture','2027-01-01 10:00:00')`);
 const hidden=JSON.stringify({items:JSON.stringify([{orderReferences:['private-order'],itemName:'visible'}])});
 for(let i=1;i<=305;i++){
  const id='event-'+String(i).padStart(3,'0');
  add.run(id,first.id,first.requestNo,'edit',id,hidden,hidden);
 }
 add.run('zz-private',first.id,first.requestNo,'buyer-note','private-note',hidden,hidden);
 add.run('zz-foreign',other.id,other.requestNo,'edit','private-document',hidden,hidden);
 const originalCount=db.prepare('SELECT COUNT(*) AS n FROM purchase_request_history').get().n;
 actor={id:'reader',roleTitle:'reader',displayName:'fixture'};denied=['purchase:edit','purchase:approve','material-needs:view'];
 const get=(query={})=>api.GET(new Request('http://localhost/api/purchase-requests?'+new URLSearchParams(query)));
 const page=async query=>{
  const response=await get(query);assert.equal(response.status,200,await response.clone().text());
  const json=await response.json();assert.doesNotMatch(JSON.stringify(json),/private-note|private-document|private-order|zz-foreign/);
  return json;
 };
 const list=await page({detailPage:'1',pageSize:'100',page:'1',section:'requests'});
 assert.deepEqual(new Set(list.requests.map(r=>r.id)),new Set([first.id,second.id]));
 assert.ok(list.history.some(e=>e.purchaseRequestId===second.id&&e.action==='create'));
 list.requests=list.requests.filter(r=>r.id===first.id);list.history=list.history.filter(e=>e.purchaseRequestId===first.id);
 assert.equal(list.history.length,8);assert.equal(list.history.at(-1).id,'event-305');
 assert.ok(list.requests[0].historyPage.storedMilestones.includes('create'));
 const detail=await page({requestId:first.id});
 assert.equal(detail.history.length,80);assert.equal(detail.history.at(-1).id,'event-305');
 add.run('event-306',first.id,first.requestNo,'edit','event-306',hidden,hidden);
 for(const seed of [list,detail]){
  const ids=seed.history.map(e=>e.id);let cursor=seed.requests[0].historyPage.nextCursor,requests=0;
  while(cursor){
   assert.ok(requests++<5);
   const more=await page({requestId:first.id,historyCursor:cursor});assert.equal(more.requestId,first.id);
   ids.push(...more.history.map(e=>e.id));cursor=more.nextHistoryCursor;
  }
  assert.equal(ids.length,306);assert.equal(new Set(ids).size,306);
  assert.ok(!ids.includes('event-306'));assert.ok(ids.includes('event-001'));assert.ok(ids.includes('event-305'));
 }
 assert.equal((await page({requestId:first.id})).history.at(-1).id,'event-306');
 const cursor=list.requests[0].historyPage.nextCursor;
 assert.equal((await get({requestId:other.id,historyCursor:cursor})).status,404);
 assert.equal((await get({requestId:first.id,historyCursor:'x'})).status,400);
 denied.push('purchase:view');assert.equal((await get({requestId:first.id,historyCursor:cursor})).status,403);
 denied=['purchase:edit','purchase:approve'];
 const privileged=await(await get({requestId:first.id,historyCursor:cursor})).json();
 assert.match(JSON.stringify(privileged),/private-order/);assert.doesNotMatch(JSON.stringify(privileged),/private-note|private-document/);
 assert.equal(db.prepare('SELECT COUNT(*) AS n FROM purchase_request_history').get().n,originalCount+1);
});
