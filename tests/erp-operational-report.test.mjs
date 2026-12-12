import assert from 'node:assert/strict';
import test from 'node:test';
import XLSX from 'xlsx-js-style';
import {shortageFixture} from './fixtures/production-plan-shortages-api.mjs';
import {applyLegacyModuleColumns} from './helpers/module-runtime-columns.mjs';

const role = 'نقش بدون مجوز برنامه';
const source = new URL('../app/server/erp-operational-report.ts', import.meta.url);
const auth = new URL('../db/auth.ts', import.meta.url);
const output = ['warehouse', 'warehouse:stock', 'warehouse:history', 'warehouse:catalog', 'purchase', 'bom', 'material-needs'];

function fixture(t) {
  const f = shortageFixture({itemCode: 'ET-SAFE'});
  t.after(f.close);
  const addView = f.sql.prepare(`INSERT INTO role_permissions(id,role_title,view_id,can_view,can_record,can_edit,can_approve)
    VALUES (?,?,?,1,0,0,0) ON CONFLICT(role_title,view_id) DO UPDATE SET can_view=1`);
  const addAction = f.sql.prepare(`INSERT INTO access_operation_grants(subject_type,subject_id,scope,action,allowed)
    VALUES ('role',?,?,?,1)`);
  for (const scope of output) {
    addView.run('OPS-' + scope, role, scope);
    addAction.run(role, scope, 'export');
    addAction.run(role, scope, 'print');
  }
  f.sql.exec(`
    INSERT INTO warehouses(id,code,name,warehouse_type,keeper_user_id) VALUES
      ('visible-wh','WH-VISIBLE','انبار دارای دسترسی','raw','other'),
      ('hidden-wh','WH-HIDDEN','SECRET-WAREHOUSE','raw','outside');
    INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,unit,current_qty,lot_number) VALUES
      ('INTERNAL-ROW-V','visible-wh','C','قطعه آزمون','عدد',7,'=SIGNED-LOT'),
      ('INTERNAL-ROW-H','hidden-wh','C','SECRET-STOCK','عدد',88,'SECRET-LOT');
    INSERT INTO inventory_movements(id,movement_type,warehouse_id,item_id,item_name,unit,quantity,lot_number,
      movement_date,reference_no,created_by_user_id,created_by_name) VALUES
      ('MOVE-J','in','visible-wh','INTERNAL-ROW-V','قطعه آزمون','عدد',2,'=SIGNED-LOT','1405/08/03','REF-J','other','SECRET-ACTOR'),
      ('MOVE-G','out','visible-wh','INTERNAL-ROW-V','قطعه آزمون','عدد',1,'=SIGNED-LOT','2026-10-26','REF-G','other','SECRET-ACTOR'),
      ('MOVE-EXCLUDED','out','visible-wh','INTERNAL-ROW-V','قطعه آزمون','عدد',6,'OTHER-LOT','1405/07/03','OLD-MOVE','other','SECRET-ACTOR');
    INSERT INTO purchase_requests(id,request_no,status,subject,requested_by_user_id,requested_by_name,notes) VALUES
      ('PRIVATE-OWN-ID','DRK-OWN','pending','عنوان آزمون','other','PRIVATE-ACTOR','SECRET-NOTES'),
      ('PRIVATE-OTHER-ID','DRK-OTHER','pending','SECRET-PURCHASE','outside','PRIVATE-ACTOR','SECRET-NOTES');
    INSERT INTO purchase_request_history(id,purchase_request_id,request_no,action,created_by_user_id,created_by_name) VALUES
      ('PRIVATE-HISTORY-ID','PRIVATE-OWN-ID','DRK-OWN','created','other','PRIVATE-ACTOR');
  `);
  const svc = f.load(source);
  const request = (session = 'SYN-other') => f.request('/api/erp-assistant', session);
  return {
    ...f, ...svc, request,
    read: (resource, filters = {}) => svc.readOperationalReport(request(), {resource, filters}),
    user: () => f.load(auth).requireSessionUser(request()),
  };
}

test('the static operational registry covers all 35 resources using current resolved section grants', async t => {
  const f = fixture(t);
  assert.equal(f.operationalReportResources.length, 35);
  for (const name of ['bom-lines', 'material-needs', 'purchase-history', 'reports/production',
    'reports/lot-traceability', 'settings/master-definitions', 'settings/shifts', 'settings/roles']) {
    assert.ok(f.operationalReportResources.includes(name), name);
  }
  const user = await f.user();
  const before = f.queries.length;
  const capability = f.operationalReportCapabilities(user);
  assert.equal(f.queries.length, before);
  assert.ok(capability.some(row => row.resource === 'inventory-items'));
  assert.ok(capability.some(row => row.resource === 'material-needs'));
  assert.equal(capability.some(row => row.resource === 'settings/roles'), false);
  await assert.rejects(f.read('settings/roles', {roleTitle: role}), {code: 'ACCESS_DENIED'});
  await assert.rejects(f.read('finance', {}), {code: 'INVALID_ARGUMENTS'});
  await assert.rejects(f.read('inventory-items', {itemId: 'INTERNAL-ROW-V'}), {code: 'INVALID_ARGUMENTS'});
  await assert.rejects(f.readOperationalReport(f.request(''), {resource: 'warehouses'}), {code: 'ACCESS_DENIED'});
  assert.equal(f.queries.some(sql => /api_access_tokens|last_used_at/i.test(sql)), false);
});

test('all supported sections execute real allowlisted SQLite reads and produce defined report columns', async t => {
  const f = fixture(t);
  applyLegacyModuleColumns(f.sql);
  const ownerRole = 'ممیز جامع سامانه';
  const addGrant = f.sql.prepare(`INSERT INTO role_permissions(id,role_title,view_id,can_view,can_record,can_edit,can_approve)
    VALUES (?,?,?,1,0,0,0) ON CONFLICT(role_title,view_id) DO UPDATE SET can_view=1`);
  for (const scope of [
    'warehouse', 'warehouse:stock', 'warehouse:catalog', 'warehouse:history', 'warehouse:injection',
    'transfer', 'inventory-counts', 'cleanroom-requests', 'bom', 'material-needs', 'work-orders', 'plan', 'plan:monthly',
    'purchase', 'forms', 'module', 'injection-plan', 'packaging', 'packaging:batches', 'sterile-dispatch',
    'qc-inspections', 'nonconformities', 'reports', 'consumption-variance', 'lot-traceability',
    'master-definitions', 'shift-definitions', 'admin', 'admin:roles', 'admin:system-owner', 'factory-manager',
  ]) addGrant.run('READER-' + scope, ownerRole, scope);
  f.sql.exec(`UPDATE production_plans SET lot_number='LOT-TRACE-TEST' WHERE id='PLAN';
    INSERT INTO workflow_records(id,form_type,plan_id,plan_code,work_order_code,product_name,work_date,
      material_lot,total_count,accepted_count,created_by_user_id,created_by_name)
    VALUES ('PRIVATE-FORM-ROW','production','PLAN','AP-TEST','DT1','تروکار 10 دوقلو','1405/08/02',
      'LOT-TRACE-TEST',12,11,'outside','PRIVATE-ACTOR');`);
  const req = f.request('SYN-owner');
  const user = await f.load(auth).requireSessionUser(req);
  const capabilities = f.operationalReportCapabilities(user);
  assert.deepEqual(capabilities.map(row => row.resource).sort(), [...f.operationalReportResources].sort());
  const filtersFor = {
    'bom-lines': {productCode: 'BPD-10'},
    'material-needs': {productCode: 'BPD-10', targetCount: 2},
    'purchase-history': {requestNo: 'DRK-OWN'},
    'reports/consumption-variance': {orderCode: 'DT1'},
    'reports/lot-traceability': {lot: 'LOT-TRACE-TEST'},
  };
  const selected = {};
  for (const {resource, filters} of capabilities) {
    const values = filtersFor[resource] ?? (filters.includes('from') ? {from:'1405/08/01',to:'1405/08/10'} : {});
    const {preview} = await f.readOperationalReport(req, {resource, filters: values});
    assert.ok(preview.columns.length && preview.columns.every(column => typeof column.label === 'string' && column.label.length), resource);
    assert.doesNotMatch(JSON.stringify(preview), /PRIVATE-ACTOR|PRIVATE-FORM-ROW/, resource);
    selected[resource] = preview.rows;
  }
  assert.equal(selected['reports/production'][0]?.acceptedCount, 11);
  assert.ok(selected['reports/lot-traceability'].some(row => row.stage === 'workflow' && row.quantity === 11));
  assert.equal(selected['settings/general'][0]?.direction, 'rtl');
  f.sql.prepare(`INSERT INTO access_operation_grants(subject_type,subject_id,scope,action,allowed)
    VALUES ('role',?,'plan','export',1), ('role',?,'plan','print',1)`).run(ownerRole,ownerRole);
  f.sql.prepare("UPDATE role_permissions SET can_record=0 WHERE role_title=? AND view_id='plan:monthly'").run(ownerRole);
  const plan = await f.readOperationalReport(req, {resource:'production-plans',filters:{planCode:'AP-TEST'}});
  const current = await f.load(auth).requireSessionUser(req);
  assert.equal(plan.preview.rows[0]?.planCode, 'AP-TEST');
  assert.equal(await f.load(auth).hasRolePermission(current, 'plan', 'export'), false);
  assert.equal(plan.canExport, await f.load(auth).hasRolePermission(current, 'plan', 'export'));
  assert.equal(plan.canPrint, await f.load(auth).hasRolePermission(current, 'plan', 'print'));
  await assert.rejects(f.loadOperationalReport(req, plan.accessSpec, 'xlsx'), {code:'ACCESS_DENIED'});
});

test('stock filters resolve exact public identities in current warehouse scope, with no hidden IDs in rows', async t => {
  const f = fixture(t);
  const result = await f.read('inventory-items', {warehouseCode: 'WH-VISIBLE', itemCode: 'ET-SAFE'});
  assert.equal(result.preview.count, 1);
  assert.equal(result.preview.rows[0].currentQty, 7);
  assert.equal(result.preview.rows[0].lotNumber, '=SIGNED-LOT');
  assert.equal(result.accessSpec.kind, 'operational-report');
  assert.equal(result.accessSpec.rows, undefined);
  assert.match(result.accessSpec.fingerprint, /^[a-f0-9]{64}$/);
  assert.deepEqual(f.parseOperationalReportSpec(result.accessSpec), result.accessSpec);
  assert.throws(() => f.parseOperationalReportSpec({...result.accessSpec, rows: result.preview.rows}), {code: 'INVALID_ARGUMENTS'});
  assert.doesNotMatch(JSON.stringify(result.preview), /SECRET|INTERNAL-ROW|visible-wh/);
  assert.equal(result.source.scope, 'warehouse:stock');
  await assert.rejects(f.read('inventory-items', {warehouseCode: 'WH-HIDDEN'}), {code: 'ACCESS_DENIED'});
  f.sql.exec("UPDATE warehouses SET keeper_user_id='outside' WHERE id='visible-wh'");
  await assert.rejects(f.authorizeOperationalReport(f.request(), result.accessSpec, 'view'), {code: 'ACCESS_DENIED'});
});

test('a personal inventory output grant works without a warehouse root export and never opens other reports',async t=>{
  const f=fixture(t),scope='warehouse:inventory-output';
  f.sql.exec("DELETE FROM access_operation_grants WHERE scope IN('warehouse','warehouse:stock','warehouse:history','warehouse:catalog')");
  const report=await f.read('inventory-items',{warehouseCode:'WH-VISIBLE'});
  assert.equal(report.canExport,false);assert.equal(report.canPrint,false);
  await assert.rejects(f.loadOperationalReport(f.request(),report.accessSpec,'xlsx'),{code:'ACCESS_DENIED'});
  f.sql.prepare(`INSERT INTO user_permission_overrides(user_id,view_id,can_view,can_record,can_edit,can_approve,updated_by_user_id) VALUES('other',?,1,0,0,0,'test')`).run(scope);
  const grant=f.sql.prepare("INSERT INTO access_operation_grants(subject_type,subject_id,scope,action,allowed) VALUES('user','other',?,?,1)");
  grant.run(scope,'export');
  const excel=await f.operationalWorkbook(f.request(),report.accessSpec);
  assert.equal(Buffer.from(excel.bytes).subarray(0,2).toString(),'PK');
  const book=XLSX.read(excel.bytes);assert.equal(book.SheetNames.length,1);
  assert.match(JSON.stringify(XLSX.utils.sheet_to_json(book.Sheets[book.SheetNames[0]])),/=SIGNED-LOT/);
  await assert.rejects(f.loadOperationalReport(f.request(),report.accessSpec,'pdf'),{code:'ACCESS_DENIED'});
  grant.run(scope,'print');
  const document=await f.loadOperationalReport(f.request(),report.accessSpec,'pdf');
  assert.deepEqual(document.rows.map(row=>row.warehouseCode),['WH-VISIBLE']);
  await assert.rejects(f.read('inventory-items',{warehouseCode:'WH-HIDDEN'}),{code:'ACCESS_DENIED'});
  const user=await f.user();
  for(const name of ['inventory-catalog','inventory-movements','warehouses']){
    const entry=f.operationalReportCapabilities(user).find(row=>row.resource===name);
    assert.ok(entry,name);assert.equal(entry.canExport,false,name);assert.equal(entry.canPrint,false,name);
  }
  f.sql.exec("UPDATE warehouses SET keeper_user_id='outside' WHERE id='visible-wh'");
  await assert.rejects(f.loadOperationalReport(f.request(),report.accessSpec,'xlsx'),{code:'ACCESS_DENIED'});
});

test('transfer-only accounts read either authorized endpoint and current QC access controls other rows', async t => {
  const f = fixture(t);
  f.sql.prepare(`INSERT INTO role_permissions(id,role_title,view_id,can_view,can_record,can_edit,can_approve)
    VALUES ('TEST-TRANSFER-VIEW',?,'transfer',1,0,0,0)`).run(role);
  f.sql.exec(`INSERT INTO user_permission_overrides(user_id,view_id,can_view,can_record,can_edit,can_approve,updated_by_user_id)
    VALUES ('other','warehouse',0,0,0,0,'operator');
    INSERT INTO warehouses(id,code,name,warehouse_type,keeper_user_id)
    VALUES ('unrelated-wh','WH-UNRELATED','انبار آزمون','raw','outside');
    INSERT INTO warehouse_transfers(id,transfer_no,source_warehouse_id,target_warehouse_id,
      item_id,item_name,unit,quantity,requested_by_user_id,requested_by_name,requested_at,notes) VALUES
    ('TRANSFER-1','TR-OUT','visible-wh','hidden-wh','INTERNAL-ROW-V','قطعه آزمون','عدد',2,'outside','PRIVATE-ACTOR','1405/08/01','PRIVATE-NOTE'),
    ('TRANSFER-2','TR-IN','hidden-wh','visible-wh','INTERNAL-ROW-H','قطعه دیگر','عدد',3,'outside','PRIVATE-ACTOR','1405/08/01','PRIVATE-NOTE'),
    ('TRANSFER-3','TR-OTHER','hidden-wh','unrelated-wh','INTERNAL-ROW-H','کالای دیگر','عدد',4,'outside','PRIVATE-ACTOR','1405/08/01','PRIVATE-NOTE');`);
  const route = f.load(new URL('../app/api/warehouse-transfers/route.ts', import.meta.url));
  const normalNumbers = async () => {
    const response = await route.GET(new Request('http://synthetic.invalid/api/warehouse-transfers', {headers:f.request().headers}));
    assert.equal(response.status, 200);
    return (await response.json()).transfers.map(row => row.transferNo).sort();
  };
  assert.ok(f.operationalReportCapabilities(await f.user()).some(row => row.resource === 'warehouse-transfers'));
  const dates = {from:'1405/08/01',to:'1405/08/01'};
  const visible = await f.read('warehouse-transfers', dates);
  assert.deepEqual(visible.preview.rows.map(row => [row.transferNo,row.sourceWarehouseCode,row.targetWarehouseCode]), [
    ['TR-OUT','WH-VISIBLE','WH-HIDDEN'],['TR-IN','WH-HIDDEN','WH-VISIBLE'],
  ]);
  assert.deepEqual(await normalNumbers(), ['TR-IN','TR-OUT']);
  for(const status of ['returning','returned']){
    f.sql.prepare("UPDATE warehouse_transfers SET status=? WHERE id IN ('TRANSFER-1','TRANSFER-3')").run(status);
    const report=await f.read('warehouse-transfers',{...dates,status});
    assert.deepEqual(report.preview.rows.map(row=>[row.transferNo,row.status,row.quantity]),[['TR-OUT',status,2]]);
    assert.doesNotMatch(JSON.stringify(report.preview),/PRIVATE|TR-OTHER/);
  }
  assert.doesNotMatch(JSON.stringify(visible.preview), /PRIVATE|TRANSFER-[12]|visible-wh/);
  const incoming = await f.read('warehouse-transfers', {...dates,sourceWarehouseCode:'wh-hidden'});
  assert.deepEqual(incoming.preview.rows.map(row => row.transferNo), ['TR-IN']);
  assert.equal((await f.read('warehouse-transfers', {transferNo:'TR-OTHER'})).preview.count, 0);
  await assert.rejects(f.read('warehouse-transfers', {sourceWarehouseId:'hidden-wh', ...dates}), {code:'INVALID_ARGUMENTS'});
  f.sql.exec("UPDATE warehouses SET keeper_user_id='outside' WHERE id='visible-wh'");
  await assert.rejects(f.authorizeOperationalReport(f.request(), visible.accessSpec, 'view'), {code:'SNAPSHOT_CHANGED'});
  assert.equal((await f.read('warehouse-transfers', dates)).preview.count, 0);
  assert.deepEqual(await normalNumbers(), []);
  f.sql.prepare(`INSERT INTO role_permissions(id,role_title,view_id,can_view,can_record,can_edit,can_approve)
    VALUES ('TEST-QC-FOR-TRANSFER',?,'qc-inspections',1,0,0,0)`).run(role);
  const qc = await f.read('warehouse-transfers', dates);
  assert.deepEqual(qc.preview.rows.map(row => row.transferNo), ['TR-OUT','TR-IN','TR-OTHER']);
  assert.deepEqual(await normalNumbers(), ['TR-IN','TR-OTHER','TR-OUT']);
  f.sql.exec(`INSERT INTO user_permission_overrides(user_id,view_id,can_view,can_record,can_edit,can_approve,updated_by_user_id)
    VALUES ('other','qc-inspections',0,0,0,0,'operator')`);
  await assert.rejects(f.authorizeOperationalReport(f.request(), qc.accessSpec, 'view'), {code:'SNAPSHOT_CHANGED'});
  assert.deepEqual(await normalNumbers(), []);
  const warehouseSupervisor = 'سرپرست انبارها';
  f.sql.prepare("UPDATE factory_users SET role_title=? WHERE id='other'").run(warehouseSupervisor);
  f.sql.prepare(`INSERT INTO role_permissions(id,role_title,view_id,can_view,can_record,can_edit,can_approve)
    VALUES ('TEST-TRANSFER-SUPERVISOR',?,'transfer',1,0,0,0)
    ON CONFLICT(role_title,view_id) DO UPDATE SET can_view=1`).run(warehouseSupervisor);
  const supervisor = await f.read('warehouse-transfers', dates);
  assert.deepEqual(supervisor.preview.rows.map(row => row.transferNo).sort(), await normalNumbers());
  assert.equal(supervisor.preview.count, 3);
  await assert.rejects(f.read('inventory-items'), {code:'ACCESS_DENIED'});
});

test('normal purchase row scope is checked on both request list and special request-history parent lookup', async t => {
  const f = fixture(t);
  const owned = await f.read('purchase-requests', {requestNo: 'DRK-OWN'});
  assert.equal(owned.preview.rows[0].requestNo, 'DRK-OWN');
  assert.doesNotMatch(JSON.stringify(owned.preview), /SECRET|PRIVATE/);
  const history = await f.read('purchase-history', {requestNo: 'DRK-OWN'});
  assert.equal(history.preview.rows[0].action, 'created');
  await assert.rejects(f.read('purchase-history', {requestNo: 'DRK-OTHER'}), {code: 'SELECTION_NOT_FOUND'});
  f.sql.exec(`INSERT INTO user_permission_overrides(user_id,view_id,can_view,can_record,can_edit,can_approve,updated_by_user_id)
    VALUES ('other','purchase',0,0,0,0,'operator')`);
  await assert.rejects(f.authorizeOperationalReport(f.request(), history.accessSpec, 'view'), {code: 'ACCESS_DENIED'});
});

test('BOM and material needs resolve exact product code and approved revision without model-supplied IDs', async t => {
  const f = fixture(t);
  const bom = await f.read('bom-lines', {productCode: 'BPD-10'});
  assert.equal(bom.preview.count, 1);
  assert.equal(bom.preview.rows[0].itemCode, 'ET-SAFE');
  const needs = await f.read('material-needs', {productCode: 'BPD-10', revision: 1, targetCount: 7});
  assert.equal(needs.preview.rows[0].requiredQty, 7);
  await assert.rejects(f.read('material-needs', {bomRevisionId: 'R1', targetCount: 7}), {code: 'INVALID_ARGUMENTS'});
  await assert.rejects(f.read('bom-lines', {productCode: 'BPD-10', revision: 999}), {code: 'SELECTION_NOT_FOUND'});
});

test('exports share exact authorized rows and separate print/export grants, and fail on changed rows', async t => {
  const f = fixture(t);
  const result = await f.read('inventory-items', {warehouseCode: 'WH-VISIBLE'});
  const report = await f.loadOperationalReport(f.request(), result.accessSpec, 'xlsx');
  const print = await f.loadOperationalReport(f.request(), result.accessSpec, 'pdf');
  assert.deepEqual(print, report);
  const {bytes} = await f.operationalWorkbook(f.request(), result.accessSpec);
  const book = XLSX.read(bytes, {type: 'array'});
  const sheet = book.Sheets[book.SheetNames[0]];
  const table = XLSX.utils.sheet_to_json(sheet, {header: 1});
  const qtyIndex = report.columns.findIndex(col => col.key === 'currentQty');
  const lotIndex = report.columns.findIndex(col => col.key === 'lotNumber');
  assert.equal(table[1][qtyIndex], 7);
  assert.equal(table[1][lotIndex], '=SIGNED-LOT');
  assert.equal(sheet[XLSX.utils.encode_cell({r: 1, c: lotIndex})].f, undefined);
  f.sql.prepare("DELETE FROM access_operation_grants WHERE subject_id=? AND scope='warehouse:stock' AND action='export'").run(role);
  await assert.rejects(f.loadOperationalReport(f.request(), result.accessSpec, 'xlsx'), {code: 'ACCESS_DENIED'});
  assert.deepEqual(await f.loadOperationalReport(f.request(), result.accessSpec, 'pdf'), print);
  await assert.rejects(f.loadOperationalReport(f.request('SYN-owner'), result.accessSpec, 'pdf'), {code: 'ACCESS_DENIED'});
  f.sql.exec("UPDATE inventory_items SET current_qty=8 WHERE id='INTERNAL-ROW-V'");
  await assert.rejects(f.loadOperationalReport(f.request(), result.accessSpec, 'pdf'), {code: 'SNAPSHOT_CHANGED'});
});

test('warehouse history needs a bounded selector and equivalent Jalali/Gregorian days are included', async t => {
  const f = fixture(t);
  await assert.rejects(f.read('inventory-movements', {warehouseCode: 'WH-VISIBLE'}), {code: 'REQUIRED_FILTERS'});
  const result = await f.read('inventory-movements', {warehouseCode: 'WH-VISIBLE', from: '1405/08/03', to: '1405/08/04'});
  assert.deepEqual(result.preview.rows.map(row => row.referenceNo).sort(), ['REF-G', 'REF-J']);
  await assert.rejects(f.read('inventory-movements', {from: '1405/01/01', to: '1405/12/01'}), {code: 'INVALID_ARGUMENTS'});
});

test('old manager labels and parent purchase grants cannot bypass current site scope', async t => {
  const f = fixture(t);
  const legacyTitle='مدیر کل محدود';
  f.sql.prepare("UPDATE factory_users SET role_title=? WHERE id='other'").run(legacyTitle);
  f.sql.prepare(`INSERT INTO role_permissions(id,role_title,view_id,can_view,can_record,can_edit,can_approve)
    SELECT 'LEGACY-'||view_id,?,view_id,can_view,can_record,can_edit,can_approve FROM role_permissions WHERE role_title=?`)
    .run(legacyTitle, role);
  f.sql.prepare("UPDATE role_permissions SET can_edit=1 WHERE role_title=? AND view_id='purchase'").run(legacyTitle);
  f.sql.exec(`INSERT INTO user_permission_overrides(user_id,view_id,can_view,can_record,can_edit,can_approve,updated_by_user_id)
    VALUES ('other','purchase',1,0,0,0,'operator')`);
  const visible = await f.read('inventory-items');
  assert.ok(visible.preview.rows.some(row => row.lotNumber === '=SIGNED-LOT'));
  assert.doesNotMatch(JSON.stringify(visible.preview), /SECRET-STOCK|SECRET-LOT/);
  assert.equal((await f.read('purchase-requests', {requestNo: 'DRK-OTHER'})).preview.count, 0);
  f.beforeRecheck(() => f.sql.exec("UPDATE warehouses SET keeper_user_id='outside' WHERE id='visible-wh'"));
  await assert.rejects(f.read('inventory-items'), {code: 'ACCESS_DENIED'});
});

test('weekly injection readers see approved history, and the current review grant controls drafts', async t => {
  const f = fixture(t);
  const injectionRole = 'سرپرست تزریق آزمایشی';
  f.sql.prepare("UPDATE factory_users SET role_title=? WHERE id='other'").run(injectionRole);
  f.sql.prepare(`INSERT INTO role_permissions(id,role_title,view_id,can_view,can_record,can_edit,can_approve)
    VALUES ('TEST-INJECTION-VIEW',?,'injection-plan',1,0,0,1)`).run(injectionRole);
  f.sql.exec(`INSERT INTO injection_weekly_plans
    (id,week_label,product_name,target_count,status,start_date,announced_by_user_id,announced_by_name) VALUES
    ('APPROVED-ROW','آبان','برنامهٔ مجاز',8,'approved','1405/08/02','operator','آزمایش'),
    ('PRIVATE-DRAFT','آبان','پیش‌نویس خصوصی',13,'draft','1405/08/02','operator','آزمایش');`);
  const filters = {from: '1405/08/01', to: '1405/08/03'};
  assert.deepEqual((await f.read('injection-weekly-plans', filters)).preview.rows.map(row => row.status), ['approved']);
  f.sql.prepare(`INSERT INTO role_permissions(id,role_title,view_id,can_view,can_record,can_edit,can_approve)
    VALUES ('TEST-INJECTION-REVIEW',?,'injection-plan:review',1,0,0,0)`).run(injectionRole);
  const reviewed = await f.read('injection-weekly-plans', filters);
  assert.deepEqual(reviewed.preview.rows.map(row => row.status), ['approved','draft']);
  f.sql.exec(`INSERT INTO user_permission_overrides(user_id,view_id,can_view,can_record,can_edit,can_approve,updated_by_user_id)
    VALUES ('other','injection-plan:review',0,0,0,0,'operator')`);
  await assert.rejects(f.authorizeOperationalReport(f.request(), reviewed.accessSpec, 'view'), {code: 'SNAPSHOT_CHANGED'});
});

test('buyer stage can see its own request and the lifecycle rows visible in normal purchasing', async t => {
  const f = fixture(t);
  f.sql.prepare(`INSERT INTO role_permissions(id,role_title,view_id,can_view,can_record,can_edit,can_approve)
    VALUES ('TEST-PURCHASE-BUY',?,'purchase:buy',1,0,0,0)`).run(role);
  f.sql.exec(`INSERT INTO purchase_requests(id,request_no,status,subject,requested_by_user_id,requested_by_name,notes) VALUES
    ('PR-BUYING','DRK-BUYING','purchasing','Visible buying','outside','Synthetic',''),
    ('PR-CHECK','DRK-CHECK','awaiting_confirmation','Visible confirmation','outside','Synthetic',''),
    ('PR-PART','DRK-PART','partially_received','Visible receipt','outside','Synthetic','');`);
  const results = await Promise.all(['DRK-OWN','DRK-BUYING','DRK-CHECK','DRK-PART']
    .map(requestNo => f.read('purchase-requests', {requestNo})));
  assert.deepEqual(results.map(result => result.preview.rows[0]?.requestNo), ['DRK-OWN','DRK-BUYING','DRK-CHECK','DRK-PART']);
  assert.equal((await f.read('purchase-requests', {requestNo: 'DRK-OTHER'})).preview.count, 0);
});

test('a cleanroom section grant and warehouse visibility cannot bypass the site participant rule', async t => {
  const f = fixture(t);
  f.sql.prepare(`INSERT INTO role_permissions(id,role_title,view_id,can_view,can_record,can_edit,can_approve)
    VALUES ('TEST-CLEANROOM-VIEW',?,'cleanroom-requests',1,0,0,0)`).run(role);
  f.sql.exec(`INSERT INTO warehouse_user_access(id,warehouse_id,user_id,can_view,updated_by_user_id)
    VALUES ('TEST-CLEANROOM-WH','clean','other',1,'operator');
    INSERT INTO cleanroom_material_requests(id,request_no,production_order_id,order_code,product_name,bom_revision_id,
      bom_revision_no,cleanroom_warehouse_id,needed_date,requested_by_user_id,requested_by_name,created_at)
    VALUES ('PRIVATE-CLEANROOM-ROW','CR-TEST','O1','DT1','قطعه آزمون','R1',1,'clean','1405/08/03','outside','PRIVATE-ACTOR','1405/08/02');`);
  const dates = {from:'1405/08/02',to:'1405/08/02'};
  await assert.rejects(f.read('cleanroom-material-requests', dates), {code:'ACCESS_DENIED'});
  const supervisor = 'سرپرست تولید';
  f.sql.prepare("UPDATE factory_users SET role_title=? WHERE id='other'").run(supervisor);
  f.sql.prepare(`INSERT INTO role_permissions(id,role_title,view_id,can_view,can_record,can_edit,can_approve)
    SELECT 'SUPERVISOR-'||view_id,?,view_id,can_view,can_record,can_edit,can_approve FROM role_permissions WHERE role_title=?
    ON CONFLICT(role_title,view_id) DO UPDATE SET can_view=excluded.can_view`).run(supervisor, role);
  assert.equal((await f.read('cleanroom-material-requests', dates)).preview.rows[0]?.requestNo, 'CR-TEST');
});
