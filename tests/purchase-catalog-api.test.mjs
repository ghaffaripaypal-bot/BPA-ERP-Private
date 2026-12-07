import test, {after} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {mkdirSync,readFileSync,readdirSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import ts from 'typescript';
const root=new URL('../',import.meta.url),data=s=>'data:text/javascript;base64,'+Buffer.from(s).toString('base64');let db,actor,denied='',beforeCommit;
const adapter={prepare(sql){let args=[];return{sql,bind(...v){args=v;return this},async first(){return db.prepare(sql).get(...args)||null},async all(){return{results:db.prepare(sql).all(...args)}},async run(){return db.prepare(sql).run(...args)}}},async batch(ss){if(beforeCommit&&ss.some(s=>s.sql.includes('INSERT INTO operation_requests'))){let f=beforeCommit;beforeCommit=null;f()}db.exec('BEGIN');try{let out=[];for(const s of ss)out.push(await (/^\s*(SELECT|PRAGMA)/.test(s.sql)?s.all():s.run()));db.exec('COMMIT');return out}catch(e){db.exec('ROLLBACK');throw e}}};
globalThis.__purchase={adapter,attachmentCalls:0,smsCalls:0,get actor(){return actor},allow:(v,a)=>`${v}:${a}`!==denied};
const accessPolicy=new URL('app/lib/access-policy.mjs',root).href;
const auth=data(`import {permissionAllows,purchaseStageAssigned} from ${JSON.stringify(accessPolicy)};export const requireSessionUser=async()=>{if(!globalThis.__purchase.actor)throw Error('AUTH_REQUIRED');return globalThis.__purchase.actor};export const hasRolePermission=async(u,v,a)=>globalThis.__purchase.allow(v,a)&&(!(v==='purchase'||v.startsWith('purchase:'))||permissionAllows(u,v,a));export const requireRolePermission=async(u,v,a)=>{if(!await hasRolePermission(u,v,a))throw Error('ROLE_PERMISSION_DENIED')};export const permissionsForUser=async u=>u.id==='usr-milad-zamani'?[{viewId:'purchase',canView:1},{viewId:'purchase:decision',canView:1}]:[];export const canCreatePurchaseRequest=()=>true;export const isProductionManager=u=>u.id==='usr-milad-zamani'||u.roleTitle.includes('مدیر تولید');export const isPurchaser=u=>purchaseStageAssigned(u,'buy');export const isPurchaseWarehouseReceiver=u=>purchaseStageAssigned(u,'receive');`);
const scope=data(ts.transpileModule(readFileSync(new URL('db/purchase-access.ts',root),'utf8').replace("'./auth'",JSON.stringify(auth)),{compilerOptions:{module:ts.ModuleKind.ESNext}}).outputText);
async function load(path){let s=readFileSync(new URL(path,root),'utf8').replace(/(['"])cloudflare:workers\1/,JSON.stringify(data('export const env={}'))).replace(/(['"])\.\.\/\.\.\/\.\.\/db\/auth\1/,JSON.stringify(auth)).replace(/(['"])\.\.\/\.\.\/\.\.\/db\/purchase-access\1/,JSON.stringify(scope)).replace(/(['"])\.\.\/\.\.\/\.\.\/db(?:\/runtime-schema)?\1/,JSON.stringify(data('export const getD1=()=>globalThis.__purchase.adapter;export const getRuntimeD1=getD1;export const runtimeSchemaErrorMessage=()=>null;'))).replace(/(['"])\.\.\/\.\.\/\.\.\/db\/files\1/,JSON.stringify(data('export const storePrivateAttachment=async(c,n,t,d)=>{globalThis.__purchase.attachmentCalls++;return d};'))).replace(/(['"])\.\.\/\.\.\/\.\.\/db\/sms\1/,JSON.stringify(data('export const sendWorkflowSms=async()=>{globalThis.__purchase.smsCalls++;return {sent:false}};export const workflowSmsDateTime=()=>"test";'))).replace(/(['"])(\.\.\/\.\.\/lib\/[^'"\n]+\.mjs)\1/g,(_,q,p)=>JSON.stringify(new URL(p,new URL(path,root)).href));return import(data(ts.transpileModule(s,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText))}
const api=await load('app/api/purchase-requests/route.ts');
function assignStage(stage,id,canView=1,overrides={}){const caps={record:Number(stage!=='decision'),edit:Number(!stage),approve:Number(stage==='decision'),...overrides};actor.id=id;actor.permissions=[{viewId:'purchase',canView:1,canRecord:caps.record,canEdit:caps.edit,canApprove:caps.approve},...(stage?[{viewId:`purchase:${stage}`,canView}]:[])];actor.accessResolved=true;}
function fixture(){db?.close();db=new DatabaseSync(':memory:');for(const f of readdirSync(new URL('drizzle/',root)).filter(f=>/^\d{4}_.+\.sql$/.test(f)).sort())db.exec(readFileSync(new URL('drizzle/'+f,root),'utf8'));db.exec(`INSERT INTO warehouses(id,code,name) VALUES('W','W','انبار');INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES('C','EC1','قطعه','عدد'),('D','EC2','دیگر','عدد');`);actor={id:'requester',displayName:'test',roleTitle:'test'};assignStage(null,'requester');denied='';beforeCommit=null;globalThis.__purchase.attachmentCalls=0;globalThis.__purchase.smsCalls=0}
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
const pur01Evidence=[];
function databaseSnapshot(){
 return {
  schema:db.prepare("SELECT type,name,tbl_name,sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' ORDER BY type,name").all(),
  tables:db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all()
   .map(({name})=>[name,db.prepare('SELECT * FROM "'+name.replaceAll('"','""')+'" ORDER BY rowid').all()]),
 };
}
const snapshotDigest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
async function assertRejectedIdentity(id,payload,message){
 const before=databaseSnapshot(),response=await post(payload),body=await response.json(),afterState=databaseSnapshot();
 assert.equal(response.status,400,JSON.stringify(body));assert.match(body.error,message);
 assert.deepEqual(afterState,before,'identity rejection must preserve all tables, schema and technical revisions');
 assert.equal(globalThis.__purchase.attachmentCalls,0);assert.equal(globalThis.__purchase.smsCalls,0);
 pur01Evidence.push({id,status:response.status,error:body.error,beforeSha256:snapshotDigest(before),afterSha256:snapshotDigest(afterState),unchanged:true});
}
after(()=>{
 const directory=new URL('output/pur01-release-next-20261104/',root);mkdirSync(directory,{recursive:true});
 writeFileSync(new URL('api-identity-checks.json',directory),JSON.stringify({actualRoute:'app/api/purchase-requests/route.ts',sqlite:'node:sqlite real transactions in existing adapter',auth:'existing fixture stub',smsAndAttachments:'existing fixture stubs',synthetic:true,productionWrites:0,cases:pur01Evidence},null,2)+'\n');
 db?.close();
});
// Synthetic historical documents remain unversioned and keep their old receipt semantics.
async function historical(items){
 const id='OLD-'+crypto.randomUUID();
 const snapshots=items.map(item=>item.catalogItemId?{...item,itemCode:item.catalogItemId==='C'?'EC1':'EC2',snapshotVersion:1,lineId:crypto.randomUUID()}:item);
 db.prepare('INSERT INTO purchase_requests(id,request_no,subject,items,requested_by_user_id,requested_by_name) VALUES(?,?,?,?,?,?)').run(id,id,'historical fixture',JSON.stringify(snapshots),actor.id,actor.displayName);
 const data=await (await api.GET(new Request('http://localhost/api/purchase-requests?requestId='+id))).json();return data.requests[0];
}

test('actual create derives canonical snapshot and stable line ID, never trusts name/code',async()=>{fixture();const r=await create([{...line,itemName:'tampered',itemCode:'wrong'}]);const [s]=stored(r.id);assert.equal(s.catalogItemId,'C');assert.equal(s.itemCode,'EC1');assert.equal(s.itemName,'قطعه');assert.equal(s.unit,'عدد');assert.equal(s.snapshotVersion,1);assert.ok(s.lineId)});
test('actual API invalid/inactive ID, unit mismatch and duplicate reject whole operation',async()=>{for(const items of [[{...line,catalogItemId:'missing'}],[{...line,unit:'kg'}],[line,line]]){fixture();assert.equal((await post({action:'create',items})).status,400);assert.equal(db.prepare('SELECT count(*) n FROM purchase_requests').get().n,0)}fixture();db.exec("UPDATE inventory_catalog SET is_active=0 WHERE id='C'");assert.equal((await post({action:'create',items:[line]})).status,400)});
test('PUR01 rejects forged selected identities and mixed requests without changing the complete database',async()=>{
 for(const [id,items,message,setup] of [
  ['unknown',[{...line,catalogItemId:'MISSING',freeTextVersion:1}],/کالای پایه معتبر/],
  ['inactive',[line],/کالای پایه معتبر/,"UPDATE inventory_catalog SET is_active=0 WHERE id='C'"],
  ['unit',[{...line,unit:'kg'}],/واحد.*مرجع/],
  ['duplicate',[line,{...line,lineId:'FORGED-LINE'}],/تکراری/],
  ['mixed',[line,{...line,catalogItemId:'MISSING',freeTextVersion:1}],/کالای پایه معتبر/],
 ]){
  fixture();if(setup)db.exec(setup);
  await assertRejectedIdentity(id,{action:'create',items:items.map(item=>({...item,attachmentName:'never.txt',attachmentData:'data:text/plain;base64,QQ=='})),attachment:{name:'never.txt',type:'text/plain',data:'data:text/plain;base64,QQ=='}},message);
 }
});
test('PUR01 selected master overrides forged display snapshots and cannot acquire the free-item policy',async()=>{
 fixture();const masterBefore=db.prepare('SELECT * FROM inventory_catalog ORDER BY id').all();
 const request=await create([{...line,itemName:'FORGED-NAME',itemCode:'FORGED-CODE',snapshotVersion:999,freeTextVersion:1,lineId:'FORGED-LINE'}]);
 const [saved]=stored(request.id);
 assert.equal(saved.catalogItemId,'C');assert.equal(saved.itemName,'قطعه');assert.equal(saved.itemCode,'EC1');assert.equal(saved.unit,'عدد');assert.equal(saved.snapshotVersion,1);
 assert.equal(saved.freeTextVersion,undefined);assert.ok(saved.lineId);assert.notEqual(saved.lineId,'FORGED-LINE');
 assert.deepEqual(db.prepare('SELECT * FROM inventory_catalog ORDER BY id').all(),masterBefore);
 assert.equal(db.prepare('SELECT count(*) n FROM inventory_items').get().n,0);assert.equal(db.prepare('SELECT count(*) n FROM inventory_movements').get().n,0);
 const history=db.prepare('SELECT after_data FROM purchase_request_history WHERE purchase_request_id=?').get(request.id);
 assert.equal(JSON.parse(JSON.parse(history.after_data).items)[0].catalogItemId,'C');
 pur01Evidence.push({id:'canonical-selected-master',status:201,catalogItemId:saved.catalogItemId,itemCode:saved.itemCode,snapshotVersion:saved.snapshotVersion,freePolicyAssigned:false,masterUnchanged:true});
});
test('PUR01 linked edit cannot remove its master ID by forging a free-item marker',async()=>{
 fixture();const request=await create(),[saved]=stored(request.id);
 globalThis.__purchase.attachmentCalls=0;globalThis.__purchase.smsCalls=0;
 await assertRejectedIdentity('linked-edit-drop-id',{action:'edit-request',id:request.id,items:[{...saved,catalogItemId:'',freeTextVersion:1}],editComment:'identity tamper'},/کالای پیوندشده.*کالای پایه/);
});
test('PUR01 master changes after preflight survive an atomic rejection of the new request',async()=>{
 for(const [id,mutation] of [['code',"UPDATE inventory_catalog SET code='CHANGED' WHERE id='C'"],['inactive',"UPDATE inventory_catalog SET is_active=0 WHERE id='C'"]]){
  fixture();let changedState;
  // Existing adapter hook models a change before BEGIN on this same connection;
  // this is not evidence of independent host connections or authentication.
  beforeCommit=()=>{db.exec(mutation);changedState=databaseSnapshot();};
  const response=await post({action:'create',items:[line]}),body=await response.json();
  assert.ok(changedState,'valid selected identity must reach the stock/document transaction');
  assert.equal(response.status,409,JSON.stringify(body));assert.match(body.error,/هم‌زمان.*تغییر/);
  const afterState=databaseSnapshot();assert.deepEqual(afterState,changedState,'rollback must preserve the intervening master change and every technical revision');
  assert.equal(db.prepare('SELECT count(*) n FROM purchase_requests').get().n,0);assert.equal(db.prepare('SELECT count(*) n FROM operation_requests').get().n,0);
  pur01Evidence.push({id:'preflight-'+id,status:response.status,sameConnectionHook:true,beforeSha256:snapshotDigest(changedState),afterSha256:snapshotDigest(afterState),unchanged:true});
 }
});
test('retained edit and committed replay preserve snapshot after master change/deactivation',async()=>{fixture();const key=crypto.randomUUID(),payload={action:'create',items:[line]},r=await create([line],key),s=stored(r.id)[0];db.exec("UPDATE inventory_catalog SET name='rename',is_active=0 WHERE id='C'");assert.equal((await post(payload,key)).headers.get('Idempotency-Status'),'replayed');const response=await post({action:'edit-request',id:r.id,items:[{...s,itemName:'forged',quantity:3}],editComment:'edit'});assert.equal(response.status,200,await response.text());assert.equal(stored(r.id)[0].itemName,'قطعه');assert.equal(stored(r.id)[0].quantity,3);assert.equal((await post({action:'edit-request',id:r.id,items:[{...s,catalogItemId:'missing'}]})).status,400)});
test('master race rolls back claim and document atomically; historical services stay unlinked',async()=>{fixture();beforeCommit=()=>db.exec("UPDATE inventory_catalog SET base_unit='kg' WHERE id='C'");assert.equal((await post({action:'create',items:[line]})).status,409);assert.equal(db.prepare('SELECT count(*) n FROM purchase_requests').get().n,0);assert.equal(db.prepare('SELECT count(*) n FROM operation_requests').get().n,0);const r=await historical([{itemName:'خدمات تعمیر',unit:'خدمت',quantity:1,warehouseId:'W'}]);assert.equal(stored(r.id)[0].catalogItemId,undefined);assert.equal(stored(r.id)[0].itemName,'خدمات تعمیر')});
test('linked receiving never merges same-name unlinked stock and carries exact ID; replay once',async()=>{fixture();const r=await create();db.prepare("UPDATE purchase_requests SET status='purchased' WHERE id=?").run(r.id);db.exec("INSERT INTO inventory_items(id,warehouse_id,item_name,unit,lot_number,current_qty) VALUES('legacy','W','قطعه','عدد','L',7)");assignStage('receive','usr-ghavamzadeh');const payload={action:'mark-received',id:r.id,lots:{0:'L'}},key=crypto.randomUUID();let res=await post(payload,key);assert.equal(res.status,200,await res.text());assert.equal(db.prepare("SELECT current_qty q FROM inventory_items WHERE id='legacy'").get().q,7);assert.equal(db.prepare("SELECT current_qty q FROM inventory_items WHERE catalog_item_id='C'").get().q,2);res=await post(payload,key);assert.equal(res.headers.get('Idempotency-Status'),'replayed');assert.equal(db.prepare('SELECT count(*) n FROM inventory_movements').get().n,1)});

test('receiving uses an explicit role grant rather than a historical account identifier',async()=>{
 fixture();const r=await create();db.prepare("UPDATE purchase_requests SET status='purchased' WHERE id=?").run(r.id);
 const before=databaseSnapshot(),payload={action:'mark-received',id:r.id,lots:{0:'L'}};
 actor.id='usr-ghavamzadeh';
 let response=await post(payload);assert.equal(response.status,403,await response.clone().text());assert.deepEqual(databaseSnapshot(),before);
 actor.permissions=[{viewId:'purchase:receive',canView:1}];
 response=await post(payload);assert.equal(response.status,403,await response.clone().text());assert.deepEqual(databaseSnapshot(),before);
 assignStage('receive','different-authorized-receiver');
 response=await post(payload);assert.equal(response.status,200,await response.clone().text());assert.equal(db.prepare('SELECT count(*) n FROM inventory_movements').get().n,1);
});

test('purchase-scoped active catalog selector normalizes Persian/Arabic and pages without warehouse grant',async()=>{fixture();const lookup=await load('app/api/purchase-catalog/route.ts');db.exec("UPDATE inventory_catalog SET name='كيت ۱۲' WHERE id='C';INSERT INTO inventory_catalog(id,code,name,base_unit,is_active) VALUES('OFF','X','کیت قدیمی','عدد',0)");let res=await lookup.GET(new Request('http://localhost/api/purchase-catalog?q=کیت&pageSize=1'));assert.equal(res.status,200);const b=await res.json();assert.equal(b.items[0].id,'C');assert.deepEqual(Object.keys(b.items[0]).sort(),['baseUnit','code','id','name']);denied='warehouse:view';assert.equal((await lookup.GET(new Request('http://localhost/api/purchase-catalog?q=EC'))).status,200);denied='purchase:view';assert.equal((await lookup.GET(new Request('http://localhost/api/purchase-catalog?q=EC'))).status,403);actor=null;assert.equal((await lookup.GET(new Request('http://localhost/api/purchase-catalog?q=EC'))).status,401)});
test('actual role permission denial and receipt actor restriction write no documents',async()=>{fixture();denied='purchase:record';assert.equal((await post({action:'create',items:[line]})).status,403);denied='';const r=await create();db.prepare("UPDATE purchase_requests SET status='purchased' WHERE id=?").run(r.id);assert.equal((await post({action:'mark-received',id:r.id,lots:{0:'L'}})).status,403);assignStage('buy','usr-saghian');assert.equal((await post({action:'edit-request',id:r.id,items:[line]})).status,403);assert.equal(db.prepare('SELECT count(*) n FROM inventory_movements').get().n,0)});
test('replacement ID revalidates and snapshots new master, duplicate retained line IDs rejected',async()=>{fixture();const r=await create(),s=stored(r.id)[0];let response=await post({action:'edit-request',id:r.id,items:[{...s,catalogItemId:'D'}]});assert.equal(response.status,200,await response.text());assert.equal(stored(r.id)[0].itemCode,'EC2');assert.equal(stored(r.id)[0].lineId,s.lineId);response=await post({action:'edit-request',id:r.id,items:[{...stored(r.id)[0],catalogItemId:''}]});assert.equal(response.status,400)});
test('receipt existing exact-ID pool after name change; stale master unit rejects and no partial inventory',async()=>{fixture();const r=await create();db.prepare("UPDATE purchase_requests SET status='purchased' WHERE id=?").run(r.id);db.exec("UPDATE inventory_catalog SET name='newname',is_active=0 WHERE id='C';INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,unit,lot_number,current_qty) VALUES('exact','W','C','newname','عدد','L',7),('different','W','D','قطعه','عدد','L',11)");assignStage('receive','usr-ghavamzadeh');let response=await post({action:'mark-received',id:r.id,lots:{0:'L'}});assert.equal(response.status,200,await response.text());assert.equal(db.prepare("SELECT current_qty q FROM inventory_items WHERE id='exact'").get().q,9);assert.equal(db.prepare("SELECT current_qty q FROM inventory_items WHERE id='different'").get().q,11);fixture();const r2=await create();db.prepare("UPDATE purchase_requests SET status='purchased' WHERE id=?").run(r2.id);assignStage('receive','usr-ghavamzadeh');beforeCommit=()=>db.exec("UPDATE inventory_catalog SET base_unit='kg' WHERE id='C'");response=await post({action:'mark-received',id:r2.id,lots:{0:'L'}});assert.equal(response.status,409);assert.equal(db.prepare('SELECT count(*) n FROM inventory_movements').get().n,0);assert.equal(db.prepare('SELECT count(*) n FROM inventory_items').get().n,0)});
test('selector minimum length and pagination bind cursor to normalized query; unrelated metadata absent',async()=>{fixture();const lookup=await load('app/api/purchase-catalog/route.ts');let response=await lookup.GET(new Request('http://localhost/api/purchase-catalog?q=E'));assert.deepEqual((await response.json()).items,[]);response=await lookup.GET(new Request('http://localhost/api/purchase-catalog?q=EC&pageSize=1'));const first=await response.json();assert.equal(first.items[0].id,'C');assert.ok(first.nextCursor);response=await lookup.GET(new Request('http://localhost/api/purchase-catalog?'+new URLSearchParams({q:'EC',pageSize:'1',cursor:first.nextCursor})));assert.equal((await response.json()).items[0].id,'D');response=await lookup.GET(new Request('http://localhost/api/purchase-catalog?'+new URLSearchParams({q:'other',cursor:first.nextCursor})));assert.equal(response.status,400)});
test('ambiguous exact catalog receipt destinations reject rather than pick an arbitrary row',async()=>{fixture();const r=await create();db.prepare("UPDATE purchase_requests SET status='purchased' WHERE id=?").run(r.id);db.exec("INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,unit,lot_number,current_qty) VALUES('a','W','C','قطعه','عدد','L',3),('b','W','C','oldname','عدد','L',4)");assignStage('receive','usr-ghavamzadeh');assert.equal((await post({action:'mark-received',id:r.id,lots:{0:'L'}})).status,409);assert.equal(db.prepare('SELECT count(*) n FROM inventory_movements').get().n,0)});

const plateCatalogId='CAT-4ABC6C58-6';
const plateOldCatalogId='CAT-4b748789-2';
const plateName='پیش‌دستی یکبار مصرف';
const plateOldName='پیش دستی یکبار مصرف';
async function plateReceiptFixture({audit=true,legacy=false}={}){
 fixture();
 db.exec("UPDATE warehouses SET code='WH-CONS' WHERE id='W'");
 db.prepare("INSERT INTO inventory_catalog(id,code,name,base_unit,barcode) VALUES(?,'EO1456',?,'عدد','EO1456')").run(plateCatalogId,plateName);
 const stock=db.prepare("INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,unit,supplier,lot_number,current_qty) VALUES(?,'W',?,?,'عدد','','',?)");
 stock.run('PLATE-OPENING',plateCatalogId,plateName,250);
 stock.run('PLATE-PURCHASE',plateCatalogId,plateOldName,1000);
 if(audit)db.prepare(`INSERT INTO audit_events(id,area,action,entity_type,entity_id,summary,before_data,created_by_user_id,created_by_name)
  VALUES('PLATE-MERGE','inventory','inventory-catalog-consolidation:apply','inventory_catalog',?,'آزمون',?,'requester','آزمون')`)
  .run(plateOldCatalogId,JSON.stringify({lotIds:['PLATE-PURCHASE']}));
 const purchaseItem={itemName:legacy?plateOldName:plateName,unit:'عدد',quantity:2,warehouseId:'W'};
 const request=legacy?await historical([purchaseItem]):await create([{...purchaseItem,catalogItemId:plateCatalogId}]);
 db.prepare("UPDATE purchase_requests SET status='purchased' WHERE id=?").run(request.id);
 assignStage('receive','usr-ghavamzadeh');
 return {action:'mark-received',id:request.id,lots:{0:''}};
}
const plateBalances=()=>db.prepare("SELECT id,current_qty AS quantity FROM inventory_items WHERE id GLOB 'PLATE-*' ORDER BY id").all().map(row=>[row.id,row.quantity]);

test('coded plate receiving chooses the single opening row when every sibling came from an audited merge',async()=>{
 const payload=await plateReceiptFixture(),key=crypto.randomUUID();
 const response=await post(payload,key);
 assert.equal(response.status,200,await response.clone().text());
 assert.deepEqual(plateBalances(),[['PLATE-OPENING',252],['PLATE-PURCHASE',1000]]);
 const receipt=db.prepare('SELECT inventory_item_id AS stockId,catalog_item_id AS catalogId,item_code AS code FROM purchase_receipt_lines').get();
 assert.deepEqual({...receipt},{stockId:'PLATE-OPENING',catalogId:plateCatalogId,code:'EO1456'});
 assert.equal((await post(payload,key)).headers.get('Idempotency-Status'),'replayed');
 assert.deepEqual(plateBalances(),[['PLATE-OPENING',252],['PLATE-PURCHASE',1000]]);
});

for(const changePriorLink of [false,true])test(`coded plate receiving ${changePriorLink?'rejects a concurrent change to':'honors'} the prior receipt stock link`,async()=>{
 const {id}=await plateReceiptFixture();
 db.prepare("DELETE FROM inventory_items WHERE id='PLATE-OPENING'").run();
 const payload={action:'mark-received',id,receiptLines:[{lineId:stored(id)[0].lineId,quantity:1,lotNumber:''}]};
 const first=await post(payload);
 assert.equal(first.status,200,await first.clone().text());
 db.prepare("INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,unit,current_qty) VALUES('PLATE-OPENING','W',?,?,'عدد',250)").run(plateCatalogId,plateName);
 const priorStockLink=()=>db.prepare('SELECT inventory_item_id AS stockId FROM purchase_receipt_lines').all().map(row=>row.stockId);
 assert.deepEqual(priorStockLink(),['PLATE-PURCHASE']);
 if(changePriorLink)beforeCommit=()=>db.prepare("UPDATE purchase_receipt_lines SET inventory_item_id='PLATE-OPENING'").run();
 const response=await post(payload);
 assert.equal(response.status,changePriorLink?409:200,await response.clone().text());
 assert.deepEqual(plateBalances(),[['PLATE-OPENING',250],['PLATE-PURCHASE',changePriorLink?1001:1002]]);
 assert.deepEqual(priorStockLink(),changePriorLink?['PLATE-OPENING']:['PLATE-PURCHASE','PLATE-PURCHASE']);
});

for(const mode of ['missing audit','extra matching stock','changed stock at commit','changed audit at commit'])test(`coded plate receiving rejects ambiguous stock with ${mode}`,async()=>{
 const payload=await plateReceiptFixture({audit:mode!=='missing audit'});
 const addStock=()=>db.prepare("INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,unit,current_qty) VALUES('PLATE-ADDED','W',?,?,'عدد',5)").run(plateCatalogId,plateName);
 if(mode==='extra matching stock')addStock();
 if(mode==='changed stock at commit')beforeCommit=addStock;
 if(mode==='changed audit at commit')beforeCommit=()=>db.prepare('UPDATE audit_events SET before_data=? WHERE id=\'PLATE-MERGE\'').run(JSON.stringify({lotIds:[]}));
 const response=await post(payload);
 assert.equal(response.status,409,await response.clone().text());
 assert.deepEqual(plateBalances().filter(([id])=>id!=='PLATE-ADDED'),[['PLATE-OPENING',250],['PLATE-PURCHASE',1000]]);
 assert.equal(db.prepare('SELECT COUNT(*) AS n FROM purchase_receipt_lines').get().n,0);
 assert.equal(db.prepare('SELECT COUNT(*) AS n FROM inventory_movements').get().n,0);
});

test('legacy plate receiving still uses its historical name and leaves the purchase snapshot blank',async()=>{
 const payload=await plateReceiptFixture({legacy:true}),snapshot=stored(payload.id);
 const response=await post(payload);
 assert.equal(response.status,200,await response.clone().text());
 assert.deepEqual(plateBalances(),[['PLATE-OPENING',250],['PLATE-PURCHASE',1002]]);
 assert.deepEqual(stored(payload.id),snapshot);
 const receipt=db.prepare('SELECT inventory_item_id AS stockId,catalog_item_id AS catalogId,item_code AS code FROM purchase_receipt_lines').get();
 assert.deepEqual({...receipt},{stockId:'PLATE-PURCHASE',catalogId:'',code:''});
});

for(const order of ['linked-first','legacy-first'])for(const pool of ['empty','legacy','canonical','different','unknown'])test(`mixed receipt ${order} with ${pool} existing pool keeps identities independent`,async()=>{
 fixture();const legacy={itemName:'قطعه',unit:'عدد',quantity:3,warehouseId:'W'},items=order==='linked-first'?[line,legacy]:[legacy,line];const r=await historical(items);db.prepare("UPDATE purchase_requests SET status='purchased' WHERE id=?").run(r.id);
 if(pool!=='empty')db.prepare("INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,unit,lot_number,current_qty) VALUES('prior','W',?,'قطعه','عدد','L',7)").run({legacy:'',canonical:'C',different:'D',unknown:'missing'}[pool]);
 assignStage('receive','usr-ghavamzadeh');const payload={action:'mark-received',id:r.id,lots:{0:'L',1:'L'}},key=crypto.randomUUID();let response=await post(payload,key);assert.equal(response.status,200,await response.clone().text());
 const rows=db.prepare('SELECT catalog_item_id c,current_qty q FROM inventory_items ORDER BY id').all();assert.equal(rows.filter(x=>x.c==='C').reduce((a,x)=>a+x.q,0),pool==='canonical'?12:2);assert.equal(rows.filter(x=>x.c==='').reduce((a,x)=>a+x.q,0),pool==='legacy'?10:pool==='empty'?3:0);if(['different','unknown'].includes(pool))assert.equal(db.prepare("SELECT current_qty q FROM inventory_items WHERE id='prior'").get().q,10);
 assert.equal(db.prepare('SELECT count(*) n FROM inventory_movements').get().n,2);const history=db.prepare("SELECT count(*) n FROM purchase_request_history WHERE action='mark-received'").get().n;assert.equal(history,1);response=await post(payload,key);assert.equal(response.headers.get('Idempotency-Status'),'replayed');assert.equal(db.prepare('SELECT count(*) n FROM inventory_movements').get().n,2);assert.equal(db.prepare("SELECT count(*) n FROM purchase_request_history WHERE action='mark-received'").get().n,1);
});
for(const order of ['linked-first','legacy-first'])test(`mixed receipt ${order} rolls back every staged stock/history on concurrent legacy insert`,async()=>{
 fixture();const legacy={itemName:'قطعه',unit:'عدد',quantity:3,warehouseId:'W'},r=await historical(order==='linked-first'?[line,legacy]:[legacy,line]);db.prepare("UPDATE purchase_requests SET status='purchased' WHERE id=?").run(r.id);assignStage('receive','usr-ghavamzadeh');const oldHistory=db.prepare('SELECT count(*) n FROM purchase_request_history').get().n,oldClaims=db.prepare('SELECT count(*) n FROM operation_requests').get().n;
 beforeCommit=()=>db.exec("INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,unit,lot_number,current_qty) VALUES('racer','W','','قطعه','عدد','L',9)");const response=await post({action:'mark-received',id:r.id,lots:{0:'L',1:'L'}});assert.equal(response.status,409);assert.equal(db.prepare('SELECT count(*) n FROM inventory_movements').get().n,0);assert.equal(db.prepare('SELECT count(*) n FROM inventory_items').get().n,1);assert.equal(db.prepare("SELECT current_qty q FROM inventory_items WHERE id='racer'").get().q,9);assert.equal(db.prepare('SELECT count(*) n FROM purchase_request_history').get().n,oldHistory);assert.equal(db.prepare('SELECT count(*) n FROM operation_requests').get().n,oldClaims);assert.equal(db.prepare('SELECT status FROM purchase_requests WHERE id=?').get(r.id).status,'purchased');
});

test('ordinary unlinked receipt reuses single captured canonical stock without snapshot backfill',async()=>{fixture();const r=await historical([{itemName:'قطعه',unit:'عدد',quantity:2,warehouseId:'W'}]);db.prepare("UPDATE purchase_requests SET status='purchased' WHERE id=?").run(r.id);db.exec("INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,unit,lot_number,current_qty) VALUES('prior','W','C','قطعه','عدد','L',7)");assignStage('receive','usr-ghavamzadeh');const res=await post({action:'mark-received',id:r.id,lots:{0:'L'}});assert.equal(res.status,200);assert.equal(db.prepare('SELECT count(*) n FROM inventory_items').get().n,1);assert.equal(db.prepare("SELECT current_qty q FROM inventory_items WHERE id='prior'").get().q,9);assert.equal(stored(r.id)[0].catalogItemId,undefined)});
test('ambiguous preexisting old-key stock fails before any write or audit',async()=>{fixture();const r=await historical([{itemName:'قطعه',unit:'عدد',quantity:2,warehouseId:'W'}]);db.prepare("UPDATE purchase_requests SET status='purchased' WHERE id=?").run(r.id);db.exec("INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,unit,lot_number,current_qty) VALUES('a','W','C','قطعه','عدد','L',7),('b','W','','قطعه','عدد','L',8)");assignStage('receive','usr-ghavamzadeh');const before=db.prepare('SELECT count(*) n FROM purchase_request_history').get().n;assert.equal((await post({action:'mark-received',id:r.id,lots:{0:'L'}})).status,409);assert.equal(db.prepare('SELECT count(*) n FROM inventory_movements').get().n,0);assert.equal(db.prepare('SELECT count(*) n FROM purchase_request_history').get().n,before)});
for(const mutation of ["UPDATE inventory_items SET current_qty=8 WHERE id='prior'","UPDATE inventory_items SET catalog_item_id='D' WHERE id='prior'","INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,unit,lot_number,current_qty) VALUES('extra','W','','قطعه','عدد','L',4)"])test(`captured legacy target race rolls back: ${mutation}`,async()=>{fixture();const r=await historical([{itemName:'قطعه',unit:'عدد',quantity:2,warehouseId:'W'}]);db.prepare("UPDATE purchase_requests SET status='purchased' WHERE id=?").run(r.id);db.exec("INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,unit,lot_number,current_qty) VALUES('prior','W','C','قطعه','عدد','L',7)");assignStage('receive','usr-ghavamzadeh');const h=db.prepare('SELECT count(*) n FROM purchase_request_history').get().n,c=db.prepare('SELECT count(*) n FROM operation_requests').get().n;beforeCommit=()=>db.exec(mutation);const response=await post({action:'mark-received',id:r.id,lots:{0:'L'}});assert.equal(response.status,409,await response.text());assert.equal(db.prepare('SELECT count(*) n FROM inventory_movements').get().n,0);assert.equal(db.prepare('SELECT count(*) n FROM purchase_request_history').get().n,h);assert.equal(db.prepare('SELECT count(*) n FROM operation_requests').get().n,c);assert.equal(db.prepare('SELECT status FROM purchase_requests WHERE id=?').get(r.id).status,'purchased')});

test('new text-only and mixed purchases accept names and units without creating master data',async()=>{
 for(const items of [[{itemName:'کالای آزاد',unit:'متر ویژه',quantity:1,warehouseId:'W'}],[line,{itemName:'کالای آزاد',unit:'متر ویژه',quantity:1,warehouseId:'W'}]]){
  fixture();const doc=await create(items),free=stored(doc.id).find(i=>!i.catalogItemId);
  assert.equal(free.freeTextVersion,1);assert.ok(free.lineId);
  assert.equal(db.prepare('SELECT count(*) n FROM inventory_catalog').get().n,3);
 }
 for(const missing of [{itemName:'',unit:'عدد'},{itemName:'آزاد',unit:''},{itemName:'آزاد'}]){
  fixture();assert.equal((await post({action:'create',items:[{...missing,quantity:1,warehouseId:'W'}]})).status,400);
  assert.equal(db.prepare('SELECT count(*) n FROM purchase_requests').get().n,0);
 }
 fixture();const doc=await historical([{itemName:'کالای قدیمی',unit:'عدد',quantity:2,warehouseId:'W'}]),prior=stored(doc.id);
 const res=await post({action:'edit-request',id:doc.id,items:prior,notes:'صرفاً توضیح'});assert.equal(res.status,200,await res.clone().text());
 assert.equal(stored(doc.id)[0].catalogItemId,undefined);assert.equal(stored(doc.id)[0].freeTextVersion,undefined);
});

test('new free receipt defines a selectable master only on positive receipt, preserving immutable snapshots and replay',async()=>{
 fixture();const doc=await create([{itemName:'کالای آزاد',unit:'متر ویژه',quantity:3,warehouseId:'W'}]),original=db.prepare('SELECT items FROM purchase_requests WHERE id=?').get(doc.id).items;
 db.prepare("UPDATE purchase_requests SET status='purchased' WHERE id=?").run(doc.id);assignStage('receive','usr-ghavamzadeh');
 const payload={action:'mark-received',id:doc.id,receiptLines:[{lineId:stored(doc.id)[0].lineId,quantity:1,lotNumber:'FREE'}]},key=crypto.randomUUID();
 let res=await post(payload,key);assert.equal(res.status,200,await res.clone().text());const first=(await res.json()).receipt;
 const master=db.prepare("SELECT * FROM inventory_catalog WHERE name='کالای آزاد'").get();assert.ok(master);assert.match(master.code,/^ITM-/);assert.equal(master.base_unit,'متر ویژه');assert.equal(master.created_by_user_id,'usr-ghavamzadeh');
 const stock=db.prepare("SELECT * FROM inventory_items WHERE catalog_item_id=?").get(master.id);assert.equal(stock.current_qty,1);
 assert.equal(first.lines[0].catalogItemId,'');assert.equal(first.lines[0].inventoryItemId,stock.id);assert.equal(db.prepare('SELECT items FROM purchase_requests WHERE id=?').get(doc.id).items,original);
 res=await post(payload,key);assert.equal(res.headers.get('Idempotency-Status'),'replayed');assert.equal((await res.json()).receipt.id,first.id);
 payload.receiptLines[0].quantity=2;res=await post(payload);assert.equal(res.status,200,await res.clone().text());assert.equal((await res.json()).purchaseRequest.status,'received');
 assert.equal(db.prepare("SELECT count(*) n FROM inventory_catalog WHERE name='کالای آزاد'").get().n,1);assert.equal(db.prepare('SELECT current_qty FROM inventory_items WHERE id=?').get(stock.id).current_qty,3);
 const lookup=await load('app/api/purchase-catalog/route.ts'),result=await (await lookup.GET(new Request('http://localhost/api/purchase-catalog?q=آزاد'))).json();assert.equal(result.items[0].id,master.id);
 assignStage(null,'requester');const next=await create([{catalogItemId:master.id,itemName:master.name,unit:master.base_unit,quantity:1,warehouseId:'W'}]);assert.equal(stored(next.id)[0].catalogItemId,master.id);
});

test('free receipt reuses only compatible active named master and protects old inventory and historical originals',async()=>{
 fixture();const doc=await create([{itemName:'قطعه',unit:'عدد',quantity:1,warehouseId:'W'}]);db.prepare("UPDATE purchase_requests SET status='purchased' WHERE id=?").run(doc.id);db.exec("INSERT INTO inventory_items(id,warehouse_id,item_name,unit,lot_number,current_qty) VALUES('OLD','W','قطعه','عدد','L',7)");assignStage('receive','usr-ghavamzadeh');
 const res=await post({action:'mark-received',id:doc.id,lots:{0:'L'}});assert.equal(res.status,200,await res.clone().text());assert.equal(db.prepare("SELECT current_qty FROM inventory_items WHERE id='OLD'").get().current_qty,7);assert.equal(db.prepare("SELECT current_qty FROM inventory_items WHERE catalog_item_id='C'").get().current_qty,1);assert.equal(db.prepare('SELECT count(*) n FROM inventory_catalog').get().n,3);
});

test('free receipt rejects inactive or incompatible named master and rolls back every planned definition on failure',async()=>{
 for(const sql of ["UPDATE inventory_catalog SET is_active=0 WHERE id='C'","UPDATE inventory_catalog SET base_unit='kg' WHERE id='C'"]){
  fixture();const doc=await create([{itemName:'آزاد نو',unit:'عدد',quantity:1,warehouseId:'W'},{itemName:'قطعه',unit:'عدد',quantity:1,warehouseId:'W'}]);db.prepare("UPDATE purchase_requests SET status='purchased' WHERE id=?").run(doc.id);db.exec(sql);assignStage('receive','usr-ghavamzadeh');
  const before=db.prepare('SELECT count(*) n FROM operation_requests').get().n,res=await post({action:'mark-received',id:doc.id,lots:{0:'L',1:'L'}});assert.equal(res.status,409,await res.clone().text());
  for(const table of ['purchase_receipts','purchase_receipt_lines','inventory_movements','inventory_items'])assert.equal(db.prepare(`SELECT count(*) n FROM ${table}`).get().n,0);
  assert.equal(db.prepare('SELECT count(*) n FROM inventory_catalog').get().n,3);assert.equal(db.prepare('SELECT count(*) n FROM operation_requests').get().n,before);
 }
 fixture();const doc=await create([{itemName:'رقابت',unit:'عدد',quantity:1,warehouseId:'W'}]);db.prepare("UPDATE purchase_requests SET status='purchased' WHERE id=?").run(doc.id);assignStage('receive','usr-ghavamzadeh');
 beforeCommit=()=>db.prepare("INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES('RACE','RACE','رقابت','kg')").run();
 assert.equal((await post({action:'mark-received',id:doc.id,lots:{0:'L'}})).status,409);assert.equal(db.prepare('SELECT count(*) n FROM purchase_receipts').get().n,0);assert.equal(db.prepare('SELECT count(*) n FROM inventory_items').get().n,0);assert.equal(db.prepare("SELECT count(*) n FROM inventory_catalog WHERE name='رقابت'").get().n,1);
});

test('zero and forbidden free receipts create no definition',async()=>{
 fixture();const doc=await create([{itemName:'صفر',unit:'عدد',quantity:1,warehouseId:'W'}]);db.prepare("UPDATE purchase_requests SET status='purchased' WHERE id=?").run(doc.id);
 assert.equal((await post({action:'mark-received',id:doc.id,lots:{0:'L'}})).status,403);assignStage('receive','usr-ghavamzadeh');
 assert.equal((await post({action:'mark-received',id:doc.id,receiptLines:[{lineId:stored(doc.id)[0].lineId,quantity:0}]})).status,400);assert.equal(db.prepare('SELECT count(*) n FROM inventory_catalog').get().n,3);
});

test('minimum-source create rechecks free stock, open coverage, identity and snapshot atomically',async()=>{
 fixture();actor.roleTitle='مدیر تولید';
 db.exec("INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,unit,current_qty,min_qty) VALUES('MIN','W','C','قطعه','عدد',4,10)");
 const lookup=await load('app/api/purchase-minimum/route.ts');
 let response=await lookup.GET(new Request('http://localhost/api/purchase-minimum'));assert.equal(response.status,200,await response.clone().text());
 const [row]=(await response.json()).rows;assert.equal(row.quantity,6);
 const requestLine={...line,minimumSource:row.minimumSource,quantity:3};
 const created=await create([requestLine]);assert.deepEqual(stored(created.id)[0].minimumSource,row.minimumSource);
 response=await post({action:'create',items:[requestLine]});assert.equal(response.status,409,await response.clone().text());
 response=await lookup.GET(new Request('http://localhost/api/purchase-minimum'));const [next]=(await response.json()).rows;assert.equal(next.quantity,3);
 const before=db.prepare('SELECT count(*) n FROM purchase_requests').get().n;
 beforeCommit=()=>db.exec("UPDATE inventory_items SET current_qty=5 WHERE id='MIN'");
 response=await post({action:'create',items:[{...line,quantity:3,minimumSource:next.minimumSource}]});assert.equal(response.status,409,await response.clone().text());
 assert.equal(db.prepare('SELECT count(*) n FROM purchase_requests').get().n,before);
 denied='material-needs:view';response=await post({action:'create',items:[{...line,quantity:1,minimumSource:next.minimumSource}]});assert.equal(response.status,403);
});

test('minimum purchase rejects warehouse keeper revocation between preflight and commit',async()=>{
 fixture();db.prepare("UPDATE warehouses SET keeper_user_id=? WHERE id='W'").run(actor.id);
 db.exec("INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,unit,current_qty,min_qty) VALUES('MIN','W','C','قطعه','عدد',4,10)");
 const lookup=await load('app/api/purchase-minimum/route.ts'),response=await lookup.GET(new Request('http://localhost/api/purchase-minimum'));
 const [row]=(await response.json()).rows;assert.ok(row?.eligible);
 beforeCommit=()=>db.exec("UPDATE warehouses SET keeper_user_id='OTHER' WHERE id='W'");
 const result=await post({action:'create',items:[{...line,quantity:2,minimumSource:row.minimumSource}]});assert.equal(result.status,409,await result.clone().text());
 assert.equal(db.prepare('SELECT count(*) n FROM purchase_requests').get().n,0);assert.equal(db.prepare('SELECT count(*) n FROM operation_requests').get().n,0);
});

test('PUR02 CREATE: all four canonical count units reject fractional quantity with 422 and a precise field path',async()=>{
 for(const unit of ['عدد','کارتن','بسته','ست']){
  fixture();db.prepare("UPDATE inventory_catalog SET base_unit=? WHERE id='C'").run(unit);
  const response=await post({action:'create',items:[{...line,unit,quantity:2.5}]});
  assert.equal(response.status,422,await response.clone().text());
  const body=await response.json();assert.match(body.fieldErrors['items[0].quantity'],/صحیح/);
  for(const table of ['purchase_requests','purchase_request_history','operation_requests','user_notifications','inventory_movements'])assert.equal(db.prepare(`SELECT COUNT(*) n FROM ${table}`).get().n,0);
 }
});
test('PUR02 CREATE: integer counts, weight and volume decimals keep their original quantity without a new cap',async()=>{
 for(const [unit,quantity] of [['عدد',120],['کارتن',2],['بسته',3],['ست',4],['کیلوگرم',0.1234567],['لیتر',2.5],['رول',0.25],['واحد نامشخص',0.5],['عدد',999999999999]]){
  fixture();db.prepare("UPDATE inventory_catalog SET base_unit=? WHERE id='C'").run(unit);
  const request=await create([{...line,unit,quantity}]);assert.equal(stored(request.id)[0].quantity,quantity);
 }
});
test('PUR02 CREATE: mixed request rejects atomically before attachment/SMS/claims and forged units cannot bypass master',async()=>{
 fixture();const before=JSON.stringify(db.prepare('SELECT * FROM inventory_catalog ORDER BY id').all());
 const response=await post({action:'create',items:[line,{...line,catalogItemId:'D',quantity:2.5,attachmentName:'never.txt',attachmentData:'data:text/plain;base64,QQ=='}]});
 assert.equal(response.status,422,await response.clone().text());assert.ok((await response.json()).fieldErrors['items[1].quantity']);
 for(const table of ['purchase_requests','purchase_request_history','operation_requests','user_notifications','inventory_movements'])assert.equal(db.prepare(`SELECT COUNT(*) n FROM ${table}`).get().n,0);
 assert.equal(JSON.stringify(db.prepare('SELECT * FROM inventory_catalog ORDER BY id').all()),before);
 assert.equal(globalThis.__purchase.attachmentCalls,0);assert.equal(globalThis.__purchase.smsCalls,0);
 assert.equal((await post({action:'create',items:[{...line,unit:'کیلوگرم',quantity:2.5}]})).status,400);
 assert.equal(db.prepare('SELECT COUNT(*) n FROM purchase_requests').get().n,0);
});
test('PUR02 boundary: editing an existing request still preserves the previous fractional behavior',async()=>{
 fixture();const request=await create(),original=stored(request.id)[0];
 const response=await post({action:'edit-request',id:request.id,items:[{...original,quantity:2.5}]});
 assert.equal(response.status,200,await response.clone().text());assert.equal(stored(request.id)[0].quantity,2.5);
});

test('PARSER CREATE: Persian Arabic Latin text and valid decimals normalize with the existing form rules',async()=>{
 for(const [raw,expected,unit] of [['۱۲۰',120,'عدد'],['١٢٠',120,'عدد'],['120',120,'عدد'],['۲٫۵',2.5,'کیلوگرم'],['٢٫٥',2.5,'کیلوگرم'],['2.5',2.5,'لیتر'],['۱٬۲۳۴٫۵۶۷',1234.567,'کیلوگرم'],['1,234.567',1234.567,'لیتر'],['1 234.567',1234.567,'کیلوگرم'],['.125',.125,'لیتر']]){
  fixture();db.prepare("UPDATE inventory_catalog SET base_unit=? WHERE id='C'").run(unit);
  const request=await create([{...line,unit,quantity:raw}]);assert.equal(stored(request.id)[0].quantity,expected);
 }
});
test('PARSER CREATE: scientific strings, invalid text and nonnumeric types reject the whole request without side effects',async()=>{
 fixture();const before=JSON.stringify(db.prepare('SELECT * FROM inventory_catalog ORDER BY id').all());
 for(const quantity of ['1e3','2E+3','1e-3','0x10','abc','','0','-5','1,23','1 2','2.5.0','Infinity',true,[120],null]){
  const response=await post({action:'create',items:[line,{...line,catalogItemId:'D',quantity,attachmentName:'never.txt',attachmentData:'data:text/plain;base64,QQ=='}]});
  assert.equal(response.status,400,await response.clone().text());
  for(const table of ['purchase_requests','purchase_request_history','operation_requests','user_notifications','inventory_movements'])assert.equal(db.prepare(`SELECT count(*) n FROM ${table}`).get().n,0);
  assert.equal(globalThis.__purchase.smsCalls,0);assert.equal(globalThis.__purchase.attachmentCalls,0);
 }
 assert.equal(JSON.stringify(db.prepare('SELECT * FROM inventory_catalog ORDER BY id').all()),before);
});
test('PARSER CREATE: normalized fractional count still rejects with 422 while numeric inputs keep current precision',async()=>{
 fixture();const response=await post({action:'create',items:[{...line,quantity:'۲٫۵'}]});assert.equal(response.status,422,await response.clone().text());assert.ok((await response.json()).fieldErrors['items[0].quantity']);
 for(const quantity of [1e-19,.1234567,1e3,999999999999]){
  fixture();db.exec("UPDATE inventory_catalog SET base_unit='کیلوگرم' WHERE id='C'");
  const request=await create([{...line,unit:'کیلوگرم',quantity}]);assert.equal(stored(request.id)[0].quantity,quantity);
 }
});
test('PARSER boundary: edit retains the previous Number parsing and stored history is not re-normalized',async()=>{
 fixture();const request=await create(),original=stored(request.id)[0];
 let response=await post({action:'edit-request',id:request.id,items:[{...original,quantity:'1e3'}]});assert.equal(response.status,200,await response.clone().text());assert.equal(stored(request.id)[0].quantity,1000);
 const before=JSON.stringify(stored(request.id)),history=db.prepare('SELECT COUNT(*) n FROM purchase_request_history').get().n;
 response=await post({action:'edit-request',id:request.id,items:[{...stored(request.id)[0],quantity:'۱۲۰'}]});assert.equal(response.status,400);assert.equal(JSON.stringify(stored(request.id)),before);assert.equal(db.prepare('SELECT COUNT(*) n FROM purchase_request_history').get().n,history);
});

test('free partial receipt follows its first master ID after rename without changing immutable snapshots',async()=>{
 fixture();const doc=await create([{itemName:'نام ثابت رسید',unit:'عدد',quantity:2,warehouseId:'W'}]);db.prepare("UPDATE purchase_requests SET status='purchased' WHERE id=?").run(doc.id);assignStage('receive','usr-ghavamzadeh');
 const payload={action:'mark-received',id:doc.id,receiptLines:[{lineId:stored(doc.id)[0].lineId,quantity:1,lotNumber:'L'}]};let r=await post(payload);assert.equal(r.status,200,await r.clone().text());
 db.exec("UPDATE inventory_catalog SET name='نام تغییرکرده' WHERE name='نام ثابت رسید'");r=await post(payload);assert.equal(r.status,200,await r.clone().text());assert.equal(db.prepare('SELECT count(*) n FROM purchase_receipts').get().n,2);assert.equal(db.prepare("SELECT count(*) n FROM inventory_catalog WHERE name='نام ثابت رسید'").get().n,0);assert.equal(db.prepare('SELECT count(*) n FROM inventory_items').get().n,1);assert.equal(db.prepare('SELECT current_qty FROM inventory_items').get().current_qty,2);assert.equal(stored(doc.id)[0].itemName,'نام ثابت رسید');
});
test('free policy survives actual purchased quantities and mixed same-name receiving reuses one master and stock row',async()=>{
 fixture();const doc=await create([{itemName:'قطعه',unit:'عدد',quantity:3,warehouseId:'W'},line]);db.prepare("UPDATE purchase_requests SET status='purchasing',buyer_user_id='usr-saghian' WHERE id=?").run(doc.id);assignStage('buy','usr-saghian');
 const original=stored(doc.id);let r=await post({action:'mark-purchased',id:doc.id,purchasedItems:original.map(item=>({lineId:item.lineId,quantity:2}))});assert.equal(r.status,200,await r.clone().text());assert.equal(stored(doc.id)[0].freeTextVersion,1);assignStage('receive','usr-ghavamzadeh');
 r=await post({action:'mark-received',id:doc.id,lots:{0:'L',1:'L'}});assert.equal(r.status,200,await r.clone().text());assert.equal(db.prepare("SELECT count(*) n FROM inventory_items WHERE catalog_item_id='C'").get().n,1);assert.equal(db.prepare("SELECT current_qty FROM inventory_items WHERE catalog_item_id='C'").get().current_qty,4);assert.equal(db.prepare('SELECT count(*) n FROM inventory_catalog').get().n,3);
});

test('new free edits require explicit name and unit even when submitted marker is omitted',async()=>{
 fixture();const doc=await create([{itemName:'ویرایش آزاد',unit:'متر ویژه',quantity:2,warehouseId:'W'}]),old=stored(doc.id)[0],before=db.prepare('SELECT items FROM purchase_requests WHERE id=?').get(doc.id).items;
 for(const candidate of [{...old,unit:''},{...old,unit:undefined},{...old,unit:'',freeTextVersion:undefined},{...old,itemName:''}]){
  const res=await post({action:'edit-request',id:doc.id,items:[candidate]});assert.equal(res.status,400,await res.clone().text());assert.equal(db.prepare('SELECT items FROM purchase_requests WHERE id=?').get(doc.id).items,before);
 }
 const res=await post({action:'edit-request',id:doc.id,items:[{...old,itemName:'نام تازه',unit:'متر',quantity:3}]});assert.equal(res.status,200,await res.clone().text());assert.equal(stored(doc.id)[0].freeTextVersion,1);assert.equal(stored(doc.id)[0].lineId,old.lineId);
});

test('appending a new free line to edit cannot inherit a default unit without supplying one',async()=>{
 fixture();const doc=await create(),before=db.prepare('SELECT items FROM purchase_requests WHERE id=?').get(doc.id).items;
 const r=await post({action:'edit-request',id:doc.id,items:[...stored(doc.id),{itemName:'قلم تازه',quantity:1,warehouseId:'W'}]});assert.equal(r.status,400,await r.clone().text());assert.equal(db.prepare('SELECT items FROM purchase_requests WHERE id=?').get(doc.id).items,before);
});
