import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import os from 'node:os';
import path from 'node:path';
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
