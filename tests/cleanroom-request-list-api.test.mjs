import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import ts from 'typescript';
const root=new URL('../',import.meta.url),data=s=>'data:text/javascript;base64,'+Buffer.from(s).toString('base64');
let db,actor,writes=0;
const adapter={prepare(sql){let args=[];return {sql,bind(...v){args=v;return this;},async first(){return db.prepare(sql).get(...args)??null;},async all(){return {results:db.prepare(sql).all(...args)};},async run(){writes++;return db.prepare(sql).run(...args);}};},async batch(items){db.exec('BEGIN');try{for(const s of items)await (/^\s*(SELECT|PRAGMA)/.test(s.sql)?s.all():s.run());db.exec('COMMIT');}catch(e){db.exec('ROLLBACK');throw e;}}};
globalThis.__crList={adapter,get user(){return actor;}};
// Compile the actual warehouse scope helper too; data URLs cannot resolve its
// new extensionless TS import, and scope/custody must not be stubbed to true.
const warehouseAuth=data('export const hasRolePermission=async()=>true;export const isProductionManager=u=>u.id==="manager";');
const warehouseSource=readFileSync(new URL('db/warehouse-access.ts',root),'utf8')
 .replace('"./auth"',JSON.stringify(warehouseAuth))
 .replace('"../app/lib/cleanroom-custody.mjs"',JSON.stringify(new URL('app/lib/cleanroom-custody.mjs',root).href));
const warehouseModule=data(ts.transpileModule(warehouseSource,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText);
let source=readFileSync(new URL('app/api/cleanroom-material-requests/route.ts',root),'utf8').replace('"../../../db"',JSON.stringify(data('export const getD1=()=>globalThis.__crList.adapter;'))).replace('"../../../db/auth"',JSON.stringify(data('export const requireSessionUser=async()=>globalThis.__crList.user;export const requireRolePermission=async()=>{};export const isProductionManager=u=>u.id==="manager";'))).replace(/(['"])(\.\.\/\.\.\/lib\/[^'"\n]+\.mjs)\1/g,(_,q,p)=>JSON.stringify(new URL(p,new URL('app/api/cleanroom-material-requests/route.ts',root)).href));
source=source.replace('"../../../db/warehouse-access"',JSON.stringify(warehouseModule));
const api=await import(data(ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText));
const get=(params='')=>api.GET(new Request('http://localhost/api/cleanroom-material-requests'+params));
const post=payload=>api.POST(new Request('http://localhost/api/cleanroom-material-requests',{method:'POST',headers:{'Idempotency-Key':crypto.randomUUID()},body:JSON.stringify(payload)}));
function fixture(){db?.close();db=new DatabaseSync(':memory:');for(const f of readdirSync(new URL('drizzle/',root)).filter(f=>/^\d{4}_.+\.sql$/.test(f)).sort())db.exec(readFileSync(new URL('drizzle/'+f,root),'utf8'));db.exec(`INSERT INTO factory_users(id,username,display_name,role_title) VALUES('usr-vahedi','vahedi','واحدی','انبار کلین‌روم'),('usr-ghavamzadeh','ghavam','قوام','سرپرست انبارها');INSERT INTO warehouses(id,code,name,warehouse_type,keeper_user_id,keeper_name) VALUES('clean','WH-CLEAN','کلین‌روم','cleanroom','usr-vahedi','واحدی'),('assembly','WH-ASSEMBLY','مونتاژ','assembly','','');INSERT INTO inventory_items(id,warehouse_id,item_name,unit,current_qty,lot_number) VALUES('stock','clean','قطعه','عدد',100,'L1');INSERT INTO cleanroom_material_requests(id,request_no,production_order_id,order_code,product_name,bom_revision_id,bom_revision_no,cleanroom_warehouse_id,needed_date,requested_by_user_id,requested_by_name,status) VALUES('req','CR-1','','','محصول','',0,'clean','1405/08/01','supervisor','سرپرست','partially_delivered');INSERT INTO cleanroom_material_request_lines(id,request_id,bom_line_id,item_name,unit,requested_qty,delivered_qty,inventory_item_id,lot_number) VALUES('prior','req','','قطعه','عدد',20,20,'stock','L1'),('pending','req','','قطعه','عدد',0,0,'','');`);actor={id:'usr-vahedi',displayName:'واحدی',roleTitle:'انبار کلین‌روم'};writes=0;}
const delivery=()=>({action:'deliver',requestId:'req',deliveryDate:'1405/08/01',fulfillments:[{lineId:'pending',inventoryItemId:'stock',quantity:7}]});

function manyRequests(count=601) {
 const add=db.prepare(`INSERT INTO cleanroom_material_requests(id,request_no,production_order_id,order_code,product_name,bom_revision_id,bom_revision_no,cleanroom_warehouse_id,status,needed_date,requested_by_user_id,requested_by_name,created_at) VALUES(?,?,'','','محصول','',0,'clean',?,'1405/08/01','supervisor','سرپرست','2026-10-01 01:01:01')`);
 const history=db.prepare(`INSERT INTO cleanroom_material_request_history(id,request_id,action,detail,created_by_user_id,created_by_name,created_at) VALUES(?,?,'created','','supervisor','سرپرست','2026-10-01 01:01:01')`);
 for(let i=0;i<count;i++){const id=`old-${String(i).padStart(4,'0')}`;add.run(id,'CR-OLD-'+i,['requested','partially_delivered','delivered','cancelled'][i%4]);history.run('history-'+id,id);}
}

test('all 602 old/new requests and 601 equal-timestamp history rows are reachable exactly once',async()=>{
 fixture();manyRequests();let cursor=null,ids=[],historyIds=[],historyCursor=null;
 do {const response=await get('?'+new URLSearchParams({pageSize:'20',...(cursor?{cursor}:{})}));assert.equal(response.status,200);const body=await response.json();assert.equal(body.canDeliver,true);ids.push(...body.requests.map(row=>row.id));if(!cursor){historyIds.push(...body.history.map(row=>row.id));historyCursor=body.historyNextCursor;}cursor=body.nextCursor;}while(cursor);
 while(historyCursor){const response=await get('?'+new URLSearchParams({pageType:'history',pageSize:'20',cursor:historyCursor}));assert.equal(response.status,200);const body=await response.json();historyIds.push(...body.history.map(row=>row.id));historyCursor=body.historyNextCursor;}
 assert.equal(ids.length,602);assert.equal(new Set(ids).size,602);assert.equal(ids.at(-1),'old-0000');assert.equal(historyIds.length,601);assert.equal(new Set(historyIds).size,601);assert.equal(writes,0);
});

test('mutation recovery response retains old closed and open requests beyond former caps in stable order',async()=>{
 fixture();manyRequests();actor={id:'supervisor',displayName:'سرپرست',roleTitle:'سرپرست تولید'};
 const response=await post({action:'create',neededDate:'1405/08/01',lines:[{inventoryItemId:'stock'}]});assert.equal(response.status,200);
 const body=await response.json();assert.equal(body.requests.length,603);assert.equal(body.history.length,602);assert.equal(body.requests.at(-1).id,'old-0000');assert.equal(body.history.at(-1).id,'history-old-0000');
});

test('malformed cursors fail closed without changing inventory or request rows',async()=>{
 fixture();for(const cursor of ['["2026-10-01"]','[null,"req"]','{}'])assert.equal((await get('?cursor='+encodeURIComponent(cursor))).status,400);assert.equal(writes,0);
});

test('actual delivery and omitted pending row retain stock, prior quantity, history and idempotent replay',async()=>{
 fixture();db.exec(`INSERT INTO cleanroom_material_request_lines(id,request_id,bom_line_id,item_name,unit,requested_qty) VALUES('omitted','req','','قطعه','عدد',0)`);
 const key=crypto.randomUUID(),payload={...delivery(),omittedLineIds:['omitted']};
 const send=()=>api.POST(new Request('http://localhost/api/cleanroom-material-requests',{method:'POST',headers:{'Idempotency-Key':key},body:JSON.stringify(payload)}));
 for(let i=0;i<2;i++){const response=await send();assert.equal(response.status,200,await response.text());}
 assert.equal(db.prepare("SELECT current_qty qty FROM inventory_items WHERE id='stock'").get().qty,93);
 assert.equal(db.prepare("SELECT delivered_qty qty FROM cleanroom_material_request_lines WHERE id='prior'").get().qty,20);
 assert.equal(db.prepare("SELECT delivered_qty qty FROM cleanroom_material_request_lines WHERE id='pending'").get().qty,7);
 assert.equal(db.prepare("SELECT count(*) n FROM cleanroom_material_request_omissions WHERE line_id='omitted'").get().n,1);
 assert.equal(db.prepare("SELECT count(*) n FROM inventory_movements WHERE movement_type='out'").get().n,1);
 const history=db.prepare("SELECT action,count(*) n FROM cleanroom_material_request_history WHERE request_id='req' GROUP BY action ORDER BY action").all();
 assert.deepEqual(history.map(row=>[row.action,row.n]),[['delivery',1],['line_omitted',1]]);
});
