import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import ts from 'typescript';
import {mixedCatalogIdentity,canRetryInitialImport,initialImportCompensationPlan} from '../app/lib/warehouse-initial-import.mjs';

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

test('initial import retry is blocked after a completed import or later movement',()=>{
  assert.deepEqual(canRetryInitialImport({existingCount:0,completedAudit:false,laterMovement:false}),{retry:false,blocked:false});
  assert.deepEqual(canRetryInitialImport({existingCount:2,completedAudit:true,laterMovement:false}),{retry:false,blocked:true});
  assert.deepEqual(canRetryInitialImport({existingCount:2,completedAudit:false,laterMovement:true}),{retry:false,blocked:true});
  assert.deepEqual(canRetryInitialImport({existingCount:2,completedAudit:false,laterMovement:false}),{retry:true,blocked:false});
});

test('compensation plan deletes this import movements and created items in chunks',()=>{
  const plan=initialImportCompensationPlan({referenceNo:'EXCEL-INITIAL-1',warehouseId:'raw-empty',itemIds:['I1','I2']});
  assert.equal(plan[0].sql,'DELETE FROM inventory_movements WHERE reference_no = ?');
  assert.deepEqual(plan[0].binds,['EXCEL-INITIAL-1']);
  assert.match(plan[1].sql,/DELETE FROM inventory_items WHERE warehouse_id = \? AND id IN \(\?,\?\)/);
  assert.deepEqual(plan[1].binds,['raw-empty','I1','I2']);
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

test('import-initial keeps a successful completed warehouse blocked and retries only leftover uncommitted stock',async()=>{
  fixture();
  const first=await post({action:'import-initial',warehouseId:'raw-empty',movementDate:'1405/08/01',rows:[{itemCode:'KEEP',itemName:'keep',quantity:2}]});
  assert.equal(first.status,201,await first.text());
  const blocked=await post({action:'import-initial',warehouseId:'raw-empty',movementDate:'1405/08/01',rows:[{itemCode:'OTHER',itemName:'other',quantity:1}]});
  assert.equal(blocked.status,400,await blocked.text());
  assert.equal(db.prepare("SELECT COUNT(*) c FROM inventory_items WHERE warehouse_id='raw-empty'").get().c,1);

  db.exec("DELETE FROM audit_events WHERE entity_id='raw-empty' AND action='import_initial_committed'");
  const leftover=await post({action:'import-initial',warehouseId:'raw-empty',movementDate:'1405/08/01',rows:[{itemCode:'RETRY',itemName:'retry',quantity:4}]});
  assert.equal(leftover.status,201,await leftover.text());
  const items=db.prepare("SELECT item_name n, current_qty q FROM inventory_items WHERE warehouse_id='raw-empty'").all();
  assert.equal(items.length,1);
  assert.equal(items[0].n,'retry');
  assert.equal(items[0].q,4);
});

test('a failed later import chunk rolls back earlier committed rows of the same receipt',async()=>{
  fixture();
  const original=adapter.batch.bind(adapter);
  let calls=0;
  adapter.batch=async(items)=>{calls+=1;if(calls===2)throw new Error('INJECTED_BATCH_FAIL');return original(items);};
  try{
    const rows=Array.from({length:51},(_,i)=>({itemCode:`ROW-${i+1}`,itemName:`row ${i+1}`,quantity:1}));
    const response=await post({action:'import-initial',warehouseId:'raw-empty',movementDate:'1405/08/01',rows});
    assert.ok(response.status>=500,await response.text());
    assert.equal(db.prepare("SELECT COUNT(*) c FROM inventory_items WHERE warehouse_id='raw-empty'").get().c,0);
    assert.equal(db.prepare("SELECT COUNT(*) c FROM inventory_movements WHERE warehouse_id='raw-empty'").get().c,0);
  }finally{adapter.batch=original;}
});

test('warehouse import-initial route uses identity, retry and compensation helpers',()=>{
  const source=readFileSync(new URL('../app/api/warehouses/route.ts',import.meta.url),'utf8');
  assert.match(source,/mixedCatalogIdentity/);
  assert.match(source,/canRetryInitialImport/);
  assert.match(source,/initialImportCompensationPlan/);
  assert.match(source,/import_initial_committed/);
});
