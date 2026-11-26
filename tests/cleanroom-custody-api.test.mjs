import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import ts from 'typescript';
const root=new URL('../',import.meta.url),data=s=>'data:text/javascript;base64,'+Buffer.from(s).toString('base64');
let db,actor,beforeDeliveryCommit,beforeCreateCommit,writes=0;
const adapter={prepare(sql){let args=[];return {sql,bind(...v){args=v;return this;},async first(){return db.prepare(sql).get(...args)??null;},async all(){return {results:db.prepare(sql).all(...args)};},async run(){writes++;return db.prepare(sql).run(...args);}};},async batch(items){if(beforeDeliveryCommit&&items.some(item=>item.sql.includes('i.warehouse_id=? AND i.catalog_item_id=?'))){const hook=beforeDeliveryCommit;beforeDeliveryCommit=null;await hook();}if(beforeCreateCommit&&items.some(item=>item.sql.includes('INSERT INTO cleanroom_material_requests (id,'))){const hook=beforeCreateCommit;beforeCreateCommit=null;await hook();}db.exec('BEGIN');try{for(const s of items)await (/^\s*(SELECT|PRAGMA)/.test(s.sql)?s.all():s.run());db.exec('COMMIT');}catch(e){db.exec('ROLLBACK');throw e;}}};
globalThis.__crCustody={adapter,get user(){return actor;}};
let source=readFileSync(new URL('app/api/cleanroom-material-requests/route.ts',root),'utf8').replace('"../../../db"',JSON.stringify(data('export const getD1=()=>globalThis.__crCustody.adapter;'))).replace('"../../../db/warehouse-access"',JSON.stringify(data('export const warehouseActionScope=async()=>true;'))).replace('"../../../db/auth"',JSON.stringify(data('export const requireSessionUser=async()=>globalThis.__crCustody.user;export const requireRolePermission=async()=>{};export const isProductionManager=u=>u.id==="manager";'))).replace(/(['"])(\.\.\/\.\.\/lib\/[^'"\n]+\.mjs)\1/g,(_,q,p)=>JSON.stringify(new URL(p,new URL('app/api/cleanroom-material-requests/route.ts',root)).href));
const api=await import(data(ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText));
const get=()=>api.GET(new Request('http://localhost/api/cleanroom-material-requests'));
const post=(payload,key=crypto.randomUUID())=>api.POST(new Request('http://localhost/api/cleanroom-material-requests',{method:'POST',headers:{'Idempotency-Key':key},body:JSON.stringify(payload)}));
function fixture(){db?.close();db=new DatabaseSync(':memory:');for(const f of readdirSync(new URL('drizzle/',root)).filter(f=>/^\d{4}_.+\.sql$/.test(f)).sort())db.exec(readFileSync(new URL('drizzle/'+f,root),'utf8'));db.exec(`INSERT INTO factory_users(id,username,display_name,role_title) VALUES('usr-vahedi','vahedi','واحدی','انبار کلین‌روم'),('usr-ghavamzadeh','ghavam','قوام','سرپرست انبارها');INSERT INTO warehouses(id,code,name,warehouse_type,keeper_user_id,keeper_name) VALUES('clean','WH-CLEAN','کلین‌روم','cleanroom','usr-vahedi','واحدی'),('assembly','WH-ASSEMBLY','مونتاژ','assembly','','');INSERT INTO inventory_items(id,warehouse_id,item_name,unit,current_qty,lot_number) VALUES('stock','clean','قطعه','عدد',100,'L1');INSERT INTO cleanroom_material_requests(id,request_no,production_order_id,order_code,product_name,bom_revision_id,bom_revision_no,cleanroom_warehouse_id,needed_date,requested_by_user_id,requested_by_name,status) VALUES('req','CR-1','','','محصول','',0,'clean','1405/08/01','supervisor','سرپرست','partially_delivered');INSERT INTO cleanroom_material_request_lines(id,request_id,bom_line_id,item_name,unit,requested_qty,delivered_qty,inventory_item_id,lot_number) VALUES('prior','req','','قطعه','عدد',20,20,'stock','L1'),('pending','req','','قطعه','عدد',0,0,'','');`);actor={id:'usr-vahedi',displayName:'واحدی',roleTitle:'انبار کلین‌روم'};writes=0;}
const delivery=()=>({action:'deliver',requestId:'req',deliveryDate:'1405/08/01',fulfillments:[{lineId:'pending',inventoryItemId:'stock',quantity:7}]});
test('GET reads pending recovery and stock without any schema or operational writes',async()=>{fixture();const response=await get();assert.equal(response.status,200);const body=await response.json();assert.equal(body.requests[0].status,'partially_delivered');assert.equal(body.canDeliver,true);assert.equal(writes,0);});

test('zero-stock cleanroom items remain visible without allowing a false delivery',async()=>{
 fixture();db.exec("INSERT INTO inventory_items(id,warehouse_id,item_name,unit,current_qty) VALUES('zero','clean','کارتریج کلیپس سایز XL','عدد',0)");
 const response=await get(),body=await response.json();assert.equal(body.stock.find(s=>s.id==='zero')?.currentQty,0);assert.equal(writes,0);
 assert.equal((await post({...delivery(),fulfillments:[{lineId:'pending',inventoryItemId:'zero',quantity:1}]})).status,400);
 assert.equal(db.prepare("SELECT current_qty FROM inventory_items WHERE id='zero'").get().current_qty,0);
});
test('former keeper cannot deliver even with generic warehouse supervisor title and approve grant',async()=>{fixture();db.exec(`INSERT INTO warehouse_user_access(id,warehouse_id,user_id,can_view,can_approve) VALUES('old-access','clean','usr-ghavamzadeh',1,1)`);actor={id:'usr-ghavamzadeh',displayName:'قوام',roleTitle:'سرپرست انبارها'};assert.equal((await post(delivery())).status,403);assert.equal(db.prepare("SELECT current_qty qty FROM inventory_items WHERE id='stock'").get().qty,100);});
test('Vahedi delivers real quantity while preserving previous partial delivery and lot',async()=>{fixture();const response=await post(delivery());assert.equal(response.status,200,await response.text());assert.equal(db.prepare("SELECT current_qty qty FROM inventory_items WHERE id='stock'").get().qty,93);assert.equal(db.prepare("SELECT delivered_qty qty FROM cleanroom_material_request_lines WHERE id='prior'").get().qty,20);assert.equal(db.prepare("SELECT delivered_qty qty FROM cleanroom_material_request_lines WHERE id='pending'").get().qty,7);assert.equal(db.prepare("SELECT keeper_user_id id FROM inventory_movements WHERE movement_type='out'").get().id,'usr-vahedi');});
test('archived exact warehouse never falls back to another cleanroom',async()=>{fixture();db.exec("UPDATE warehouses SET is_active=0 WHERE code='WH-CLEAN';INSERT INTO warehouses(id,code,name,warehouse_type,keeper_user_id) VALUES('other','OTHER','دیگر','cleanroom','usr-vahedi')");assert.equal((await post(delivery())).status,400);});
test('inactive Vahedi fails closed',async()=>{fixture();db.exec("UPDATE factory_users SET is_active=0 WHERE id='usr-vahedi'");assert.equal((await post(delivery())).status,400);});
test('request from a different warehouse cannot consume current cleanroom stock',async()=>{fixture();db.exec("UPDATE cleanroom_material_requests SET cleanroom_warehouse_id='historical-other' WHERE id='req'");assert.equal((await post(delivery())).status,409);});
test('delivered rows cannot be omitted or delivered again',async()=>{fixture();assert.equal((await post({...delivery(),fulfillments:[],omittedLineIds:['prior']})).status,409);assert.equal((await post({...delivery(),fulfillments:[{lineId:'prior',inventoryItemId:'stock',quantity:2}]})).status,409);assert.equal(db.prepare("SELECT delivered_qty qty FROM cleanroom_material_request_lines WHERE id='prior'").get().qty,20);});
test('custody migration is repeatable, audited, scoped and preserves historical records and grants',()=>{fixture();db.exec("UPDATE warehouses SET keeper_user_id='usr-ghavamzadeh',keeper_name='قوام' WHERE code='WH-CLEAN'");const inventory=JSON.stringify(db.prepare('SELECT * FROM inventory_items').all());const lines=JSON.stringify(db.prepare('SELECT * FROM cleanroom_material_request_lines').all());const migration=readFileSync(new URL('drizzle/0087_cleanroom_vahedi_custody.sql',root),'utf8');db.exec(migration);db.exec(migration);assert.equal(db.prepare("SELECT keeper_user_id id FROM warehouses WHERE code='WH-CLEAN'").get().id,'usr-vahedi');assert.equal(db.prepare("SELECT count(*) n FROM audit_events WHERE id='migration-0087-cleanroom-custody'").get().n,1);assert.equal(JSON.stringify(db.prepare('SELECT * FROM inventory_items').all()),inventory);assert.equal(JSON.stringify(db.prepare('SELECT * FROM cleanroom_material_request_lines').all()),lines);assert.equal(db.prepare('SELECT count(*) n FROM warehouse_user_access').get().n,0);});
test('custody migration does not overwrite an unexpected keeper or inactive target',()=>{fixture();const migration=readFileSync(new URL('drizzle/0087_cleanroom_vahedi_custody.sql',root),'utf8');db.exec("UPDATE warehouses SET keeper_user_id='different' WHERE code='WH-CLEAN'");db.exec(migration);assert.equal(db.prepare("SELECT keeper_user_id id FROM warehouses WHERE code='WH-CLEAN'").get().id,'different');db.exec("UPDATE warehouses SET keeper_user_id='usr-ghavamzadeh' WHERE code='WH-CLEAN';UPDATE factory_users SET is_active=0 WHERE id='usr-vahedi'");db.exec(migration);assert.equal(db.prepare("SELECT keeper_user_id id FROM warehouses WHERE code='WH-CLEAN'").get().id,'usr-ghavamzadeh');assert.equal(db.prepare("SELECT count(*) n FROM audit_events WHERE id='migration-0087-cleanroom-custody'").get().n,0);});
test('new material request action notification targets only active Vahedi custody',async()=>{fixture();actor={id:'supervisor',displayName:'سرپرست',roleTitle:'سرپرست تولید'};const response=await post({action:'create',neededDate:'1405/08/01',lines:[{inventoryItemId:'stock'}]});assert.equal(response.status,200,await response.text());const notifications=db.prepare("SELECT user_id FROM user_notifications WHERE dedupe_key LIKE 'cleanroom-request:%'").all();assert.deepEqual(notifications.map(row=>row.user_id),['usr-vahedi']);});

test('an independent request cannot pin a BOM replaced before commit',async()=>{
 fixture();actor={id:'supervisor',displayName:'سرپرست',roleTitle:'سرپرست تولید'};
 db.exec(`INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES('PART-C','PART','قطعه','عدد');
   UPDATE inventory_items SET catalog_item_id='PART-C' WHERE id='stock';
   INSERT INTO products(id,code,name) VALUES('PART-P','PART','محصول آزمایشی');
   INSERT INTO bom_revisions(id,product_id,revision_no,status) VALUES('PREVIOUS-BOM','PART-P',1,'active'),('CURRENT-BOM','PART-P',2,'available');
   INSERT INTO bom_lines(id,bom_revision_id,item_name,item_code,catalog_item_id,quantity,unit) VALUES
    ('PREVIOUS-LINE','PREVIOUS-BOM','قطعه','PART','PART-C','1','عدد'),('CURRENT-LINE','CURRENT-BOM','قطعه','PART','PART-C','1','عدد');`);
 beforeCreateCommit=async()=>db.exec("UPDATE bom_revisions SET status='archived' WHERE id='PREVIOUS-BOM';UPDATE bom_revisions SET status='active' WHERE id='CURRENT-BOM'");
 const body={action:'create',productId:'PART-P',neededDate:'1405/08/01',lines:[{inventoryItemId:'stock',bomLineId:'PREVIOUS-LINE'}]};
 const stale=await post(body);
 assert.equal(stale.status,409,await stale.text());
 assert.equal(db.prepare("SELECT COUNT(*) n FROM cleanroom_material_requests WHERE bom_revision_id='PREVIOUS-BOM'").get().n,0);
 assert.equal(db.prepare("SELECT COUNT(*) n FROM user_notifications WHERE dedupe_key LIKE 'cleanroom-request:%'").get().n,0);
 const current=await post({...body,lines:[{inventoryItemId:'stock',bomLineId:'CURRENT-LINE'}]});
 assert.equal(current.status,200,await current.text());
 assert.equal(db.prepare("SELECT COUNT(*) n FROM cleanroom_material_requests WHERE bom_revision_id='CURRENT-BOM'").get().n,1);
});

test('a general cleanroom request cannot select stock zeroed before commit',async()=>{
 fixture();actor={id:'supervisor',displayName:'سرپرست',roleTitle:'سرپرست تولید'};
 beforeCreateCommit=async()=>db.exec("UPDATE inventory_items SET current_qty=0 WHERE id='stock'");
 const stale=await post({action:'create',neededDate:'1405/08/01',lines:[{inventoryItemId:'stock'}]});
 assert.equal(stale.status,409,await stale.text());
 assert.equal(db.prepare('SELECT COUNT(*) n FROM cleanroom_material_requests').get().n,1);
 assert.equal(db.prepare("SELECT COUNT(*) n FROM user_notifications WHERE dedupe_key LIKE 'cleanroom-request:%'").get().n,0);
});
test('new cleanroom request converts one EL009 label to roll and records the stock unit',async()=>{
 fixture();actor={id:'supervisor',displayName:'سرپرست',roleTitle:'سرپرست تولید'};
 db.exec("INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES('LABEL-C','EL009','لیبل 8*10','رول');INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,unit,current_qty,lot_number) VALUES('LABEL','clean','LABEL-C','لیبل 8*10','رول',10,'LABEL-LOT');INSERT INTO products(id,code,name) VALUES('LABEL-P','LABEL-P','محصول لیبل');INSERT INTO bom_revisions(id,product_id,revision_no,status) VALUES('LABEL-B','LABEL-P',1,'active');INSERT INTO bom_lines(id,bom_revision_id,item_name,item_code,catalog_item_id,quantity,unit) VALUES('LABEL-L','LABEL-B','لیبل 8*10','EL009','LABEL-C','1','عدد')");
 const r=await post({action:'create',productId:'LABEL-P',neededDate:'1405/08/01',lines:[{bomLineId:'LABEL-L',inventoryItemId:'LABEL'}]});assert.equal(r.status,200,await r.clone().text());
 const row=db.prepare("SELECT unit,per_product_qty FROM cleanroom_material_request_lines WHERE bom_line_id='LABEL-L'").get();assert.equal(row.unit,'رول');assert.equal(row.per_product_qty,0.002);
});
test('active exact keeper can view recovery even when job title wording changes',async()=>{fixture();actor.roleTitle='مسئول دریافت و ثبت';assert.equal((await get()).status,200);});

let scopeSource=readFileSync(new URL('db/warehouse-access.ts',root),'utf8').replace('"./auth"',JSON.stringify(data('export const hasRolePermission=async()=>true;export const isProductionManager=u=>u.id==="manager";'))).replace(/(['"])(\.\.\/app\/lib\/[^'"\n]+\.mjs)\1/g,(_,q,p)=>JSON.stringify(new URL(p,new URL('db/warehouse-access.ts',root)).href));
const scopes=await import(data(ts.transpileModule(scopeSource,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText));
test('shared cleanroom stock scope rejects former keeper, general manager and broad access while preserving other warehouses',async()=>{fixture();for(const id of ['usr-ghavamzadeh','manager']){const user={id,roleTitle:'سرپرست انبارها'};assert.equal(await scopes.warehouseActionScope(adapter,user,'clean','record'),false);assert.equal(await scopes.warehouseActionScope(adapter,user,'clean','approve'),false);assert.equal(await scopes.warehouseActionScope(adapter,user,'assembly','record'),true);}assert.equal(await scopes.warehouseActionScope(adapter,actor,'clean','record'),true);db.exec("UPDATE factory_users SET is_active=0 WHERE id='usr-vahedi'");assert.equal(await scopes.warehouseActionScope(adapter,actor,'clean','approve'),false);});

test('a retried physical delivery with a different key cannot issue the same request line twice',async()=>{
 fixture();
 const key=crypto.randomUUID();
 const winner=await post(delivery(),key);
 assert.equal(winner.status,200,await winner.clone().text());
 const replay=await post(delivery(),key);
 assert.equal(replay.headers.get('Idempotency-Status'),'replayed');
 const duplicate=await post(delivery());
 assert.ok([400,409].includes(duplicate.status),await duplicate.clone().text());
 assert.equal(db.prepare("SELECT current_qty qty FROM inventory_items WHERE id='stock'").get().qty,93);
 assert.equal(db.prepare("SELECT current_qty qty FROM inventory_items WHERE id='CRASM-pending'").get().qty,7);
 assert.equal(db.prepare('SELECT count(*) n FROM inventory_movements').get().n,2);
 assert.equal(db.prepare("SELECT count(*) n FROM stock_reservations WHERE source_type='production_order' AND status='active'").get().n,0);
});

test('two planned deliveries competing for one Lot cannot both spend the same stock',async()=>{
 fixture();
 db.exec(`INSERT INTO cleanroom_material_requests(id,request_no,production_order_id,order_code,product_name,bom_revision_id,bom_revision_no,cleanroom_warehouse_id,needed_date,requested_by_user_id,requested_by_name,status)
    SELECT 'req2','CR-2',production_order_id,order_code,product_name,bom_revision_id,bom_revision_no,cleanroom_warehouse_id,needed_date,requested_by_user_id,requested_by_name,'requested' FROM cleanroom_material_requests WHERE id='req';
    INSERT INTO cleanroom_material_request_lines(id,request_id,bom_line_id,item_name,unit,requested_qty) VALUES('pending2','req2','','قطعه','عدد',70);`);
 const first={...delivery(),fulfillments:[{lineId:'pending',inventoryItemId:'stock',quantity:70}]};
 const second={...first,requestId:'req2',fulfillments:[{...first.fulfillments[0],lineId:'pending2'}]};
 let winner;
 beforeDeliveryCommit=async()=>{winner=await post(second);};
 const loser=await post(first);
 assert.equal(winner?.status,200,winner&&await winner.text());
 assert.equal(loser.status,409,await loser.text());
 assert.match(loser.headers.get('X-BPA-Diagnostic-Id')||'',/^[0-9a-f-]{36}$/);
 assert.equal(db.prepare("SELECT current_qty qty FROM inventory_items WHERE id='stock'").get().qty,30);
 assert.deepEqual(db.prepare("SELECT movement_type,quantity,lot_number lot FROM inventory_movements ORDER BY movement_type").all().map(row=>[row.movement_type,row.quantity,row.lot]),[['in',70,'L1'],['out',70,'L1']]);
 assert.equal(db.prepare("SELECT delivered_qty qty FROM cleanroom_material_request_lines WHERE id='pending'").get().qty,0);
});

test('a Lot changed after planning fails closed before any physical delivery',async()=>{
 fixture();
 beforeDeliveryCommit=async()=>{db.exec("UPDATE inventory_items SET lot_number='L2' WHERE id='stock'");};
 const response=await post(delivery());
 assert.equal(response.status,409,await response.text());
 assert.equal(db.prepare("SELECT current_qty qty FROM inventory_items WHERE id='stock'").get().qty,100);
 assert.equal(db.prepare("SELECT COUNT(*) n FROM inventory_movements").get().n,0);
 assert.equal(db.prepare("SELECT delivered_qty qty FROM cleanroom_material_request_lines WHERE id='pending'").get().qty,0);
});
