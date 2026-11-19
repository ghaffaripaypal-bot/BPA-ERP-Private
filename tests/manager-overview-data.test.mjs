import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {createRequire} from 'node:module';
import ts from 'typescript';
import {parsePlanScope} from '../app/lib/report-plan-scope.mjs';
import {loadManagerOverview,projectManagerOverview,loadManagerProductionDetails,managerSourceQuantity,matchesManagerProductionSnapshot} from '../app/lib/manager-overview-data.mjs';

// All names, IDs and quantities in this file are synthetic local fixtures.
const options={period:'1405/08',productId:'',userId:'fixture-actor',capabilities:{production:true,materials:true,tasks:true}};
const plan=(id='fixture-plan')=>({id,plan_code:'SAMPLE-PLAN',product_name:'محصول نمونه آزمون',period:'1405/08',product_id:'fixture-product',product_lineage:{consistent:true},target:100,produced:40,produced_in_period:30,scrap:2,today_produced:0,declaration_ids:['fixture-declaration']});
const production=()=>({scope:parsePlanScope(new URLSearchParams({period:'1405/08',include_overdue:'false',product_id:''})),plan_count:1,plans:[plan()],target:100,produced:40,produced_in_period:30,scrap:2,today_produced:0,overdue:{plan_count:0},product_options:[{id:'fixture-product',name:'محصول نمونه آزمون'}],complete:true,cohort_complete:true,definitions:{produced:'خروج اعلامی؛ نمونه آزمون'},as_of_date:'1405/08/28',issues:[]});
const line=(unit='عدد',shortage=5)=>({catalogItemId:'fixture-item',itemName:'قلم نمونه آزمون',itemCode:'SAMPLE-ITEM',unit,required:10,allocated:10-shortage,shortage,rawRequired:10,moduleOffset:0,stock:20,reserved:0});
const materials=()=>({actorId:options.userId,parentPlanVisible:true,supplyIssues:[],supplyOrders:[{id:'fixture-order',orderCode:'SAMPLE-ORDER',planId:'fixture-plan',productName:'محصول نمونه آزمون',lines:[line()],issues:[]}]});
const task=(id='fixture-task',groupId='production-execute',dueDate='1405/01/01')=>({id,groupId,label:'کار نمونه آزمون',detail:'نمونه مستقل از محصول و ماه',status:'released',targetView:groupId==='ncr-rework'?'nonconformities':'work-orders',section:'',targetRecordType:'',createdAt:'2026-10-01T00:00:00Z',dueDate});
const tasks=()=>({userId:options.userId,totalTasks:2,generatedAt:'2026-11-19T08:00:00Z',range:{today:'1405/08/28'},groups:[{id:'production-execute',view:'work-orders',total:1,tasks:[task()]},{id:'ncr-rework',view:'nonconformities',total:1,tasks:[task('fixture-ncr','ncr-rework','1405/08/27')]}]});
const fetcher=(overrides={})=>async path=>{
 const u=new URL(path,'https://fixture.invalid');
 const key=u.pathname==='/api/production-kpis'?'production':u.pathname==='/api/material-needs'?'materials':'tasks';
 const override=overrides[key];
 if(override instanceof Error)throw override;
 if(override instanceof Response)return override;
 return Response.json(override??({production:production(),materials:materials(),tasks:tasks()})[key]);
};

test('one shared dataset keeps home numbers equal to exact selected plan, shortage rows and actual-deadline tasks',async()=>{
 const result=await loadManagerOverview(fetcher(),options);
 assert.equal(result.production.status,'ready');assert.deepEqual(result.production.stats,{planCount:1,target:100,produced:40,remaining:60,achievement:40});
 assert.equal(result.production.stats.produced,result.production.rows.reduce((n,r)=>n+r.produced,0));assert.equal(result.production.rows[0].declarationIds[0],'fixture-declaration');
 assert.equal(result.materials.stats.shortageRows,result.materials.rows.length);assert.equal(result.materials.rows[0].shortage,5);
 assert.equal(result.materials.rows[0].reason,null);assert.equal(result.materials.rows[0].responsible,null);
 assert.deepEqual(result.tasks.stats,{open:2,overdue:1,noDeadline:1});
 assert.equal(result.tasks.rows.find(r=>r.groupId==='production-execute').deadlineAt,null);
 assert.match(result.tasks.message,/همه دوره‌ها/);
});

test('material identity and unit stay separate, and orders outside the selected plan cohort never enter a number',()=>{
 const m=materials();m.supplyOrders[0].lines.push(line('kg',0.5));m.supplyOrders.push({...m.supplyOrders[0],id:'different-order',planId:'outside-month',lines:[line('عدد',999)]});
 const result=projectManagerOverview({production:production(),materials:m,tasks:tasks()},options);
 assert.equal(result.materials.rows.length,2);assert.deepEqual(result.materials.rows.map(r=>r.unit),['عدد','kg']);
 assert.deepEqual(result.materials.rows.map(r=>r.shortage),[5,0.5]);assert.ok(result.materials.rows.every(r=>!r.orderIds.includes('different-order')));
});

test('unknown source quantities, incomplete membership and stock uncertainty never become authoritative zero',()=>{
 const p=production(),m=materials();m.supplyOrders[0].lines[0].shortage=null;
 let result=projectManagerOverview({production:p,materials:m},options);
 assert.equal(result.materials.status,'partial');assert.equal(result.materials.stats.shortageRows,null);assert.equal(result.materials.stats.unknownRows,1);assert.equal(result.materials.rows[0].shortage,null);
 p.cohort_complete=false;p.complete=false;p.issues=[{plan_id:'unresolved-plan',reason:'invalid_plan_month'}];
 result=projectManagerOverview({production:p,materials:materials()},options);
 assert.equal(result.production.stats.target,null);assert.equal(result.production.stats.planCount,null);assert.equal(result.materials.stats.shortageRows,null);
 for(const bad of [null,undefined,'',' ','0x10','1e3','1.1',-1,Number.MAX_SAFE_INTEGER+1])assert.equal(managerSourceQuantity(bad),null,String(bad));
 assert.equal(managerSourceQuantity('12.000'),12);assert.equal(managerSourceQuantity(0),0);
});

test('missing catalog identity never merges unrelated material names or manufactures a shared shortage quantity',()=>{
 const m=materials();m.supplyOrders[0].lines=[{...line(),catalogItemId:'',itemName:'قلم نامشخص اول'},{...line(),catalogItemId:'',itemName:'قلم نامشخص دوم'}];
 const result=projectManagerOverview({production:production(),materials:m},options);
 assert.equal(result.materials.rows.length,2);assert.equal(result.materials.stats.shortageRows,null);
 assert.ok(result.materials.rows.every(row=>row.unknown&&row.shortage===null));assert.notEqual(result.materials.rows[0].id,result.materials.rows[1].id);
});

test('denied or malformed sources are isolated from independent successful sections; stale actors never render',async()=>{
 for(const source of ['production','materials','tasks']){
  const denied=await loadManagerOverview(fetcher({[source]:Response.json({error:'دسترسی مجاز نیست'},{status:403})}),options);
  assert.equal(denied[source].status,'denied');
  const malformed=await loadManagerOverview(fetcher({[source]:{}}),options);
  assert.equal(malformed[source].status,'error');assert.notEqual(malformed[source].stats[({production:'target',materials:'shortageRows',tasks:'open'})[source]],0);
  const independent=source==='tasks'?'production':'tasks';assert.equal(malformed[independent].status,'ready');
 }
 const stale=materials();stale.actorId='other-actor';
 const result=await loadManagerOverview(fetcher({materials:stale}),options);assert.equal(result.materials.status,'error');assert.equal(result.materials.rows.length,0);assert.equal(result.production.status,'ready');
 const staleTasks=tasks();staleTasks.userId='other-actor';assert.equal((await loadManagerOverview(fetcher({tasks:staleTasks}),options)).tasks.status,'error');
});

test('disabled capabilities cause no requests; denied production never infers material membership from a product name',async()=>{
 const paths=[];const result=await loadManagerOverview(async url=>{paths.push(url);throw Error('unexpected');},{...options,capabilities:{production:false,materials:false,tasks:false}});
 assert.deepEqual(paths,[]);assert.equal(result.production.status,'denied');
 const partial=await loadManagerOverview(fetcher({production:Response.json({error:'رد دسترسی'},{status:403})}),options);
 assert.equal(partial.materials.status,'partial');assert.equal(partial.materials.stats.shortageRows,null);assert.deepEqual(partial.materials.rows,[]);
});

test('all task pages are traversed once and repeated, missing or changing pages become unknown rather than partial counts',async()=>{
 const initial=tasks();initial.groups=[{id:'production-execute',view:'work-orders',total:7,tasks:[task('t0'),task('t1'),task('t2'),task('t3')]}];initial.totalTasks=7;
 const paths=[];const page={...initial,page:{group:'production-execute',offset:4,nextOffset:null},groups:[{...initial.groups[0],tasks:[task('t4'),task('t5'),task('t6')]}]};
 const good=await loadManagerOverview(async url=>{paths.push(url);return Response.json(url.includes('offset=4')?page:initial);},{...options,capabilities:{production:false,materials:false,tasks:true}});
 assert.equal(good.tasks.stats.open,7);assert.equal(paths.length,2);assert.match(paths[1],/group=production-execute&offset=4/);
 for(const broken of [{...page,totalTasks:8},{...page,groups:[{...page.groups[0],tasks:[]}]},{...page,groups:[{...page.groups[0],tasks:[task('t0'),task('t5'),task('t6')]}]},{...page,page:{...page.page,nextOffset:4}}]){
  const result=await loadManagerOverview(async url=>Response.json(url.includes('offset=4')?broken:initial),{...options,capabilities:{production:false,materials:false,tasks:true}});
  assert.equal(result.tasks.status,'error');assert.equal(result.tasks.stats.open,null);assert.deepEqual(result.tasks.rows,[]);
 }
});

test('month and product response mismatch fail closed, no previous scope can populate new cards',async()=>{
 const wrong=production();wrong.scope.period='1405/07';
 assert.equal((await loadManagerOverview(fetcher({production:wrong}),options)).production.status,'error');
 const p=production();p.scope.product_id='selected';p.plans[0].product_id='other';
 assert.equal((await loadManagerOverview(fetcher({production:p}),{...options,productId:'selected'})).production.status,'error');
 const abort=new AbortController();abort.abort();await assert.rejects(()=>loadManagerOverview(fetcher(),{...options,signal:abort.signal}),/abort/i);
});

test('source detail loader validates requested plan, scope and source quantities',async()=>{
 const body={scope:{period:'1405/08',product_id:''},planId:'fixture-plan',rowSnapshot:{id:'fixture-plan',period:'1405/08',productId:'fixture-product',target:100,produced:10,producedInPeriod:10,declarationIds:['r']},records:[{id:'r',workDate:'1405/08/01',accepted:8,repaired:2,produced:10,scrap:0}],complete:true,issues:[]};
 const detail=await loadManagerProductionDetails(async url=>{assert.match(url,/plan_id=fixture-plan/);return Response.json(body);},{period:'1405/08',planId:'fixture-plan'});assert.equal(detail.records[0].produced,10);
 await assert.rejects(()=>loadManagerProductionDetails(async()=>Response.json({...body,planId:'other'}),{period:'1405/08',planId:'fixture-plan'}),/معتبر/);
 await assert.rejects(()=>loadManagerProductionDetails(async()=>Response.json({...body,rowSnapshot:{...body.rowSnapshot,produced:11}}),{period:'1405/08',planId:'fixture-plan'}),/معتبر/);
});

test('detail lifecycle rejects a refreshed amount or changed source IDs beside the older selected row',()=>{
 const row=projectManagerOverview({production:production()},options).production.rows[0];
 const detail={planId:row.id,rowSnapshot:{id:row.id,productId:row.productId,period:row.period,target:row.target,produced:row.produced,producedInPeriod:row.producedInPeriod,declarationIds:row.declarationIds}};
 assert.equal(matchesManagerProductionSnapshot(row,detail),true);
 for(const changed of [{produced:41},{target:101},{producedInPeriod:29},{productId:'other'},{period:'1405/07'},{declarationIds:['different-source']}])assert.equal(matchesManagerProductionSnapshot(row,{...detail,rowSnapshot:{...detail.rowSnapshot,...changed}}),false);
 assert.equal(matchesManagerProductionSnapshot(row,{...detail,planId:'other-plan'}),false);
});

test('real SQLite detail endpoint enforces unchanged KPI permissions, selected cohort, unknowns and revision conflict without business writes',async()=>{
 const raw=new DatabaseSync(':memory:');
 raw.exec(`CREATE TABLE production_plans(id TEXT PRIMARY KEY,plan_code TEXT,plan_month TEXT,status TEXT,target_count REAL,bom_revision_id TEXT,product_name TEXT,product_id TEXT);
 CREATE TABLE products(id TEXT PRIMARY KEY);CREATE TABLE bom_revisions(id TEXT PRIMARY KEY,product_id TEXT);
 CREATE TABLE production_orders(id TEXT PRIMARY KEY,plan_id TEXT,bom_revision_id TEXT,status TEXT);
 CREATE TABLE workflow_records(id TEXT PRIMARY KEY,plan_id TEXT,form_type TEXT,result TEXT,work_date TEXT,accepted_count,repaired_count,scrap_count);
 CREATE TABLE operation_revision(id INTEGER PRIMARY KEY,revision INTEGER);INSERT INTO operation_revision VALUES(1,0);
 INSERT INTO products VALUES('fixture-product');INSERT INTO bom_revisions VALUES('fixture-bom','fixture-product');
 INSERT INTO production_plans VALUES('fixture-plan','SAMPLE-PLAN','آبان 1405','active',100,'fixture-bom','محصول نمونه آزمون','fixture-product');
 INSERT INTO workflow_records VALUES('fixture-declaration','fixture-plan','production','pending_qc','1405/08/01',30,10,2);
 INSERT INTO workflow_records VALUES('cancelled-declaration','fixture-plan','production','cancelled','1405/08/01',999,0,0);`);
 let user=null,reads=0,conflict=false;
 const adapter={prepare(sql){reads++;assert.doesNotMatch(sql,/\b(INSERT|UPDATE|DELETE|CREATE|ALTER|DROP)\b/i);return {bind(...args){return {first:async()=>raw.prepare(sql).get(...args),all:async()=>{const results=raw.prepare(sql).all(...args);if(conflict)raw.exec('UPDATE operation_revision SET revision=revision+1');return {results};}};},first:async()=>raw.prepare(sql).get()};}};
 const require=createRequire(new URL('../app/api/manager-overview/route.ts',import.meta.url)),mod={exports:{}};
 new Function('require','module','exports',ts.transpileModule(fs.readFileSync(new URL('../app/api/manager-overview/route.ts',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText)(name=>name==='../../../db'?{getD1:()=>adapter}:name==='../../../db/auth'?{canViewProductionData:u=>u.productionAllowed!==false,requireSessionUser:async()=>{if(!user)throw Error('AUTH_REQUIRED');return user;}}:require(name),mod,mod.exports);
 const get=(q='')=>mod.exports.GET(new Request('https://fixture.invalid/api/manager-overview?period=1405/08&plan_id=fixture-plan'+q));
 try{
  assert.equal((await get()).status,401);assert.equal(reads,0);
  user={id:'ordinary-actor',roleTitle:'مدیر'};assert.equal((await get()).status,403);assert.equal(reads,0);
  user={id:'usr-abdoli',roleTitle:'مسئول برنامه‌ریزی',permissions:[{viewId:'plan',canView:1},{viewId:'plan:monthly',canView:1}]};
  assert.equal((await get('&plan_id=duplicate')).status,400);assert.equal(reads,0);
  assert.equal((await get('&product_id=other-product')).status,404);
  let response=await get();assert.equal(response.status,200);assert.match(response.headers.get('cache-control'),/private.*no-store/);
  let body=await response.json();assert.equal(body.records.length,1);assert.deepEqual(body.records[0],{id:'fixture-declaration',workDate:'1405/08/01',accepted:30,repaired:10,produced:40,scrap:2});
  raw.exec("UPDATE workflow_records SET accepted_count=' ' WHERE id='fixture-declaration'");
  response=await get();assert.equal(response.status,200);body=await response.json();assert.equal(body.records[0].accepted,null);assert.equal(body.records[0].produced,null);assert.equal(body.complete,false);
  conflict=true;assert.equal((await get()).status,409);conflict=false;
  assert.equal(raw.prepare('SELECT COUNT(*) n FROM workflow_records').get().n,2);
  user.productionAllowed=false;const before=reads;assert.equal((await get()).status,403);assert.equal(reads,before);
 }finally{raw.close();}
});
