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
globalThis.__planLotPreserve = {
  db,
  user: () => user,
  permission: () => { if (!allowed) throw Error('ROLE_PERMISSION_DENIED'); },
};

let source = readFileSync(new URL('app/api/production-plans/route.ts', root), 'utf8');
source = source
  .replace(/["'](?:\.\.\/)+db(?:\/runtime-schema)?["']/g, JSON.stringify(url(
    'export {runtimeSchemaErrorMessage} from ' + JSON.stringify(new URL('tests/helpers/runtime-schema-errors.mjs', root).href) + ';' +
    'export const getD1=()=>globalThis.__planLotPreserve.db;export const getRuntimeD1=getD1;'
  )))
  .replace(/["'](?:\.\.\/)+db\/auth["']/g, JSON.stringify(url(
    'export const requireSessionUser=async()=>globalThis.__planLotPreserve.user();' +
    'export const requireRolePermission=async()=>globalThis.__planLotPreserve.permission();' +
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

test('updating an active plan keeps the existing lot number', async () => {
  setup();
  sql.exec(`INSERT INTO production_plans (
    id, plan_code, plan_batch_code, plan_month, product_name, product_id, bom_revision_id, bom_revision_no,
    target_count, start_date, due_date, lot_number, priority, status, notes, created_by_user_id, created_by_name
  ) VALUES (
    'PLAN-LOT-1', 'AP0507-01', 'AP0507', 'مهر 1405', 'الف', 'SYN-A', '', 0,
    100, '2026-09-23', '2026-10-22', 'LOT-KEEP-9', 'normal', 'active', 'یادداشت اولیه', 'usr-milad-zamani', 'میلاد زمانی'
  )`);
  const response = await post({
    action: 'update',
    planId: 'PLAN-LOT-1',
    targetCount: 120,
    startDate: '2026-09-23',
    dueDate: '2026-10-22',
    priority: 'high',
    notes: 'اصلاح تعداد',
  });
  assert.equal(response.status, 200, await response.clone().text());
  const body = await response.json();
  assert.equal(body.plan.lotNumber, 'LOT-KEEP-9');
  assert.equal(body.plan.targetCount, 120);
  assert.equal(body.plan.priority, 'high');
  assert.equal(sql.prepare('SELECT lot_number FROM production_plans WHERE id=?').get('PLAN-LOT-1').lot_number, 'LOT-KEEP-9');
});

test('updating a plan can replace the lot when a new lot is sent', async () => {
  setup();
  sql.exec(`INSERT INTO production_plans (
    id, plan_code, plan_batch_code, plan_month, product_name, product_id, bom_revision_id, bom_revision_no,
    target_count, start_date, due_date, lot_number, priority, status, notes, created_by_user_id, created_by_name
  ) VALUES (
    'PLAN-LOT-2', 'AP0507-02', 'AP0507', 'مهر 1405', 'الف', 'SYN-A', '', 0,
    100, '2026-09-23', '2026-10-22', 'LOT-OLD', 'normal', 'active', '', 'usr-milad-zamani', 'میلاد زمانی'
  )`);
  const response = await post({
    action: 'update',
    planId: 'PLAN-LOT-2',
    targetCount: 100,
    startDate: '2026-09-23',
    dueDate: '2026-10-22',
    lotNumber: 'LOT-NEW',
  });
  assert.equal(response.status, 200, await response.clone().text());
  const body = await response.json();
  assert.equal(body.plan.lotNumber, 'LOT-NEW');
});