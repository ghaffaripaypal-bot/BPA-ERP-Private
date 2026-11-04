import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {createRequire} from 'node:module';
import path from 'node:path';
import {SqliteBinding} from '../deployment/node-host/sqlite.mjs';
import {apiScopes} from '../app/lib/access-operations.mjs';

const require=createRequire(import.meta.url);
const esbuild=require(require.resolve('esbuild',{paths:[path.dirname(require.resolve('wrangler/package.json'))]}));
const db=new SqliteBinding(':memory:');
for(const name of readdirSync('drizzle').filter(name=>/^\d{4}_.+\.sql$/.test(name)).sort())db.database.exec(readFileSync('drizzle/'+name,'utf8'));
for(const [name,type] of [['email',"TEXT NOT NULL DEFAULT ''"],['mobile',"TEXT NOT NULL DEFAULT ''"],['avatar_key',"TEXT NOT NULL DEFAULT ''"],['must_change_pin','INTEGER NOT NULL DEFAULT 0']]){
 if(!db.database.prepare('PRAGMA table_info(factory_users)').all().some(column=>column.name===name))db.database.exec(`ALTER TABLE factory_users ADD COLUMN ${name} ${type}`);
}
db.database.exec(`INSERT INTO factory_users(id,username,display_name,role_title,is_active) VALUES('SYN-REPORTER','SYN-REPORTER','Synthetic reporter','مدیر تولید',1);
 INSERT INTO app_sessions(id,user_id,expires_at) VALUES('SYN-SESSION','SYN-REPORTER',datetime('now','+1 day'));
 INSERT INTO role_permissions(id,role_title,view_id,can_view,can_record,can_edit,can_approve) VALUES('SYN-REPORTS','مدیر تولید','reports',1,0,0,0) ON CONFLICT(role_title,view_id) DO UPDATE SET can_view=1;
 INSERT INTO access_operation_grants(subject_type,subject_id,scope,action,allowed) VALUES('role','مدیر تولید','reports','export',1),('role','مدیر تولید','reports','print',1);`);
let queries=[];
globalThis.__tehranCardexDb={prepare(sql){queries.push(sql);return db.prepare(sql);},batch(){throw Error('READONLY_REPORT_BATCH_FORBIDDEN');}};
const bundle=await esbuild.build({entryPoints:['app/api/tehran-monthly-cardex/route.ts'],bundle:true,write:false,platform:'node',format:'esm',logLevel:'silent',plugins:[{name:'synthetic-db',setup(build){
 build.onResolve({filter:/^cloudflare:workers$/},()=>({path:'env',namespace:'synthetic'}));
 build.onLoad({filter:/.*/,namespace:'synthetic'},()=>({contents:'export const env={get DB(){return globalThis.__tehranCardexDb}};'}));
}}]});
const api=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].text).toString('base64'));
const get=(query='',authenticated=true)=>api.GET(new Request('http://synthetic/api/tehran-monthly-cardex?month=1405/08'+query,{headers:authenticated?{cookie:'bpa_session=SYN-SESSION'}:{}}));
const snapshot=()=>JSON.stringify({schema:db.database.prepare('SELECT name,sql FROM sqlite_schema ORDER BY name').all(),data:db.database.prepare("SELECT name FROM sqlite_schema WHERE type='table' ORDER BY name").all().map(row=>[row.name,db.database.prepare('SELECT * FROM "'+row.name+'" ORDER BY rowid').all()])});
test.after(()=>{db.close();delete globalThis.__tehranCardexDb;});

test('actual auth plus report reads, filters and authorized output remain SELECT-only with query_only enabled',async()=>{
 assert.equal(apiScopes['tehran-monthly-cardex'],'reports');
 const before=snapshot(),changes=db.database.prepare('SELECT total_changes() n').get().n;
 db.database.exec('PRAGMA query_only=ON');queries=[];
 try{
  for(const query of ['','&purpose=export','&purpose=print','&month=1405/09']){
   const response=await get(query);
   assert.equal(response.status,query.includes('&month=')?400:200,await response.clone().text());
   if(response.ok){assert.match(response.headers.get('cache-control'),/private.*no-store/);const body=await response.json();assert.equal(body.report.scope.month,'1405/08');assert.equal(body.report.totals.wasteTotal.PC.totalKg,null);assert.equal(body.report.totals.accountingConsumption.PC.totalKg,null);}
  }
  assert.equal((await get('',false)).status,401);
  assert.equal(queries.every(sql=>/^\s*SELECT\b/i.test(sql)),true,'auth and lazy schema code may not attempt DDL/DML');
  assert.equal(db.database.prepare('SELECT total_changes() n').get().n,changes);assert.equal(snapshot(),before);
 }finally{db.database.exec('PRAGMA query_only=OFF');}
});

test('BASE14 independent output denies and view denies precede business reads; forged output parameters fail closed',async()=>{
 db.database.exec("UPDATE access_operation_grants SET allowed=0 WHERE scope='reports' AND action='export'");
 queries=[];let response=await get('&purpose=export');assert.equal(response.status,403);assert.equal(queries.some(sql=>sql.includes('packaging_batches')),false);
 assert.equal((await get('')).status,200,'ordinary view is independent');
 for(const query of ['&purpose=unsupported','&export=1','&complete=1'])assert.equal((await get(query)).status,403);
 db.database.exec("UPDATE role_permissions SET can_view=0 WHERE role_title='مدیر تولید' AND view_id='reports'");
 queries=[];response=await get('&purpose=print');assert.equal(response.status,403);assert.equal(queries.some(sql=>sql.includes('packaging_batches')),false);
 db.database.exec("UPDATE role_permissions SET can_view=1 WHERE role_title='مدیر تولید' AND view_id='reports'; UPDATE access_operation_grants SET allowed=1 WHERE scope='reports' AND action='export'");
});

test('missing report schema fails without repair and malformed scope does not read business tables',async()=>{
 queries=[];assert.equal((await get('&month=1405/99')).status,400);assert.equal(queries.some(sql=>sql.includes('packaging_batches')),false);
 const before=db.database.prepare("SELECT sql FROM sqlite_schema WHERE name='ready_packaging_evidence'").get().sql;
 db.database.exec('DROP TABLE ready_packaging_evidence');
 const changes=db.database.prepare('SELECT total_changes() n').get().n;queries=[];db.database.exec('PRAGMA query_only=ON');
 try{assert.equal((await get('')).status,500);assert.equal(db.database.prepare("SELECT COUNT(*) n FROM sqlite_schema WHERE name='ready_packaging_evidence'").get().n,0);assert.equal(db.database.prepare('SELECT total_changes() n').get().n,changes);assert.equal(queries.every(sql=>/^\s*SELECT\b/i.test(sql)),true);}
 finally{db.database.exec('PRAGMA query_only=OFF');db.database.exec(before);}
});

test('approved catalog names classify arbitrary raw codes through exact IDs without exposing unrelated catalog data',async()=>{
 db.database.exec(`INSERT INTO warehouses(id,code,name) VALUES('SYN-RAW-WH','SYN-RAW-WH','Synthetic raw warehouse');
 INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES('SYN-RAW-CAT','SYN-BUSINESS-CODE','پلی‌کربنات PC 121R','کیلوگرم'),('SYN-PRIVATE-CAT','SYN-UNRELATED-PRIVATE-CODE','SYN-UNRELATED-PRIVATE-NAME','عدد');
 INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,unit,current_qty) VALUES('SYN-RAW-ITEM','SYN-RAW-WH','SYN-RAW-CAT','Synthetic raw stock','kg',10);
 INSERT INTO injection_material_requests(id,request_no,request_date,machine_code,mold_code,part_name,material_item_id,material_name,material_lot,requested_kg,status,requested_by_user_id,requested_by_name) VALUES('SYN-MAT-REQ','SYN-MAT-REQ','1405/08/03','SYN-MACHINE','SYN-MOLD','Synthetic part','SYN-RAW-ITEM','Free text is not identity','SYN-LOT',1,'delivered','SYN-REPORTER','Synthetic');
 INSERT INTO workflow_records(id,form_type,plan_id,plan_code,work_order_code,product_name,work_date,total_count,accepted_count,scrap_count,injection_material_request_id,created_by_user_id,created_by_name) VALUES('SYN-MAT-WF','injection','','','','Synthetic part','1405/08/04',10,8,2,'SYN-MAT-REQ','SYN-REPORTER','Synthetic');
 INSERT INTO record_operation_details(record_id,record_type,details_json) VALUES('SYN-MAT-WF','production','{"injection":{"scrapPartWeightKg":"0.02","runnerScrapKg":"0.01","clumpKg":"0.03"}}');`);
 const before=snapshot(),changes=db.database.prepare('SELECT total_changes() n').get().n;
 db.database.exec('PRAGMA query_only=ON');
 try{
  const response=await get('&purpose=print');assert.equal(response.status,200);const body=await response.json(),event=body.report.injectionScrap.find(row=>row.sourceId==='SYN-MAT-WF');
  assert.equal(event.material,'PC');assert.equal(event.materialCode,'SYN-BUSINESS-CODE');assert.equal(event.massKg,0.06);
  assert.doesNotMatch(JSON.stringify(body),/SYN-UNRELATED-PRIVATE-(?:CODE|NAME)|Free text is not identity/);
  assert.equal((await get('',false)).status,401);assert.equal(db.database.prepare('SELECT total_changes() n').get().n,changes);assert.equal(snapshot(),before);
 }finally{db.database.exec('PRAGMA query_only=OFF');}
});
