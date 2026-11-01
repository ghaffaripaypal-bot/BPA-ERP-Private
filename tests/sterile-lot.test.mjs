import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import ts from 'typescript';

// Real POST, transaction guard, QC guard and operation receipts; synthetic memory DB only.
const root=new URL('../',import.meta.url),url=s=>'data:text/javascript;base64,'+Buffer.from(s).toString('base64');
async function fixture(){
 const sql=new DatabaseSync(':memory:');let deny=false,race=false;
 const db={prepare(query){let args=[];return{sql:query,bind(...a){args=a;return this;},async first(){return sql.prepare(query).get(...args)||null;},async all(){return{results:sql.prepare(query).all(...args)};},async run(){return{meta:{changes:sql.prepare(query).run(...args).changes}};}};},async batch(ss){if(race&&ss.some(s=>s.sql.includes('STOCK_TRANSACTION_CONFLICT'))){race=false;sql.exec("UPDATE inventory_items SET current_qty=0 WHERE id='I0'");}sql.exec('BEGIN');try{const out=[];for(const s of ss)out.push(/^\s*(SELECT|PRAGMA)/i.test(s.sql)?await s.all():await s.run());sql.exec('COMMIT');return out;}catch(e){sql.exec('ROLLBACK');throw e;}}};
 for(const f of readdirSync(new URL('drizzle/',root)).filter(f=>/^\d{4}_.+\.sql$/.test(f)).sort())sql.exec(readFileSync(new URL('drizzle/'+f,root),'utf8'));
 sql.exec("INSERT INTO warehouses(id,code,name,keeper_user_id) VALUES('F','WH-FIN','انبار آزمایشی','LOCAL');");
 for(const [n,lot] of ['',' — ','-','بدون','نامشخص','   ','0','بدون-۱۲'].entries())sql.prepare("INSERT INTO inventory_items(id,warehouse_id,item_name,unit,current_qty,lot_number) VALUES(?,'F',?,'عدد',10,?)").run('I'+n,'محصول آزمایشی '+n,lot);
 globalThis.__sterileLotFixture={db,user:{id:'LOCAL',displayName:'آزمون محلی',roleTitle:'مدیر'},permission(){if(deny)throw Error('ROLE_PERMISSION_DENIED');}};
 const auth=url('export const requireSessionUser=async()=>globalThis.__sterileLotFixture.user;export const requireRolePermission=async()=>globalThis.__sterileLotFixture.permission();export const hasRolePermission=async()=>true;export const isProductionManager=()=>true;');
 const routeUrl=new URL('app/api/sterile-dispatches/route.ts',root);
 let source=readFileSync(routeUrl,'utf8').replaceAll('"../../../db"',JSON.stringify(url('export const getD1=()=>globalThis.__sterileLotFixture.db;'))).replaceAll('"../../../db/auth"',JSON.stringify(auth)).replaceAll('"cloudflare:workers"',JSON.stringify(url('export const env={};')));
 source=source.replace(/(['"])(\.\.\/\.\.\/lib\/[^'"\n]+\.mjs)\1/g,(_,q,p)=>JSON.stringify(new URL(p,routeUrl).href));
 const api=await import(url(ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText));
 const call=(body,key=crypto.randomUUID())=>api.POST(new Request('http://synthetic.invalid/api/sterile-dispatches',{method:'POST',headers:{'Content-Type':'application/json','Idempotency-Key':key},body:JSON.stringify(body)}));
 const payload={inventoryItemId:'I0',quantity:2,dispatchDate:'1405/08/05',dispatchTime:'12:00',destinationName:'مرکز آزمایشی',recipientName:'گیرنده آزمایشی'};
 return{sql,api,call,payload,deny:()=>{deny=true;},race:()=>{race=true;}};
}

test('WH01 sterile dispatch rejects requested overstock before quantity rounding',async t=>{
 const f=await fixture();t.after(()=>f.sql.close());
 const before=f.sql.prepare('SELECT * FROM inventory_items ORDER BY id').all();
 for(const quantity of [10.0004,'10.0000000000000000001']){
  const r=await f.call({...f.payload,quantity});
  assert.equal(r.status,400);assert.match((await r.json()).error,/موجودی.*کافی نیست/);
 }
 assert.deepEqual(f.sql.prepare('SELECT * FROM inventory_items ORDER BY id').all(),before);
 for(const table of ['inventory_movements','sterile_dispatches','sterile_dispatch_events'])assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM '+table).get().n,0,table);
});

test('WH-02 missing-lot dispatch succeeds once with real stock movements and retains original lot and history',async t=>{
 const f=await fixture();t.after(()=>f.sql.close());
 const before=f.sql.prepare('SELECT id,lot_number FROM inventory_items ORDER BY id').all();
 const list=await(await f.api.GET(new Request('http://synthetic.invalid/api'))).json();assert.equal(list.untraceableCount,6);assert.equal(list.items.length,8);
 const key=crypto.randomUUID();let r=await f.call(f.payload,key);assert.equal(r.status,201,await r.clone().text());assert.equal(r.headers.get('Idempotency-Status'),'committed');
 assert.equal(f.sql.prepare("SELECT current_qty FROM inventory_items WHERE id='I0'").get().current_qty,8);
 assert.equal(f.sql.prepare('SELECT lot_number FROM sterile_dispatches').get().lot_number,'');assert.equal(f.sql.prepare('SELECT lot_number,quantity FROM inventory_movements').get().lot_number,'');
 assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM sterile_dispatch_events').get().n,1);
 r=await f.call(f.payload,key);assert.equal(r.status,201);assert.equal(r.headers.get('Idempotency-Status'),'replayed');assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM inventory_movements').get().n,1);
 assert.equal(f.sql.prepare("SELECT current_qty FROM inventory_items WHERE id='I0'").get().current_qty,8);
 assert.deepEqual(f.sql.prepare('SELECT id,lot_number FROM inventory_items ORDER BY id').all(),before);
 for(const n of [1,2,3,4,5]){r=await f.call({...f.payload,inventoryItemId:'I'+n});assert.equal(r.status,201,await r.clone().text());}
});

test('WH-02 preserves quantity, fields, permission and atomic stock guard while QC rejection is informational',async t=>{
 const f=await fixture();t.after(()=>f.sql.close());
 for(const change of [{quantity:11},{quantity:1.5},{quantity:0},{dispatchDate:''},{destinationName:''},{recipientName:''}])assert.equal((await f.call({...f.payload,...change})).status,400);
 f.sql.exec("INSERT INTO quality_releases(id,release_no,source_type,source_record_id,target_warehouse_id,item_name,unit,quantity,lot_number,status,qc_status,created_by_user_id,created_by_name) VALUES('Q','Q','packaging','SOURCE','F','محصول آزمایشی 0','عدد',10,'','qc_rejected','qc_rejected','LOCAL','آزمون');");
 assert.equal((await f.call(f.payload)).status,201);assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM sterile_dispatches').get().n,1);
 assert.equal(f.sql.prepare("SELECT qc_status FROM quality_releases WHERE id='Q'").get().qc_status,'qc_rejected');
 f.race();assert.equal((await f.call(f.payload)).status,409);assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM sterile_dispatches').get().n,1);assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM operation_requests').get().n,1);
 f.deny();assert.equal((await f.call(f.payload)).status,403);
});
