import assert from 'node:assert/strict';
import test from 'node:test';
import {erpAssistantFixture} from './fixtures/erp-assistant-data.mjs';

test('production dialogue summarizes every authorized row in a Jalali month, separating declarations, components and QC samples', async t => {
  const f = erpAssistantFixture({});
  t.after(() => f.close());
  const load = name => f.load(new URL('../app/server/' + name + '.ts', import.meta.url));
  const {readAdditionalReportTool} = load('erp-assistant-report-tools');
  const role = f.sql.prepare("SELECT role_title FROM factory_users WHERE id='usr-milad-zamani'").get().role_title;
  const grant = f.sql.prepare('INSERT INTO role_permissions(id,role_title,view_id,can_view) VALUES (?,?,?,1) ON CONFLICT(role_title,view_id) DO UPDATE SET can_view=1');
  for (const scope of ['forms','reports']) grant.run('PS-' + scope, role, scope);
  const insert = f.sql.prepare(`INSERT INTO workflow_records (id,form_type,plan_id,plan_code,work_order_code,product_name,
    work_date,total_count,accepted_count,repaired_count,scrap_count,rejected_count,result,created_by_user_id,created_by_name)
    VALUES (?,?,'PLAN','AP-TEST','TEST',?,?,?,?,?,?,?,?,'outside','نمونه')`);
  for (let i=1;i<=12;i++) {
    insert.run('prod-'+i,'production', i % 2 ? 'محصول الف' : 'محصول ب','۱۴۰۵/۹/'+i, 11, 10, 1, 0, 0, '');
  }
  insert.run('outside','production','ماه دیگر','1405/08/30',5000,5000,0,0,0,'');
  insert.run('next','production','ماه بعد','1405/10/01',90,90,0,0,0,'');
  insert.run('cancel','production','باطل','1405/09/20',91,91,0,0,0,'cancelled');
  insert.run('inj','injection','قطعه','2026-12-03T08:00:00Z',18,15,0,3,0,'');
  insert.run('qc','qc','نمونه','1405/09/30',7,5,0,0,2,'');
  const req = new Request('http://synthetic.invalid/api/erp-assistant', {headers:{cookie:'bpa_session=SYN-owner'}});
  const read = (filters, presentation) => readAdditionalReportTool(req,'operational_report',
    {resource:'reports/production', filters},[],presentation);
  const result = await read({month:'آذر ۱۴۰۵'}, {operation:'summary'});
  assert.equal(result.output.data.count,14);
  assert.equal(result.output.data.rows.length,8);
  assert.deepEqual(result.report.access.filters,{from:'1405/09/01',to:'1405/09/30'});
  assert.equal(result.summary,result.output.data.productionSummary);
  assert.deepEqual(result.metrics.slice(0,3), [
    {label:'جمع تولید کلین‌روم',value:'۱۳۲'},
    {label:'محصول سالم کلین‌روم',value:'۱۲۰'},
    {label:'محصول تعمیری کلین‌روم',value:'۱۲'},
  ]);
  assert.deepEqual((await read({month:'1406/09'})).metrics, []);
  assert.match(result.summary,/کلین‌روم در آذر ۱۴۰۵ ۱۳۲ عدد/);
  assert.match(result.summary,/۱۲۰ عدد سالم و ۱۲ عدد تعمیری/);
  assert.match(result.summary,/محصول الف \(۶۶ عدد\)/);
  assert.match(result.summary,/محصول ب \(۶۶ عدد\)/);
  assert.match(result.summary,/۱۵ قطعهٔ سالم و ۳ قطعهٔ ضایعاتی/);
  assert.match(result.summary,/۷ نمونه.*۵ نمونه پذیرفته و ۲ نمونه رد/);
  assert.doesNotMatch(result.summary,/ردیف|ابطال|باطل|injection|production|ماه دیگر|ماه بعد/);
  assert.equal((await read({month:'1405/09'})).summary,result.summary);
  assert.match((await read({month:'1406/09'})).summary,/آذر ۱۴۰۶ هیچ ثبت/);
  await assert.rejects(read({month:'آذر',from:'1405/09/01',to:'1405/09/30'}),{code:'INVALID_ARGUMENTS'});
  const registry = load('erp-operational-registry');
  const def = registry.operationalDefinition('reports/production');
  const year = new Intl.DateTimeFormat('en-US-u-ca-persian',{year:'numeric',timeZone:'Asia/Tehran'}).formatToParts(new Date()).find(part => part.type === 'year').value;
  assert.equal(registry.operationalFilters(def,{month:'آذر'}).filters.from, year + '/09/01');
  assert.match((await read({month:'1405/09',formType:'production'},{operation:'sum',column:'acceptedCount'})).summary,/تعداد پذیرفته.*۱۲۰/);
  const acrossStages = (await read({month:'1405/09'},{operation:'sum',column:'acceptedCount'})).summary;
  assert.match(acrossStages,/تولید کلین‌روم\n.*۱۲۰/);
  assert.match(acrossStages,/تزریق\n.*۱۵/);
  assert.match(acrossStages,/کنترل کیفیت\n.*۵/);
  assert.doesNotMatch(acrossStages,/۱۴۰ /);
  await assert.rejects(read({month:'1405/13'}),{code:'INVALID_ARGUMENTS'});
});
