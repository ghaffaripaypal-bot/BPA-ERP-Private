import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {createRequire} from 'node:module';
import os from 'node:os';
import path from 'node:path';
import ts from 'typescript';
import {parsePlanScope,readPlanKpis,readUnlinkedPeriodProduction} from '../app/lib/report-plan-scope.mjs';

function memory(){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'bpa-047-rep-'));
  const db=new DatabaseSync(path.join(dir,'f.sqlite'));
  test.after(()=>{db.close();fs.rmSync(dir,{recursive:true,force:true});});
  db.exec(fs.readFileSync(new URL('../drizzle/0050_record_operation_details.sql',import.meta.url),'utf8'));
  db.exec(`CREATE TABLE production_plans(id TEXT PRIMARY KEY,plan_code TEXT,plan_month TEXT,status TEXT,target_count REAL,bom_revision_id TEXT,product_name TEXT,product_id TEXT);
    CREATE TABLE bom_revisions(id TEXT PRIMARY KEY,product_id TEXT);
    CREATE TABLE products(id TEXT PRIMARY KEY,name TEXT);
    CREATE TABLE production_orders(id TEXT PRIMARY KEY,plan_id TEXT,bom_revision_id TEXT,status TEXT);
    CREATE TABLE workflow_records(id TEXT PRIMARY KEY,plan_id TEXT,form_type TEXT,result TEXT,work_date TEXT,accepted_count REAL,repaired_count REAL,scrap_count INTEGER DEFAULT 0,product_name TEXT,record_mode TEXT);
    CREATE TABLE module_records(id TEXT PRIMARY KEY,product_name TEXT,work_date TEXT,healthy_count INTEGER,scrap_count INTEGER);
    INSERT INTO products VALUES('STAPLER','استپلر 60P');
    INSERT INTO bom_revisions VALUES('BOM-S','STAPLER');
    INSERT INTO production_plans VALUES('PLAN-S','AP-S','آبان 1405','active',1000,'BOM-S','استپلر 60P','STAPLER');`);
  const adapter={prepare(sql){return {bind(...args){const st=db.prepare(sql);return {first:async()=>st.get(...args),all:async()=>({results:st.all(...args)})};}};}};
  return {db,adapter};
}

const scope=()=>parsePlanScope(new URLSearchParams('period=1405/08'),new Date('2026-11-21T12:00:00+03:30'));

async function getPeriodReport(adapter,productId='STAPLER',productName){
  const route=new URL('../app/api/production-kpis/route.ts',import.meta.url);
  const require=createRequire(route),mod={exports:{}};
  const user={id:'usr-milad-zamani',roleTitle:'مدیر کارخانه',permissions:[{viewId:'plan',canView:1},{viewId:'plan:monthly',canView:1}]};
  const code=ts.transpileModule(fs.readFileSync(route,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText;
  new Function('require','module','exports',code)(name=>{
    if(name==='../../../db')return {getD1:()=>adapter};
    if(name==='../../../db/auth')return {requireSessionUser:async()=>user,canViewProductionData:()=>true};
    return require(name);
  },mod,mod.exports);
  const query=new URLSearchParams({period:'1405/08',...(productId?{product_id:productId}:productName?{product_name:productName}:{})});
  const response=await mod.exports.GET(new Request('https://local/api/production-kpis?'+query));
  assert.equal(response.status,200);
  return response.json();
}

test('plan KPIs stay at zero when only independent statistics exist, but period statistics expose those counts',async()=>{
  const {db,adapter}=memory();
  db.prepare("INSERT INTO workflow_records(id,plan_id,form_type,result,work_date,accepted_count,repaired_count,product_name,record_mode) VALUES('STAT','','production','statistics_recorded','1405/08/10',40,0,'استپلر 60P','statistics')").run();
  db.prepare("INSERT INTO record_operation_details(record_id,record_type,details_json) VALUES('STAT','production',?)").run(JSON.stringify({productId:'STAPLER'}));
  db.prepare("INSERT INTO module_records VALUES('MOD','استپلر 60P','1405/08/11',25,2)").run();
  db.prepare("INSERT INTO module_records VALUES('VOID','استپلر 60P','1405/08/11',100,5)").run();
  db.prepare("INSERT INTO record_operation_details(record_id,record_type,details_json) VALUES('VOID','module',?)").run(JSON.stringify({moduleCancellation:{status:'cancelled'}}));
  const kpis=await readPlanKpis(adapter,scope());
  assert.equal(kpis.produced,0);
  assert.equal(kpis.produced_in_period,0);
  const period=await readUnlinkedPeriodProduction(adapter,scope());
  assert.equal(period.produced,40);
  assert.equal(period.record_count,1);
  assert.equal(period.module_healthy,25);
  assert.equal(period.module_record_count,1);
  assert.equal(period.complete,true);
});

test('unlinked statistics outside the month or for another product are excluded',async()=>{
  const {db,adapter}=memory();
  db.exec("INSERT INTO workflow_records(id,plan_id,form_type,result,work_date,accepted_count,repaired_count,product_name,record_mode) VALUES('OLD','','production','statistics_recorded','1405/07/29',9,0,'استپلر 60P','statistics');");
  db.exec("INSERT INTO workflow_records(id,plan_id,form_type,result,work_date,accepted_count,repaired_count,product_name,record_mode) VALUES('OTHER','','production','statistics_recorded','1405/08/10',7,0,'فورسپس','statistics');");
  db.exec("INSERT INTO module_records VALUES('OTHER-M','فورسپس','1405/08/11',3,0);");
  const period=await readUnlinkedPeriodProduction(adapter,parsePlanScope(new URLSearchParams('period=1405/08&product_id=STAPLER'),new Date('2026-11-21T12:00:00+03:30')));
  assert.equal(period.produced,0);
  assert.equal(period.module_healthy,0);
  assert.equal(period.record_count,0);
});

test('period API filters same-name production by stable identity and preserves the all-products count',async()=>{
  const {db,adapter}=memory();
  db.exec(`INSERT INTO products VALUES('OTHER-ID','استپلر 60P');
    INSERT INTO workflow_records VALUES
      ('A','','production','statistics_recorded','۱۴۰۵/۸/۱',10,2,0,'نام قدیمی','statistics'),
      ('B','','production','statistics_recorded','1405/08/10',40,0,0,'استپلر 60P','statistics'),
      ('B-BAD','','production','statistics_recorded','invalid',5,0,0,'استپلر 60P','statistics');
    INSERT INTO record_operation_details(record_id,record_type,details_json) VALUES
      ('A','production','{"productId":"STAPLER"}'),('B','production','{"productId":"OTHER-ID"}'),('B-BAD','production','{"productId":"OTHER-ID"}');`);
  const selected=await getPeriodReport(adapter);
  assert.deepEqual(selected.unlinked_period_production,{produced:12,record_count:1,module_healthy:0,module_record_count:0,complete:true});
  assert.equal(selected.produced,0);
  assert.deepEqual((await getPeriodReport(adapter,'','استپلر 60P')).unlinked_period_production,selected.unlinked_period_production);
  const all=await getPeriodReport(adapter,'');
  assert.equal(all.unlinked_period_production.produced,52);
  assert.equal(all.unlinked_period_production.complete,false);
});

test('named period scope cannot fall back to all products when its plan lineage is ambiguous',async()=>{
  const {db,adapter}=memory();
  db.exec(`INSERT INTO products VALUES('OTHER-ID','استپلر 60P');
    INSERT INTO bom_revisions VALUES('BOM-B','OTHER-ID');
    INSERT INTO production_plans VALUES('PLAN-B','AP-B','آبان 1405','active',1000,'BOM-B','استپلر 60P','OTHER-ID');
    INSERT INTO workflow_records VALUES ('B','','production','statistics_recorded','1405/08/10',40,0,0,'استپلر 60P','statistics');
    INSERT INTO record_operation_details(record_id,record_type,details_json) VALUES ('B','production','{"productId":"OTHER-ID"}');`);
  const report=await getPeriodReport(adapter,'','استپلر 60P');
  assert.equal(report.cohort_complete,false);
  assert.deepEqual(report.unlinked_period_production,{produced:0,record_count:0,module_healthy:0,module_record_count:0,complete:false});
});

test('unavailable independent period data leaves linked totals readable and flags the report incomplete',async()=>{
  const {adapter}=memory();
  const report=await getPeriodReport({prepare(sql){
    if(sql.includes('pragma_table_info'))throw Error('Period source unavailable');
    return adapter.prepare(sql);
  }});
  assert.equal(report.target,1000);
  assert.equal(report.cohort_complete,true);
  assert.equal(report.complete,false);
  assert.equal(report.unlinked_period_production.complete,false);
});

test('period API reports partial coverage for an invalid date on the selected product, including when no valid rows remain',async()=>{
  const {db,adapter}=memory();
  db.exec(`INSERT INTO workflow_records VALUES
      ('VALID','','production','statistics_recorded','1405/08/11',4,0,0,'استپلر 60P','statistics'),
      ('BAD','','production','statistics_recorded','1405/08/31',30,0,0,'استپلر 60P','statistics'),
      ('CANCELLED','','production','cancelled','invalid',11,0,0,'استپلر 60P','statistics');
    INSERT INTO record_operation_details(record_id,record_type,details_json) VALUES ('BAD','production','{"productId":"STAPLER"}');
    INSERT INTO module_records VALUES ('VALID-MOD','استپلر 60P','2026-11-01',6,0),('BAD-MOD','استپلر 60P','invalid',8,0);`);
  const report=await getPeriodReport(adapter);
  assert.equal(report.complete,false);
  assert.equal(report.cohort_complete,true);
  assert.deepEqual(report.unlinked_period_production,{produced:4,record_count:1,module_healthy:6,module_record_count:1,complete:false});
  db.exec("DELETE FROM workflow_records WHERE id='VALID'; DELETE FROM module_records WHERE id='VALID-MOD';");
  assert.deepEqual((await getPeriodReport(adapter)).unlinked_period_production,{produced:0,record_count:0,module_healthy:0,module_record_count:0,complete:false});
});

test('period API counts name-only history for a unique master name and marks an ambiguous match incomplete',async()=>{
  const {db,adapter}=memory();
  db.exec(`INSERT INTO workflow_records VALUES ('LEGACY','','production','statistics_recorded','1405/08/10',7,0,0,'استپلر 60P','statistics');
    INSERT INTO module_records VALUES ('LEGACY-MOD','استپلر 60P','1405/08/10',3,0);`);
  assert.deepEqual((await getPeriodReport(adapter)).unlinked_period_production,{produced:7,record_count:1,module_healthy:3,module_record_count:1,complete:true});
  db.exec("INSERT INTO products VALUES('OTHER-ID','استپلر 60P');");
  assert.deepEqual((await getPeriodReport(adapter)).unlinked_period_production,{produced:0,record_count:0,module_healthy:0,module_record_count:0,complete:false});
});
