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
