import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import ts from 'typescript';
import {cleanroomKeeperRole,materialsKeeperRole,packagingKeeperRole,warehouseExistingNetworkReadScope,warehouseManageSettingsScope,warehousePackingAccessAdminScope,warehousePackingLegacyMovementId,warehousePackingLegacyMovementScope,warehousePackingPrimaryId} from '../app/lib/jk4-access-names.mjs';
import {enforceRequestOperation,warehouseInventoryOutputScope} from '../app/lib/access-operations.mjs';
import {permissionAllows} from '../app/lib/access-policy.mjs';
const root=new URL('../',import.meta.url),data=s=>'data:text/javascript;base64,'+Buffer.from(s).toString('base64');
let db,actor,beforeDispatchCommit,writes=0,denied="",strictOperations=false;
const adapter={prepare(sql){let args=[];return {sql,bind(...v){args=v;return this;},async first(){return db.prepare(sql).get(...args)??null;},async all(){return {results:db.prepare(sql).all(...args)};},async run(){writes++;return db.prepare(sql).run(...args);}};},async batch(items){if(beforeDispatchCommit&&items.some(item=>/BPA_TRANSFER_DISPATCH_STATE|TRANSFER_STATE_CONFLICT|TRANSFER_RECEIVE_CONFLICT|TRANSFER_RETURN_CONFLICT/.test(item.sql))){const hook=beforeDispatchCommit;beforeDispatchCommit=null;await hook();}db.exec('BEGIN');try{for(const s of items)await (/^\s*(SELECT|PRAGMA)/.test(s.sql)?s.all():s.run());db.exec('COMMIT');}catch(e){db.exec('ROLLBACK');throw e;}}};
globalThis.__crCustody={adapter,get user(){return actor;},allow(v,a){return `${v}:${a}`!==denied;},
  authorize(request){return strictOperations?enforceRequestOperation(actor,request,permissionAllows):undefined;}};

const auth=data('export const requireSessionUser=async request=>{await globalThis.__crCustody.authorize(request);return globalThis.__crCustody.user};export const requireRolePermission=async(u,v,a)=>{if(!globalThis.__crCustody.allow(v,a))throw new Error("ROLE_PERMISSION_DENIED")};export const hasRolePermission=async(u,v,a)=>globalThis.__crCustody.allow(v,a);export const isProductionManager=u=>u.id==="manager";');
let scopeSource=readFileSync(new URL('db/warehouse-access.ts',root),'utf8').replace('"./auth"',JSON.stringify(auth)).replace('"../app/lib/cleanroom-custody.mjs"',JSON.stringify(new URL('app/lib/cleanroom-custody.mjs',root).href));
const scopeUrl=data(ts.transpileModule(scopeSource,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText);
async function loadRoute(path){let s=readFileSync(new URL(path,root),'utf8').replace('"../../../db"',JSON.stringify(data('export const getD1=()=>globalThis.__crCustody.adapter;'))).replace('"../../../db/runtime-schema"',JSON.stringify(data('export {RUNTIME_SCHEMA_MISSING,runtimeSchemaErrorMessage} from '+JSON.stringify(new URL('tests/helpers/runtime-schema-errors.mjs',root).href)+';export const getRuntimeD1=()=>globalThis.__crCustody.adapter;'))).replace('"../../../db/audit"',JSON.stringify(data('export const writeAudit=async()=>{};'))).replace('"../../../db/auth"',JSON.stringify(auth)).replace('"../../../db/warehouse-access"',JSON.stringify(scopeUrl)).replace(/(['"])(\.\.\/\.\.\/lib\/[^'"\n]+\.mjs)\1/g,(_,q,p)=>JSON.stringify(new URL(p,new URL(path,root)).href));return import(data(ts.transpileModule(s,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText));}
const api=await loadRoute('app/api/warehouses/route.ts'),transfers=await loadRoute('app/api/warehouse-transfers/route.ts'),quality=await loadRoute('app/api/quality-releases/route.ts');
const requests=await loadRoute('app/api/cleanroom-material-requests/route.ts');
const get=api=>api.GET(new Request('http://localhost/api'));
const post=(api,payload)=>api.POST(new Request(strictOperations?'http://localhost/api/warehouses':'http://localhost/api',{method:'POST',headers:{'Idempotency-Key':crypto.randomUUID()},body:JSON.stringify(payload)}));
function fixture(){db?.close();db=new DatabaseSync(':memory:');for(const f of readdirSync(new URL('drizzle/',root)).filter(f=>/^\d{4}_.+\.sql$/.test(f)).sort())db.exec(readFileSync(new URL('drizzle/'+f,root),'utf8'));db.exec(`INSERT INTO factory_users(id,username,display_name,role_title) VALUES('usr-vahedi','vahedi','واحدی','انبار کلین‌روم'),('usr-ghavamzadeh','ghavam','قوام','سرپرست انبارها');INSERT INTO warehouses(id,code,name,warehouse_type,keeper_user_id,keeper_name) VALUES('clean','WH-CLEAN','کلین‌روم','cleanroom','usr-vahedi','واحدی'),('assembly','WH-ASSEMBLY','مونتاژ','assembly','','');INSERT INTO inventory_items(id,warehouse_id,item_name,unit,current_qty,lot_number) VALUES('stock','clean','قطعه','عدد',100,'L1');INSERT INTO cleanroom_material_requests(id,request_no,production_order_id,order_code,product_name,bom_revision_id,bom_revision_no,cleanroom_warehouse_id,needed_date,requested_by_user_id,requested_by_name,status) VALUES('req','CR-1','','','محصول','',0,'clean','1405/08/01','supervisor','سرپرست','partially_delivered');INSERT INTO cleanroom_material_request_lines(id,request_id,bom_line_id,item_name,unit,requested_qty,delivered_qty,inventory_item_id,lot_number) VALUES('prior','req','','قطعه','عدد',20,20,'stock','L1'),('pending','req','','قطعه','عدد',0,0,'','');`);actor={id:'usr-vahedi',displayName:'واحدی',roleTitle:'انبار کلین‌روم'};writes=0;denied="";}

const movement=(warehouseId='clean')=>({action:'record-movement',warehouseId,movementType:'in',itemId:'stock',quantity:3,movementDate:'1405/08/01'});
test('assistant inventory files do not authorize any generic warehouse API output',async()=>{
  fixture();
  actor.permissions=[{viewId:'warehouse',canView:1},{viewId:'warehouse:stock',canView:1},
    {viewId:'warehouse:history',canView:1},{viewId:warehouseInventoryOutputScope,canView:1,canExport:1,canPrint:1}];
  strictOperations=true;
  const report=new URL('http://localhost/api/warehouses?section=inventory-output');
  try{
    for(const action of ['export','print']){
      assert.equal(permissionAllows(actor,warehouseInventoryOutputScope,action),true);
      report.searchParams.set('purpose',action);
      assert.equal((await api.GET(new Request(report))).status,403);
      const cardex=new URL(report);cardex.searchParams.set('warehouseId','clean');cardex.searchParams.set('stockItemId','stock');
      assert.equal((await api.GET(new Request(cardex))).status,403);
    }
    actor.permissions[0].canExport=1;actor.permissions[1].canExport=1;
    assert.equal((await api.GET(new Request('http://localhost/api/warehouses?section=stock&purpose=export'))).status,200);
    assert.equal(writes,0);
  }finally{strictOperations=false;}
});
test('warehouse GET capabilities exclude broad former keeper but include active Vahedi without writes',async()=>{fixture();actor={id:'usr-ghavamzadeh',roleTitle:'سرپرست انبارها',displayName:'قوام'};let body=await (await get(api)).json();assert.equal(body.permissions.recordWarehouseIds.includes('clean'),false);assert.equal(writes,0);actor={id:'usr-vahedi',roleTitle:'برنامه‌ریزی',displayName:'واحدی'};body=await (await get(api)).json();assert.equal(body.permissions.recordWarehouseIds.includes('clean'),true);assert.equal(writes,0);});
test('manual cleanroom movement rejects broad managers and accepts Vahedi only with role permission',async()=>{fixture();actor={id:'manager',roleTitle:'مدیر تولید',displayName:'مدیر'};assert.equal((await post(api,movement())).status,403);actor={id:'usr-vahedi',roleTitle:'برنامه‌ریزی',displayName:'واحدی'};denied='warehouse:record';assert.equal((await post(api,movement())).status,403);denied='';assert.equal((await post(api,movement())).status,201);assert.equal(db.prepare("SELECT current_qty n FROM inventory_items WHERE id='stock'").get().n,103);});
test('initial cleanroom import belongs to Vahedi; raw warehouse import remains available to its manager',async()=>{
 fixture();
 db.exec("DELETE FROM inventory_items; INSERT INTO warehouses(id,code,name,warehouse_type) VALUES('raw','WH-RAW','مواد اولیه','raw')");
 const payload={action:'import-initial',warehouseId:'clean',movementDate:'1405/08/01',rows:[{itemCode:'P1',itemName:'قطعه نو',quantity:4}]};
 actor={id:'manager',roleTitle:'مدیر تولید',displayName:'مدیر'};
 assert.equal((await post(api,payload)).status,403);
 assert.equal(writes,0,'refused import does not initialize warehouses or catalog items');
 assert.equal((await post(api,{...payload,warehouseId:'raw'})).status,201);
 actor={id:'usr-vahedi',roleTitle:'برنامه‌ریزی',displayName:'واحدی'};
 assert.equal((await post(api,payload)).status,201);
});
test('warehouse metadata cannot reassign or rename away cleanroom identity; permitted name edit remains',async()=>{fixture();actor={id:'manager',roleTitle:'مدیر تولید',displayName:'مدیر'};const payload={action:'update-warehouse',id:'clean',code:'WH-CLEAN',name:'نام جدید',warehouseType:'cleanroom',keeperUserId:'usr-ghavamzadeh'};assert.equal((await post(api,payload)).status,409);assert.equal((await post(api,{...payload,code:'OTHER',keeperUserId:'usr-vahedi'})).status,409);assert.equal((await post(api,{...payload,keeperUserId:'usr-vahedi'})).status,200);});
function transfer(){db.exec(`INSERT INTO warehouse_transfers(id,transfer_no,source_warehouse_id,target_warehouse_id,item_id,item_name,unit,quantity,requested_by_user_id,requested_by_name,status,qc_status,lot_number) VALUES('tr','TR-1','assembly','clean','stock','قطعه','عدد',5,'other','دیگر','dispatched','approved','L1')`);}
test('finished warehouse QC receipts and transfers keep the invoice on the exact inbound movement',async()=>{
 fixture();
 db.exec(`INSERT INTO warehouses(id,code,name,warehouse_type,keeper_user_id)
   VALUES('final','WH-FP','محصول نهایی آزمایشی','finished','usr-ghavamzadeh');
   INSERT INTO quality_releases(id,release_no,source_type,source_record_id,item_name,unit,quantity,lot_number,target_warehouse_id,status,created_by_user_id,created_by_name)
     VALUES('q1','QC-TEST-1','production','source-1','قطعه','عدد',6,'Q-LOT','final','qc_approved','qc','کیفیت'),
           ('q2','QC-TEST-2','production','source-2','قطعه','عدد',6,'Q-LOT','final','qc_approved','qc','کیفیت');
   INSERT INTO warehouse_transfers(id,transfer_no,source_warehouse_id,target_warehouse_id,item_id,item_name,unit,quantity,requested_by_user_id,requested_by_name,status,qc_status,lot_number)
     VALUES('t1','HVL-TEST-1','clean','final','stock','قطعه','عدد',5,'other','دیگر','dispatched','approved','L1'),
           ('t2','HVL-TEST-2','clean','final','stock','قطعه','عدد',5,'other','دیگر','dispatched','approved','L1');`);
 const payload=(id,invoiceNo)=>({action:'receive',id,invoiceNo});
 const history=()=>api.GET(new Request('http://localhost/api/warehouses?action=movement-history&pageSize=100'));
 for (const [route,id,otherId,reference,prefix,lot,qty] of [
   [quality,'q1','q2',' 0007-Q ','QC-TEST-','Q-LOT',6],
   [transfers,'t1','t2','۰۰۴۸/ق','HVL-TEST-','L1',5],
 ]) {
  const key=crypto.randomUUID();
  const receive=(value)=>route.POST(new Request('http://localhost/api',{method:'POST',
    headers:{'Idempotency-Key':key},body:JSON.stringify(value)}));
  actor={id:'usr-vahedi',roleTitle:'مسئول کلین‌روم',displayName:'واحدی'};
  assert.equal((await receive(payload(id,reference))).status,403);
  actor={id:'usr-ghavamzadeh',roleTitle:'سرپرست انبارها',displayName:'قوام'};
  assert.equal((await receive(payload(id,42))).status,400);
  let response=await receive(payload(id,reference));
  assert.equal(response.status,200,await response.clone().text());
  response=await receive(payload(id,reference));
  assert.equal(response.status,200,await response.clone().text());
  assert.equal((await post(route,payload(otherId,undefined))).status,200);
  const {movements}=await (await history()).json();
  const rows=movements.filter(row=>row.referenceNo.startsWith(prefix)).sort((a,b)=>a.referenceNo.localeCompare(b.referenceNo));
  assert.deepEqual(rows.map(row=>[row.referenceNo,row.invoiceNo,row.warehouseId,row.movementType,row.quantity,row.lotNumber,row.unit]),[
    [prefix+'1',reference.trim(),'final','in',qty,lot,'عدد'], [prefix+'2','','final','in',qty,lot,'عدد'],
  ]);
  assert.equal(db.prepare('SELECT current_qty FROM inventory_items WHERE warehouse_id=? AND lot_number=?').get('final',lot).current_qty,qty*2);
 }
 actor={id:'unscoped-reader',roleTitle:'کارمند',displayName:'آزمایشی'};
 const response=await history();
 assert.equal(response.status,200,await response.clone().text());
 assert.equal((await response.json()).movements.some(row=>row.warehouseId==='final'),false);
});
test('transfer GET is read-only and active Vahedi alone receives approved cleanroom transfer',async()=>{fixture();transfer();assert.equal((await get(transfers)).status,200);assert.equal(writes,0);actor={id:'usr-ghavamzadeh',roleTitle:'سرپرست انبارها',displayName:'قوام'};assert.equal((await post(transfers,{action:'receive',id:'tr'})).status,403);actor={id:'usr-vahedi',roleTitle:'برنامه‌ریزی',displayName:'واحدی'};assert.equal((await post(transfers,{action:'receive',id:'tr'})).status,200);assert.equal(db.prepare("SELECT current_qty n FROM inventory_items WHERE id='stock'").get().n,105);});
test('rejected QC transfer remains receivable by authorized Vahedi',async()=>{fixture();transfer();db.exec("UPDATE warehouse_transfers SET qc_status='rejected' WHERE id='tr'");assert.equal((await post(transfers,{action:'receive',id:'tr'})).status,200);assert.equal(db.prepare("SELECT current_qty n FROM inventory_items WHERE id='stock'").get().n,105);});
test('warehouse bootstrap creates a missing cleanroom master only for active Vahedi',async()=>{fixture();db.exec("DELETE FROM inventory_items WHERE warehouse_id='clean';DELETE FROM warehouses WHERE code='WH-CLEAN'");actor={id:'manager',roleTitle:'مدیر تولید',displayName:'مدیر'};await post(api,{action:'set-reorder'});assert.equal(db.prepare("SELECT keeper_user_id id FROM warehouses WHERE code='WH-CLEAN'").get()?.id,'usr-vahedi');db.exec("DELETE FROM warehouses WHERE code='WH-CLEAN';UPDATE factory_users SET is_active=0 WHERE id='usr-vahedi'");await post(api,{action:'set-reorder'});assert.equal(db.prepare("SELECT id FROM warehouses WHERE code='WH-CLEAN'").get(),undefined);});

test('approved quality receipt into cleanroom denies Ghavam and admits active Vahedi without changing QC',async()=>{fixture();db.exec("INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES('CAT-PART','TEST-PART','قطعه','عدد')");db.exec(`INSERT INTO quality_releases(id,release_no,source_type,source_record_id,item_name,unit,quantity,lot_number,target_warehouse_id,status,created_by_user_id,created_by_name) VALUES('quality','QR-1','production','source','قطعه','عدد',6,'L2','clean','qc_approved','qc','کیفیت')`);actor={id:'usr-ghavamzadeh',roleTitle:'سرپرست انبارها',displayName:'قوام'};assert.equal((await post(quality,{action:'receive',id:'quality'})).status,403);actor={id:'usr-vahedi',roleTitle:'برنامه‌ریزی',displayName:'واحدی'};const response=await post(quality,{action:'receive',id:'quality'});assert.equal(response.status,200,await response.text());assert.equal(db.prepare("SELECT status FROM quality_releases WHERE id='quality'").get().status,'received');assert.equal(db.prepare("SELECT current_qty n FROM inventory_items WHERE warehouse_id='clean' AND lot_number='L2'").get().n,6);});

test('independent warehouse dispatches cannot spend the same Lot twice',async()=>{
 fixture();
 const create={action:'create',sourceWarehouseId:'clean',targetWarehouseId:'assembly',itemId:'stock',quantity:70,movementDate:'1405/08/01'};
 const first=await post(transfers,create),second=await post(transfers,create);
 assert.equal(first.status,200,await first.clone().text());assert.equal(second.status,200,await second.clone().text());
 const id1=(await first.json()).documentId,id2=(await second.json()).documentId;
 const dispatch=id=>post(transfers,{action:'dispatch',id,movementDate:'1405/08/01'});
 let winner;
 beforeDispatchCommit=async()=>{winner=await dispatch(id2);};
 const loser=await dispatch(id1);
 assert.equal(winner?.status,200,winner&&await winner.text());
 assert.equal(loser.status,409,await loser.text());
 assert.match(loser.headers.get('X-BPA-Diagnostic-Id')||'',/^[0-9a-f-]{36}$/);
 assert.equal((await dispatch(id2)).status,400);
 assert.equal(db.prepare("SELECT current_qty n FROM inventory_items WHERE id='stock'").get().n,30);
 assert.deepEqual(db.prepare("SELECT movement_type,quantity,lot_number FROM inventory_movements").all().map(r=>[r.movement_type,r.quantity,r.lot_number]),[['out',70,'L1']]);
 assert.equal(db.prepare("SELECT status FROM warehouse_transfers WHERE id=?").get(id1).status,'requested');
});

test('renamed warehouse roles retain scoped transfer, cleanroom and injection access',async()=>{
  fixture();
  transfer();
  db.exec(`INSERT INTO warehouses(id,code,name,warehouse_type,keeper_user_id) VALUES
    ('injection','WH-INJECTION','تزریق','injection','usr-vahedi'),
    ('packing','WH-PACK','بسته‌بندی','packaging','usr-danesh'),
    ('outside','WH-OUTSIDE','بیرونی','general','outside-keeper');
    INSERT INTO warehouse_user_access(id,warehouse_id,user_id,can_view,can_record,can_approve) VALUES
      ('clean-view','clean','usr-ghavamzadeh',1,1,1),('pack-grant','packing','usr-ghavamzadeh',1,1,1);`);
  actor={id:'usr-ghavamzadeh',roleTitle:materialsKeeperRole,displayName:'قوام'};
  const list=await get(requests);
  assert.equal(list.status,200);
  const cleanroom=await list.json();
  assert.equal(cleanroom.canDeliver,false);
  assert.equal(cleanroom.stock[0].id,'stock');
  denied='qc-inspections:view';
  const g=await (await get(transfers)).json();
  assert.deepEqual(g.permissions.recordWarehouseIds,['packing']);
  assert.deepEqual(g.permissions.approveWarehouseIds,['packing']);
  assert.equal(g.transfers.some(row=>row.id==='tr'),true);
  db.exec("UPDATE warehouse_user_access SET can_view=0 WHERE id='clean-view'");
  assert.equal((await get(requests)).status,403);
  assert.equal((await (await get(transfers)).json()).transfers.some(row=>row.id==='tr'),false);
  denied='cleanroom-requests:view';
  db.exec("UPDATE warehouse_user_access SET can_view=1 WHERE id='clean-view'");
  assert.equal((await get(requests)).status,403);
  denied='';
  actor={id:'usr-vahedi',roleTitle:cleanroomKeeperRole,displayName:'واحدی'};
  assert.deepEqual(new Set((await (await get(transfers)).json()).permissions.approveWarehouseIds),new Set(['clean','injection']));
  assert.equal((await (await get(requests)).json()).canDeliver,true);
  actor={id:'usr-danesh',roleTitle:packagingKeeperRole,displayName:'دانش'};
  assert.deepEqual((await (await get(transfers)).json()).permissions.approveWarehouseIds,['packing']);
  assert.equal(writes,0);
});

test('settings grants restore scoped warehouse and catalog management without outside access',async()=>{
  fixture();
  actor={id:'usr-ghavamzadeh',roleTitle:materialsKeeperRole,displayName:'قوام',permissions:[
    {viewId:'warehouse',canView:1,canRecord:1,canEdit:1},
    {viewId:warehouseManageSettingsScope,canView:1,canRecord:1,canEdit:1},
    {viewId:warehouseExistingNetworkReadScope,canView:1},
  ]};
  db.exec(`INSERT INTO warehouses(id,code,name,keeper_user_id) VALUES
    ('Owned','OWNED','تحت مسئولیت','usr-ghavamzadeh'),
    ('New','NEW','قابل بایگانی','usr-ghavamzadeh'),
    ('Outside','OUTSIDE','بیرونی','usr-danesh'),
    ('${warehousePackingLegacyMovementId}','PACKING','بسته‌بندی','usr-danesh');
    INSERT INTO inventory_catalog(id,code,name,base_unit,created_by_user_id) VALUES
      ('OWN-CAT','OC','قلم اختصاصی','عدد','usr-ghavamzadeh'),
      ('CROSS-CAT','XC','قلم مشترک','عدد','usr-ghavamzadeh');
    INSERT INTO warehouse_user_access(id,warehouse_id,user_id,can_view) VALUES
      ('known-peer','${warehousePackingLegacyMovementId}','usr-danesh',1),
      ('outside-peer','Outside','usr-danesh',1);
    INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,unit,current_qty) VALUES
      ('cross-owned','Owned','CROSS-CAT','قلم مشترک','عدد',1),
      ('cross-outside','Outside','CROSS-CAT','قلم مشترک','عدد',1),
      ('own-stock','Owned','OWN-CAT','قلم اختصاصی','عدد',1);`);
  const result=await (await get(api)).json();
  assert.equal(result.permissions.canManage,true);
  assert.equal(result.permissions.canCreate,true);
  assert.deepEqual(new Set(result.permissions.settingsIds),new Set(['Owned','New']));
  assert.ok(result.warehouses.some(w=>w.id===warehousePackingLegacyMovementId));
  assert.ok(!result.warehouses.some(w=>w.id==='Outside'));
  assert.ok(result.accesses.some(row=>row.userId==='usr-danesh'&&row.warehouseId===warehousePackingLegacyMovementId));
  assert.ok(!result.accesses.some(row=>row.warehouseId==='Outside'));
  denied='warehouse:access:view';
  assert.ok(!(await (await get(api)).json()).accesses.some(row=>row.userId==='usr-danesh'));
  denied='';
  assert.equal((await post(api,{action:'create-warehouse',code:'SCOPED',name:'انبار نمونه',keeperUserId:actor.id})).status,200);
  const update={action:'update-warehouse',code:'OWNED',name:'عنوان جدید',keeperUserId:actor.id};
  assert.equal((await post(api,{...update,id:'Owned'})).status,200);
  assert.equal((await post(api,{...update,id:'Outside'})).status,403);
  assert.equal((await post(api,{action:'set-access',warehouseId:'Owned',userId:'usr-vahedi',canView:true})).status,200);
  assert.equal((await post(api,{action:'set-access',warehouseId:'Outside',userId:'usr-vahedi',canView:true})).status,403);
  assert.equal((await post(api,{action:'remove-access',warehouseId:'Owned',userId:'usr-vahedi'})).status,200);
  assert.equal((await post(api,{action:'archive-warehouse',id:'New'})).status,200);
  assert.equal((await post(api,{action:'archive-warehouse',id:'Outside'})).status,403);
  const visible={action:'update-catalog-item',id:'OWN-CAT',code:'OC',name:'قلم تازه',baseUnit:'عدد'};
  assert.equal((await post(api,visible)).status,200);
  assert.equal((await post(api,{...visible,id:'CROSS-CAT',code:'XC'})).status,403);
  assert.equal((await post(api,{action:'set-reorder',itemId:'own-stock',minQty:1,reorderQty:2})).status,200);
  assert.equal((await post(api,{action:'set-reorder',itemId:'cross-outside',minQty:1,reorderQty:2})).status,403);
  actor={id:'outside-actor',roleTitle:materialsKeeperRole,displayName:'حساب بیرونی',permissions:[{viewId:'warehouse',canView:1,canRecord:1,canEdit:1}]};
  const outside=await (await get(api)).json();
  assert.equal(outside.permissions.canCreate,false);
  assert.equal(outside.permissions.canManage,false);
  assert.deepEqual(outside.warehouses,[]);
});

test('historic PACKING allows manual in/out/return without granting management or transfers',async()=>{
  fixture();
  actor={id:'usr-ghavamzadeh',roleTitle:materialsKeeperRole,displayName:'قوام',permissions:[
    {viewId:'warehouse',canView:1,canRecord:1,canEdit:1},
    {viewId:warehouseExistingNetworkReadScope,canView:1},
    {viewId:warehousePackingLegacyMovementScope,canView:1,canRecord:1},
  ]};
  db.exec(`UPDATE factory_users SET role_title='${materialsKeeperRole}' WHERE id='usr-ghavamzadeh';
    INSERT INTO role_permissions(id,role_title,view_id,can_view,can_record) VALUES
       ('legacy-packing','${materialsKeeperRole}','${warehousePackingLegacyMovementScope}',1,1);
    INSERT INTO warehouses(id,code,name,keeper_user_id) VALUES ('${warehousePackingLegacyMovementId}','PACKING','بسته‌بندی','usr-danesh');
    INSERT INTO inventory_items(id,warehouse_id,item_name,unit,lot_number,current_qty) VALUES
       ('legacy-packing-stock','${warehousePackingLegacyMovementId}','قطعهٔ بسته‌بندی','عدد','P1',10);`);
  const flags=(await (await get(api)).json()).permissions;
  assert.deepEqual(flags.packingMovementWarehouseIds,[warehousePackingLegacyMovementId]);
  assert.ok(!flags.recordWarehouseIds.includes(warehousePackingLegacyMovementId));
  assert.ok(!(await (await get(transfers)).json()).permissions.recordWarehouseIds.includes(warehousePackingLegacyMovementId));
  const movement={action:'record-movement',warehouseId:warehousePackingLegacyMovementId,itemId:'legacy-packing-stock',quantity:2,movementDate:'1405/08/01',lotNumber:'P1'};
  assert.equal((await post(api,{...movement,movementType:'return'})).status,201);
  assert.equal((await post(api,{...movement,movementType:'in'})).status,201);
  assert.equal((await post(api,{...movement,movementType:'out'})).status,201);
  assert.equal(db.prepare("SELECT current_qty FROM inventory_items WHERE id='legacy-packing-stock'").get().current_qty,12);
  assert.equal((await post(api,{action:'archive-warehouse',id:warehousePackingLegacyMovementId})).status,403);
});

test('warehouse action continues when optional catalog auto-link would change reserved identity',async()=>{
  fixture();
  actor={id:'manager',roleTitle:'مدیر تولید',displayName:'مدیر'};
  db.exec(`INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES('known-identity','KNOWN','قطعه','عدد');
    INSERT INTO inventory_items(id,warehouse_id,item_name,unit,current_qty) VALUES('other-legacy','assembly','قلم قدیمی','عدد',9);
    INSERT INTO stock_reservations(id,warehouse_id,item_name,source_type,source_id,source_line_id,quantity,created_by_user_id,created_by_name)
    VALUES('active-res','clean','قطعه','fixture','fixture','fixture-line',2,'actor','آزمون');
    INSERT INTO production_stock_allocations(reservation_id,item_id,bom_revision_id,kind,unit)
    VALUES('active-res','stock','fixture-bom','raw','عدد');`);
  const snapshot=()=>{
    const items=db.prepare("SELECT id,catalog_item_id,current_qty FROM inventory_items WHERE id IN ('stock','other-legacy') ORDER BY id").all();
    const catalog=db.prepare('SELECT id,name FROM inventory_catalog ORDER BY id').all();
    const reservations=db.prepare("SELECT * FROM stock_reservations WHERE id='active-res'").get();
    const allocations=db.prepare("SELECT * FROM production_stock_allocations WHERE reservation_id='active-res'").get();
    return {items,catalog,reservations,allocations};
  };
  const before=snapshot();
  const response=await post(api,{action:'create-warehouse',code:'NEW-SAFE',name:'مجاز'});
  assert.equal(response.status,200,await response.text());
  assert.ok(db.prepare("SELECT 1 FROM warehouses WHERE code='NEW-SAFE'").get());
  assert.deepEqual(snapshot(),before);
  db.exec("UPDATE stock_reservations SET status='released' WHERE id='active-res'");
  assert.equal((await post(api,{action:'create-warehouse',code:'NEW-NEXT',name:'آزمون بعدی'})).status,200);
  assert.equal(db.prepare("SELECT catalog_item_id FROM inventory_items WHERE id='stock'").get().catalog_item_id,'known-identity');
  assert.ok(db.prepare("SELECT catalog_item_id FROM inventory_items WHERE id='other-legacy'").get().catalog_item_id);
});

test('packing access administration permits other users only in the registered active packing warehouses',async()=>{
  fixture();
  strictOperations=true;
  try{
  actor={id:'usr-ghavamzadeh',roleTitle:materialsKeeperRole,displayName:'قوام',permissions:[
    {viewId:'warehouse',canView:1,canEdit:1},
    {viewId:warehouseExistingNetworkReadScope,canView:1},
    {viewId:warehousePackingAccessAdminScope,canView:1,canEdit:1},
  ]};
  db.exec(`UPDATE factory_users SET role_title='${materialsKeeperRole}' WHERE id='usr-ghavamzadeh';
    INSERT INTO factory_users(id,username,display_name,role_title) VALUES('usr-danesh','danesh','دانش','${packagingKeeperRole}');
    INSERT INTO role_permissions(id,role_title,view_id,can_view,can_edit) VALUES
        ('legacy-packing-access','${materialsKeeperRole}','${warehousePackingAccessAdminScope}',1,1);
    INSERT INTO warehouses(id,code,name,keeper_user_id) VALUES
        ('${warehousePackingLegacyMovementId}','PACKING','بسته‌بندی قدیمی','usr-danesh'),
        ('${warehousePackingPrimaryId}','WH-PACK','بسته‌بندی','usr-danesh'),
        ('other-packing','OTHER-PACK','بسته‌بندی دیگر','usr-danesh');
    INSERT INTO warehouse_user_access(id,warehouse_id,user_id,can_view)
      VALUES('primary-view','${warehousePackingPrimaryId}','usr-ghavamzadeh',1);`);
  const flags=(await (await get(api)).json()).permissions;
  assert.deepEqual([...flags.accessManageIds].sort(),[warehousePackingLegacyMovementId,warehousePackingPrimaryId].sort());
  assert.deepEqual(flags.settingsIds,[]);
  const grant={action:'set-access',warehouseId:warehousePackingLegacyMovementId,userId:'usr-vahedi',canView:true,canRecord:true};
  for(const userId of [actor.id,'usr-danesh']){
    assert.equal((await post(api,{...grant,userId})).status,403);
    assert.equal((await post(api,{...grant,userId,action:'remove-access'})).status,403);
  }
  assert.equal((await post(api,{...grant,warehouseId:'other-packing'})).status,403);
  assert.equal((await post(api,{...grant,warehouseId:warehousePackingPrimaryId})).status,200);
  assert.equal((await post(api,{...grant,warehouseId:warehousePackingPrimaryId,action:'remove-access'})).status,403);
  const saved=await post(api,grant);
  assert.equal(saved.status,200,await saved.text());
  const read=()=>db.prepare("SELECT can_record n FROM warehouse_user_access WHERE warehouse_id=? AND user_id=?").get(grant.warehouseId,grant.userId)?.n;
  assert.equal(read(),1);
  assert.equal((await post(api,{...grant,action:'remove-access'})).status,403);
  assert.equal(read(),1);
  db.prepare("UPDATE role_permissions SET can_edit=0 WHERE id='legacy-packing-access'").run();
  assert.equal((await post(api,{...grant,canRecord:false})).status,409);
  assert.equal(read(),1);
  assert.equal(db.prepare("SELECT keeper_user_id FROM warehouses WHERE code='PACKING'").get().keeper_user_id,'usr-danesh');
  }finally{strictOperations=false;}
});

function markUnknownStock(id){
 db.exec("CREATE TABLE IF NOT EXISTS injection_return_stock_origins(item_id TEXT PRIMARY KEY,return_audit_id TEXT NOT NULL);INSERT INTO audit_events(id,area,action,entity_type,entity_id,summary,created_by_user_id,created_by_name) VALUES('synthetic-return','injection','confirm_report_return','workflow','synthetic-report','fixture','synthetic','fixture');");
 db.prepare("INSERT INTO injection_return_stock_origins(item_id,return_audit_id) VALUES(?,'synthetic-return')").run(id);
}

test('unknown return marker prevents generic dispatch and isolates ordinary transfer and QC receipt',async()=>{
 fixture();
 db.exec("UPDATE inventory_items SET lot_number='' WHERE id='stock';INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES('CAT-PART','TEST-PART','قطعه','عدد');UPDATE inventory_items SET catalog_item_id='CAT-PART' WHERE id='stock'");
 markUnknownStock('stock');
 const movementDate='1405/08/01';
 const create={action:'create',sourceWarehouseId:'clean',targetWarehouseId:'assembly',itemId:'stock',quantity:5,movementDate};
 const declined=await post(transfers,create);
 assert.equal(declined.status,409,await declined.clone().text());
 db.exec("INSERT INTO warehouse_transfers(id,transfer_no,source_warehouse_id,target_warehouse_id,item_id,item_name,unit,quantity,requested_by_user_id,requested_by_name,status) VALUES('tr-marked','TR-MARKED','clean','assembly','stock','قطعه','عدد',5,'other','دیگر','requested')");
 assert.equal((await post(transfers,{action:'dispatch',id:'tr-marked',movementDate})).status,409);
 db.exec("UPDATE warehouse_transfers SET source_warehouse_id='assembly',target_warehouse_id='clean',status='dispatched' WHERE id='tr-marked'");
 assert.equal((await post(transfers,{action:'receive',id:'tr-marked',movementDate})).status,409);
 assert.equal(db.prepare("SELECT count(*) n FROM inventory_movements WHERE reference_no='TR-MARKED'").get().n,0);
 db.exec("INSERT INTO inventory_items(id,warehouse_id,item_name,unit,catalog_item_id,current_qty,lot_number) VALUES('source-ordinary','assembly','قطعه','عدد','CAT-PART',5,'')");
 db.exec("INSERT INTO warehouse_transfers(id,transfer_no,source_warehouse_id,target_warehouse_id,item_id,item_name,unit,quantity,lot_number,requested_by_user_id,requested_by_name,status) VALUES('tr-ordinary','TR-ORD','assembly','clean','source-ordinary','قطعه','عدد',5,'','other','دیگر','dispatched')");
 const transferReceipt=await post(transfers,{action:'receive',id:'tr-ordinary',movementDate});
 assert.equal(transferReceipt.status,200,await transferReceipt.clone().text());
 assert.equal(db.prepare("SELECT current_qty n FROM inventory_items WHERE id='stock'").get().n,100);
 const ordinary=db.prepare("SELECT id,current_qty n FROM inventory_items WHERE warehouse_id='clean' AND catalog_item_id='CAT-PART' AND id<>'stock'").get();
 assert.equal(ordinary.n,5);
 db.exec("INSERT INTO quality_releases(id,release_no,source_type,source_record_id,item_name,unit,quantity,lot_number,target_warehouse_id,status,created_by_user_id,created_by_name) VALUES('quality','QR-1','production','source','قطعه','عدد',6,'','clean','qc_approved','qc','کیفیت')");
 const qualityReceipt=await post(quality,{action:'receive',id:'quality',receiptDate:movementDate});
 assert.equal(qualityReceipt.status,200,await qualityReceipt.clone().text());
 assert.equal(db.prepare("SELECT current_qty n FROM inventory_items WHERE id='stock'").get().n,100);
 assert.equal(db.prepare("SELECT current_qty n FROM inventory_items WHERE id=?").get(ordinary.id).n,11);
});

test('dashboard stock reads only active scoped finished goods, including empty warehouses, without loading movement history',async()=>{
  fixture();
  db.exec(`INSERT INTO warehouses(id,code,name,warehouse_type,keeper_user_id,is_active) VALUES
    ('fp','fp','finished','finished','usr-vahedi',1),('empty','empty','empty','finished','usr-vahedi',1),
    ('hidden','hidden','hidden','finished','other',1),('archived','archived','archived','finished','usr-vahedi',0);
    INSERT INTO inventory_items(id,warehouse_id,item_name,unit,current_qty) VALUES
    ('a','fp','first','kg',1.25),('b','fp','first','kg',3.75),('x','hidden','secret','kg',100),('y','archived','old','kg',12);
    DROP TABLE inventory_movements;`);
  const request=new Request('http://localhost/api/warehouses?section=stock&report=1&warehouseType=finished');
  const response=await api.GET(request);
  assert.equal(response.status,200,await response.clone().text());
  const data=await response.json();
  assert.deepEqual(data.warehouses.map(w=>w.id),['empty','fp']);
  assert.deepEqual(data.items.map(r=>[r.id,r.unit,r.currentQty]),[['a','kg',1.25],['b','kg',3.75]]);
  denied='warehouse:stock:view';
  assert.equal((await api.GET(request)).status,403);
  denied='warehouse:view';
  assert.equal((await api.GET(request)).status,403);
});

function rawPartsFixture(){
  fixture();
  db.exec(`INSERT INTO warehouses(id,code,name,warehouse_type,keeper_user_id)
    VALUES('raw','WH-RAW','مواد اولیه','raw','usr-ghavamzadeh');
    INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES
      ('raw-pin','TEST-PIN','پین آزمایشی','عدد'),('molded','EC004','قطعهٔ قالبی','عدد'),
      ('raw-weight','TEST-WEIGHT','مواد وزنی','گرم');
    INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,unit,current_qty,lot_number,supplier)
    VALUES ('pin-lot','raw','raw-pin','پین آزمایشی','عدد',24,'LOT-PIN','تأمین‌کنندهٔ آزمایشی'),
       ('molded-lot','raw','molded','قطعهٔ قالبی','عدد',6,'LOT-MOLD',''),
       ('weight-lot','raw','raw-weight','مواد وزنی','گرم',5,'LOT-WEIGHT','');`);
}
const rawRequest={action:'request-raw-parts',itemId:'pin-lot',quantity:'۶',movementDate:'1405/08/01',notes:'برای تولید آزمایشی'};
const rawPost=(body,key=crypto.randomUUID())=>transfers.POST(new Request('http://localhost/api/warehouse-transfers',{
  method:'POST',headers:{'Idempotency-Key':key},body:JSON.stringify(body),
}));
const rawOptions=()=>transfers.GET(new Request('http://localhost/api/warehouse-transfers?rawParts=1'));
const rawDeliverer={id:'usr-ghavamzadeh',displayName:'قوام‌زاده',roleTitle:materialsKeeperRole};
const countMovements=()=>db.prepare('SELECT count(*) n FROM inventory_movements').get().n;
const rawBalance=()=>db.prepare("SELECT current_qty n FROM inventory_items WHERE id='pin-lot'").get().n;

test('active Vahedi requests a counted raw Lot without any debit and Ghavamzadeh makes both ledger entries once',async()=>{
  rawPartsFixture();
  const options=await rawOptions();
  assert.equal(options.status,200);
  assert.deepEqual((await options.json()).items.map(row=>row.id),['pin-lot']);
  const key=crypto.randomUUID();
  let response=await rawPost(rawRequest,key);
  assert.equal(response.status,200,await response.clone().text());
  const id=(await response.json()).documentId;
  assert.equal((await rawPost(rawRequest,key)).headers.get('Idempotency-Status'),'replayed');
  assert.equal(countMovements(),0);
  assert.equal(rawBalance(),24);
  assert.equal(db.prepare('SELECT count(*) n FROM warehouse_transfers').get().n,1);
  assert.equal((await rawPost({action:'deliver-raw-parts',id})).status,403);
  actor=rawDeliverer;
  assert.equal((await rawOptions()).status,403);
  const transfersForKeeper=await (await get(transfers)).json();
  assert.equal(transfersForKeeper.permissions.canDeliverRawParts,true);
  assert.equal(transfersForKeeper.transfers.find(row=>row.id===id).isRawPartsRequest,true);
  assert.equal((await rawPost({action:'dispatch',id})).status,409);
  const delivery={action:'deliver-raw-parts',id};
  const deliveryKey=crypto.randomUUID();
  response=await rawPost(delivery,deliveryKey);
  assert.equal(response.status,200,await response.clone().text());
  assert.equal((await rawPost(delivery,deliveryKey)).headers.get('Idempotency-Status'),'replayed');
  assert.equal((await rawPost(delivery)).status,409);
  assert.equal(rawBalance(),18);
  assert.equal(db.prepare("SELECT current_qty FROM inventory_items WHERE warehouse_id='clean' AND catalog_item_id='raw-pin' AND lot_number='LOT-PIN'").get().current_qty,6);
  assert.deepEqual(db.prepare('SELECT movement_type,warehouse_id,quantity,unit,lot_number FROM inventory_movements ORDER BY rowid').all().map(row=>Object.values(row)),
    [['out','raw',6,'عدد','LOT-PIN'],['in','clean',6,'عدد','LOT-PIN']]);
  assert.equal(db.prepare('SELECT count(DISTINCT reference_no) n FROM inventory_movements').get().n,1);
  assert.equal(db.prepare("SELECT status FROM warehouse_transfers WHERE id=?").get(id).status,'received');
});

test('raw parts path rejects other roles, invalid counted stock, altered sources and insufficient balance',async()=>{
  rawPartsFixture();
  for(const input of [{itemId:'molded-lot'},{itemId:'weight-lot'},{itemId:'stock'},{quantity:'۱٫۰۰۰۰۱'}])
    assert.equal((await rawPost({...rawRequest,...input})).status,400);
  denied='transfer:view';
  assert.equal((await rawOptions()).status,403);
  assert.equal((await rawPost(rawRequest)).status,403);
  denied='transfer:approve';
  assert.equal((await rawPost(rawRequest)).status,403);
  denied='';
  const saved=await rawPost(rawRequest);
  assert.equal(saved.status,200,await saved.clone().text());
  const {documentId:id}=await saved.json();
  actor=rawDeliverer;
  denied='transfer:record';
  assert.equal((await rawPost({action:'deliver-raw-parts',id})).status,403);
  denied='';
  db.exec("UPDATE inventory_items SET lot_number='NEW-LOT' WHERE id='pin-lot'");
  assert.equal((await rawPost({action:'deliver-raw-parts',id})).status,409);
  db.exec("UPDATE inventory_items SET lot_number='LOT-PIN',current_qty=5 WHERE id='pin-lot'");
  assert.equal((await rawPost({action:'deliver-raw-parts',id})).status,409);
  assert.equal(countMovements(),0);
  assert.equal(db.prepare("SELECT status FROM warehouse_transfers WHERE id=?").get(id).status,'requested');
});

test('raw parts keeps pre-existing stock with a blank Lot separate from lots with identifiers',async()=>{
  rawPartsFixture();
  db.exec(`INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,unit,current_qty,lot_number,supplier) VALUES
    ('old-source','raw','raw-pin','پین آزمایشی','عدد',9,'','تأمین‌کنندهٔ آزمایشی'),
    ('other-target','clean','raw-pin','پین آزمایشی','عدد',5,'LOT-PIN','تأمین‌کنندهٔ آزمایشی');`);
  assert.equal((await (await rawOptions()).json()).items.find(row=>row.id==='old-source').lotNumber,'');
  const saved=await rawPost({...rawRequest,itemId:'old-source'});
  assert.equal(saved.status,200,await saved.clone().text());
  const {documentId:id}=await saved.json();
  actor=rawDeliverer;
  assert.equal((await rawPost({action:'deliver-raw-parts',id})).status,200);
  assert.equal(db.prepare("SELECT current_qty FROM inventory_items WHERE id='other-target'").get().current_qty,5);
  assert.equal(db.prepare("SELECT current_qty FROM inventory_items WHERE warehouse_id='clean' AND catalog_item_id='raw-pin' AND lot_number=''").get().current_qty,6);
  assert.equal(db.prepare("SELECT count(*) n FROM inventory_movements WHERE lot_number=''").get().n,2);
});

test('raw parts transfer rolls back the source debit when the destination entry fails',async()=>{
  rawPartsFixture();
  const requested=await rawPost(rawRequest);
  assert.equal(requested.status,200,await requested.clone().text());
  const {documentId:id}=await requested.json();
  actor=rawDeliverer;
  db.exec(`CREATE TRIGGER test_fail_clean_credit BEFORE INSERT ON inventory_movements
    WHEN NEW.movement_type='in' BEGIN SELECT RAISE(ABORT,'STOCK_TRANSACTION_CONFLICT'); END;`);
  assert.equal((await rawPost({action:'deliver-raw-parts',id})).status,409);
  assert.equal(rawBalance(),24);
  assert.equal(countMovements(),0);
  assert.equal(db.prepare("SELECT status FROM warehouse_transfers WHERE id=?").get(id).status,'requested');
  assert.equal(db.prepare("SELECT count(*) n FROM inventory_items WHERE warehouse_id='clean' AND catalog_item_id='raw-pin'").get().n,0);
});

test('raw parts competing deliveries cannot overspend and only the identical destination Lot changes',async()=>{
  rawPartsFixture();
  db.exec(`INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES('other-pin','OTHER-PIN','پین متفاوت','عدد');
  INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,unit,current_qty,lot_number,supplier) VALUES
    ('matching','clean','raw-pin','پین آزمایشی','عدد',2,'LOT-PIN','تأمین‌کنندهٔ آزمایشی'),
    ('other-lot','clean','raw-pin','پین آزمایشی','عدد',3,'OTHER-LOT','تأمین‌کنندهٔ آزمایشی'),
    ('other-catalog','clean','other-pin','پین آزمایشی','عدد',4,'LOT-PIN','تأمین‌کنندهٔ آزمایشی');`);
  const first=await rawPost({...rawRequest,quantity:19}), second=await rawPost({...rawRequest,quantity:19});
  assert.equal(first.status,200,await first.clone().text());
  assert.equal(second.status,200,await second.clone().text());
  const [{documentId:firstId},{documentId:secondId}]=await Promise.all([first.json(),second.json()]);
  actor=rawDeliverer;
  let winner;
  beforeDispatchCommit=async()=>{winner=await rawPost({action:'deliver-raw-parts',id:secondId});};
  const loser=await rawPost({action:'deliver-raw-parts',id:firstId});
  assert.equal(winner?.status,200,winner&&await winner.clone().text());
  assert.equal(loser.status,409,await loser.clone().text());
  assert.equal(rawBalance(),5);
  assert.deepEqual(db.prepare("SELECT id,current_qty FROM inventory_items WHERE id IN ('matching','other-lot','other-catalog') ORDER BY id").all()
    .map(row=>Object.values(row)),[['matching',21],['other-catalog',4],['other-lot',3]]);
  assert.equal(countMovements(),2);
});

test('raw parts reservation check ignores stock with the same name and a different catalog identity',async()=>{
  rawPartsFixture();
  db.exec(`INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES('other-pin','OTHER-PIN','پین متفاوت','عدد');
  INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,unit,current_qty,lot_number) VALUES
    ('other-source','raw','other-pin','پین آزمایشی','عدد',100,'LOT-OTHER');
  INSERT INTO stock_reservations (id,warehouse_id,catalog_item_id,item_name,source_type,source_id,source_line_id,quantity,
    created_by_user_id,created_by_name) VALUES('hold','raw','raw-pin','نام قدیمی پین','work-order','test-order','test-line',20,'test','آزمایشی');`);
  const saved=await rawPost(rawRequest);
  assert.equal(saved.status,200,await saved.clone().text());
  const {documentId:id}=await saved.json();
  actor=rawDeliverer;
  assert.equal((await rawPost({action:'deliver-raw-parts',id})).status,409);
  assert.equal(rawBalance(),24);
  assert.equal(countMovements(),0);
  db.exec("UPDATE stock_reservations SET catalog_item_id='',item_name='پین آزمایشی' WHERE id='hold'");
  assert.equal((await rawPost({action:'deliver-raw-parts',id})).status,409);
  assert.equal(rawBalance(),24);
  db.exec("UPDATE stock_reservations SET quantity=18 WHERE id='hold'");
  assert.equal((await rawPost({action:'deliver-raw-parts',id})).status,200);
  assert.equal(rawBalance(),18);
  assert.equal(countMovements(),2);
});

function addReworkWarehouse(){
  db.exec(`INSERT INTO warehouses(id,code,name,warehouse_type,keeper_user_id)
    VALUES('rework','WH-REWORK','دمونتاژی','general','usr-ghavamzadeh');`);
}

const reworkOptions=()=>transfers.GET(new Request('http://localhost/api/warehouse-transfers?rawParts=1&sourceCode=WH-REWORK'));

test('ordinary external rework receipt feeds a counted Vahedi request and one atomic keeper delivery',async()=>{
  rawPartsFixture();
  const requester=actor;
  addReworkWarehouse();
  actor=rawDeliverer;
  const receipt={action:'record-movement',movementType:'in',warehouseId:'rework',catalogItemId:'molded',
    quantity:11,lotNumber:'EXTERNAL-LOT',supplier:'تأمین‌کنندهٔ آزمایشی',movementDate:'1405/08/01'};
  denied='warehouse:in:record';
  assert.equal((await post(api,receipt)).status,403);
  denied='';
  const received=await post(api,receipt);
  assert.equal(received.status,201,await received.clone().text());
  const source=db.prepare("SELECT id, current_qty AS qty FROM inventory_items WHERE warehouse_id='rework'").get();
  assert.equal(source.qty,11);
  actor=requester;
  const capabilities=(await (await get(transfers)).json()).permissions;
  assert.deepEqual(capabilities.rawPartsSources.map(x=>x.code),['WH-RAW','WH-REWORK']);
  const options=await reworkOptions();
  assert.equal(options.status,200);
  assert.deepEqual((await options.json()).items,[{id:source.id,itemName:'قطعهٔ قالبی',lotNumber:'EXTERNAL-LOT',itemCode:'EC004'}]);
  assert.deepEqual((await (await rawOptions()).json()).items.map(x=>x.id),['pin-lot']);
  assert.equal((await rawPost({...rawRequest,sourceCode:'WH-RAW',itemId:source.id})).status,400);
  assert.equal((await rawPost({...rawRequest,sourceCode:'WH-REWORK',itemId:'pin-lot'})).status,400);
  const saved=await rawPost({...rawRequest,sourceCode:'WH-REWORK',itemId:source.id});
  assert.equal(saved.status,200,await saved.clone().text());
  const {documentId:id}=await saved.json();
  assert.equal(countMovements(),1);
  assert.equal(db.prepare("SELECT current_qty FROM inventory_items WHERE id=?").get(source.id).current_qty,11);
  assert.equal((await rawPost({action:'deliver-raw-parts',id})).status,403);
  assert.equal((await rawPost({action:'receive',id})).status,409);
  actor=rawDeliverer;
  assert.equal((await rawPost({action:'dispatch',id})).status,409);
  const key=crypto.randomUUID();
  const delivered=await rawPost({action:'deliver-raw-parts',id},key);
  assert.equal(delivered.status,200,await delivered.clone().text());
  assert.equal((await rawPost({action:'deliver-raw-parts',id},key)).headers.get('Idempotency-Status'),'replayed');
  assert.equal((await rawPost({action:'deliver-raw-parts',id})).status,409);
  assert.equal(db.prepare("SELECT current_qty FROM inventory_items WHERE id=?").get(source.id).current_qty,5);
  assert.deepEqual(Object.values(db.prepare(`SELECT catalog_item_id,current_qty,unit,lot_number,supplier
    FROM inventory_items WHERE warehouse_id='clean' AND catalog_item_id='molded'`).get()),
    ['molded',6,'عدد','EXTERNAL-LOT','تأمین‌کنندهٔ آزمایشی']);
  assert.deepEqual(db.prepare(`SELECT movement_type,warehouse_id,quantity,unit,lot_number,deliverer_user_id,keeper_user_id
    FROM inventory_movements ORDER BY rowid`).all().slice(1).map(row=>Object.values(row)),
    [['out','rework',6,'عدد','EXTERNAL-LOT','usr-ghavamzadeh','usr-ghavamzadeh'],
     ['in','clean',6,'عدد','EXTERNAL-LOT','usr-ghavamzadeh','usr-vahedi']]);
  assert.equal(countMovements(),3);
});

test('counted rework excludes protected stock and fails closed if source custody changes',async()=>{
  rawPartsFixture();
  const requester=actor;
  addReworkWarehouse();
  db.exec(`INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,unit,current_qty,lot_number) VALUES
    ('ordinary-rework','rework','molded','قطعهٔ قالبی','عدد',12,'LOT-REWORK'),
    ('return-rework','rework','molded','قطعهٔ قالبی','عدد',12,''),
    ('output-rework','rework','molded','قطعهٔ قالبی','عدد',12,'LOT-PROTECTED'),
    ('weighed-rework','rework','raw-weight','مواد وزنی','گرم',100,'LOT-WEIGHT');
    INSERT INTO workflow_records(id,form_type,plan_id,plan_code,work_order_code,work_date,product_name,created_by_user_id,created_by_name)
      VALUES('protected-wf','injection','','','','1405/08/01','قطعهٔ قالبی','usr-arefnia','عارف‌نیا');
    INSERT INTO injection_output_receipts(workflow_record_id,warehouse_id,catalog_item_id,inventory_item_id,quantity,created_by_user_id,created_by_name)
      VALUES('protected-wf','rework','molded','output-rework',12,'usr-arefnia','عارف‌نیا');`);
  markUnknownStock('return-rework');
  assert.deepEqual((await (await reworkOptions()).json()).items.map(x=>x.id),['ordinary-rework']);
  for(const itemId of ['return-rework','output-rework','weighed-rework'])
    assert.equal((await rawPost({...rawRequest,sourceCode:'WH-REWORK',itemId})).status,400);
  assert.equal((await rawPost({...rawRequest,sourceCode:'WH-PACK',itemId:'ordinary-rework'})).status,400);
  const saved=await rawPost({...rawRequest,sourceCode:'WH-REWORK',itemId:'ordinary-rework'});
  assert.equal(saved.status,200,await saved.clone().text());
  const {documentId:id}=await saved.json();
  db.exec("UPDATE warehouses SET keeper_user_id='usr-vahedi' WHERE code='WH-REWORK'");
  actor=rawDeliverer;
  assert.equal((await rawPost({action:'deliver-raw-parts',id})).status,403);
  actor=requester;
  assert.equal((await reworkOptions()).status,403);
  assert.equal(countMovements(),0);
  assert.equal(db.prepare('SELECT status FROM warehouse_transfers WHERE id=?').get(id).status,'requested');
});

test('existing conventional reverse transfer from cleanroom to rework retains dispatch and receive steps',async()=>{
  rawPartsFixture();
  addReworkWarehouse();
  db.exec(`INSERT INTO warehouse_transfers(id,transfer_no,source_warehouse_id,target_warehouse_id,item_id,item_name,unit,
    quantity,lot_number,requested_by_user_id,requested_by_name,requested_at)
    VALUES('legacy-reverse','HVL-LEGACY','clean','rework','stock','قطعه','عدد',7,'L1','usr-vahedi','واحدی','1405/08/01');`);
  assert.equal((await rawPost({action:'dispatch',id:'legacy-reverse',movementDate:'1405/08/01'})).status,200);
  assert.equal(countMovements(),1);
  actor=rawDeliverer;
  assert.equal((await rawPost({action:'deliver-raw-parts',id:'legacy-reverse'})).status,404);
  assert.equal((await rawPost({action:'receive',id:'legacy-reverse',movementDate:'1405/08/01'})).status,200);
  assert.equal(countMovements(),2);
  assert.equal(db.prepare("SELECT status FROM warehouse_transfers WHERE id='legacy-reverse'").get().status,'received');
});

test('one Lot stays in transit until an authorized receiver wins the race, then can be transferred back',async()=>{
 fixture();
 const sender=actor, keeper={id:'receiver',displayName:'مقصد',roleTitle:'انباردار'};
 db.exec(`UPDATE inventory_items SET current_qty=75 WHERE id='stock';
 UPDATE warehouses SET keeper_user_id='receiver' WHERE id='assembly';
 INSERT INTO factory_users(id,username,display_name,role_title) VALUES('receiver','receiver','مقصد','انباردار');
 INSERT INTO warehouse_user_access(id,warehouse_id,user_id,can_view,can_record,can_edit,can_approve)
 VALUES('reader','assembly','usr-vahedi',1,0,0,0)`);
 const create=async(sourceWarehouseId,targetWarehouseId,itemId)=>{
  const r=await post(transfers,{action:'create',sourceWarehouseId,targetWarehouseId,itemId,quantity:20,movementDate:'1405/08/01'});
  assert.equal(r.status,200,await r.clone().text());return (await r.json()).documentId;
 };
 const act=(id,action)=>post(transfers,{id,action,movementDate:'1405/08/01'});
 const state=()=>db.prepare(`SELECT (SELECT current_qty FROM inventory_items WHERE id='stock') a,
 (SELECT coalesce(sum(quantity),0) FROM warehouse_transfers WHERE status='dispatched') road,
 (SELECT coalesce(sum(current_qty),0) FROM inventory_items WHERE warehouse_id='assembly') b,
 (SELECT count(*) FROM inventory_movements) n`).get();
 const check=(...values)=>assert.deepEqual(Object.values(state()),values);
 const race=async(id,action,other)=>{
  let winner;
  beforeDispatchCommit=async()=>{actor=other;winner=await act(id,action);};
  const loser=await act(id,action);
  assert.equal(winner?.status,200,winner&&await winner.text());
  assert.equal(loser.status,409,await loser.text());
  assert.equal((await act(id,action)).status,400);
 };
 const id=await create('clean','assembly','stock');
 await race(id,'dispatch',sender);
 check(55,20,0,1);
 assert.equal((await act(id,'receive')).status,403);
 actor=keeper;
 denied='transfer:approve';
 assert.equal((await act(id,'receive')).status,403);
 denied='';
 for(const op of ['reject','return','cancel'])assert.equal((await act(id,op)).status,400);
 assert.equal((await act(id,'qc-reject')).status,409);
 const pending=(await (await get(transfers)).json()).transfers.find(t=>t.id===id);
 assert.deepEqual([pending.status,pending.quantity,pending.lotNumber],['dispatched',20,'L1']);
 check(55,20,0,1);
 await race(id,'receive',{id:'usr-ghavamzadeh',displayName:'قوام',roleTitle:'سرپرست انبارها'});
 check(55,0,20,2);
 actor=keeper;
 const back=await create('assembly','clean',db.prepare("SELECT id FROM inventory_items WHERE warehouse_id='assembly'").get().id);
 const sent=await act(back,'dispatch');assert.equal(sent.status,200,await sent.text());
 check(55,20,0,3);
 actor=sender;
 assert.equal((await act(back,'receive')).status,200);
 check(75,0,0,4);
 for(const document of [id,back]){
  const rows=db.prepare(`SELECT m.movement_type,m.quantity,m.unit,m.lot_number FROM inventory_movements m
  JOIN warehouse_transfers t ON t.transfer_no=m.reference_no WHERE t.id=? ORDER BY m.rowid`).all(document);
  assert.deepEqual(rows.map(Object.values),[['out',20,'عدد','L1'],['in',20,'عدد','L1']]);
 }
});

async function pendingReturn(){
 fixture();
 const sender=actor,receiver={id:'receiver',displayName:'انباردار مقصد',roleTitle:'انباردار'};
 db.exec(`UPDATE inventory_items SET current_qty=75,catalog_item_id='TEST' WHERE id='stock';
 INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES('TEST','TEST','قطعه','عدد');
 INSERT INTO factory_users(id,username,display_name,role_title) VALUES('receiver','receiver','انباردار مقصد','انباردار');
 UPDATE warehouses SET keeper_user_id='receiver' WHERE id='assembly';
 INSERT INTO inventory_movements(id,movement_type,item_id,item_name,unit,quantity,warehouse_id,lot_number,movement_date,created_by_user_id,created_by_name)
 VALUES('OPEN','in','stock','قطعه','عدد',75,'clean','L1','1405/07/30','usr-vahedi','آزمون')`);
 const created=await post(transfers,{action:'create',sourceWarehouseId:'clean',targetWarehouseId:'assembly',itemId:'stock',quantity:20,movementDate:'1405/08/01'});
 assert.equal(created.status,200,await created.clone().text());
 const id=(await created.json()).documentId;
 const send=(action,extra={},key=crypto.randomUUID())=>transfers.POST(new Request('http://localhost/api/warehouse-transfers',{method:'POST',headers:{'Idempotency-Key':key},body:JSON.stringify({id,action,movementDate:'1405/08/01',...extra})}));
 const dispatch=await send('dispatch');assert.equal(dispatch.status,200,await dispatch.text());
 const reject=()=>send('reject-delivery',{reason:'بسته آسیب دیده'});
 const confirm=(key)=>send('confirm-return',{},key);
 const state=()=>Object.values(db.prepare(`SELECT status,(SELECT current_qty FROM inventory_items WHERE id='stock'),
 (SELECT coalesce(sum(current_qty),0) FROM inventory_items WHERE warehouse_id='assembly'),
 (SELECT count(*) FROM inventory_movements WHERE reference_no=transfer_no) FROM warehouse_transfers WHERE id=?`).get(id));
 const view=async()=> (await (await get(transfers)).json()).transfers.find(t=>t.id===id);
 return {id,sender,receiver,send,reject,confirm,state,view};
}
test('return custody: reject and receive race, receipt replay, access and exact ledger',async()=>{
 const {id,sender,receiver,send,reject,confirm,state,view}=await pendingReturn();
 assert.equal((await reject()).status,403);
 actor={id:'usr-ghavamzadeh',displayName:'سرپرست',roleTitle:'سرپرست انبارها'};
 assert.equal((await reject()).status,403);
 actor=receiver;
 denied='transfer:view';assert.equal((await reject()).status,403);
 denied='transfer:approve';assert.equal((await reject()).status,403);denied='';
 for(const invalid of [{},{reason:'  '},{reason:42},{reason:'رد',quantity:1}])assert.equal((await send('reject-delivery',invalid)).status,400);
 let winner;
 beforeDispatchCommit=async()=>{winner=await reject();};
 const loser=await send('receive');
 assert.equal(winner?.status,200,winner&&await winner.text());
 assert.equal(loser.status,409);
 assert.deepEqual(state(),['returning',55,0,1]);
 assert.equal((await send('receive')).status,400);
 assert.equal((await reject()).status,409);
 assert.equal((await confirm()).status,403);
 const pending=await view();
 assert.equal(pending.returnReason,'بسته آسیب دیده');assert.equal(pending.rejectedByName,receiver.displayName);assert.ok(pending.rejectedAt);
 actor=sender;
 denied='transfer:approve';assert.equal((await confirm()).status,403);denied='';
 const key=crypto.randomUUID();
 beforeDispatchCommit=async()=>{winner=await confirm(key);};
 const duplicate=await confirm();
 assert.equal(winner.status,200,await winner.text());assert.equal(duplicate.status,409,await duplicate.text());
 assert.equal((await confirm(key)).status,200);
 assert.equal((await confirm()).status,409);
 assert.deepEqual(state(),['returned',75,0,2]);
 const done=await view();assert.equal(done.returnedByName,sender.displayName);assert.ok(done.returnedAt);assert.equal(done.receivedAt,'');
 assert.equal(db.prepare("SELECT count(*) n FROM audit_events WHERE entity_type='warehouse_transfer' AND entity_id=?").get(id).n,2);
 const query=async q=>(await api.GET(new Request('http://localhost/api/warehouses?warehouseId=clean&'+q))).json();
 const history=await query('action=movement-history&type=transfer');
 assert.equal(history.total,2);
 assert.deepEqual(history.movements.map(m=>[m.itemId,m.lotNumber,m.quantity,m.unit,m.referenceNo]),Array(2).fill(['stock','L1',20,'عدد',done.transferNo]));
 const {cardex}=await query('catalogItemId=TEST');
 assert.deepEqual([cardex.totalIn,cardex.totalOut,cardex.balance,cardex.reconciliationDifference],[95,20,75,0]);
});
test('return custody: normal receipt wins before rejection, no extra credit',async()=>{
 const {receiver,sender,send,reject,confirm,state}=await pendingReturn();
 actor=receiver;
 beforeDispatchCommit=async()=>{const r=await send('receive');assert.equal(r.status,200,await r.text());};
 assert.equal((await reject()).status,409);
 actor=sender;assert.equal((await confirm()).status,409);
 assert.deepEqual(state(),['received',55,20,2]);
});
test('return custody: legacy missing dispatch evidence, stock identity drift and revoked keeper fail closed',async()=>{
 const {sender,receiver,reject,confirm,state}=await pendingReturn();
 actor=receiver;
 db.exec("UPDATE inventory_movements SET reference_no='lost' WHERE movement_type='out'");
 assert.equal((await reject()).status,409);
 db.exec("UPDATE inventory_movements SET reference_no=(SELECT transfer_no FROM warehouse_transfers) WHERE movement_type='out'");
 assert.equal((await reject()).status,200);
 actor=sender;
 for(const column of ['unit','lot_number','catalog_item_id']){
  const old=db.prepare('SELECT '+column+' value FROM inventory_items WHERE id=?').get('stock').value;
  db.prepare('UPDATE inventory_items SET '+column+'=? WHERE id=?').run('changed','stock');
  assert.equal((await confirm()).status,409);
  db.prepare('UPDATE inventory_items SET '+column+'=? WHERE id=?').run(old,'stock');
 }
 beforeDispatchCommit=async()=>db.exec("UPDATE warehouses SET keeper_user_id='' WHERE id='clean'");
 assert.equal((await confirm()).status,409);
 assert.deepEqual(state(),['returning',55,0,1]);
});

test('return custody: old fractional dispatch without a request receipt credits only its original row',async()=>{
 const {id,receiver,sender,reject,confirm,state}=await pendingReturn();
 // Simulate a pre-idempotency document with a matching dispatch and later stock in another Lot.
 db.exec(`DELETE FROM operation_requests;
 UPDATE inventory_catalog SET base_unit='کیلوگرم' WHERE id='TEST';
 UPDATE inventory_items SET unit='کیلوگرم',current_qty=2.375 WHERE id='stock';
 UPDATE inventory_movements SET unit='کیلوگرم',quantity=CASE WHEN movement_type='out' THEN 0.125 ELSE 2.5 END;
 UPDATE warehouse_transfers SET unit='کیلوگرم',quantity=0.125;
 INSERT INTO inventory_items(id,warehouse_id,item_name,unit,current_qty,lot_number,catalog_item_id)
 VALUES('other','clean','قطعه','کیلوگرم',7,'L2','TEST')`);
 actor=receiver;
 const rejected=await reject();assert.equal(rejected.status,200,await rejected.text());
 assert.deepEqual(state(),['returning',2.375,0,1]);
 actor=sender;
 const credited=await confirm();assert.equal(credited.status,200,await credited.text());
 assert.deepEqual(state(),['returned',2.5,0,2]);
 assert.deepEqual(Object.values(db.prepare("SELECT item_id,unit,quantity,lot_number FROM inventory_movements WHERE id=?").get('MOV-RETURN-'+id)),['stock','کیلوگرم',0.125,'L1']);
 assert.equal(db.prepare("SELECT current_qty q FROM inventory_items WHERE id='other'").get().q,7);
});
test('return custody: late audit failure rolls back the receipt and allows retry with the same key',async()=>{
 const {id,receiver,sender,reject,confirm,state}=await pendingReturn();
 actor=receiver;assert.equal((await reject()).status,200);
 actor=sender;
 db.exec("CREATE TRIGGER fail_return BEFORE INSERT ON audit_events WHEN NEW.action='confirm-return' BEGIN SELECT RAISE(ABORT,'TRANSFER_RETURN_CONFLICT'); END");
 const key=crypto.randomUUID();
 assert.equal((await confirm(key)).status,409);
 assert.deepEqual(state(),['returning',55,0,1]);
 assert.equal(db.prepare("SELECT count(*) n FROM operation_requests WHERE request_key=?").get(key).n,0);
 db.exec("DROP TRIGGER fail_return");
 assert.equal((await confirm(key)).status,200);
 assert.deepEqual(state(),['returned',75,0,2]);
 assert.equal(db.prepare("SELECT count(*) n FROM audit_events WHERE entity_id=? AND action='confirm-return'").get(id).n,1);
});
