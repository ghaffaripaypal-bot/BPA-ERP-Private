import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { setup } from './helpers/production-supply-db.mjs';
import { permissionAllows, resolveAccess } from '../app/lib/access-policy.mjs';
import {
  applyPublisherReleaseMigrations,
  releaseMigrations,
} from '../deployment/node-host/release-migrations.mjs';

const root = new URL('../', import.meta.url);

function makeUser(id, displayName, roleTitle, scopes) {
  const permissions = resolveAccess(roleTitle, scopes, [], id);
  return { id, displayName, roleTitle, accessResolved: true, permissions };
}

const requesterUser = makeUser('usr-requester', 'درخواست‌کننده نمونه', 'کارمند اداری', [
  { viewId: 'exit-permits', canView: 1, canRecord: 1, canEdit: 0, canApprove: 0 },
]);

const otherRequesterUser = makeUser('usr-other', 'همکار دیگر', 'کارمند اداری', [
  { viewId: 'exit-permits', canView: 1, canRecord: 1, canEdit: 0, canApprove: 0 },
]);

const noAccessUser = makeUser('usr-no-access', 'کاربر بدون دسترسی', 'اپراتور', [
  { viewId: 'dashboard', canView: 1, canRecord: 0, canEdit: 0, canApprove: 0 },
]);

const warehouseUser = makeUser('usr-keeper', 'انباردار نمونه', 'انباردار کل', [
  { viewId: 'exit-permits', canView: 1, canRecord: 1, canEdit: 1, canApprove: 0 },
  { viewId: 'exit-permits:warehouse', canView: 1, canRecord: 0, canEdit: 0, canApprove: 0 },
  { viewId: 'warehouse', canView: 1, canRecord: 1, canEdit: 0, canApprove: 0 },
  { viewId: 'warehouse:out', canView: 1, canRecord: 1, canEdit: 0, canApprove: 0 },
]);

const securityUser = makeUser('usr-guard', 'نگهبان نمونه', 'نگهبانی', [
  { viewId: 'exit-permits', canView: 1, canRecord: 0, canEdit: 0, canApprove: 0 },
  { viewId: 'exit-permits:security', canView: 1, canRecord: 0, canEdit: 0, canApprove: 0 },
]);

const managementUser = makeUser('usr-manager', 'مدیر نمونه', 'ممیز جامع سامانه', [
  { viewId: 'exit-permits', canView: 1, canRecord: 1, canEdit: 1, canApprove: 1 },
  { viewId: 'exit-permits:management', canView: 1, canRecord: 0, canEdit: 0, canApprove: 0 },
  { viewId: 'master-definitions', canView: 1, canRecord: 1, canEdit: 1, canApprove: 1, canDelete: 1 },
  { viewId: 'admin', canView: 1, canRecord: 1, canEdit: 1, canApprove: 1 },
  { viewId: 'admin:system-owner', canView: 1, canRecord: 0, canEdit: 0, canApprove: 0 },
]);

function mountRoutes(d1) {
  let actor = requesterUser;
  const auth = {
    requireSessionUser: async () => actor,
    hasRolePermission: async (user, viewId, action = 'view') => permissionAllows(user, viewId, action),
  };
  const mocks = {
    'cloudflare:workers': { env: {} },
    '../../../db/auth': auth,
    '../../../db/runtime-schema': { getRuntimeD1: () => d1 },
  };
  function load(name) {
    const filename = fileURLToPath(new URL(`app/api/${name}/route.ts`, root));
    const require = createRequire(filename);
    const compiled = ts.transpileModule(readFileSync(filename, 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText;
    const exports = {};
    new Function('require', 'exports', compiled)(
      (id) => (Object.hasOwn(mocks, id) ? mocks[id] : require(id)),
      exports
    );
    return exports;
  }
  const apis = {
    permits: load('exit-permits'),
    types: load('exit-permit-types'),
  };
  return {
    as(user) {
      actor = user;
    },
    getPermits(query = '') {
      return apis.permits.GET(new Request(`https://erp.test/api/exit-permits${query}`));
    },
    postPermits(body, key = crypto.randomUUID()) {
      return apis.permits.POST(
        new Request('https://erp.test/api/exit-permits', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'Idempotency-Key': key },
          body: JSON.stringify(body),
        })
      );
    },
    getTypes(query = '') {
      return apis.types.GET(new Request(`https://erp.test/api/exit-permit-types${query}`));
    },
    postTypes(body) {
      return apis.types.POST(
        new Request('https://erp.test/api/exit-permit-types', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        })
      );
    },
  };
}

async function expectJson(response, expectedStatus) {
  const data = await response.json();
  assert.equal(response.status, expectedStatus, JSON.stringify(data));
  return data;
}

function seedWarehouseStock(sql) {
  sql.exec(`
    INSERT INTO warehouses(id, code, name, keeper_user_id, keeper_name, is_active)
    VALUES ('wh-main', 'WH-FP', 'انبار محصول نهایی', 'usr-keeper', 'انباردار نمونه', 1);
    INSERT INTO inventory_catalog(id, code, name, base_unit, is_active)
    VALUES ('cat-trocar', 'FG-TR10', 'تروکار ۱۰ دوقلو', 'عدد', 1),
           ('cat-mold', 'TOOL-M1', 'قالب تست آزمایشی', 'عدد', 1);
    INSERT INTO inventory_items(id, warehouse_id, catalog_item_id, item_name, unit, current_qty, lot_number)
    VALUES ('item-lot-a', 'wh-main', 'cat-trocar', 'تروکار ۱۰ دوقلو', 'عدد', 10, 'LOT-A'),
           ('item-lot-b', 'wh-main', 'cat-trocar', 'تروکار ۱۰ دوقلو', 'عدد', 8, 'LOT-B'),
           ('item-tool', 'wh-main', 'cat-mold', 'قالب تست آزمایشی', 'عدد', 3, 'TOOL-01');
    INSERT INTO inventory_movements(id, movement_type, warehouse_id, item_id, item_name, unit, quantity, lot_number, movement_date, created_by_user_id, created_by_name)
    VALUES ('mov-init-a', 'in', 'wh-main', 'item-lot-a', 'تروکار ۱۰ دوقلو', 'عدد', 10, 'LOT-A', '1405/09/01', 'usr-keeper', 'انباردار نمونه'),
           ('mov-init-tool', 'in', 'wh-main', 'item-tool', 'قالب تست آزمایشی', 'عدد', 3, 'TOOL-01', '1405/09/01', 'usr-keeper', 'انباردار نمونه');
  `);
}

test('exit permit types in master definitions: defaults, add/edit/deactivate/delete and RBAC', async (t) => {
  const { db, sql } = setup();
  t.after(() => sql.close());
  const api = mountRoutes(db);

  api.as(requesterUser);
  const initial = await expectJson(await api.getTypes(), 200);
  assert.deepEqual(
    initial.types.map((row) => [row.code, row.name, row.requiresReturn]),
    [
      ['PRODUCT', 'محصول', false],
      ['LOAN', 'امانی', true],
      ['REPAIR', 'تعمیر', true],
    ]
  );

  // Requester cannot mutate master definitions
  await expectJson(
    await api.postTypes({ action: 'save', code: 'SAMPLE', name: 'نمونه', requiresReturn: true }),
    403
  );

  // Management can add, edit, deactivate, and delete custom & default types
  api.as(managementUser);
  const added = await expectJson(
    await api.postTypes({
      action: 'save',
      code: 'CALIBRATION',
      name: 'کالیبراسیون',
      requiresReturn: true,
      sortOrder: 40,
    }),
    200
  );
  const custom = added.types.find((row) => row.code === 'CALIBRATION');
  assert.ok(custom);
  assert.equal(custom.requiresReturn, true);

  // Edit title and requiresReturn
  const edited = await expectJson(
    await api.postTypes({
      action: 'save',
      id: custom.id,
      code: 'CALIBRATION',
      name: 'کالیبراسیون بیرونی',
      requiresReturn: false,
      sortOrder: 35,
    }),
    200
  );
  assert.equal(edited.types.find((row) => row.id === custom.id).name, 'کالیبراسیون بیرونی');
  assert.equal(edited.types.find((row) => row.id === custom.id).requiresReturn, false);

  // Deactivate custom type
  const deactivated = await expectJson(
    await api.postTypes({ action: 'set-active', id: custom.id, isActive: false }),
    200
  );
  assert.equal(deactivated.types.find((row) => row.id === custom.id).isActive, false);
  const activeOnly = await expectJson(await api.getTypes('?activeOnly=1'), 200);
  assert.equal(activeOnly.types.some((row) => row.id === custom.id), false);

  // Delete a default seed and ensure it does NOT resurrect on next GET
  await expectJson(await api.postTypes({ action: 'delete', id: 'EXITTYPE-REPAIR' }), 200);
  const afterDelete = await expectJson(await api.getTypes(), 200);
  assert.equal(afterDelete.types.some((row) => row.id === 'EXITTYPE-REPAIR'), false);
});

test('full 6-step chain for LOAN: mandatory order, management reject-back, stock deducted at step 5 not step 4, overdue tracking, and return at step 6', async (t) => {
  const { db, sql } = setup();
  t.after(() => sql.close());
  seedWarehouseStock(sql);
  const api = mountRoutes(db);

  // No-access user is blocked fail-closed
  api.as(noAccessUser);
  await expectJson(await api.getPermits(), 403);
  await expectJson(await api.postPermits({ action: 'create' }), 403);

  // Step 1: Requester submits LOAN without return date -> 400
  api.as(requesterUser);
  const missingReturn = await expectJson(
    await api.postPermits({
      action: 'create',
      exitTypeId: 'EXITTYPE-LOAN',
      reason: 'ارسال امانی برای آزمایش کلینیکی',
      recipientName: 'دکتر احمدی',
      destination: 'بیمارستان نمونه تهران',
      plannedExitDate: '1405/09/10',
      items: [{ warehouseId: 'wh-main', inventoryItemId: 'item-lot-a', quantity: '۵' }],
    }),
    400
  );
  assert.match(missingReturn.error, /تاریخ برگشت اجباری/);

  // Step 1: Valid submission with Persian digits + idempotency check
  const createKey = crypto.randomUUID();
  const createBody = {
    action: 'create',
    exitTypeId: 'EXITTYPE-LOAN',
    reason: 'ارسال امانی برای نمایشگاه تخصصی',
    recipientName: 'شرکت تجهیزات پزشکی آرسا',
    destination: 'نمایشگاه تهران',
    plannedExitDate: '1405/09/10',
    expectedReturnDate: '1405/09/20',
    notes: 'بسته‌بندی محافظ انجام شود',
    items: [{ warehouseId: 'wh-main', inventoryItemId: 'item-lot-a', quantity: '۵' }],
  };
  const created = await expectJson(await api.postPermits(createBody, createKey), 201);
  const replayedCreate = await expectJson(await api.postPermits(createBody, createKey), 201);
  assert.equal(replayedCreate.id, created.id);
  assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM exit_permits').get().n, 1);
  assert.equal(created.permit.status, 'pending_warehouse');
  assert.equal(created.permit.canPrintSheet, false);
  // Stock untouched
  assert.equal(sql.prepare("SELECT current_qty FROM inventory_items WHERE id='item-lot-a'").get().current_qty, 10);

  // Other requester cannot see someone else's permit
  api.as(otherRequesterUser);
  assert.equal((await expectJson(await api.getPermits(), 200)).permits.length, 0);
  await expectJson(await api.getPermits(`?id=${created.id}`), 404);

  // Strict ordering + RBAC checks before Step 2
  api.as(requesterUser);
  await expectJson(await api.postPermits({ action: 'warehouse-approve', id: created.id, revision: 0 }), 403);
  api.as(securityUser);
  await expectJson(await api.postPermits({ action: 'security-approve', id: created.id, revision: 0 }), 409);
  await expectJson(await api.postPermits({ action: 'gate-exit', id: created.id, revision: 0 }), 409);
  api.as(managementUser);
  await expectJson(await api.postPermits({ action: 'management-approve', id: created.id, revision: 0 }), 409);

  // Step 2: Warehouse keeper adjusts quantity from 5 to 4 and approves
  api.as(warehouseUser);
  const lineId = created.permit.items[0].id;
  const step2 = await expectJson(
    await api.postPermits({
      action: 'warehouse-approve',
      id: created.id,
      revision: 0,
      note: 'موجودی و Lot کنترل شد؛ ۴ عدد تأیید شد',
      items: [{ id: lineId, approvedQty: '۴' }],
    }),
    200
  );
  assert.equal(step2.permit.status, 'pending_security');
  assert.equal(step2.permit.revision, 1);
  assert.equal(step2.permit.items[0].requestedQty, 5);
  assert.equal(step2.permit.items[0].approvedQty, 4);
  assert.equal(sql.prepare("SELECT current_qty FROM inventory_items WHERE id='item-lot-a'").get().current_qty, 10);

  // Warehouse keeper cannot approve Step 3 (security)
  await expectJson(await api.postPermits({ action: 'security-approve', id: created.id, revision: 1 }), 403);

  // Step 3: Security approves -> pending_management
  api.as(securityUser);
  const step3 = await expectJson(
    await api.postPermits({
      action: 'security-approve',
      id: created.id,
      revision: 1,
      note: 'تعداد بسته و مشخصات گیرنده بررسی شد',
    }),
    200
  );
  assert.equal(step3.permit.status, 'pending_management');
  assert.equal(step3.permit.revision, 2);
  // Security cannot approve Step 4 (management)
  await expectJson(await api.postPermits({ action: 'management-approve', id: created.id, revision: 2 }), 403);

  // Step 4 (rejection): Management rejects -> returns to pending_security with reason!
  api.as(managementUser);
  await expectJson(
    await api.postPermits({ action: 'management-reject', id: created.id, revision: 2, reason: '' }),
    400
  );
  const returnedBack = await expectJson(
    await api.postPermits({
      action: 'management-reject',
      id: created.id,
      revision: 2,
      reason: 'شماره تماس گیرنده در توضیحات قید شود',
    }),
    200
  );
  assert.equal(returnedBack.permit.status, 'pending_security');
  assert.equal(returnedBack.permit.securityReviewedAt, '');
  assert.equal(returnedBack.permit.rejectionStage, 'management');
  assert.equal(returnedBack.permit.rejectionReason, 'شماره تماس گیرنده در توضیحات قید شود');
  assert.equal(sql.prepare("SELECT current_qty FROM inventory_items WHERE id='item-lot-a'").get().current_qty, 10);

  // Management cannot approve while returned to security
  await expectJson(await api.postPermits({ action: 'management-approve', id: created.id, revision: 3 }), 409);

  // Step 3 again: Security re-approves -> pending_management
  api.as(securityUser);
  const step3Again = await expectJson(
    await api.postPermits({
      action: 'security-approve',
      id: created.id,
      revision: 3,
      note: 'شماره تماس گیرنده تطبیق داده شد',
    }),
    200
  );
  assert.equal(step3Again.permit.status, 'pending_management');
  assert.equal(step3Again.permit.revision, 4);

  // Step 4: Management final signature -> approved_for_exit, STILL ZERO STOCK DEDUCTION!
  api.as(managementUser);
  const step4 = await expectJson(
    await api.postPermits({
      action: 'management-approve',
      id: created.id,
      revision: 4,
      note: 'مورد تأیید مدیریت است',
    }),
    200
  );
  assert.equal(step4.permit.status, 'approved_for_exit');
  assert.equal(step4.permit.revision, 5);
  assert.equal(step4.permit.canPrintSheet, true);
  assert.equal(step4.permit.allFourConfirmed, false);
  // CRITICAL INVARIANT: Stock MUST NOT be deducted in Step 4!
  assert.equal(sql.prepare("SELECT current_qty FROM inventory_items WHERE id='item-lot-a'").get().current_qty, 10);
  assert.equal(sql.prepare("SELECT COUNT(*) AS n FROM inventory_movements WHERE movement_type='out'").get().n, 0);

  // Management cannot perform Step 5 (gate-exit) without security permission
  await expectJson(await api.postPermits({ action: 'gate-exit', id: created.id, revision: 5 }), 403);

  // Step 5: Security at gate records actual exit -> stock deducted atomically (10 -> 6)
  api.as(securityUser);
  const gateKey = crypto.randomUUID();
  const gatePayload = {
    action: 'gate-exit',
    id: created.id,
    revision: 5,
    actualExitDate: '1405/09/10',
    actualExitTime: '۱۴:۳۰',
    note: 'خروج با خودروی ۱۲ب۳۴۵',
  };
  const step5 = await expectJson(await api.postPermits(gatePayload, gateKey), 200);
  assert.equal(step5.permit.status, 'exited');
  assert.equal(step5.permit.revision, 6);
  assert.equal(step5.permit.actualExitAt, '1405/09/10 14:30');
  assert.equal(step5.permit.allFourConfirmed, true);
  assert.ok(step5.permit.items[0].outMovementId);
  assert.equal(sql.prepare("SELECT current_qty FROM inventory_items WHERE id='item-lot-a'").get().current_qty, 6);
  const outMov = sql
    .prepare("SELECT movement_type, quantity, lot_number, reference_no FROM inventory_movements WHERE id=?")
    .get(step5.permit.items[0].outMovementId);
  assert.deepEqual({ ...outMov }, {
    movement_type: 'out',
    quantity: 4,
    lot_number: 'LOT-A',
    reference_no: step5.permit.permitNo,
  });

  // Duplicate gate-exit protection: same key replays without second deduction; new key fails 409!
  const replayedGate = await expectJson(await api.postPermits(gatePayload, gateKey), 200);
  assert.equal(replayedGate.permit.revision, 6);
  assert.equal(sql.prepare("SELECT current_qty FROM inventory_items WHERE id='item-lot-a'").get().current_qty, 6);
  await expectJson(await api.postPermits({ ...gatePayload, revision: 6 }), 409);
  assert.equal(sql.prepare("SELECT COUNT(*) AS n FROM inventory_movements WHERE movement_type='out'").get().n, 1);

  // Open & Overdue report checks (before vs after expected return date 1405/09/20)
  api.as(managementUser);
  const onTimeReport = await expectJson(await api.getPermits('?report=open-overdue&today=1405/09/15'), 200);
  assert.equal(onTimeReport.overdueSummary.totalOpen, 1);
  assert.equal(onTimeReport.overdueSummary.overdueCount, 0);
  assert.equal(onTimeReport.openReturnPermits[0].remainingDays, 5);

  const overdueReport = await expectJson(await api.getPermits('?report=open-overdue&today=1405/09/25'), 200);
  assert.equal(overdueReport.overdueSummary.totalOpen, 1);
  assert.equal(overdueReport.overdueSummary.overdueCount, 1);
  assert.equal(overdueReport.openReturnPermits[0].isOverdue, true);
  assert.equal(overdueReport.openReturnPermits[0].overdueDays, 5);

  // Step 6: Security cannot record return (warehouse only)
  api.as(securityUser);
  await expectJson(
    await api.postPermits({ action: 'record-return', id: created.id, revision: 6, actualReturnDate: '1405/09/25' }),
    403
  );

  // Step 6: Warehouse keeper records return -> stock restored (6 -> 10) via 'in' movement & permit closed
  api.as(warehouseUser);
  const returnKey = crypto.randomUUID();
  const returnPayload = {
    action: 'record-return',
    id: created.id,
    revision: 6,
    actualReturnDate: '1405/09/25',
    note: 'کالا سالم تحویل گرفته شد',
  };
  const step6 = await expectJson(await api.postPermits(returnPayload, returnKey), 200);
  assert.equal(step6.permit.status, 'returned');
  assert.equal(step6.permit.revision, 7);
  assert.ok(step6.permit.items[0].returnMovementId);
  assert.equal(sql.prepare("SELECT current_qty FROM inventory_items WHERE id='item-lot-a'").get().current_qty, 10);
  const inMov = sql
    .prepare("SELECT movement_type, quantity, lot_number, reference_no FROM inventory_movements WHERE id=?")
    .get(step6.permit.items[0].returnMovementId);
  assert.deepEqual({ ...inMov }, {
    movement_type: 'in',
    quantity: 4,
    lot_number: 'LOT-A',
    reference_no: step6.permit.permitNo,
  });

  // Duplicate return prevented
  await expectJson(await api.postPermits({ ...returnPayload, revision: 7 }), 409);
  assert.equal(sql.prepare("SELECT current_qty FROM inventory_items WHERE id='item-lot-a'").get().current_qty, 10);

  // Closed permit leaves open-overdue report
  const afterReturnReport = await expectJson(await api.getPermits('?report=open-overdue&today=1405/09/25'), 200);
  assert.equal(afterReturnReport.overdueSummary.totalOpen, 0);
  assert.equal(afterReturnReport.overdueSummary.overdueCount, 0);
});

test('PRODUCT exit permit allows optional return date, completes on step 5, and rejects step 6 return', async (t) => {
  const { db, sql } = setup();
  t.after(() => sql.close());
  seedWarehouseStock(sql);
  const api = mountRoutes(db);

  api.as(requesterUser);
  const created = await expectJson(
    await api.postPermits({
      action: 'create',
      exitTypeId: 'EXITTYPE-PRODUCT',
      reason: 'ارسال فروش به مشتری',
      recipientName: 'شرکت پخش درمان',
      destination: 'تهران',
      plannedExitDate: '1405/09/12',
      items: [{ warehouseId: 'wh-main', inventoryItemId: 'item-lot-b', quantity: 3 }],
    }),
    201
  );
  assert.equal(created.permit.requiresReturn, false);
  assert.equal(created.permit.expectedReturnDate, '');

  api.as(warehouseUser);
  await expectJson(await api.postPermits({ action: 'warehouse-approve', id: created.id, revision: 0 }), 200);
  api.as(securityUser);
  await expectJson(await api.postPermits({ action: 'security-approve', id: created.id, revision: 1 }), 200);
  api.as(managementUser);
  await expectJson(await api.postPermits({ action: 'management-approve', id: created.id, revision: 2 }), 200);
  api.as(securityUser);
  const exited = await expectJson(
    await api.postPermits({
      action: 'gate-exit',
      id: created.id,
      revision: 3,
      actualExitDate: '1405/09/12',
      actualExitTime: '11:15',
    }),
    200
  );
  assert.equal(exited.permit.status, 'exited');
  assert.equal(sql.prepare("SELECT current_qty FROM inventory_items WHERE id='item-lot-b'").get().current_qty, 5);

  // Not in open-overdue report and Step 6 rejected
  api.as(warehouseUser);
  const report = await expectJson(await api.getPermits('?report=open-overdue&today=1405/09/30'), 200);
  assert.equal(report.overdueSummary.totalOpen, 0);
  await expectJson(
    await api.postPermits({ action: 'record-return', id: created.id, revision: 4, actualReturnDate: '1405/09/15' }),
    409
  );
});

test('stock drop before step 5 aborts gate-exit atomically without negative balance or partial status change', async (t) => {
  const { db, sql } = setup();
  t.after(() => sql.close());
  seedWarehouseStock(sql);
  const api = mountRoutes(db);

  api.as(requesterUser);
  const created = await expectJson(
    await api.postPermits({
      action: 'create',
      exitTypeId: 'EXITTYPE-REPAIR',
      reason: 'ارسال برای تعمیر تخصصی',
      recipientName: 'تعمیرگاه ابزار دقیق',
      plannedExitDate: '1405/09/12',
      expectedReturnDate: '1405/09/18',
      items: [{ warehouseId: 'wh-main', inventoryItemId: 'item-tool', quantity: 2 }],
    }),
    201
  );
  api.as(warehouseUser);
  await expectJson(await api.postPermits({ action: 'warehouse-approve', id: created.id, revision: 0 }), 200);
  api.as(securityUser);
  await expectJson(await api.postPermits({ action: 'security-approve', id: created.id, revision: 1 }), 200);
  api.as(managementUser);
  await expectJson(await api.postPermits({ action: 'management-approve', id: created.id, revision: 2 }), 200);

  // Simulate another transaction consuming stock down to 1 before gate exit
  sql.exec("UPDATE inventory_items SET current_qty = 1 WHERE id = 'item-tool'");

  api.as(securityUser);
  await expectJson(
    await api.postPermits({
      action: 'gate-exit',
      id: created.id,
      revision: 3,
      actualExitDate: '1405/09/12',
      actualExitTime: '16:00',
    }),
    422
  );
  assert.equal(sql.prepare("SELECT status FROM exit_permits WHERE id=?").get(created.id).status, 'approved_for_exit');
  assert.equal(sql.prepare("SELECT current_qty FROM inventory_items WHERE id='item-tool'").get().current_qty, 1);
  assert.equal(sql.prepare("SELECT COUNT(*) AS n FROM inventory_movements WHERE reference_no=?").get(created.permit.permitNo).n, 0);
});

test('0173 exit permits migration is identical in both directories, replay-safe, and rejects schema drift', async (t) => {
  const { sql } = setup();
  t.after(() => sql.close());
  const migration = releaseMigrations.find((row) => row.id === '0173-exit-permits');
  assert.equal(migration?.mode, 'additive');
  assert.deepEqual(
    readFileSync(new URL(`deployment/node-host/release-migrations/${migration.file}`, root)),
    readFileSync(new URL(`drizzle/${migration.file}`, root))
  );
  const options = {
    environment: 'liara-production',
    productionEnabled: '0',
    backupVerified: true,
    migrations: [migration],
  };
  await applyPublisherReleaseMigrations(sql, options);
  await applyPublisherReleaseMigrations(sql, options);
  sql.exec('ALTER TABLE exit_permits ADD COLUMN unexpected_col TEXT');
  await assert.rejects(applyPublisherReleaseMigrations(sql, options), /EXIT_PERMITS_SCHEMA_MISMATCH/);
});
