import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import ts from 'typescript';
import {permissionAllows,resolveAccess} from '../app/lib/access-policy.mjs';
const root=new URL('../',import.meta.url),data=s=>'data:text/javascript;base64,'+Buffer.from(s).toString('base64');
let db,actor,writes=0,denied="",beforeBatch;
const adapter={prepare(sql){let args=[];return {sql,bind(...v){args=v;return this;},async first(){return db.prepare(sql).get(...args)??null;},async all(){return {results:db.prepare(sql).all(...args)};},async run(){writes++;return db.prepare(sql).run(...args);}};},async batch(items){if(beforeBatch&&(!beforeBatch.match||items.some(s=>beforeBatch.match.test(s.sql)))){const hook=beforeBatch;beforeBatch=null;hook();}db.exec('BEGIN');try{for(const s of items)await (/^\s*(SELECT|PRAGMA)/.test(s.sql)?s.all():s.run());db.exec('COMMIT');}catch(e){db.exec('ROLLBACK');throw e;}}};
globalThis.__crCustody={audit:0,adapter,get user(){return actor;},allow(v,a='view'){return `${v}:${a}`!==denied&&(!actor?.accessResolved||permissionAllows(actor,v,a));}};

const auth=data('export const requireSessionUser=async()=>globalThis.__crCustody.user;export const requireRolePermission=async(u,v,a)=>{if(!globalThis.__crCustody.allow(v,a))throw new Error("ROLE_PERMISSION_DENIED")};export const hasRolePermission=async(u,v,a)=>globalThis.__crCustody.allow(v,a);export const isProductionManager=u=>u.id==="manager";export const roleAllowsWorkflow=(u,t)=>u.roleTitle==="تزریق"&&t==="injection";');
let scopeSource=readFileSync(new URL('db/warehouse-access.ts',root),'utf8').replace('"./auth"',JSON.stringify(auth)).replace('"../app/lib/cleanroom-custody.mjs"',JSON.stringify(new URL('app/lib/cleanroom-custody.mjs',root).href));
const scopeUrl=data(ts.transpileModule(scopeSource,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText);
async function loadRoute(path){let s=readFileSync(new URL(path,root),'utf8').replace('"../../../db"',JSON.stringify(data('export const getD1=()=>globalThis.__crCustody.adapter;'))).replace('"../../../db/runtime-schema"',JSON.stringify(data('export const getRuntimeD1=()=>globalThis.__crCustody.adapter;export {runtimeSchemaErrorMessage} from '+JSON.stringify(new URL('tests/helpers/runtime-schema-errors.mjs',root).href)+';'))).replace('"../../../db/audit"',JSON.stringify(data('export const writeAudit=async()=>{globalThis.__crCustody.audit++};'))).replace('"../../../db/auth"',JSON.stringify(auth)).replace('"../../../db/warehouse-access"',JSON.stringify(scopeUrl)).replace(/(['"])(\.\.\/\.\.\/lib\/[^'"\n]+\.mjs)\1/g,(_,q,p)=>JSON.stringify(new URL(p,new URL(path,root)).href));return import(data(ts.transpileModule(s,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText));}
const api=await loadRoute('app/api/warehouses/route.ts');await loadRoute('app/api/warehouse-transfers/route.ts');await loadRoute('app/api/quality-releases/route.ts');
const get=api=>api.GET(new Request('http://localhost/api'));
const post=(api,payload)=>api.POST(new Request('http://localhost/api',{method:'POST',headers:{'Idempotency-Key':crypto.randomUUID()},body:JSON.stringify(payload)}));
function fixture(){db?.close();db=new DatabaseSync(':memory:');for(const f of readdirSync(new URL('drizzle/',root)).filter(f=>/^\d{4}_.+\.sql$/.test(f)).sort())db.exec(readFileSync(new URL('drizzle/'+f,root),'utf8'));db.exec(`INSERT INTO factory_users(id,username,display_name,role_title) VALUES('usr-vahedi','vahedi','واحدی','انبار کلین‌روم'),('usr-ghavamzadeh','ghavam','قوام','سرپرست انبارها');INSERT INTO warehouses(id,code,name,warehouse_type,keeper_user_id,keeper_name) VALUES('clean','WH-CLEAN','کلین‌روم','cleanroom','usr-vahedi','واحدی'),('assembly','WH-ASSEMBLY','مونتاژ','assembly','','');INSERT INTO inventory_items(id,warehouse_id,item_name,unit,current_qty,lot_number) VALUES('stock','clean','قطعه','عدد',100,'L1');INSERT INTO cleanroom_material_requests(id,request_no,production_order_id,order_code,product_name,bom_revision_id,bom_revision_no,cleanroom_warehouse_id,needed_date,requested_by_user_id,requested_by_name,status) VALUES('req','CR-1','','','محصول','',0,'clean','1405/08/01','supervisor','سرپرست','partially_delivered');INSERT INTO cleanroom_material_request_lines(id,request_id,bom_line_id,item_name,unit,requested_qty,delivered_qty,inventory_item_id,lot_number) VALUES('prior','req','','قطعه','عدد',20,20,'stock','L1'),('pending','req','','قطعه','عدد',0,0,'','');`);actor={id:'usr-vahedi',displayName:'واحدی',roleTitle:'انبار کلین‌روم'};writes=0;denied="";}

const movement=(warehouseId='clean')=>({action:'record-movement',warehouseId,movementType:'in',itemId:'stock',quantity:3,movementDate:'1405/08/01'});

const snapshot=()=>({tables:db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all().map(({name})=>[name,db.prepare('SELECT * FROM "'+name.replaceAll('"','""')+'" ORDER BY rowid').all()]),audit:globalThis.__crCustody.audit});
test('synthetic exact API reserved stock rejects client-physical-only permitted outbound',async()=>{
 fixture();await post(api,movement());db.exec("UPDATE inventory_items SET current_qty=10 WHERE id='stock'; INSERT INTO stock_reservations(id,warehouse_id,catalog_item_id,item_name,quantity,fulfilled_qty,source_type,source_id,source_line_id,status,created_by_user_id,created_by_name) VALUES('reserved','clean','','قطعه',8,0,'fixture','synthetic','synthetic-line','active','fixture','fixture')");
 const before=snapshot();const response=await post(api,{...movement(),movementType:'out',quantity:5});assert.equal(response.status,409,await response.text());assert.deepEqual(snapshot(),before);
 const ok=await post(api,{...movement(),movementType:'out',quantity:2});assert.equal(ok.status,201,await ok.text());assert.equal(db.prepare("SELECT current_qty q FROM inventory_items WHERE id='stock'").get().q,8);
});



async function netFixture(){fixture();await post(api,movement());db.exec(`INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES('c1','C1','قطعة','عدد'),('c2','C2','alternative','عدد');UPDATE inventory_items SET catalog_item_id='c1',item_name='قطعة',current_qty=3 WHERE id='stock';INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,unit,current_qty,lot_number) VALUES('lot2','clean','c2','قطعة','عدد',7,'L2'),('othername','clean','c1','other','عدد',100,'L3'),('otherwh','assembly','c1','قطعة','عدد',200,'L4');INSERT INTO stock_reservations(id,warehouse_id,catalog_item_id,item_name,quantity,fulfilled_qty,source_type,source_id,source_line_id,status,created_by_user_id,created_by_name) VALUES('r','clean','c1','قطعة',8,0,'fixture','s','l','active','f','f')`);}
async function rows(){const response=await get(api);assert.equal(response.status,200,await response.clone().text());return (await response.json()).items;}
test('GET actual API exact pool projection and sameLot cap without writes or unauthorized warehouse leak',async()=>{await netFixture();const before=snapshot(),w=writes;let items=await rows();const a=items.find(x=>x.id==='stock'),b=items.find(x=>x.id==='lot2');assert.equal(a.outboundAvailability.pooledAvailableQty,2);assert.equal(a.outboundAvailability.maxOutboundQty,2);assert.equal(b.outboundAvailability.maxOutboundQty,2);assert.ok(!items.some(x=>x.warehouseId==='assembly'));assert.deepEqual(snapshot(),before);assert.equal(writes,w);db.exec("UPDATE inventory_items SET current_qty=1 WHERE id='stock';UPDATE inventory_items SET current_qty=9 WHERE id='lot2'");items=await rows();assert.equal(items.find(x=>x.id==='stock').outboundAvailability.maxOutboundQty,1);assert.equal(items.find(x=>x.id==='lot2').outboundAvailability.maxOutboundQty,2);});
test('GET actual API active partial and fulfilled reservations, units and legacy ambiguity',async()=>{await netFixture();db.exec("UPDATE stock_reservations SET fulfilled_qty=3 WHERE id='r'");assert.equal((await rows()).find(x=>x.id==='stock').outboundAvailability.pooledReservedQty,5);db.exec("UPDATE stock_reservations SET fulfilled_qty=9 WHERE id='r'");assert.equal((await rows()).find(x=>x.id==='stock').outboundAvailability.pooledReservedQty,0);db.exec("UPDATE stock_reservations SET status='cancelled',fulfilled_qty=0 WHERE id='r'");assert.equal((await rows()).find(x=>x.id==='stock').outboundAvailability.pooledReservedQty,0);for(const unit of ['','kg']){db.prepare("UPDATE inventory_items SET unit=? WHERE id='lot2'").run(unit);const a=(await rows()).find(x=>x.id==='stock').outboundAvailability;assert.equal(a.status,'unknown');assert.equal(a.maxOutboundQty,null);assert.ok(a.reason);}db.exec("UPDATE inventory_items SET unit='عدد',catalog_item_id='missing' WHERE id='lot2'");assert.equal((await rows()).find(x=>x.id==='stock').outboundAvailability.status,'unknown');});
test('actual API new reservation after GET rejects stale allowance and rolls back full snapshot',async()=>{await netFixture();db.exec("UPDATE stock_reservations SET quantity=0 WHERE id='r'");assert.equal((await rows()).find(x=>x.id==='stock').outboundAvailability.maxOutboundQty,3);db.exec("UPDATE stock_reservations SET quantity=9 WHERE id='r'");const before=snapshot();const response=await post(api,{...movement(),movementType:'out',quantity:2});assert.equal(response.status,409,await response.text());assert.deepEqual(snapshot(),before);});

test('actual GET unknown invalid physical and allocation unit, report includes projection and denied role exposes none',async()=>{await netFixture();db.exec("INSERT INTO production_stock_allocations(reservation_id,item_id,bom_revision_id,kind,unit) VALUES('r','stock','','raw','kg')");assert.equal((await rows()).find(x=>x.id==='stock').outboundAvailability.status,'unknown');db.exec("DELETE FROM production_stock_allocations;UPDATE inventory_items SET current_qty='bad' WHERE id='lot2'");assert.equal((await rows()).find(x=>x.id==='stock').outboundAvailability.status,'unknown');const r=await api.GET(new Request('http://localhost/api?report=1'));assert.equal((await r.json()).items.find(x=>x.id==='stock').outboundAvailability.status,'unknown');denied='warehouse:view';const response=await get(api);assert.equal(response.status,403);assert.equal((await response.json()).items,undefined);});

test('actual atomic guard catches reservation inserted after preflight and rolls back movement/audit',async()=>{await netFixture();db.exec("UPDATE stock_reservations SET quantity=0 WHERE id='r'");let before;beforeBatch=()=>{db.exec("UPDATE stock_reservations SET quantity=9 WHERE id='r'");before=snapshot();};const response=await post(api,{...movement(),movementType:'out',quantity:2});assert.equal(response.status,409,await response.text());assert.ok(before);assert.deepEqual(snapshot(),before);});
test('actual GET query filters never redefine reservation pool',async()=>{await netFixture();const response=await api.GET(new Request('http://localhost/api?warehouseId=clean&q=L1'));assert.equal(response.status,200);assert.equal((await response.json()).items.find(x=>x.id==='stock').outboundAvailability.pooledAvailableQty,2);});

test('read-only per-warehouse grants expose all configured stock without granting any movement or management',async()=>{
 await netFixture();
 const role='برنامه‌ریزی',view={viewId:'warehouse',canView:1,canRecord:0,canEdit:0,canApprove:0};
 actor={id:'usr-abdoli',displayName:'آزمون عبدلی',roleTitle:role,accessResolved:true,permissions:resolveAccess(role,[view])};
 const warehouseIds=db.prepare('SELECT id FROM warehouses ORDER BY id').all().map(row=>row.id);
 for(const id of warehouseIds)db.prepare('INSERT INTO warehouse_user_access(id,warehouse_id,user_id,can_view,can_record,can_edit,can_approve) VALUES(?,?,?,1,0,0,0)').run('read-'+id,id,actor.id);
 const before=snapshot(),writeCount=writes;
 const response=await api.GET(new Request('http://localhost/api?section=stock'));assert.equal(response.status,200);
 const dto=await response.json();assert.deepEqual(dto.warehouses.map(row=>row.id).sort(),warehouseIds);
 assert.ok(dto.items.some(row=>row.warehouseId==='clean'));assert.ok(dto.items.some(row=>row.warehouseId==='assembly'));
 for(const field of ['canManage','canCreate','canImport','canMove'])assert.equal(dto.permissions[field],false,field);
 assert.deepEqual(dto.permissions.recordWarehouseIds,[]);
 for(const action of ['record-movement','set-reorder','set-access','create-warehouse','import-initial','record-ledger-baseline'])assert.equal((await post(api,{action,warehouseId:'clean',quantity:1})).status,403,action);
 assert.deepEqual(snapshot(),before);assert.equal(writes,writeCount);
 // A missing scope or an explicit personal denial stays closed even with warehouse rows.
 actor.permissions=resolveAccess(role,[view],[{...view,canView:0}]);assert.equal((await get(api)).status,403);
 actor.permissions=resolveAccess(role,[view],[{...view,viewId:'warehouse:stock',canView:0}]);assert.equal((await api.GET(new Request('http://localhost/api?section=stock'))).status,403);
 actor.permissions=resolveAccess(role,[]);assert.equal((await get(api)).status,403);
 actor.permissions=resolveAccess(role,[view]);db.prepare('DELETE FROM warehouse_user_access WHERE user_id=?').run(actor.id);
 const empty=await(await get(api)).json();assert.deepEqual(empty.warehouses,[]);assert.deepEqual(empty.items,[]);
});

const location=(warehouseId,catalogItemId,storageLocation,expectedLocation='')=>({
 action:'set-stock-location',warehouseId,catalogItemId,storageLocation,expectedLocation,
});
const stockDto=async()=>{
 const response=await api.GET(new Request('http://localhost/api?section=stock'));
 assert.equal(response.status,200,await response.clone().text());
 return response.json();
};
const stockLedger=()=>['inventory_items','inventory_movements','stock_reservations'].map(
 table=>db.prepare(`SELECT * FROM ${table} ORDER BY id`).all(),
);
test('stock location is shared across lots, scoped per warehouse and audited without changing stock',async()=>{
 await netFixture();
 const before=stockLedger();
 const manager={id:'manager',displayName:'مدیر آزمون',roleTitle:'مدیر تولید'};
 const keeper=actor;
 const initial=await stockDto();
 assert.ok(initial.permissions.stockLocationWarehouseIds.includes('clean'));
 assert.ok(initial.items.filter(row=>row.catalogItemId==='c1').every(row=>row.storageLocation===''));
 const edited=await post(api,location('clean','c1',' A3 '));
 assert.equal(edited.status,200,await edited.clone().text());
 assert.equal((await edited.json()).storageLocation,'A3');
 assert.equal((await post(api,location('assembly','c1','B4'))).status,403);
 const managed=await stockDto();
 assert.equal(managed.items.filter(row=>row.catalogItemId==='c1').length,2);
 assert.ok(managed.items.filter(row=>row.catalogItemId==='c1').every(row=>row.storageLocation==='A3'));
 actor=manager;
 assert.equal((await post(api,location('assembly','c1','قفسه B4'))).status,200);
 assert.equal((await stockDto()).items.find(row=>row.id==='otherwh').storageLocation,'قفسه B4');
 actor=keeper;
 assert.equal((await post(api,location('clean','c1','Z9'))).status,409);
 assert.equal((await post(api,location('clean','c1','A3','A3'))).status,200);
 assert.equal((await post(api,location('clean','c1','','A3'))).status,200);
 assert.equal((await stockDto()).items.find(row=>row.id==='stock').storageLocation,'');
 assert.deepEqual(stockLedger(),before);
 const audits=db.prepare("SELECT before_data,after_data FROM audit_events WHERE action='set-stock-location' AND created_by_user_id=? ORDER BY rowid").all(keeper.id);
 assert.deepEqual(audits.map(event=>[JSON.parse(event.before_data).storageLocation,JSON.parse(event.after_data).storageLocation]),[['','A3'],['A3','']]);
});

test('stock-location rejects missing stock, invalid locations and permission loss before commit',async()=>{
 await netFixture();
 const actorId='usr-location-test';
 const role='انبار کلین‌روم';
 const edit={viewId:'warehouse',canView:1,canRecord:1,canEdit:1,canApprove:0};
 actor={id:actorId,displayName:'کاربر آزمون',roleTitle:role,accessResolved:true,permissions:resolveAccess(role,[edit])};
 db.exec(`INSERT INTO factory_users(id,username,display_name,role_title) VALUES('${actorId}','location-user','آزمون','${role}');
 INSERT INTO warehouse_user_access(id,warehouse_id,user_id,can_view,can_edit) VALUES('location-access','clean','${actorId}',1,1);`);
 assert.equal((await post(api,location('clean','absent','A3'))).status,404);
 assert.equal((await post(api,location('clean','c1','x'.repeat(81)))).status,400);
 assert.equal((await post(api,location('clean','c1',{}))).status,400);
 assert.equal((await post(api,location('clean','c1','A\n3'))).status,400);
 denied='warehouse:stock:edit';
 assert.equal((await post(api,location('clean','c1','A3'))).status,403);
 denied='';
 let snapshotAfterRevoke;
 beforeBatch=()=>{db.exec("UPDATE warehouse_user_access SET can_edit=0 WHERE id='location-access'");snapshotAfterRevoke=snapshot();};
 assert.equal((await post(api,location('clean','c1','A3'))).status,409);
 assert.deepEqual(snapshot(),snapshotAfterRevoke);
 assert.deepEqual((await stockDto()).permissions.stockLocationWarehouseIds,[]);
});

test('batch suggestions require warehouse, section and forms read grants and apply injection and warehouse scope',async()=>{
 fixture();
 db.exec(`INSERT INTO workflow_records(id,form_type,plan_id,plan_code,work_order_code,product_name,
  work_date,accepted_count,created_by_user_id,created_by_name) VALUES('source','injection','','','','fixture','1405/09/10',4,'fixture','fixture')`);
 const request=()=>api.GET(new Request('https://erp.test/api/warehouses?section=suggestions&batches=1'));
 const before=snapshot(),writeCount=writes;
 for(const grant of ['warehouse:view','warehouse:suggestions:view','forms:view']){
  denied=grant;const response=await request();assert.equal(response.status,403);
  assert.equal((await response.json()).suggestions,undefined);
 }
 denied='';assert.deepEqual((await (await request()).json()).suggestions,[]);
 actor={...actor,roleTitle:'تزریق'};const allowed=await request();assert.equal(allowed.status,200);
 assert.equal((await allowed.json()).suggestions[0].sourceId,'source');
 actor={...actor,id:'other'};assert.deepEqual((await(await request()).json()).suggestions,[]);
 assert.equal(writes,writeCount);assert.deepEqual(snapshot(),before);
});

function reservedLots(){
 fixture();
 db.exec(`INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES('C','C','قطعه','عدد');
 UPDATE inventory_items SET catalog_item_id='C' WHERE id='stock';
 INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,unit,current_qty,lot_number) VALUES('B','clean','C','قطعه','عدد',50,'L2');
 INSERT INTO stock_reservations(id,warehouse_id,catalog_item_id,item_name,quantity,fulfilled_qty,source_type,source_id,source_line_id,status,created_by_user_id,created_by_name)
 VALUES('hold','clean','C','قطعه',100,0,'production','test','line','active','f','f');
 INSERT INTO production_stock_allocations(reservation_id,item_id,bom_revision_id,kind,unit) VALUES('hold','stock','test','raw','عدد')`);
 assert.ok(db.prepare("SELECT 1 FROM sqlite_master WHERE type='trigger' AND name='production_reserved_stock_guard'").get());
}
const caps=async()=>{const items=await rows();return ['stock','B'].map(id=>items.find(row=>row.id===id).outboundAvailability.maxOutboundQty);};
const take=itemId=>post(api,{...movement(),movementType:'out',itemId,quantity:40,referenceNo:'OUT40'});
test('allocated Lot remains protected when another Lot has enough free stock',async()=>{
 reservedLots();
 assert.deepEqual(await caps(),[0,50]);
 const inventory=()=>snapshot().tables.filter(([name])=>['inventory_items','inventory_movements','stock_reservations','operation_requests'].includes(name));
 const before=inventory(),blocked=await take('stock');
 assert.deepEqual(inventory(),before);
 assert.equal(blocked.status,409,await blocked.text());
 const accepted=await take('B');assert.equal(accepted.status,201,await accepted.text());
 assert.deepEqual(db.prepare('SELECT current_qty FROM inventory_items ORDER BY rowid').all().map(r=>r.current_qty),[100,10]);
 assert.deepEqual(db.prepare('SELECT item_id,lot_number,movement_type,quantity,unit FROM inventory_movements').all().map(Object.values),[['B','L2','out',40,'عدد']]);
});
for(const when of ['before submit','after preflight'])test('new allocation on the selected Lot blocks the stale quantity '+when,async()=>{
 reservedLots();
 assert.deepEqual(await caps(),[0,50]);
 const allocate=()=>db.exec(`INSERT INTO stock_reservations(id,warehouse_id,catalog_item_id,item_name,quantity,fulfilled_qty,source_type,source_id,source_line_id,status,created_by_user_id,created_by_name)
 VALUES('late','clean','C','قطعه',20,0,'production','test','late','active','f','f');
 INSERT INTO production_stock_allocations(reservation_id,item_id,bom_revision_id,kind,unit) VALUES('late','B','test','raw','عدد')`);
 if(when==='before submit')allocate();else beforeBatch=Object.assign(allocate,{match:/INSERT INTO inventory_movements/});
 const r=await take('B');
 assert.equal(r.status,409,await r.clone().text());
 assert.equal((await r.json()).code,'STOCK_TRANSACTION_CONFLICT');
 assert.deepEqual(await caps(),[0,30]);
 assert.equal(db.prepare('SELECT count(*) n FROM inventory_movements').get().n,0);
 assert.equal(db.prepare("SELECT current_qty q FROM inventory_items WHERE id='B'").get().q,50);
});
