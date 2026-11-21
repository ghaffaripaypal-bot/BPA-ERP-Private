import test from 'node:test';
import assert from 'node:assert/strict';
import {assemblyRuntimeFixture} from './fixtures/assembly-module-runtime-api.mjs';
import {buildMonthlyProductionReport} from '../app/lib/monthly-production-report.mjs';

test('monthly closing exposes assembly healthy and part scrap as their own fields, not as declared production', async t => {
  const f = assemblyRuntimeFixture();
  t.after(() => f.close());
  f.sql.exec("INSERT INTO module_records(id,work_date,operator_name,shift,module_name,product_name,work_order,total_count,healthy_count,scrap_count,record_mode,start_time,end_time,actual_minutes) VALUES('ASM-1','1405/08/14','آزمون','1','مونتاژ پوشر','استپلر 60P','',12,10,2,'statistics_only','08:00','09:00',60)");
  const report = await buildMonthlyProductionReport(f.db, 'آبان 1405');
  const row = report.rows.find(r => r.productName === 'استپلر 60P');
  assert.ok(row);
  assert.equal(row.production, 0);
  assert.equal(row.moduleHealthy, 10);
  assert.equal(row.modulePartScrap, 2);
  assert.equal(row.recordCounts.modules, 1);
  assert.equal(report.totals.moduleHealthy, 10);
  assert.equal(report.totals.modulePartScrap, 2);
});
