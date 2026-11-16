import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import ts from 'typescript';
import {cleanroomKeeperRole,materialsKeeperRole,packagingKeeperRole} from '../app/lib/jk4-access-names.mjs';
const root=new URL('../',import.meta.url),data=s=>'data:text/javascript;base64,'+Buffer.from(s).toString('base64');
let db,actor,writes=0,denied="";
const adapter={prepare(sql){let args=[];return {sql,bind(...v){args=v;return this;},async first(){return db.prepare(sql).get(...args)??null;},async all(){return {results:db.prepare(sql).all(...args)};},async run(){writes++;return db.prepare(sql).run(...args);}};},async batch(items){db.exec('BEGIN');try{for(const s of items)await (/^\s*(SELECT|PRAGMA)/.test(s.sql)?s.all():s.run());db.exec('COMMIT');}catch(e){db.exec('ROLLBACK');throw e;}}};
globalThis.__crCustody={adapter,get user(){return actor;},allow(v,a){return `${v}:${a}`!==denied;}};

const auth=data('export const requireSessionUser=async()=>globalThis.__crCustody.user;export const requireRolePermission=async(u,v,a)=>{if(!globalThis.__crCustody.allow(v,a))throw new Error("ROLE_PERMISSION_DENIED")};export const hasRolePermission=async(u,v,a)=>globalThis.__crCustody.allow(v,a);export const isProductionManager=u=>u.id==="manager";');
let scopeSource=readFileSync(new URL('db/warehouse-access.ts',root),'utf8').replace('"./auth"',JSON.stringify(auth)).replace('"../app/lib/cleanroom-custody.mjs"',JSON.stringify(new URL('app/lib/cleanroom-custody.mjs',root).href));
const scopeUrl=data(ts.transpileModule(scopeSource,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText);
async function loadRoute(path){let s=readFileSync(new URL(path,root),'utf8').replace('"../../../db"',JSON.stringify(data('export const getD1=()=>globalThis.__crCustody.adapter;'))).replace('"../../../db/runtime-schema"',JSON.stringify(data('export {RUNTIME_SCHEMA_MISSING,runtimeSchemaErrorMessage} from '+JSON.stringify(new URL('tests/helpers/runtime-schema-errors.mjs',root).href)+';export const getRuntimeD1=()=>globalThis.__crCustody.adapter;'))).replace('"../../../db/audit"',JSON.stringify(data('export const writeAudit=async()=>{};'))).replace('"../../../db/auth"',JSON.stringify(auth)).replace('"../../../db/warehouse-access"',JSON.stringify(scopeUrl)).replace(/(['"])(\.\.\/\.\.\/lib\/[^'"\n]+\.mjs)\1/g,(_,q,p)=>JSON.stringify(new URL(p,new URL(path,root)).href));return import(data(ts.transpileModule(s,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText));}
const api=await loadRoute('app/api/warehouses/route.ts'),transfers=await loadRoute('app/api/warehouse-transfers/route.ts'),quality=await loadRoute('app/api/quality-releases/route.ts');
const requests=await loadRoute('app/api/cleanroom-material-requests/route.ts');
const get=api=>api.GET(new Request('http://localhost/api'));
const post=(api,payload)=>api.POST(new Request('http://localhost/api',{method:'POST',headers:{'Idempotency-Key':crypto.randomUUID()},body:JSON.stringify(payload)}));
function fixture(){db?.close();db=new DatabaseSync(':memory:');for(const f of readdirSync(new URL('drizzle/',root)).filter(f=>/^\d{4}_.+\.sql$/.test(f)).sort())db.exec(readFileSync(new URL('drizzle/'+f,root),'utf8'));db.exec(`INSERT INTO factory_users(id,username,display_name,role_title) VALUES('usr-vahedi','vahedi','واحدی','انبار کلین‌روم'),('usr-ghavamzadeh','ghavam','قوام','سرپرست انبارها');INSERT INTO warehouses(id,code,name,warehouse_type,keeper_user_id,keeper_name) VALUES('clean','WH-CLEAN','کلین‌روم','cleanroom','usr-vahedi','واحدی'),('assembly','WH-ASSEMBLY','مونتاژ','assembly','','');INSERT INTO inventory_items(id,warehouse_id,item_name,unit,current_qty,lot_number) VALUES('stock','clean','قطعه','عدد',100,'L1');INSERT INTO cleanroom_material_requests(id,request_no,production_order_id,order_code,product_name,bom_revision_id,bom_revision_no,cleanroom_warehouse_id,needed_date,requested_by_user_id,requested_by_name,status) VALUES('req','CR-1','','','محصول','',0,'clean','1405/08/01','supervisor','سرپرست','partially_delivered');INSERT INTO cleanroom_material_request_lines(id,request_id,bom_line_id,item_name,unit,requested_qty,delivered_qty,inventory_item_id,lot_number) VALUES('prior','req','','قطعه','عدد',20,20,'stock','L1'),('pending','req','','قطعه','عدد',0,0,'','');`);actor={id:'usr-vahedi',displayName:'واحدی',roleTitle:'انبار کلین‌روم'};writes=0;denied="";}

const movement=(warehouseId='clean')=>({action:'record-movement',warehouseId,movementType:'in',itemId:'stock',quantity:3,movementDate:'1405/08/01'});
test('warehouse GET capabilities exclude broad former keeper but include active Vahedi without writes',async()=>{fixture();actor={id:'usr-ghavamzadeh',roleTitle:'سرپرست انبارها',displayName:'قوام'};let body=await (await get(api)).json();assert.equal(body.permissions.recordWarehouseIds.includes('clean'),false);assert.equal(writes,0);actor={id:'usr-vahedi',roleTitle:'برنامه‌ریزی',displayName:'واحدی'};body=await (await get(api)).json();assert.equal(body.permissions.recordWarehouseIds.includes('clean'),true);assert.equal(writes,0);});
test('manual cleanroom movement rejects broad managers and accepts Vahedi only with role permission',async()=>{fixture();actor={id:'manager',roleTitle:'مدیر تولید',displayName:'مدیر'};assert.equal((await post(api,movement())).status,403);actor={id:'usr-vahedi',roleTitle:'برنامه‌ریزی',displayName:'واحدی'};denied='warehouse:record';assert.equal((await post(api,movement())).status,403);denied='';assert.equal((await post(api,movement())).status,201);assert.equal(db.prepare("SELECT current_qty n FROM inventory_items WHERE id='stock'").get().n,103);});
test('initial cleanroom import belongs to Vahedi; raw warehouse import remains available to its manager',async()=>{fixture();db.exec("DELETE FROM inventory_items");const payload={action:'import-initial',warehouseId:'clean',movementDate:'1405/08/01',rows:[{itemCode:'P1',itemName:'قطعه نو',quantity:4}]};actor={id:'manager',roleTitle:'مدیر تولید',displayName:'مدیر'};assert.equal((await post(api,payload)).status,403);const raw=db.prepare("SELECT id FROM warehouses WHERE code='WH-RAW'").get();assert.equal((await post(api,{...payload,warehouseId:raw.id})).status,201);actor={id:'usr-vahedi',roleTitle:'برنامه‌ریزی',displayName:'واحدی'};assert.equal((await post(api,payload)).status,201);});
test('warehouse metadata cannot reassign or rename away cleanroom identity; permitted name edit remains',async()=>{fixture();actor={id:'manager',roleTitle:'مدیر تولید',displayName:'مدیر'};const payload={action:'update-warehouse',id:'clean',code:'WH-CLEAN',name:'نام جدید',warehouseType:'cleanroom',keeperUserId:'usr-ghavamzadeh'};assert.equal((await post(api,payload)).status,409);assert.equal((await post(api,{...payload,code:'OTHER',keeperUserId:'usr-vahedi'})).status,409);assert.equal((await post(api,{...payload,keeperUserId:'usr-vahedi'})).status,200);});
function transfer(){db.exec(`INSERT INTO warehouse_transfers(id,transfer_no,source_warehouse_id,target_warehouse_id,item_id,item_name,unit,quantity,requested_by_user_id,requested_by_name,status,qc_status,lot_number) VALUES('tr','TR-1','assembly','clean','stock','قطعه','عدد',5,'other','دیگر','dispatched','approved','L1')`);}
test('transfer GET is read-only and active Vahedi alone receives approved cleanroom transfer',async()=>{fixture();transfer();assert.equal((await get(transfers)).status,200);assert.equal(writes,0);actor={id:'usr-ghavamzadeh',roleTitle:'سرپرست انبارها',displayName:'قوام'};assert.equal((await post(transfers,{action:'receive',id:'tr'})).status,403);actor={id:'usr-vahedi',roleTitle:'برنامه‌ریزی',displayName:'واحدی'};assert.equal((await post(transfers,{action:'receive',id:'tr'})).status,200);assert.equal(db.prepare("SELECT current_qty n FROM inventory_items WHERE id='stock'").get().n,105);});
test('rejected QC transfer remains receivable by authorized Vahedi',async()=>{fixture();transfer();db.exec("UPDATE warehouse_transfers SET qc_status='rejected' WHERE id='tr'");assert.equal((await post(transfers,{action:'receive',id:'tr'})).status,200);assert.equal(db.prepare("SELECT current_qty n FROM inventory_items WHERE id='stock'").get().n,105);});
test('warehouse bootstrap creates a missing cleanroom master only for active Vahedi',async()=>{fixture();db.exec("DELETE FROM inventory_items WHERE warehouse_id='clean';DELETE FROM warehouses WHERE code='WH-CLEAN'");actor={id:'manager',roleTitle:'مدیر تولید',displayName:'مدیر'};await post(api,{action:'set-reorder'});assert.equal(db.prepare("SELECT keeper_user_id id FROM warehouses WHERE code='WH-CLEAN'").get()?.id,'usr-vahedi');db.exec("DELETE FROM warehouses WHERE code='WH-CLEAN';UPDATE factory_users SET is_active=0 WHERE id='usr-vahedi'");await post(api,{action:'set-reorder'});assert.equal(db.prepare("SELECT id FROM warehouses WHERE code='WH-CLEAN'").get(),undefined);});

test('approved quality receipt into cleanroom denies Ghavam and admits active Vahedi without changing QC',async()=>{fixture();db.exec("INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES('CAT-PART','TEST-PART','قطعه','عدد')");db.exec(`INSERT INTO quality_releases(id,release_no,source_type,source_record_id,item_name,unit,quantity,lot_number,target_warehouse_id,status,created_by_user_id,created_by_name) VALUES('quality','QR-1','production','source','قطعه','عدد',6,'L2','clean','qc_approved','qc','کیفیت')`);actor={id:'usr-ghavamzadeh',roleTitle:'سرپرست انبارها',displayName:'قوام'};assert.equal((await post(quality,{action:'receive',id:'quality'})).status,403);actor={id:'usr-vahedi',roleTitle:'برنامه‌ریزی',displayName:'واحدی'};const response=await post(quality,{action:'receive',id:'quality'});assert.equal(response.status,200,await response.text());assert.equal(db.prepare("SELECT status FROM quality_releases WHERE id='quality'").get().status,'received');assert.equal(db.prepare("SELECT current_qty n FROM inventory_items WHERE warehouse_id='clean' AND lot_number='L2'").get().n,6);});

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
