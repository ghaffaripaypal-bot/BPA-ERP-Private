import assert from 'node:assert/strict';
import test from 'node:test';
import { shortageFixture } from './fixtures/production-plan-shortages-api.mjs';

const stock = 'warehouse_stock_overview';
const purchases = 'open_purchase_requests';
const approvals = 'my_pending_purchase_approvals';
const tasks = 'my_open_tasks';
const warehouseArgs = { warehouseCode: 'WH-SYNTHETIC', itemCode: 'PART-1' };

function fixture(t) {
  const f = shortageFixture({ itemCode: 'PART-1' });
  t.after(f.close);
  const { runErpAssistantReadTool } = f.load(new URL('../app/server/erp-read-tools.ts', import.meta.url));
  const role = 'نقش بدون مجوز برنامه';
  const grants = f.sql.prepare(`INSERT INTO role_permissions(id,role_title,view_id,can_view,can_record,can_edit,can_approve)
    VALUES(?,?,?,1,0,0,0) ON CONFLICT(role_title,view_id) DO UPDATE SET can_view=1`);
  for (const view of ['warehouse', 'warehouse:stock', 'purchase', 'dashboard', 'dashboard:tasks']) grants.run('tool-' + view, role, view);
  f.sql.exec(`INSERT INTO warehouses(id,code,name) VALUES('synthetic','WH-SYNTHETIC','انبار آزمایشی');
    INSERT INTO warehouse_user_access(id,warehouse_id,user_id,can_view) VALUES('scoped','synthetic','other',1);
    INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,unit,current_qty,lot_number)
      VALUES('scoped-stock','synthetic','C','قطعه واقعی','عدد',9,'PRIVATE-LOT'),('scoped-stock2','synthetic','C','قطعه واقعی','عدد',4,'PRIVATE-LOT2');
    INSERT INTO purchase_requests(id,request_no,status,subject,requested_by_user_id,requested_by_name,notes,created_at)
      VALUES('PUR-1','DRK-SYN-1','pending','PRIVATE-SUBJECT','other','PRIVATE-PERSON','PRIVATE-NOTES','2026-11-01 10:00:00'),
        ('PUR-2','DRK-SYN-2','under_review','PRIVATE-SUBJECT','usr-abdoli','PRIVATE-PERSON','PRIVATE-NOTES','2026-11-01 11:00:00'),
        ('PUR-3','DRK-SYN-3','received','PRIVATE-SUBJECT','other','PRIVATE-PERSON','PRIVATE-NOTES','2026-11-01 12:00:00');
    INSERT INTO tasks(id,title,description,status,priority,assignee_user_id,due_date,created_by_user_id,created_by_name)
      VALUES('TASK-OWN','PRIVATE-TITLE','PRIVATE-BODY','doing','high','other','2026-11-30','usr-abdoli','PRIVATE-PERSON'),
        ('TASK-CREATED','PRIVATE-TITLE','PRIVATE-BODY','todo','normal','usr-abdoli','2026-11-30','other','PRIVATE-PERSON'),
        ('TASK-DONE','PRIVATE-TITLE','PRIVATE-BODY','done','normal','other','2026-11-30','other','PRIVATE-PERSON'),
        ('TASK-FOLLOWED','PRIVATE-TITLE','PRIVATE-BODY','todo','normal','usr-abdoli','2026-11-30','usr-abdoli','PRIVATE-PERSON');
    INSERT INTO task_followers(task_id,user_id,added_by_user_id) VALUES('TASK-FOLLOWED','other','usr-abdoli');`);
  return { ...f, runErpAssistantReadTool, call: (name, args = {}, session = 'SYN-other') => runErpAssistantReadTool(f.request('/assistant', session), { name, args }) };
}

const changes = sql => sql.prepare('SELECT total_changes() n').get().n;
function checked(result, name, sourceView) {
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.equal(result.tool, name);
  const url = new URL(result.source.href, 'https://local.invalid');
  assert.equal(url.origin, 'https://local.invalid');
  assert.equal(url.searchParams.get('view'), sourceView);
  assert.equal(new Date(result.source.readAt).toISOString(), result.source.readAt);
  assert.doesNotMatch(JSON.stringify(result), /PRIVATE|SYN-other/);
  return result.data;
}

const error = (result, code) => {
  assert.equal(result.ok, false, JSON.stringify(result));
  assert.equal(result.error.code, code);
  assert.equal(result.data, undefined);
};

test('warehouse tool limits stock to an exact currently allowed warehouse, item and unit', async t => {
  const f = fixture(t);
  const before = changes(f.sql);
  const result = await f.call(stock, warehouseArgs);
  const data = checked(result, stock, 'warehouse');
  assert.equal(data.onHand, 13);
  assert.equal(data.unit, 'عدد');
  assert.equal(data.warehouseCode, 'WH-SYNTHETIC');
  assert.equal(data.itemCode, 'PART-1');
  assert.equal(changes(f.sql), before);
  error(await f.call(stock, { ...warehouseArgs, warehouseCode: 'WH-CLEAN' }), 'ACCESS_DENIED');
  assert.equal(checked(await f.call(stock, { ...warehouseArgs, itemCode: 'PART' }), stock, 'warehouse').onHand, null);
  f.sql.exec(`UPDATE inventory_items SET unit='kg' WHERE id='scoped-stock'`);
  assert.equal(checked(await f.call(stock, warehouseArgs), stock, 'warehouse').onHand, null);
  f.sql.exec(`DELETE FROM warehouse_user_access WHERE id='scoped'`);
  error(await f.call(stock, warehouseArgs), 'ACCESS_DENIED');
});

test('open purchases use current canonical purchase row scope and bound the minimal projection', async t => {
  const f = fixture(t);
  const before = changes(f.sql);
  const data = checked(await f.call(purchases), purchases, 'purchase');
  assert.deepEqual(data.requests.map(row => row.requestNo), ['DRK-SYN-1']);
  assert.equal(data.requests[0].createdAt, '2026-11-01T10:00:00.000Z');
  assert.equal(changes(f.sql), before);
  const insert = f.sql.prepare(`INSERT INTO purchase_requests (id,request_no,subject,requested_by_user_id,requested_by_name)
    VALUES(?,?,'PRIVATE-SUBJECT','other','PRIVATE-PERSON')`);
  for (let i = 0; i < 25; i++) insert.run('PUR-B-' + i, 'DRK-B-' + i);
  const bounded = checked(await f.call(purchases), purchases, 'purchase');
  assert.equal(bounded.requests.length, 10);
  assert.equal(bounded.hasMore, true);
  f.sql.exec(`INSERT INTO user_permission_overrides(user_id,view_id,can_view,can_record,can_edit,can_approve,updated_by_user_id)
    VALUES('other','purchase',0,0,0,0,'usr-milad-zamani')`);
  error(await f.call(purchases), 'ACCESS_DENIED');
});

test('pending approval tool requires the currently assigned decision audience and excludes other workflow stages', async t => {
  const f = fixture(t);
  error(await f.call(approvals), 'ACCESS_DENIED');
  const before = changes(f.sql);
  const data = checked(await f.call(approvals, {}, 'SYN-owner'), approvals, 'purchase');
  assert.deepEqual(data.requests.map(row => row.requestNo), ['DRK-SYN-2', 'DRK-SYN-1']);
  assert.equal(changes(f.sql), before);
  f.sql.exec(`INSERT INTO user_permission_overrides(user_id,view_id,can_view,can_record,can_edit,can_approve,updated_by_user_id)
    VALUES('usr-milad-zamani','purchase:decision',0,0,0,0,'usr-milad-zamani')`);
  error(await f.call(approvals, {}, 'SYN-owner'), 'ACCESS_DENIED');
  f.sql.exec(`UPDATE factory_users SET is_active=0 WHERE id='usr-milad-zamani'`);
  error(await f.call(approvals, {}, 'SYN-owner'), 'AUTH_REQUIRED');
});

test('task tool uses current own assignment and excludes descriptions, titles, followers and completed tasks', async t => {
  const f = fixture(t);
  const before = changes(f.sql);
  const data = checked(await f.call(tasks), tasks, 'tasks');
  assert.deepEqual(data.tasks.map(row => row.taskId), ['TASK-OWN']);
  assert.equal(data.tasks[0].href, '/?view=tasks&taskId=TASK-OWN');
  assert.equal(data.tasks[0].dueDate, '2026-11-30');
  assert.equal(data.total, 1);
  assert.equal(changes(f.sql), before);
  f.sql.exec(`INSERT INTO personnel(id,personnel_no,full_name,department,job_title,is_active)
      VALUES('P-SYN','P-SYN','PRIVATE-PERSON','PRIVATE-DEPARTMENT','PRIVATE-JOB',1);
    INSERT INTO daily_report_penalty_links(user_id,personnel_id,source) VALUES('other','P-SYN','synthetic');
    INSERT INTO hr_positions(id,title) VALUES('POS-SYN','PRIVATE-POSITION');
    INSERT INTO hr_position_assignments(id,position_id,personnel_id) VALUES('ASSIGN-SYN','POS-SYN','P-SYN');
    UPDATE tasks SET assignee_user_id='',assignee_position_id='POS-SYN' WHERE id='TASK-OWN'`);
  assert.equal(checked(await f.call(tasks), tasks, 'tasks').total, 1);
  f.sql.exec(`UPDATE hr_position_assignments SET ends_at='2026-11-01' WHERE id='ASSIGN-SYN'`);
  assert.deepEqual(checked(await f.call(tasks), tasks, 'tasks').tasks, []);
  f.sql.exec(`UPDATE role_permissions SET can_view=0 WHERE id='tool-dashboard:tasks'`);
  error(await f.call(tasks), 'ACCESS_DENIED');
});

test('new tools reject caller-controlled URLs and identity, and require the real session', async t => {
  const f = fixture(t);
  for (const [name, args] of [[stock, warehouseArgs], [purchases, {}], [approvals, {}], [tasks, {}]]) {
    error(await f.call(name, { ...args, path: '/api/finance', userId: 'usr-milad-zamani' }), 'INVALID_ARGUMENTS');
    error(await f.call(name, args, ''), 'AUTH_REQUIRED');
  }
  error(await f.call(stock, { ...warehouseArgs, warehouseCode: 'WH-SYNTHETIC&scope=all' }), 'INVALID_ARGUMENTS');
  error(await f.call(stock, { ...warehouseArgs, itemCode: 'PART-ß' }), 'INVALID_ARGUMENTS');
});
