import assert from 'node:assert/strict';
import test from 'node:test';
import {shortageFixture} from './fixtures/production-plan-shortages-api.mjs';

const weekly = 'injection_weekly_holds';
const monthly = 'monthly_production_shortages';
const begin = '۱۴۰۵/۰۹/۱۴';
const month = 'آذر ۱۴۰۵';

function fixture(t) {
  const f = shortageFixture({itemCode:'ET014'});
  t.after(f.close);
  const {runErpReadTool} = f.load(new URL('../app/server/erp-read-tools.ts', import.meta.url));
  const bind = (name, args, session = 'SYN-planner') =>
    runErpReadTool(f.request('/assistant', session), {name, args});
  return {...f, call: bind, runErpReadTool};
}

const operationalRead = /FROM\s+(?:production_plans|production_orders|inventory_items|warehouses)|injection_changeover_times/i;
const stableSource = result => {
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.deepEqual(Object.keys(result.source).sort(), ['href', 'label', 'readAt']);
  assert.ok(result.source.href.startsWith('/?'));
  assert.equal(new URL(result.source.href, 'https://local.invalid').origin, 'https://local.invalid');
  assert.equal(new Date(result.source.readAt).toISOString(), result.source.readAt);
};
const changes = f => f.sql.prepare('SELECT total_changes() AS n').get().n;
function error(code, result) {
  assert.equal(result.ok, false, JSON.stringify(result));
  assert.equal(result.error.code, code);
  assert.equal(typeof result.error.message, 'string');
  assert.equal(result.data, undefined);
  assert.equal(result.source, undefined);
}

function seedWeekly(f) {
  f.sql.exec("UPDATE inventory_items SET current_qty=5,lot_number='PRIVATE-LOT' WHERE id='S'; UPDATE production_plans SET plan_month='آذر ۱۴۰۵' WHERE id='PLAN';");
  f.sql.exec("INSERT INTO role_permissions(id,role_title,view_id,can_view,can_record,can_edit,can_approve) VALUES('INJ-ROOT','مسئول برنامه‌ریزی','injection-plan',1,1,0,0),('INJ-STAGE','مسئول برنامه‌ریزی','injection-plan:shortage',1,0,0,0) ON CONFLICT(role_title,view_id) DO UPDATE SET can_view=excluded.can_view,can_record=excluded.can_record");
}

function seedMonthly(f) {
  f.sql.exec("UPDATE production_plans SET plan_code='AP0509-R1',plan_batch_code='AP0509',plan_month='آذر ۱۴۰۵',target_count=100,bom_revision_id='',bom_revision_no=0,notes='PRIVATE-NOTE',lot_number='PRIVATE-LOT',created_by_name='PRIVATE-AUTHOR' WHERE id='PLAN'");
  const add=f.sql.prepare("INSERT INTO production_plans(id,plan_code,plan_batch_code,plan_month,product_id,product_name,target_count,start_date,due_date,created_by_user_id,created_by_name) VALUES(?,?,?,?,'P','Synthetic product',20,'1405/09/01','1405/09/02','test','test')");
  add.run('SYN-MATCH','AP0509-R2','AP0509','1405/09');
  add.run('SYN-NEAR','AP0509-2-R1','AP0509-2','آذر 1405');
  add.run('SYN-OTHER','AP0508-R1','AP0508','آبان 1405');
  add.run('SYN-SINGLE','AP-TEST','','آذر 1405');
}

test('only named tools and closed argument shapes are accepted without looking up operational data', async t=>{
  const f = fixture(t);
  const request = f.request('/assistant?path=/api/private');
  for (const name of ['__proto__', 'constructor', 'purchase_mutate', 'https://example.invalid']) {
    error('TOOL_NOT_ALLOWED', await f.runErpReadTool(request, {name, args: {}}));
  }
  for (const call of [
    null, [], {name:monthly}, {name:monthly,args:[]}, {name:monthly,args:{month}, userId:'usr-milad-zamani'},
    {name:monthly,args:{month,planCode:'AP0509'}}, {name:monthly,args:{planCode:'AP0509&previewPlanId=other'}},
    {name:monthly,args:{month:'1405/13'}}, {name:monthly,args:{month:'1405/09/14'}},
    {name:weekly,args:{weekDate:'2026-02-30'}}, {name:weekly,args:{weekDate:'1405/12/31'}},
    {name:weekly,args:{weekDate:begin,month:'invalid'}}, {name:weekly,args:{weekDate:begin,warehouseId:'PRIVATE'}},
    Object.assign(Object.create({name:weekly}),{args:{weekDate:begin},extra:true}),
    {name:monthly,args:Object.assign(Object.create({planCode:'AP0509'}),{extra:true})},
  ]) error('INVALID_ARGUMENTS', await f.runErpReadTool(request, call));
  assert.equal(f.queries.some(q=>operationalRead.test(q)), false);
});

test('a real current session is mandatory and caller-supplied identity and authorization do not replace it',async t=>{
  const f = fixture(t);
  f.sql.exec("INSERT INTO app_sessions(id,user_id,expires_at,revoked_at) VALUES('SYN-expired','usr-abdoli','2000-01-01',''),('SYN-revoked','usr-abdoli','2099-01-01','2026-01-01')");
  const forged = new Request('https://unused.invalid/?userId=usr-milad-zamani', {
    headers:{authorization:'Bearer synthetic',cookie:'other_cookie=private','x-user-id':'usr-milad-zamani'},
  });
  for (const [tool, args] of [[weekly,{weekDate:begin}],[monthly,{month}]]) {
    error('AUTH_REQUIRED', await f.runErpReadTool(forged, {name:tool, args}));
    error('AUTH_REQUIRED', await f.call(tool, args, 'SYN-expired'));
    error('AUTH_REQUIRED', await f.call(tool, args, 'SYN-revoked'));
    error('ACCESS_DENIED', await f.call(tool, args, 'SYN-other'));
  }
  assert.equal(f.queries.some(q=>operationalRead.test(q)), false);
});

test('weekly output matches actual suggestion scope and emits only hold facts and source time',async t=>{
  const f = fixture(t);
  seedWeekly(f);
  const handler = f.load(new URL('../app/api/injection-weekly-plans/route.ts', import.meta.url));
  const real = await handler.GET(f.request('/api/injection-weekly-plans?suggestion=1405%2F09%2F14&planningMonth=1405%2F09', 'SYN-planner'));
  assert.equal(real.status, 200, await real.clone().text());
  const raw = await real.json();
  assert.equal(raw.held[0].reasonCode, 'mold-unavailable');
  const before = changes(f);
  const result = await f.call(weekly, {weekDate:begin, month});
  stableSource(result);
  assert.equal(result.tool, weekly);
  assert.equal(new URL(result.source.href, 'https://local.invalid').searchParams.get('planning'), 'suggestion');
  assert.deepEqual(result.data, {
    weekStart: raw.weekStart, weekEnd: raw.weekEnd, scheduledRows: raw.rows.length, totalHeld: raw.held.length,
    held: raw.held.map(({orderCode,partName,quantity,reasonCode,reason})=>({orderCode,partName,quantity,reasonCode,reason})),
    truncated: false,
  });
  assert.doesNotMatch(JSON.stringify(result), /coverage|revision|sourceOrderId|PRIVATE-LOT|SYN-planner/);
  assert.equal(changes(f), before);
});

test('weekly tool omits individual warehouse coverage with and without a warehouse ACL',async t=>{
  const f = fixture(t);
  seedWeekly(f);
  const handler = f.load(new URL('../app/api/injection-weekly-plans/route.ts', import.meta.url));
  const raw = async () => (await (await handler.GET(f.request('/api/injection-weekly-plans?suggestion=1405%2F09%2F14', 'SYN-planner'))).json()).held;
  const before = await f.call(weekly, {weekDate:begin});
  stableSource(before);
  assert.ok((await raw()).some(row=>row.coverage.some(cell=>cell.warehouseCode==='')));
  f.sql.exec("INSERT INTO role_permissions(id,role_title,view_id,can_view,can_record,can_edit,can_approve) VALUES('WAREHOUSE-R','مسئول برنامه‌ریزی','warehouse',1,0,0,0) ON CONFLICT(role_title,view_id) DO UPDATE SET can_view=1; INSERT INTO warehouse_user_access(id,warehouse_id,user_id,can_view) VALUES('PILOT-WH','clean','usr-abdoli',1)");
  assert.ok((await raw()).some(row=>row.coverage.some(cell=>cell.warehouseCode==='WH-CLEAN')));
  assert.deepEqual((await f.call(weekly, {weekDate:begin})).data, before.data);
  f.sql.exec("DELETE FROM warehouse_user_access WHERE id='PILOT-WH'");
  assert.ok((await raw()).every(row=>row.coverage.every(cell=>cell.warehouseCode!== 'WH-CLEAN')));
  assert.deepEqual((await f.call(weekly, {weekDate:begin})).data, before.data);
});

test('weekly and monthly tools reauthorize each call against current role and workflow grants',async t=>{
  const f = fixture(t);
  seedWeekly(f);
  assert.equal((await f.call(weekly, {weekDate:begin})).ok, true);
  assert.equal((await f.call(monthly, {planCode:'AP-TEST'})).ok, true);
  f.sql.exec("UPDATE role_permissions SET can_view=0 WHERE role_title='مسئول برنامه‌ریزی' AND view_id='injection-plan:shortage'");
  f.queries.length = 0;
  error('ACCESS_DENIED', await f.call(weekly, {weekDate:begin}));
  assert.equal(f.queries.some(q=>operationalRead.test(q)), false);
  f.sql.exec("UPDATE role_permissions SET can_view=0 WHERE role_title='مسئول برنامه‌ریزی' AND view_id='material-needs'");
  f.queries.length = 0;
  error('ACCESS_DENIED', await f.call(monthly, {planCode:'AP-TEST'}));
  assert.equal(f.queries.some(q=>operationalRead.test(q)), false);
});

test('monthly tool returns exact batch and month quantities and safe reasons from the same projection',async t=>{
  const f = fixture(t);
  seedMonthly(f);
  const before = changes(f);
  const raw = await (await f.get('SYN-planner')).json();
  assert.deepEqual(Object.keys(raw.plans[0]).sort(), ['complete', 'documentedOnly', 'estimatedBomRevisionNo', 'issues', 'lines', 'planId', 'sources']);
  const publicCall = await f.route.GET(f.request('/api/production-plan-shortages?planCode=AP0509&month=1405/09', 'SYN-planner'));
  assert.deepEqual(await publicCall.json(), raw, 'tool-only projection is absent from public query handling');
  const result = await f.call(monthly, {planCode:'ap۰۵۰۹'});
  stableSource(result);
  assert.equal(result.tool, monthly);
  assert.equal(result.source.href, '/?view=plan');
  assert.equal(result.data.totalPlans, 2);
  assert.equal(result.data.incompletePlans, 2);
  assert.deepEqual(result.data.plans.map(p=>p.planCode), ['AP0509-R1','AP0509-R2']);
  const first = result.data.plans[0];
  assert.deepEqual(Object.keys(first).sort(), [
    'batchCode','complete','documentedOnly','month','planCode','productName','reasons','shortageItems','targetCount','uncertainItems',
  ]);
  assert.equal(first.batchCode, 'AP0509');
  assert.equal(first.month, '1405/09');
  assert.equal(first.targetCount, 100);
  assert.equal(first.documentedOnly, raw.plans[0].documentedOnly);
  assert.equal(first.uncertainItems, raw.plans[0].lines.filter(line=>line.shortage===null).length);
  assert.ok(first.reasons.some(reason=>reason.code==='current-bom-estimate'));
  assert.doesNotMatch(JSON.stringify(result), /PRIVATE-|SYN-MATCH|AP0509-2|planId|catalogItemId|warehouse|allocated|reserved|stock/);
  const byMonth = await f.call(monthly, {month:'۱۴۰۵/۰۹'});
  assert.equal(byMonth.data.totalPlans, 4);
  assert.equal(new URL(byMonth.source.href,'https://local.invalid').searchParams.get('planningMonth'), '1405/09');
  assert.equal((await f.call(monthly, {planCode:'AP-TEST'})).data.totalPlans, 1);
  assert.equal((await f.call(monthly, {planCode:'AP050'})).data.totalPlans, 0);
  assert.equal(changes(f), before);
});

test('a monthly plan code or month changing before the authorization recheck fails closed',async t=>{
  const f = fixture(t);
  seedMonthly(f);
  let called = false;
  f.beforeRecheck(()=>{
    called = true;
    f.sql.exec("UPDATE production_plans SET plan_batch_code='AP0509-3' WHERE id='PLAN'");
  });
  error('DATA_CHANGED', await f.call(monthly, {planCode:'AP0509'}));
  assert.equal(called, true);
});

test('data volume is capped with accurate totals, and unavailable ERP errors are normalized',async t=>{
  const f = fixture(t);
  seedMonthly(f);
  const insert = f.sql.prepare("INSERT INTO production_plans(id,plan_code,plan_batch_code,plan_month,product_id,product_name,target_count,start_date,due_date,created_by_user_id,created_by_name) VALUES(?,?,'AP0509','آذر 1405','P','Synthetic product',1,'1405/09/01','1405/09/02','test','test')");
  for(let index=0;index<22;index++) insert.run('CAP-'+index,'CAP-'+index);
  const capped = await f.call(monthly, {planCode:'AP0509'});
  assert.equal(capped.data.totalPlans, 24);
  assert.equal(capped.data.plans.length, 20);
  assert.equal(capped.data.truncated, true);
  f.sql.exec('DROP TABLE production_plans');
  const unavailable = await f.call(monthly, {planCode:'AP0509'});
  error('ERP_UNAVAILABLE', unavailable);
  assert.doesNotMatch(JSON.stringify(unavailable), /production_plans|RUNTIME_SCHEMA_MISSING|SQLite/);
});
