import {RUNTIME_SCHEMA_MISSING,runtimeSchemaErrorMessage} from './helpers/runtime-schema-errors.mjs';
import {ensureBomRuntimeColumns} from './helpers/bom-runtime-columns.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync,existsSync} from 'node:fs';
import ts from 'typescript';
const root=new URL('../',import.meta.url),mod=s=>'data:text/javascript;base64,'+Buffer.from(s).toString('base64');let db,denied=false,user;
const adapter={prepare(sql){let args=[];return{bind(...a){args=a;return this;},async all(){return {results:db.prepare(sql).all(...args)};},async first(){return db.prepare(sql).get(...args)||null;}};}};
globalThis.__mrp={adapter,get user(){return user;},permission(scope,action){assert.equal(scope,'material-needs');assert.equal(action,'view');if(denied)throw Error('ROLE_PERMISSION_DENIED');}};
async function load(relative){let s=readFileSync(new URL(relative,root),'utf8');s=s.replace("'../../../db/purchase-access'",JSON.stringify(mod('export const purchaseReadScope=async()=>({sql:"0",args:[]});')));s=s.replaceAll('"../../../db"',JSON.stringify(mod('export const getD1=()=>globalThis.__mrp.adapter;'))).replaceAll('"../../../db/runtime-schema"',JSON.stringify(mod(`export const getRuntimeD1=()=>globalThis.__mrp.adapter;export const RUNTIME_SCHEMA_MISSING=${JSON.stringify(RUNTIME_SCHEMA_MISSING)};export const runtimeSchemaErrorMessage=${runtimeSchemaErrorMessage.toString()};`))).replaceAll('"../../../db/auth"',JSON.stringify(mod(`export const requireSessionUser=async()=>{if(!globalThis.__mrp.user)throw Error('AUTH_REQUIRED');return globalThis.__mrp.user;};export const requireRolePermission=async(u,s,a)=>globalThis.__mrp.permission(s,a);export const isProductionManager=u=>u.id==='manager';export const canViewProductionData=()=>false;export const isProductionPlanner=()=>false;export const hasRolePermission=async()=>false;`))).replaceAll('"../../../db/audit"',JSON.stringify(mod('export const writeAudit=async()=>{throw Error("NO_WRITES");};')));s=s.replace(/(['"])(\.\.\/\.\.\/lib\/[^'"\n]+\.mjs)\1/g,(_,q,r)=>JSON.stringify(new URL(r,new URL(relative,root)).href));return import(mod(ts.transpileModule(s,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText));}
async function setup({legacyBom=false}={}){db?.close();db=new DatabaseSync(':memory:');denied=false;user={id:'keeper',displayName:'قوام‌زاده',roleTitle:'انباردار'};for(const f of readdirSync(new URL('drizzle/',root)).filter(f=>/^\d{4}_.+\.sql$/.test(f)&&(!legacyBom||f<'0169')).sort())db.exec(readFileSync(new URL('drizzle/'+f,root),'utf8'));ensureBomRuntimeColumns(db);db.exec(`INSERT INTO warehouses(id,code,name,keeper_user_id) VALUES('own','MRP-OWN','مجاز','keeper'),('grant','MRP-GRANT','مجاز تفویضی','other'),('private','MRP-PRIVATE','خصوصی','other');
 INSERT INTO warehouse_user_access(id,warehouse_id,user_id,can_view,updated_by_user_id) VALUES('grant','grant','keeper',1,'test');
 INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES('cat','REAL-CODE','قطعه','عدد');
 INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,unit,current_qty,supplier) VALUES('a','own','cat','قطعه','عدد',10,'PRIVATE SUPPLIER'),('b','grant','cat','قطعه','عدد',20,''),('secret','private','cat','قطعه','عدد',900,'');
 INSERT INTO products(id,code,name) VALUES('prod','REAL-PROD','محصول');
 INSERT INTO bom_revisions(id,product_id,revision_no,status,notes) VALUES('rev','prod',1,'active','PRIVATE BOM NOTE');
 INSERT INTO bom_lines(id,bom_revision_id,section,item_name,item_code,catalog_item_id,quantity,unit) VALUES('line','rev','بخش','قطعه','REAL-CODE','cat','2','عدد');
 INSERT INTO production_plans(id,plan_code,plan_month,product_name,target_count,start_date,due_date,status,notes,created_by_user_id,created_by_name) VALUES('plan','REAL-PLAN','1405/07','محصول',100,'1405/07/01','1405/07/30','active','PRIVATE PLAN NOTE','private-user','PRIVATE NAME'),('closed','CLOSED','1405/06','محصول',30,'','','closed','','','');`);return load(existsSync(new URL('app/api/material-needs/route.ts',root))?'app/api/material-needs/route.ts':'app/api/production-plans/route.ts');}
const req=()=>new Request('http://test/api/material-needs');
test('keeper MRP projection is available while general production plans stay forbidden',async()=>{const api=await setup();const before=db.prepare('SELECT total_changes() n').get().n;const res=await api.GET(req());assert.equal(res.status,200);const d=await res.json();assert.equal(d.parentPlanVisible,false);assert.deepEqual(d.plans,[]);assert.equal(d.issuedOrders.length,0);assert.equal(d.products[0].code,'REAL-PROD');assert.equal(d.revisions[0].id,'rev');assert.equal(d.lines[0].quantity,'2');assert.deepEqual(d.items.map(i=>i.id).sort(),['a','b']);assert.equal(d.catalogItems.find(row=>row.code==='REAL-CODE').onHandQty,30);assert.equal(db.prepare('SELECT total_changes() n').get().n,before);const general=await load('app/api/production-plans/route.ts');assert.equal((await general.GET(new Request('http://test/api/production-plans'))).status,403);assert.doesNotMatch(JSON.stringify(d),/PRIVATE|private-user|secret|900/);});
test('denied or unauthenticated requests cannot read projection and POST is unavailable',async()=>{const api=await setup();denied=true;assert.equal((await api.GET(req())).status,403);user=null;assert.equal((await api.GET(req())).status,401);assert.equal(api.POST,undefined);});
test('changing keeper/access and archiving warehouse revokes stock projection immediately',async()=>{const api=await setup();db.exec("UPDATE warehouses SET keeper_user_id='other' WHERE id='own';UPDATE warehouses SET is_active=0 WHERE id='grant'");const d=await(await api.GET(req())).json();assert.deepEqual(d.items,[]);assert.equal(d.catalogItems.find(row=>row.code==='REAL-CODE').onHandQty,0);});
test('legacy BOM schema without optional catalog identity reads safely without schema writes or guessed links',async()=>{const api=await setup({legacyBom:true});db.exec('ALTER TABLE bom_lines DROP COLUMN catalog_item_id');const before=db.prepare('SELECT total_changes() n').get().n;const response=await api.GET(req());assert.equal(response.status,200,await response.clone().text());const d=await response.json();assert.equal(d.lines[0].catalogItemId,'');assert.equal(d.lines[0].itemCode,'REAL-CODE');assert.equal(d.lines[0].quantity,'2');assert.equal(db.prepare('SELECT total_changes() n').get().n,before);assert.equal(db.prepare('PRAGMA table_info(bom_lines)').all().some(c=>c.name==='catalog_item_id'),false);});

test('workspace projection keeps issued BOM lineage and allocation while omitting unused detail',async()=>{
 const api=await setup();
 db.exec("INSERT INTO production_orders(id,order_code,plan_id,plan_code,product_name,bom_revision_id,bom_revision_no,work_date,target_count,responsible_name,created_by_user_id,created_by_name) VALUES('issued','DT-SYN','plan','REAL-PLAN','محصول','rev',1,'1405/07/02',100,'test','test','test'); INSERT INTO bom_revisions(id,product_id,revision_no,status) VALUES('old-revision','prod',9,'archived'); INSERT INTO bom_lines(id,bom_revision_id,section,item_name,item_code,catalog_item_id,quantity,unit) VALUES('unused','old-revision','بخش نامرتبط','قطعه','REAL-CODE','cat','3','عدد')");
 const before=db.prepare('SELECT total_changes() n').get().n;
 const complete=await api.GET(req());
 assert.equal(complete.status,200,await complete.clone().text());
 const full=await complete.json();
 const request=new Request(req(),{headers:{'X-BPA-Material-Projection':'workspace'}});
 const response=await api.GET(request);
 assert.equal(response.status,200,await response.clone().text());
 const workspace=await response.json();
 for(const key of ['supplyOrders','supplyIssues','injectionMaterialEstimates','canCancelOrder','canEditPriority','canDraftInjection','completeStockScope','actorId'])assert.deepEqual(workspace[key],full[key],key);
 assert.equal(workspace.supplyOrders.length,1);
 assert.deepEqual(workspace.lines,[{id:'line',bomRevisionId:'rev',section:'بخش'}]);
 for(const key of ['items','catalogItems','products','revisions','plans','issuedOrders'])assert.equal(key in workspace,false,key);
 assert.equal(db.prepare('SELECT total_changes() n').get().n,before);
 denied=true;
 assert.equal((await api.GET(request)).status,403);
});
