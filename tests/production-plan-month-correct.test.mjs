import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
import ts from 'typescript';

const root = new URL('../', import.meta.url);
const url = (s) => 'data:text/javascript;base64,' + Buffer.from(s).toString('base64');
let sql, user, allowed;
const db = {
  prepare(q) {
    let args = [];
    return {
      q,
      bind(...a) { args = a; return this; },
      async all() { return { results: sql.prepare(q).all(...args) }; },
      async first() { return sql.prepare(q).get(...args) || null; },
      async run() { return { meta: { changes: sql.prepare(q).run(...args).changes } }; },
    };
  },
  async batch(st) {
    sql.exec('BEGIN');
    try {
      const r = [];
      for (const s of st) r.push(await s.run());
      sql.exec('COMMIT');
      return r;
    } catch (e) {
      sql.exec('ROLLBACK');
      throw e;
    }
  },
};
globalThis.__planMonthCorrect = {
  db,
  user: () => user,
  permission: () => { if (!allowed) throw Error('ROLE_PERMISSION_DENIED'); },
};

let source = readFileSync(new URL('app/api/production-plans/route.ts', root), 'utf8');
source = source
  .replace(/["'](?:\.\.\/)+db(?:\/runtime-schema)?["']/g, JSON.stringify(url(
    'export {runtimeSchemaErrorMessage} from ' + JSON.stringify(new URL('tests/helpers/runtime-schema-errors.mjs', root).href) + ';' +
    'export const getD1=()=>globalThis.__planMonthCorrect.db;export const getRuntimeD1=getD1;'
  )))
  .replace(/["'](?:\.\.\/)+db\/auth["']/g, JSON.stringify(url(
    'export const requireSessionUser=async()=>globalThis.__planMonthCorrect.user();' +
    'export const requireRolePermission=async()=>globalThis.__planMonthCorrect.permission();' +
    'export const isProductionPlanner=()=>true;export const canViewProductionData=()=>true;'
  )))
  .replace(/["'](?:\.\.\/)+db\/audit["']/g, JSON.stringify(url('export const writeAudit=async()=>{};')))
  .replace(/["']((?:\.\.\/)+lib\/[^"']+\.mjs)["']/g, (_, r) => JSON.stringify(new URL(r, new URL('app/api/production-plans/route.ts', root)).href));
const route = await import(url(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText));

function setup() {
  sql?.close();
  sql = new DatabaseSync(':memory:');
  for (const file of readdirSync(new URL('drizzle/', root)).filter((file) => /^\d{4}_.+\.sql$/.test(file)).sort()) {
    sql.exec(readFileSync(new URL('drizzle/' + file, root), 'utf8'));
  }
  sql.exec("INSERT INTO products(id,code,name,is_active) VALUES('SYN-A','SYN-A','الف',1)");
  user = {
    id: 'usr-milad-zamani',
    displayName: 'میلاد زمانی',
    roleTitle: 'مدیر',
    accessResolved: true,
    permissions: [
      { viewId: 'plan', canView: 1, canRecord: 1, canEdit: 1, canApprove: 1 },
      { viewId: 'plan:monthly', canView: 1, canRecord: 1, canEdit: 1, canApprove: 1 },
    ],
  };
  allowed = true;
}

const post = (p) => route.POST(new Request('http://test/api', { method: 'POST', body: JSON.stringify(p) }));

test('correcting the month of an old plan without a batch code finds the row by plan code', async () => {
  setup();
  sql.exec(`INSERT INTO production_plans (
    id, plan_code, plan_batch_code, plan_month, product_name, product_id, bom_revision_id, bom_revision_no,
    target_count, start_date, due_date, lot_number, priority, status, notes, created_by_user_id, created_by_name
  ) VALUES (
    'PLAN-OLD-1', 'AP0506-LEGACY', '', 'مهر 1405', 'الف', 'SYN-A', '', 0,
    80, '1405/06/01', '1405/06/31', 'LOT-OLD', 'normal', 'active', '', 'usr-milad-zamani', 'میلاد زمانی'
  )`);
  const missing = await post({
    action: 'correct-batch-month',
    batchCode: 'AP0506-LEGACY',
    expectedMonth: 'مهر 1405',
    planMonth: 'شهریور 1405',
    reason: 'ماه برنامه بدون کد گروه اصلاح شود',
  });
  assert.equal(missing.status, 200, await missing.clone().text());
  const body = await missing.json();
  assert.equal(body.ok, true);
  assert.equal(body.changed, 1);
  assert.equal(body.planMonth, 'شهریور 1405');
  assert.equal(sql.prepare('SELECT plan_month FROM production_plans WHERE id=?').get('PLAN-OLD-1').plan_month, 'شهریور 1405');
});

test('month correction still updates every row that shares a real batch code', async () => {
  setup();
  sql.exec(`INSERT INTO production_plans (
    id, plan_code, plan_batch_code, plan_month, product_name, product_id, bom_revision_id, bom_revision_no,
    target_count, start_date, due_date, lot_number, priority, status, notes, created_by_user_id, created_by_name
  ) VALUES
    ('PLAN-B1', 'AP0506-01', 'AP0506', 'مهر 1405', 'الف', 'SYN-A', '', 0, 80, '1405/06/01', '1405/06/31', '', 'normal', 'active', '', 'usr-milad-zamani', 'میلاد زمانی'),
    ('PLAN-B2', 'AP0506-02', 'AP0506', 'مهر 1405', 'الف', 'SYN-A', '', 0, 40, '1405/06/01', '1405/06/31', '', 'normal', 'active', '', 'usr-milad-zamani', 'میلاد زمانی')`);
  const response = await post({
    action: 'correct-batch-month',
    batchCode: 'AP0506',
    expectedMonth: 'مهر 1405',
    planMonth: 'شهریور 1405',
    reason: 'ماه دسته اصلاح شود',
  });
  assert.equal(response.status, 200, await response.clone().text());
  const months = sql.prepare('SELECT id, plan_month FROM production_plans ORDER BY id').all();
  assert.deepEqual(months.map((row) => [row.id, row.plan_month]), [['PLAN-B1', 'شهریور 1405'], ['PLAN-B2', 'شهریور 1405']]);
});
