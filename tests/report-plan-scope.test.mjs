import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {createHash} from 'node:crypto';
import ts from 'typescript';
import {createRequire} from 'node:module';
import os from 'node:os';
import path from 'node:path';
import {parsePlanScope,readPlanKpis} from '../app/lib/report-plan-scope.mjs';

const dir=fs.mkdtempSync(path.join(os.tmpdir(),'bpa-rpt02-')),dbPath=path.join(dir,'fixture.sqlite'),d=new DatabaseSync(dbPath);
test.after(()=>{d.close();fs.rmSync(dir,{recursive:true,force:true});});
d.exec(`CREATE TABLE production_plans(id TEXT PRIMARY KEY,plan_code TEXT,plan_month TEXT,status TEXT,target_count REAL,bom_revision_id TEXT,product_name TEXT DEFAULT 'محصول',product_id TEXT);
 CREATE TABLE bom_revisions(id TEXT PRIMARY KEY,product_id TEXT);
 CREATE TABLE products(id TEXT PRIMARY KEY);
 CREATE TABLE production_orders(id TEXT PRIMARY KEY,plan_id TEXT,bom_revision_id TEXT,status TEXT);
 CREATE TABLE workflow_records(id TEXT PRIMARY KEY,plan_id TEXT,form_type TEXT,result TEXT,work_date TEXT,accepted_count REAL,repaired_count REAL,scrap_count INTEGER DEFAULT 0);
 INSERT INTO products VALUES('PRODUCT'),('OTHER-PRODUCT');
 INSERT INTO bom_revisions VALUES('R','PRODUCT'),('OTHER','OTHER-PRODUCT');`);
const plan=d.prepare('INSERT INTO production_plans(id,plan_code,plan_month,status,target_count,bom_revision_id) VALUES(?,?,?,?,?,?)'),work=d.prepare('INSERT INTO workflow_records(id,plan_id,form_type,result,work_date,accepted_count,repaired_count) VALUES(?,?,?,?,?,?,?)');
for(let i=0;i<14;i++){plan.run('P'+i,'AP'+i,'آبان 1405','active',i===0?48059:1,'R');work.run('W'+i,'P'+i,'production','pending_qc','1405/08/01',i===0?13396:1,0);}
plan.run('OLD','AP0506-03','مهر ۱۴۰۵','active',8000,'R');work.run('WO','OLD','production','pending_qc','1405/07/01',1000,0);
plan.run('CLOSED','CLOSED','آبان 1405','closed',999,'R');
plan.run('FUTURE','FUTURE','آذر 1405','active',999,'R');
work.run('CANCELLED','P0','production','cancelled','1405/08/01',999,0);
work.run('INJECTION','P0','injection','pending_qc','1405/08/01',999,0);
work.run('ORPHAN','','production','pending_qc','1405/08/01',999,0);
let reads=0;
const adapter={prepare(sql){reads++;assert.match(sql,/^(WITH|SELECT) /);assert.doesNotMatch(sql,/\b(INSERT|UPDATE|DELETE|CREATE|ALTER|DROP)\b/i);return {bind(...args){return {first:async()=>d.prepare(sql).get(...args),all:async()=>({results:d.prepare(sql).all(...args)})}}};}};
const hash=()=>createHash('sha256').update(fs.readFileSync(dbPath)).digest('hex');
const scope=(q='')=>parsePlanScope(new URLSearchParams(q),new Date('2026-10-26T12:00:00Z'));

test('canonical scope defaults Tehran current month, strict duplicates/invalid filters fail closed',()=>{
 assert.equal(scope().period,'1405/08');assert.equal(scope('period=۱۴۰۵/۰۸').period,'1405/08');assert.equal(scope('include_overdue=true').include_overdue,true);
 for(const q of ['period=1405/13','period=1405/08/01','period=2026/10','period=1405/8','include_overdue=maybe','include_overdue=-1','period=1405/08&period=1405/07','product_id=a&product_id=b','from=1405/08/99'])assert.throws(()=>scope(q),q);
 assert.equal(parsePlanScope(new URLSearchParams(),new Date('2026-10-22T20:45:00Z')).period,'1405/08');
});
test('monthly production KPIs include old single-digit Jalali days and keep the original records intact',async()=>{
 d.exec('SAVEPOINT date_width');
 try {
  d.prepare("UPDATE workflow_records SET work_date='۱۴۰۵/۸/۱' WHERE id='W0'").run();
  const before=hash(),result=await readPlanKpis(adapter,scope(),new Date('2026-10-23T12:00:00Z'));
  assert.equal(result.produced_in_period,13409);
  assert.equal(result.today_produced,13409);
  assert.equal(hash(),before);
 } finally { d.exec('ROLLBACK TO date_width; RELEASE date_width'); }
});

test('historical PDF values are synthetic fixtures; overdue is older active cohort with separate documentary production',async()=>{
 const before=hash(),a=await readPlanKpis(adapter,scope()),b=await readPlanKpis(adapter,scope('include_overdue=true'));
 assert.deepEqual([a.plan_count,a.target,a.produced],[14,48072,13409]);assert.deepEqual([b.plan_count,b.target,b.produced],[15,56072,14409]);
 assert.equal(b.produced_in_period,13409);assert.equal(b.overdue.plan_count,1);assert.equal(b.plans.find(p=>p.id==='OLD').overdue,true);assert.equal(b.plans.find(p=>p.id==='OLD').plan_code,'AP0506-03');
 assert.equal(b.scope.production_basis,'plan_id_lifetime_declared_accepted_plus_repaired');assert.equal(hash(),before);
 assert.ok(Array.isArray(b.product_options));assert.equal(b.product_options[0].id,'PRODUCT');
 assert.equal(b.scrap,0);assert.match(b.as_of_date,/^14\d{2}\//);
 const onProductionDay=await readPlanKpis(adapter,scope(),new Date('2026-10-23T12:00:00Z'));assert.equal(onProductionDay.today_produced,13409);assert.equal(onProductionDay.as_of_date,'1405/08/01');
});
test('explicit product identity filters by BOM product ID; unknown product is empty, never name fallback',async()=>{
 assert.equal((await readPlanKpis(adapter,scope('product_id=PRODUCT'))).plan_count,14);
 assert.equal((await readPlanKpis(adapter,scope('product_id=missing'))).plan_count,0);
});
test('bad quantities/date and unresolved explicit product lineage stay unknown, never coerced to zero',async()=>{
 plan.run('BAD','BAD','آبان 1405','active',-1,'MISSING');work.run('WB','BAD','production','pending_qc','1405/08/99',-4,0);
 const before=hash(),r=await readPlanKpis(adapter,scope());assert.equal(r.plan_count,15);assert.equal(r.target,null);assert.equal(r.produced,null);assert.equal(r.produced_in_period,null);
 assert.ok(r.issues.some(i=>i.plan_id==='BAD'));assert.equal(hash(),before);
 d.exec("DELETE FROM workflow_records WHERE id='WB';DELETE FROM production_plans WHERE id='BAD'");
});
test('SQLite TEXT quantity lexemes reject blank, hex and rounded fractional input; valid integral decimals survive',async()=>{
 // An untyped independent fixture preserves corrupt historical TEXT exactly,
 // rather than SQLite REAL affinity rounding the input before the reader sees it.
 const raw=new DatabaseSync(':memory:');
 raw.exec(`CREATE TABLE production_plans(id,plan_code,plan_month,status,target_count,bom_revision_id,product_name DEFAULT 'محصول',product_id TEXT);
 CREATE TABLE bom_revisions(id,product_id);CREATE TABLE products(id);CREATE TABLE production_orders(id,plan_id,bom_revision_id,status);CREATE TABLE workflow_records(id,plan_id,form_type,result,work_date,accepted_count,repaired_count,scrap_count DEFAULT 0);
 INSERT INTO products VALUES('PRODUCT');
 INSERT INTO bom_revisions VALUES('R','PRODUCT');`);
 const db={prepare:sql=>({bind:(...args)=>({first:async()=>raw.prepare(sql).get(...args)})})};
 const p=raw.prepare("INSERT INTO production_plans(id,plan_code,plan_month,status,target_count,bom_revision_id) VALUES('RAW','RAW','آبان 1405','active',?,'R')");
 const w=raw.prepare("INSERT INTO workflow_records(id,plan_id,form_type,result,work_date,accepted_count,repaired_count) VALUES('RAW-W','RAW','production','pending_qc','1405/08/01',?,0)");
 try{
  for(const value of ['   ','0x10','9007199254740991.1','1e2','1.5',null]){
   raw.exec('DELETE FROM production_plans;DELETE FROM workflow_records');p.run(value);w.run(value);
   const r=await readPlanKpis(db,scope());assert.equal(r.target,null,String(value));assert.equal(r.produced,null,String(value));
   assert.ok(r.issues.some(i=>i.reason==='invalid_target_quantity'));assert.ok(r.issues.some(i=>i.reason==='invalid_declared_quantity'));
  }
  for(const value of ['00012.000','12.0','12','+12.00']){
   raw.exec('DELETE FROM production_plans;DELETE FROM workflow_records');p.run(value);w.run(value);
   const r=await readPlanKpis(db,scope());assert.equal(r.target,12,value);assert.equal(r.produced,12,value);
  }
 }finally{raw.close();}
});
test('plan months reject trailing tokens rather than silently entering the selected cohort',async()=>{
 plan.run('INVALID-MONTH','INVALID-MONTH','آبان 1405 trailing','active',100,'R');
 try{const r=await readPlanKpis(adapter,scope());assert.equal(r.plan_count,14);assert.ok(r.issues.some(i=>i.plan_id==='INVALID-MONTH'&&i.reason==='invalid_plan_month'));}
 finally{d.exec("DELETE FROM production_plans WHERE id='INVALID-MONTH'");}
});
test('unresolved product and month membership is explicit partial scope, never a silently complete filtered zero',async()=>{
 plan.run('UNRESOLVED','UNRESOLVED','آبان 1405','active',10,'missing');
 try{
  const filtered=await readPlanKpis(adapter,scope('product_id=missing-product'));
  assert.equal(filtered.plan_count,0);assert.equal(filtered.complete,false);assert.equal(filtered.cohort_complete,false);
  assert.ok(filtered.issues.some(i=>i.plan_id==='UNRESOLVED'&&i.reason==='unresolved_bom_product_id'));
  assert.equal(filtered.totals_basis,'known_selected_plans');
 }finally{d.exec("DELETE FROM production_plans WHERE id='UNRESOLVED'");}
 plan.run('UNKNOWN-MONTH','UNKNOWN-MONTH','آبان 1405 garbage','active',10,'R');
 try{const r=await readPlanKpis(adapter,scope());assert.equal(r.plan_count,14);assert.equal(r.cohort_complete,false);assert.equal(r.complete,false);assert.equal(r.target,48072);}
 finally{d.exec("DELETE FROM production_plans WHERE id='UNKNOWN-MONTH'");}
 assert.equal((await readPlanKpis(adapter,scope())).complete,true);
});
test('repaired quantities and Gregorian/Jalali month boundaries remain distinct, with no 200 row ceiling',async()=>{
 for(let i=0;i<205;i++)plan.run('B'+i,'BOUNDARY'+i,'آبان 1405','active',1,'OTHER');
 work.run('BEFORE','B0','production','pending_qc','2026-10-22',2,1);
 work.run('START','B0','production','pending_qc','2026-10-23',3,2);
 work.run('END','B0','production','pending_qc','1405/09/01',4,1);
 const before=hash(),r=await readPlanKpis(adapter,scope('product_id=OTHER-PRODUCT'));
 assert.equal(r.plan_count,205);assert.equal(r.target,205);assert.equal(r.produced,13);assert.equal(r.produced_in_period,5);assert.equal(hash(),before);
 d.exec("DELETE FROM workflow_records WHERE plan_id LIKE 'B%';DELETE FROM production_plans WHERE id LIKE 'B%'");
});
test('query runs against real repository migrations and missing schema fails without repair',async()=>{
 const actual=new DatabaseSync(':memory:');
 try{
  for(const name of fs.readdirSync(new URL('../drizzle/',import.meta.url)).filter(n=>/^\d{4}_.*\.sql$/.test(n)).sort())actual.exec(fs.readFileSync(new URL('../drizzle/'+name,import.meta.url),'utf8'));
  const db={prepare:sql=>({bind:(...args)=>({first:async()=>actual.prepare(sql).get(...args)})})};
  assert.equal((await readPlanKpis(db,scope())).plan_count,0);
  actual.exec('DROP TABLE workflow_records');await assert.rejects(()=>readPlanKpis(db,scope()),/no such table/);
  assert.equal(actual.prepare("SELECT COUNT(*) n FROM sqlite_master WHERE name='workflow_records'").get().n,0);
 }finally{actual.close();}
});
test('factory monthly parent without BOM resolves only unambiguous actual child-order product IDs, with provenance and no guessed names',async()=>{
 const raw=new DatabaseSync(':memory:');for(const row of d.prepare("SELECT sql FROM sqlite_master WHERE type='table'").all())raw.exec(row.sql);
 raw.exec("INSERT INTO products VALUES('C'),('D');INSERT INTO bom_revisions VALUES('RC1','C'),('RC2','C'),('RD','D'),('DANGLING','missing-master')");
 const p=raw.prepare("INSERT INTO production_plans(id,plan_code,plan_month,status,target_count,bom_revision_id,product_name) VALUES(?,?,'آبان 1405','active',10,?,'همه نام یکسان، نام مبنای هویت نیست')"),o=raw.prepare('INSERT INTO production_orders VALUES(?,?,?,?)');
 for(let i=0;i<14;i++){p.run('M'+i,'MONTHLY'+i,'');if(i<10)o.run('O'+i,'M'+i,'RC1','released');}
 o.run('O0B','M0','RC2','closed');o.run('CANCELLED','M10','RD','cancelled');
 const db={prepare:sql=>({bind:(...args)=>({first:async()=>raw.prepare(sql).get(...args)})})};
 try{
  let r=await readPlanKpis(db,scope('product_id=C'));assert.equal(r.plan_count,10);assert.equal(r.cohort_complete,false);assert.equal(r.product_options.length,1);assert.equal(r.product_options[0].id,'C');
  const resolved=r.plans.find(p=>p.id==='M0');assert.equal(resolved.product_resolution,'child_order_bom');assert.deepEqual(resolved.product_lineage.child_orders.map(o=>o.order_id),['O0','O0B']);assert.equal(resolved.product_lineage.parent_bom_revision_id,'');
  r=await readPlanKpis(db,scope());assert.equal(r.plan_count,14);assert.equal(r.plans.filter(p=>p.product_id===null).length,4);assert.equal(r.plans.filter(p=>p.product_id==='C').length,10);
  // A second product contradicts the first: do not choose the first child.
  o.run('CONFLICT','M1','RD','released');r=await readPlanKpis(db,scope('product_id=C'));assert.equal(r.plan_count,9);assert.ok(r.issues.some(i=>i.plan_id==='M1'&&i.reason==='conflicting_child_product_ids'));assert.equal(r.cohort_complete,false);
  // Missing BOM and dangling master prevent fallback even beside a valid child.
  o.run('MISSING','M2','missing-bom','released');o.run('BADMASTER','M3','DANGLING','released');r=await readPlanKpis(db,scope('product_id=C'));assert.equal(r.plan_count,7);assert.ok(r.issues.some(i=>i.plan_id==='M2'&&i.reason==='unresolved_child_bom_product_id'));assert.ok(r.issues.some(i=>i.plan_id==='M3'&&i.reason==='unresolved_child_bom_product_id'));
  // Valid parent authority stays primary, while conflicting child is visible.
  raw.exec("UPDATE production_plans SET bom_revision_id='RC1' WHERE id='M4'");o.run('PARENT-CONFLICT','M4','RD','released');r=await readPlanKpis(db,scope('product_id=C'));const parent=r.plans.find(p=>p.id==='M4');assert.equal(parent.product_id,'C');assert.equal(parent.product_resolution,'plan_bom');assert.equal(parent.product_lineage.consistent,false);assert.ok(r.issues.some(i=>i.plan_id==='M4'&&i.reason==='conflicting_plan_order_product_id'));assert.equal(r.complete,false);assert.equal(r.cohort_complete,false);
  const other=await readPlanKpis(db,scope('product_id=D'));assert.ok(other.issues.some(i=>i.plan_id==='M4'&&i.reason==='conflicting_plan_order_product_id'));
  // A broken explicit parent can derive from valid child, with its broken ID retained.
  raw.exec("UPDATE production_plans SET bom_revision_id='missing-parent-bom' WHERE id='M5'");r=await readPlanKpis(db,scope('product_id=C'));const fallback=r.plans.find(p=>p.id==='M5');assert.equal(fallback.product_resolution,'child_order_bom');assert.equal(fallback.product_lineage.parent_bom_revision_id,'missing-parent-bom');assert.ok(r.issues.some(i=>i.plan_id==='M5'&&i.reason==='invalid_parent_bom_product_id'));
 }finally{raw.close();}
});
test('API uses same service; anonymous/ordinary roles denied before queries; malformed scope400; DB untouched',async()=>{
 let user=null;const require=createRequire(new URL('../app/api/production-kpis/route.ts',import.meta.url)),mod={exports:{}};
 new Function('require','module','exports',ts.transpileModule(fs.readFileSync(new URL('../app/api/production-kpis/route.ts',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText)(name=>name==='../../../db'?{getD1:()=>adapter}:name==='../../../db/auth'?{canViewProductionData:u=>u.productionAllowed!==false,requireSessionUser:async()=>{if(!user)throw Error('AUTH_REQUIRED');return user;}}:require(name),mod,mod.exports);
 const get=q=>mod.exports.GET(new Request('https://local/api/production-kpis?period=1405/08'+q));const before=hash(),start=reads;
 assert.equal((await get('')).status,401);for(const id of ['usr-danesh','usr-ghavamzadeh','admin']){user={id,roleTitle:'مدیر'};assert.equal((await get('')).status,403);assert.equal((await get('&product_name=محصول')).status,403);}assert.equal(reads,start);
 for(const [id,roleTitle] of [['usr-milad-zamani','مدیر تولید'],['usr-abdoli','مسئول برنامه‌ریزی']]){user={id,roleTitle,permissions:[{viewId:'plan',canView:1},{viewId:'plan:monthly',canView:1}]};const r=await get('&include_overdue=true');assert.equal(r.status,200);assert.match(r.headers.get('cache-control'),/private.*no-store/);const body=await r.json();const {unlinked_period_production,...rest}=body;assert.deepEqual(rest,await readPlanKpis(adapter,scope('include_overdue=true')));}
 const named=await get('&product_name='+encodeURIComponent('محصول'));
 assert.equal(named.status,200);
 assert.equal((await named.json()).plan_count,14);
 const count=reads;assert.equal((await get('&include_overdue=bad')).status,400);
 assert.equal((await get('&product_name=wrong&product_id=PRODUCT')).status,400);assert.equal(reads,count);
 for(const denied of [{id:'usr-abdoli',roleTitle:'سرپرست تولید'},{id:'usr-abdoli',productionAllowed:false}]){user=denied;assert.equal((await get('')).status,403);}assert.equal(reads,count);assert.equal(hash(),before);
});


test('workspace name selects the exact documented product in the selected period, fails closed on ambiguity',async()=>{
 const selected=()=>scope('period=1405/08&product_name='+encodeURIComponent('محصول'));
 const wrong=scope('period=1405/08&product_name='+encodeURIComponent('محصول دیگر'));
 assert.throws(()=>scope('product_name=a&product_id=PRODUCT'));
 assert.throws(()=>scope('product_name=a&product_name=b'));
 assert.equal((await readPlanKpis(adapter,selected())).scope.product_name,'محصول');
 assert.equal((await readPlanKpis(adapter,wrong)).plan_count,0);
 assert.equal((await readPlanKpis(adapter,scope('period=1405/07&product_name='+encodeURIComponent('محصول')))).target,8000);
 d.exec("INSERT INTO production_plans(id,plan_code,plan_month,status,target_count,bom_revision_id,product_name) VALUES('DISTINCT','D','آبان 1405','active',900,'OTHER','محصول دیگر')");
 try{
  assert.equal((await readPlanKpis(adapter,selected())).plan_count,14);
  assert.equal((await readPlanKpis(adapter,wrong)).target,900);
  d.exec("UPDATE production_plans SET product_name='محصول' WHERE id='DISTINCT'");
  const ambiguous=await readPlanKpis(adapter,selected());
  assert.equal(ambiguous.cohort_complete,false);
  assert.equal(ambiguous.target,null);
  assert.equal(ambiguous.produced,null);
  assert.deepEqual(ambiguous.plans,[]);
  assert.ok(ambiguous.issues.some(issue=>issue.reason==='ambiguous_workspace_product'));
  assert.equal((await readPlanKpis(adapter,scope('product_id=OTHER-PRODUCT'))).target,900);
 }finally{d.exec("DELETE FROM production_plans WHERE id='DISTINCT'");}
});


test('named KPI totals exclude missing and conflicting lineage, and never turn an entirely unknown cohort into zero',async()=>{
 const insert=d.prepare('INSERT INTO production_plans(id,plan_code,plan_month,status,target_count,bom_revision_id,product_name) VALUES(?,?,?,?,?,?,?)');
 const name='محصول آزمایشی مشترک';
 insert.run('NAMED-GOOD','NAMED-GOOD','آبان 1405','active',50,'R',name);
 insert.run('NAMED-MISSING','NAMED-MISSING','آبان 1405','active',80,'',name);
 insert.run('NAMED-CONFLICT','NAMED-CONFLICT','آبان 1405','active',100,'OTHER',name);
 d.exec("INSERT INTO production_orders VALUES('NAMED-ORDER','NAMED-CONFLICT','R','released')");
 for(const [id,produced] of [['NAMED-GOOD',10],['NAMED-MISSING',40],['NAMED-CONFLICT',70]])work.run('W-'+id,id,'production','pending_qc','1405/08/01',produced,0);
 const selected=scope('period=1405/08&product_name='+encodeURIComponent(name));
 try{
  const before=hash(),partial=await readPlanKpis(adapter,selected);
  assert.deepEqual([partial.plan_count,partial.target,partial.produced,partial.produced_in_period],[1,50,10,10]);
  assert.deepEqual(partial.plans.map(row=>row.id),['NAMED-GOOD']);
  assert.deepEqual(partial.product_options.map(row=>row.id),['PRODUCT']);
  assert.equal(partial.complete,false);
  assert.equal(partial.cohort_complete,false);
  assert.ok(partial.issues.some(issue=>issue.plan_id==='NAMED-MISSING'&&issue.reason==='unresolved_bom_product_id'));
  assert.ok(partial.issues.some(issue=>issue.plan_id==='NAMED-CONFLICT'&&issue.reason==='conflicting_plan_order_product_id'));
  assert.equal(hash(),before);
  d.exec("UPDATE production_plans SET status='closed' WHERE id='NAMED-GOOD'");
  const unknown=await readPlanKpis(adapter,selected);
  assert.deepEqual([unknown.plan_count,unknown.target,unknown.produced,unknown.produced_in_period,unknown.scrap,unknown.today_produced],[0,null,null,null,null,null]);
  assert.equal(unknown.overdue.target,null);
  assert.equal(unknown.cohort_complete,false);
  assert.equal((await readPlanKpis(adapter,scope('product_id=OTHER-PRODUCT'))).plans.some(plan=>plan.id==='NAMED-CONFLICT'),true,'existing ID-filter authority remains available');
 }finally{
  d.exec("DELETE FROM workflow_records WHERE plan_id LIKE 'NAMED-%';DELETE FROM production_orders WHERE id='NAMED-ORDER';DELETE FROM production_plans WHERE id LIKE 'NAMED-%'");
 }
});
