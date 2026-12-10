import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import ts from 'typescript';
import {mixedCatalogIdentity} from '../app/lib/warehouse-initial-import.mjs';

const root=new URL('../',import.meta.url),data=s=>'data:text/javascript;base64,'+Buffer.from(s).toString('base64');
let db,actor,denied="";
const adapter={prepare(sql){let args=[];return {sql,bind(...v){args=v;return this;},async first(){return db.prepare(sql).get(...args)??null;},async all(){return {results:db.prepare(sql).all(...args)};},async run(){return db.prepare(sql).run(...args);}};},async batch(items){db.exec('BEGIN');try{for(const s of items)await (/^\s*(SELECT|PRAGMA)/.test(s.sql)?s.all():s.run());db.exec('COMMIT');}catch(e){db.exec('ROLLBACK');throw e;}}};
globalThis.__crCustody={audit:0,adapter,get user(){return actor;},allow(v,a){return `${v}:${a}`!==denied;}};

const auth=data('export const requireSessionUser=async()=>globalThis.__crCustody.user;export const requireRolePermission=async(u,v,a)=>{if(!globalThis.__crCustody.allow(v,a))throw new Error("ROLE_PERMISSION_DENIED")};export const hasRolePermission=async(u,v,a)=>globalThis.__crCustody.allow(v,a);export const isProductionManager=u=>u.id==="manager";');
let scopeSource=readFileSync(new URL('db/warehouse-access.ts',root),'utf8').replace('"./auth"',JSON.stringify(auth)).replace('"../app/lib/cleanroom-custody.mjs"',JSON.stringify(new URL('app/lib/cleanroom-custody.mjs',root).href));
const scopeUrl=data(ts.transpileModule(scopeSource,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText);
async function loadRoute(path){let s=readFileSync(new URL(path,root),'utf8').replace('"../../../db"',JSON.stringify(data('export const getD1=()=>globalThis.__crCustody.adapter;'))).replace('"../../../db/runtime-schema"',JSON.stringify(data('export const getRuntimeD1=()=>globalThis.__crCustody.adapter;export {RUNTIME_SCHEMA_MISSING,runtimeSchemaErrorMessage} from '+JSON.stringify(new URL('tests/helpers/runtime-schema-errors.mjs',root).href)+';'))).replace('"../../../db/audit"',JSON.stringify(data('export const writeAudit=async()=>{globalThis.__crCustody.audit++};'))).replace('"../../../db/auth"',JSON.stringify(auth)).replace('"../../../db/warehouse-access"',JSON.stringify(scopeUrl)).replace(/(['"])(\.\.\/\.\.\/lib\/[^'"\n]+\.mjs)\1/g,(_,q,p)=>JSON.stringify(new URL(p,new URL(path,root)).href));return import(data(ts.transpileModule(s,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText));}
const api=await loadRoute('app/api/warehouses/route.ts');
const post=(payload)=>api.POST(new Request('http://localhost/api',{method:'POST',headers:{'Idempotency-Key':crypto.randomUUID()},body:JSON.stringify(payload)}));

function fixture(){
  db?.close();db=new DatabaseSync(':memory:');
  for(const f of readdirSync(new URL('drizzle/',root)).filter(f=>/^\d{4}_.+\.sql$/.test(f)).sort())db.exec(readFileSync(new URL('drizzle/'+f,root),'utf8'));
  db.exec(`INSERT INTO factory_users(id,username,display_name,role_title) VALUES('usr-vahedi','vahedi','واحدی','انبار کلین‌روم'),('usr-ghavamzadeh','ghavam','قوام','سرپرست انبارها'),('manager','manager','مدیر','مدیر تولید');
    INSERT INTO warehouses(id,code,name,warehouse_type,keeper_user_id,keeper_name) VALUES('clean','WH-CLEAN','کلین‌روم','cleanroom','usr-vahedi','واحدی'),('raw-empty','TEST-RAW','synthetic raw','raw','','');`);
  actor={id:'manager',roleTitle:'مدیر تولید',displayName:'مدیر'};
  denied="";
  globalThis.__crCustody.audit=0;
}

test('mixed catalog identity is rejected when code and name point at different items',()=>{
  const byCode=new Map([['CODE-A','CAT-A'],['CODE-B','CAT-B']]);
  const byName=new Map([['Alpha','CAT-A'],['Beta','CAT-B']]);
  const mixed=mixedCatalogIdentity('CODE-A','Beta',byCode,byName);
  assert.equal(mixed.ok,false);
  assert.match(mixed.error,/کد|نام|متفاوت/);
  const same=mixedCatalogIdentity('CODE-A','Alpha',byCode,byName);
  assert.deepEqual(same,{ok:true,catalogItemId:'CAT-A'});
  const byCodeOnly=mixedCatalogIdentity('CODE-A','Unknown',byCode,byName);
  assert.deepEqual(byCodeOnly,{ok:true,catalogItemId:'CAT-A'});
  const byNameOnly=mixedCatalogIdentity('CODE-NEW','Alpha',byCode,byName);
  assert.deepEqual(byNameOnly,{ok:true,catalogItemId:'CAT-A'});
});

test('import-initial rejects a row whose code and name belong to different catalog items',async()=>{
  fixture();
  db.exec(`INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES('CAT-A','CODE-A','Alpha','عدد'),('CAT-B','CODE-B','Beta','عدد')`);
  const response=await post({action:'import-initial',warehouseId:'raw-empty',movementDate:'1405/08/01',rows:[{itemCode:'CODE-A',itemName:'Beta',quantity:1}]});
  const body=await response.json();
  assert.equal(response.status,400,JSON.stringify(body));
  assert.match(body.error,/کد|نام|متفاوت|شناسنامه/);
  assert.equal(db.prepare("SELECT COUNT(*) c FROM inventory_items WHERE warehouse_id='raw-empty'").get().c,0);
  assert.equal(db.prepare("SELECT item_name n FROM inventory_items WHERE catalog_item_id='CAT-A'").get(),undefined);
});

function sharedClipFixture(){
 fixture();
 db.exec(`INSERT INTO warehouses(id,code,name,warehouse_type) VALUES('finished','TEST-FIN','محصول نهایی','finished');
  INSERT INTO inventory_catalog(id,code,name,barcode) VALUES
   ('CLIP-L','EC002','کلیپس لارج','HPA-L'),('FINAL-L','ITM-4E2B5743','هموکلیپس Large','HPA-L'),
   ('CLIP-XL','EC003','کلیپس ایکس لارج','HPA-XL'),('FINAL-XL','HPA-XL','هموکلیپس XLarge',''),
   ('UNRELATED','ITM-UNRELATED','قدیمی مستقل','CODE-LEGACY');
  INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,barcode,lot_number,current_qty) VALUES
   ('finished-l','finished','FINAL-L','هموکلیپس Large','HPA-L','',3515),
   ('clean-l','clean','CLIP-L','کلیپس لارج','HPA-L','',1760),
   ('finished-xl','finished','FINAL-XL','هموکلیپس XLarge','HPA-XL','',700),
   ('clean-xl','clean','CLIP-XL','کلیپس ایکس لارج','HPA-XL','',34947);`);
}

const opening = (rows, extra={})=>({action:'import-initial',warehouseId:'raw-empty',movementDate:'1405/08/01',rows,...extra});
const stockAndAudit = ()=>['inventory_catalog','inventory_items','inventory_movements','audit_events']
 .map(table=>db.prepare('SELECT * FROM '+table+' ORDER BY id').all());

test('shared physical barcodes are rejected before any opening-stock or bootstrap write',async()=>{
 sharedClipFixture();
 const before=stockAndAudit(), cases=[
  {barcode:'HPA-L',itemName:'کلیپس لارج'},
  {barcode:'HPA-L',itemName:'هموکلیپس Large',catalogItemId:'FINAL-L',stockItemId:'finished-l',warehouseId:'finished'},
  {barcode:'HPA-XL',itemName:'هموکلیپس XLarge'},
  {barcode:'HPA-XL',itemName:'نام ناشناس'},
  {itemCode:'HPA-L',barcode:'HPA-L',itemName:'هموکلیپس Large'},
  {itemCode:'UNKNOWN-CODE',barcode:'HPA-XL',itemName:'کلیپس ایکس لارج'},
 ];
 for(const row of cases){
  const rows=[{itemCode:'FIRST-OK',itemName:'ردیف اول معتبر',quantity:1},{...row,quantity:1}];
  for(const mode of [undefined,'preview','apply']){
   const result=await post(opening(rows,{mode}));
   assert.equal(result.status,400,await result.clone().text());
   assert.match((await result.json()).error,/بارکد.*چند کالا/);
   assert.deepEqual(stockAndAudit(),before);
  }
 }
});

test('shared label accepts the exact code and name, keeps original stock and rejects a repeated opening',async()=>{
 sharedClipFixture();
 const before=db.prepare("SELECT * FROM inventory_items WHERE warehouse_id<>'raw-empty' ORDER BY id").all();
 const rows=[
  {itemCode:'ITM-4E2B5743',barcode:'HPA-L',itemName:'هموکلیپس Large',lotNumber:'000A',quantity:2},
  {itemCode:'EC002',barcode:'HPA-L',itemName:'کلیپس لارج',lotNumber:'000B',quantity:3},
  {itemCode:'HPA-XL',barcode:'HPA-XL',itemName:'هموکلیپس XLarge',lotNumber:'000C',quantity:4},
  {itemCode:'EC003',barcode:'HPA-XL',itemName:'کلیپس ایکس لارج',lotNumber:'000D',quantity:5},
 ];
 const wrong=await post(opening([{...rows[2],itemName:rows[3].itemName}]));
 assert.equal(wrong.status,400,await wrong.clone().text());
 const checked=await post(opening(rows,{mode:'preview'}));
 assert.equal(checked.status,200,await checked.clone().text());
 const {reviewHash}=await checked.json(), apply=opening(rows,{mode:'apply',reviewHash});
 assert.equal((await post(apply)).status,201);
 assert.equal((await post(apply)).status,409);
 const saved=db.prepare("SELECT catalog_item_id,barcode,lot_number,current_qty FROM inventory_items WHERE warehouse_id='raw-empty' ORDER BY lot_number").all();
 assert.deepEqual(saved.map(Object.values),[
  ['FINAL-L','HPA-L','000A',2],['CLIP-L','HPA-L','000B',3],['FINAL-XL','HPA-XL','000C',4],['CLIP-XL','HPA-XL','000D',5],
 ]);
 assert.deepEqual(db.prepare("SELECT * FROM inventory_items WHERE warehouse_id<>'raw-empty' ORDER BY id").all(),before);
 assert.equal(db.prepare("SELECT COUNT(*) n FROM inventory_movements WHERE warehouse_id='raw-empty'").get().n,4);
});

test('workbook rows cannot make one label ambiguous in either order; unique identity can have several Lots',async()=>{
 sharedClipFixture();
 db.exec(`INSERT INTO inventory_catalog(id,code,name,barcode) VALUES('UNIQUE','SINGLE','کالای یکتا','0007');
  INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,barcode,lot_number,current_qty) VALUES
   ('lot-1','clean','UNIQUE','کالای یکتا','0007','L1',4),('lot-2','clean','UNIQUE','کالای یکتا','0007','L2',3);`);
 const plain={barcode:'0007',itemName:'کالای یکتا',quantity:1}, explicit={itemCode:'EC002',barcode:'0007',itemName:'کلیپس لارج',quantity:1};
 const before=stockAndAudit();
 for(const rows of [[plain,explicit],[explicit,plain],[{...plain,barcode:'UNUSED',itemName:'تازه یک'},{...plain,barcode:'UNUSED',itemName:'تازه دو'}]]){
  const result=await post(opening(rows));
  assert.equal(result.status,400,await result.clone().text());
  assert.match((await result.json()).error,/بارکد.*چند کالا/);
  assert.deepEqual(stockAndAudit(),before);
 }
 const result=await post(opening([{...plain,lotNumber:'NEW-L1'},{...plain,lotNumber:'NEW-L2'}]));
 assert.equal(result.status,201,await result.clone().text());
 const rows=db.prepare("SELECT catalog_item_id,barcode,lot_number FROM inventory_items WHERE warehouse_id='raw-empty' ORDER BY lot_number").all();
 assert.deepEqual(rows.map(Object.values),[['UNIQUE','0007','NEW-L1'],['UNIQUE','0007','NEW-L2']]);
});

test('review hash catches catalog replacement and transaction rejects relevant races without conflicting on unrelated changes',async()=>{
 sharedClipFixture();
 db.exec("INSERT INTO inventory_catalog(id,code,name,barcode) VALUES('UNIQUE','SINGLE','کالای یکتا','0007')");
 const rows=[{barcode:'0007',itemName:'کالای یکتا',quantity:1}];
 const checked=await post(opening(rows,{mode:'preview'}));
 assert.equal(checked.status,200,await checked.clone().text());
 const {reviewHash}=await checked.json();
 db.exec("DELETE FROM inventory_catalog WHERE id='UNIQUE';INSERT INTO inventory_catalog(id,code,name,barcode) VALUES('REPLACEMENT','SINGLE','کالای یکتا','0007')");
 const replaced=stockAndAudit(), stale=await post(opening(rows,{mode:'apply',reviewHash}));
 assert.equal(stale.status,409,await stale.clone().text());
 assert.deepEqual(stockAndAudit(),replaced);
 const newer=await (await post(opening(rows,{mode:'preview'}))).json();
 const apply=opening(rows,{mode:'apply',reviewHash:newer.reviewHash});
 const batch=adapter.batch;
 let afterExternalChange;
 try{
  adapter.batch=async function(statements){
   db.exec("INSERT INTO inventory_catalog(id,code,name,barcode) VALUES('RACE','ANOTHER','هم‌بارکد تازه','0007')");
   afterExternalChange=stockAndAudit();
   return batch.call(this,statements);
  };
  const raced=await post(apply);
  assert.equal(raced.status,409,await raced.clone().text());
  assert.deepEqual(stockAndAudit(),afterExternalChange);
  db.exec("DELETE FROM inventory_catalog WHERE id='RACE'");
  adapter.batch=async function(statements){
   db.exec("UPDATE inventory_catalog SET name='نام تازهٔ کالای نامرتبط' WHERE id='UNRELATED'");
   return batch.call(this,statements);
  };
  const allowed=await post(apply);
  assert.equal(allowed.status,201,await allowed.clone().text());
 }finally{adapter.batch=batch;}
});

test('legacy catalog repair preserves a code with a shared physical label and still restores a unique old code',async()=>{
 sharedClipFixture();
 // Only the two stock rows share this label, independently of central metadata.
 db.exec("UPDATE inventory_catalog SET barcode='' WHERE id='CLIP-L'");
 const original=db.prepare("SELECT * FROM inventory_items ORDER BY id").all();
 await post({action:'fixture-ordinary-post-bootstrap'});
 assert.equal(db.prepare("SELECT code FROM inventory_catalog WHERE id='FINAL-L'").get().code,'ITM-4E2B5743');
 assert.equal(db.prepare("SELECT code FROM inventory_catalog WHERE id='UNRELATED'").get().code,'CODE-LEGACY');
 assert.deepEqual(db.prepare("SELECT * FROM inventory_items ORDER BY id").all(),original);
});

test('opening import rechecks the exact warehouse and keeper before performing any write',async()=>{
 sharedClipFixture();
 const rows=[{itemCode:'EC002',barcode:'HPA-L',itemName:'کلیپس لارج',quantity:1}];
 const checked=await post(opening(rows,{mode:'preview'}));
 assert.equal(checked.status,200,await checked.clone().text());
 const {reviewHash}=await checked.json(), before=stockAndAudit(), batch=adapter.batch;
 try{
  adapter.batch=async function(statements){
   db.exec("UPDATE warehouses SET keeper_user_id='new-keeper' WHERE id='raw-empty'");
   return batch.call(this,statements);
  };
  const result=await post(opening(rows,{mode:'apply',reviewHash}));
  assert.equal(result.status,409,await result.clone().text());
  assert.match((await result.json()).error,/هم‌زمان/);
  assert.deepEqual(stockAndAudit(),before);
  assert.equal(db.prepare("SELECT keeper_user_id FROM warehouses WHERE id='raw-empty'").get().keeper_user_id,'new-keeper');
 }finally{adapter.batch=batch;}
});

test('legacy and unmarked opening stock survives good and invalid replacement files',async()=>{
  fixture();
  const submit=rows=>post({action:'import-initial',warehouseId:'raw-empty',movementDate:'1405/08/01',rows});
  const opening=await submit([{itemCode:'KEEP',itemName:'keep',quantity:2}]);
  assert.equal(opening.status,201,await opening.text());
  db.exec("UPDATE audit_events SET action='import_initial' WHERE action='import_initial_committed'");
  for(const removeAudit of [false,true]){
    if(removeAudit)db.exec("DELETE FROM audit_events WHERE entity_id='raw-empty'");
    for(const itemCode of ['', 'OTHER']){
      const response=await submit([{itemCode,itemName:'new',quantity:4}]);
      assert.ok([400,409].includes(response.status),await response.text());
      assert.deepEqual({...db.prepare("SELECT item_name,current_qty FROM inventory_items WHERE warehouse_id='raw-empty'").get()},{item_name:'keep',current_qty:2});
      assert.equal(db.prepare("SELECT count(*) n FROM inventory_movements WHERE warehouse_id='raw-empty'").get().n,1);
    }
  }
});

test('late validation and receipt failures leave catalog, warehouse and movements untouched',async()=>{
  fixture();
  const rows=Array.from({length:101},(_,i)=>({itemCode:'ROW-'+i,itemName:'row '+i,quantity:1}));
  const submit=rows=>post({action:'import-initial',warehouseId:'raw-empty',movementDate:'1405/08/01',rows});
  assert.equal((await submit([...rows,{itemName:'missing code',quantity:1}])).status,400);
  db.exec("CREATE TRIGGER fail_receipt BEFORE INSERT ON audit_events WHEN NEW.action='import_initial_committed' BEGIN SELECT RAISE(ABORT,'synthetic failure'); END;");
  assert.equal((await submit(rows)).status,500);
  assert.equal(db.prepare("SELECT count(*) n FROM inventory_catalog WHERE code LIKE 'ROW-%'").get().n,0);
  assert.equal(db.prepare("SELECT count(*) n FROM inventory_items WHERE warehouse_id='raw-empty'").get().n,0);
  assert.equal(db.prepare("SELECT count(*) n FROM inventory_movements WHERE warehouse_id='raw-empty'").get().n,0);
  db.exec('DROP TRIGGER fail_receipt');
  assert.equal((await submit(rows)).status,201);
});

test('a concurrently committed opening blocks the losing import inside its transaction',async()=>{
  fixture();
  const original=adapter.batch;
  adapter.batch=async function(items){
    if(items.some(s=>s.sql.includes('import_initial_committed'))){
      db.exec("INSERT INTO audit_events(id,area,action,entity_type,entity_id,summary,created_by_user_id,created_by_name) VALUES('winner','inventory','import_initial_committed','warehouse','raw-empty','fixture','manager','manager')");
    }
    return original.call(this,items);
  };
  try{
    const response=await post({action:'import-initial',warehouseId:'raw-empty',movementDate:'1405/08/01',rows:[{itemCode:'LOSER',itemName:'loser',quantity:1}]});
    assert.equal(response.status,409,await response.text());
    assert.equal(db.prepare("SELECT count(*) n FROM audit_events WHERE id='winner'").get().n,1);
    assert.equal(db.prepare("SELECT count(*) n FROM inventory_catalog WHERE code='LOSER'").get().n,0);
  }finally{adapter.batch=original;}
});

test('catalog assignment is authorized, isolated and audited at zero before a receipt',async()=>{
 fixture();
 db.exec("INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES('MAT','EW061','PPA2','کیلوگرم'),('OLD','EW016','PPA','کیلوگرم')");
 const assign=()=>post({action:'assign-catalog-item',warehouseId:'raw-empty',catalogItemId:'MAT'});
 denied='warehouse:catalog:edit';
 assert.equal((await assign()).status,403);
 denied='';
 actor={id:'observer',roleTitle:'مشاهده',displayName:'آزمایش'};
 assert.equal((await assign()).status,403);
 actor={id:'manager',roleTitle:'مدیر تولید',displayName:'مدیر'};
 db.exec("CREATE TRIGGER fail_catalog_audit BEFORE INSERT ON audit_events WHEN NEW.action='assign-catalog-item' BEGIN SELECT RAISE(ABORT,'synthetic rollback'); END;");
 assert.equal((await assign()).status,500);
 assert.equal(db.prepare('SELECT COUNT(*) n FROM warehouse_catalog_assignments').get().n,0);
 db.exec('DROP TRIGGER fail_catalog_audit');
 for(let retry=0;retry<2;retry++){
  const response=await assign(), body=await response.json();
  assert.equal(response.status,200,JSON.stringify(body.error));
  assert.deepEqual(body.catalogItems.find(row=>row.id==='MAT').assignedWarehouseIds,['raw-empty']);
  assert.deepEqual(body.catalogItems.find(row=>row.id==='OLD').assignedWarehouseIds,[]);
  assert.equal(body.items.filter(item=>item.catalogItemId==='MAT').length,0);
 }
 assert.equal(db.prepare("SELECT COUNT(*) n FROM audit_events WHERE action='assign-catalog-item' AND created_by_user_id='manager'").get().n,1);
 assert.equal(db.prepare("SELECT COUNT(*) n FROM inventory_movements").get().n,0);
 actor={id:'usr-vahedi',roleTitle:'انبار کلین‌روم',displayName:'آزمایش'};
 const scoped=await api.GET(new Request('http://localhost/api'));
 assert.equal(scoped.status,200);
 assert.deepEqual((await scoped.json()).catalogItems.find(row=>row.id==='MAT').assignedWarehouseIds,[]);
 const scopes=['warehouse','warehouse:manage-settings','warehouse:catalog'];
 actor={id:'scoped-keeper',roleTitle:'انباردار کل',displayName:'مسئول آزمایشی',permissions:scopes.map(viewId=>({viewId,canView:1,canEdit:1,canRecord:1}))};
 db.exec("UPDATE warehouses SET keeper_user_id='scoped-keeper' WHERE id='raw-empty'");
 assert.equal((await assign()).status,200);
 assert.equal((await post({action:'assign-catalog-item',warehouseId:'clean',catalogItemId:'MAT'})).status,403);
 const authorized=await api.GET(new Request('http://localhost/api'));
 assert.equal(authorized.status,200);
 assert.deepEqual((await authorized.json()).catalogItems.find(row=>row.id==='MAT').assignedWarehouseIds,['raw-empty']);
 db.exec("UPDATE inventory_catalog SET created_by_user_id='scoped-keeper' WHERE id='MAT'; INSERT INTO warehouse_catalog_assignments VALUES('clean','MAT')");
 const shared=await api.GET(new Request('http://localhost/api'));
 assert.equal(shared.status,200);
 const sharedData=await shared.json();
 assert.deepEqual(sharedData.catalogItems.find(row=>row.id==='MAT').assignedWarehouseIds,['raw-empty']);
 assert.ok(!sharedData.permissions.catalogIds.includes('MAT'));
 actor={id:'manager',roleTitle:'مدیر تولید',displayName:'مدیر'};
 db.exec("UPDATE inventory_catalog SET is_active=0 WHERE id='MAT'");
 assert.equal((await assign()).status,404);
});
