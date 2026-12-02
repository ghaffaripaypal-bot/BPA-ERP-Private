import assert from 'node:assert/strict';
import test from 'node:test';
import XLSX from 'xlsx-js-style';
import {shortageFixture} from './fixtures/production-plan-shortages-api.mjs';

const role = 'نقش بدون مجوز برنامه';
const product = 'تروکار 10 دوقلو';
const viewScopes = ['warehouse', 'warehouse:stock', 'lot-traceability'];
const outputScopes = ['warehouse', 'warehouse:stock', 'lot-traceability'];

function receive(f, {key, rowId, warehouseId, stockName, lot, date, qty, carton = false}) {
  const workflow = 'WORK-' + key;
  const origin = 'ORIGIN-' + key;
  const batch = 'BATCH-' + key;
  const final = 'RECEIPT-' + key;
  f.sql.prepare(`INSERT INTO workflow_records(id,form_type,plan_id,plan_code,work_order_code,product_name,
    work_date,bom_revision_id,bom_revision_no,accepted_count,record_mode,created_by_user_id,created_by_name)
    VALUES (?,'production','PLAN','PLAN','DT1',?,?,'R1',1,?,'operational','operator','PRIVATE-OPERATOR')`)
    .run(workflow, product, date, qty);
  f.sql.prepare(`INSERT INTO quality_releases(id,release_no,source_type,source_record_id,target_warehouse_id,item_name,
    unit,quantity,lot_number,status,created_by_user_id,created_by_name)
    VALUES (?,?,'production',?,'packing-source',?,'عدد',?,?,'received','operator','PRIVATE-OPERATOR')`)
    .run(origin, origin, workflow, product, qty, lot);
  f.sql.prepare(`INSERT INTO packaging_batches(id,batch_no,source_release_id,source_workflow_record_id,source_inventory_item_id,
    product_name,bom_revision_id,bom_revision_no,source_lot,final_lot,packed_qty,packaging_date,status,created_by_user_id,created_by_name)
    VALUES (?,?,?,?,'ORIGINAL-STOCK',?,'R1',1,?,?,?,'1405/08/10','received','operator','PRIVATE-OPERATOR')`)
    .run(batch, batch, origin, workflow, product, lot, lot, qty);
  if (carton) {
    f.sql.prepare(`INSERT INTO packaging_carton_stages(packaging_batch_id,flow_version,recipe_json,declared_qty,received_qty,
      completed_at,completion_date) VALUES (?,'test','{}',?,?,'2026-11-01T10:00:00Z','1405/08/12')`).run(batch, qty, qty);
  }
  f.sql.prepare(`INSERT INTO quality_releases(id,release_no,source_type,source_record_id,target_warehouse_id,item_name,
    unit,quantity,lot_number,status,created_by_user_id,created_by_name)
    VALUES (?,?,'packaging',?,?,?,'عدد',?,?,'received','operator','PRIVATE-OPERATOR')`)
    .run(final, final, batch, warehouseId, stockName, qty, lot);
  f.sql.prepare(`INSERT INTO inventory_movements(id,movement_type,warehouse_id,item_id,item_name,unit,quantity,
    lot_number,movement_date,reference_no,notes,created_by_user_id,created_by_name)
    VALUES (?,'in',?,?,?,'عدد',?,?,'1405/08/13',?,'PRIVATE-NOTES','operator','PRIVATE-OPERATOR')`)
    .run('MOVE-' + key, warehouseId, rowId, stockName, qty, lot, carton ? batch : final);
}

function fixture(t) {
  const f = shortageFixture();
  t.after(f.close);
  const grantView = f.sql.prepare(`INSERT INTO role_permissions(id,role_title,view_id,can_view,can_record,can_edit,can_approve)
    VALUES (?,?,?,1,0,0,0) ON CONFLICT(role_title,view_id) DO UPDATE SET can_view=1`);
  for (const scope of viewScopes) grantView.run('FG-' + scope, role, scope);
  const grantOutput = f.sql.prepare(`INSERT INTO access_operation_grants(subject_type,subject_id,scope,action,allowed)
    VALUES ('role',?,?,?,1)`);
  for (const scope of outputScopes) {
    for (const action of ['export', 'print']) grantOutput.run(role, scope, action);
  }
  f.sql.exec(`
    INSERT INTO products(id,code,name) VALUES('P12','BPD-12','تروکار 12 دوقلو');
    INSERT INTO warehouses(id,code,name,warehouse_type,is_active) VALUES
      ('fin','WH-FP','انبار محصول نهایی آزمون','finished',1),
      ('fin-old','WH-FIN','انبار محصول قدیمی آزمون','finished',1),
      ('fin-hidden','WH-PRIVATE','انبار خصوصی','finished',1),
      ('raw-other','WH-TEST-RAW','مواد اولیه آزمون','raw',1),
      ('fin-inactive','WH-TEST-INACTIVE','انبار بسته','finished',0),
      ('packing-source','WH-PACK','بسته‌بندی آزمون','packaging',1);
    INSERT INTO warehouse_user_access(id,warehouse_id,user_id,can_view) VALUES
      ('read-fin','fin','other',1),('read-fin-old','fin-old','other',1),
      ('read-raw','raw-other','other',1),('read-inactive','fin-inactive','other',1);
    INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES
      ('FG-LINK','PACK-010','هویت موجودی بچ بسته‌بندی','عدد'),
      ('FG-OLD','OLD-010','تروکار 10 دوقلو','عدد'),
      ('FG-OTHER','BPD-12','تروکار 12 دوقلو','عدد');
    INSERT INTO catalog_identity_events(id,catalog_item_id,revision,product_id,product_code,product_name,reason,
      source_reference,created_by_user_id,created_by_name)
      VALUES ('FG-MAP','FG-OLD',1,'P','BPD-10','تروکار 10 دوقلو','مصوبه آزمایشی','TEST','operator','PRIVATE-OPERATOR');
    INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,unit,lot_number,current_qty) VALUES
      ('STOCK-CARTON','fin','FG-LINK','هویت موجودی بچ بسته‌بندی','عدد','LOT-10-CARTON',12),
      ('STOCK-ORDINARY','fin-old','FG-LINK','هویت موجودی بچ بسته‌بندی','عدد','LOT-10-RECEIPT',7),
      ('STOCK-OLD','fin','FG-OLD','تروکار 10 دوقلو','عدد','=1+1',3),
      ('STOCK-SIZE-12','fin','FG-OTHER','تروکار 12 دوقلو','عدد','LOT-12',101),
      ('STOCK-HIDDEN','fin-hidden','FG-OLD','تروکار 10 دوقلو','عدد','PRIVATE-LOT',100),
      ('STOCK-RAW','raw-other','FG-OLD','تروکار 10 دوقلو','عدد','RAW-LOT',200),
      ('STOCK-INACTIVE','fin-inactive','FG-OLD','تروکار 10 دوقلو','عدد','INACTIVE-LOT',300);
  `);
  receive(f, {key: 'CARTON', rowId: 'STOCK-CARTON', warehouseId: 'fin', stockName: 'هویت موجودی بچ بسته‌بندی',
    lot: 'LOT-10-CARTON', date: '۱۴۰۵/۰۸/۰۲', qty: 12, carton: true});
  receive(f, {key: 'ORDINARY', rowId: 'STOCK-ORDINARY', warehouseId: 'fin-old', stockName: 'هویت موجودی بچ بسته‌بندی',
    lot: 'LOT-10-RECEIPT', date: '1405/08/03', qty: 7});
  const service = f.load(new URL('../app/server/erp-finished-goods-stock.ts', import.meta.url));
  return {
    ...f,
    ...service,
    request: (session = 'SYN-other') => f.request('/api/erp-assistant', session),
    read: (selection = '10 e doghulo') => service.readFinishedGoodsStock(f.request('/api/erp-assistant', 'SYN-other'), {product: selection}),
  };
}

test('approved wording resolves to canonical finished goods only inside the current stock scope', async t => {
  const f = fixture(t);
  for (const alias of ['10e2ghulu', '۱۰ e ٢ GHULU']) {
    assert.equal((await f.read(alias)).preview.productCode,'BPD-10');
  }
  await assert.rejects(f.readFinishedGoodsStock(f.request('SYN-planner'),{product:'10e2ghulu'}), {code:'ACCESS_DENIED'});
  f.sql.exec("UPDATE warehouse_user_access SET can_view=0 WHERE user_id='other' AND warehouse_id IN ('fin','fin-old')");
  await assert.rejects(f.read('10e2ghulu'),{code:'ACCESS_DENIED'});
});

test('current finished stock ties both receipt modes to actual production date and preserves unknown dates', async t => {
  const f = fixture(t);
  const before = f.sql.prepare('SELECT total_changes() n').get().n;
  const result = await f.read();
  assert.equal(result.preview.productCode, 'BPD-10');
  assert.equal(result.preview.total, 22);
  assert.equal(result.preview.rowCount, 3);
  assert.equal(result.preview.dateAccess, 'allowed');
  assert.equal(result.canExport, true);
  assert.equal(result.canPrint, true);
  assert.match(result.filename, /BPD-10\.xlsx$/);
  assert.equal(result.source.scope, 'warehouse:stock');
  assert.deepEqual(result.accessSpec.warehouseIds, ['fin', 'fin-old']);
  assert.equal(result.accessSpec.includeProductionDates, true);
  assert.match(result.accessSpec.fingerprint, /^[a-f0-9]{64}$/);
  assert.equal(result.accessSpec.rows, undefined);
  const dates = Object.fromEntries(result.preview.rows.map(row => [row.lot, row.productionDate]));
  assert.deepEqual(dates, {'LOT-10-CARTON': '1405/08/02', 'LOT-10-RECEIPT': '1405/08/03', '=1+1': null});
  assert.doesNotMatch(JSON.stringify(result.preview), /PRIVATE|STOCK-|WORK-|1405\/08\/1[03]/);
  for (const selection of ['۱۰ دوقلو','۱۰ دو قلو']) {
    assert.equal((await f.read(selection)).preview.productCode,'BPD-10');
  }
  assert.equal(f.sql.prepare('SELECT total_changes() n').get().n, before);
});

test('the generated sheet exactly preserves authorized rows, fixed dates, numeric quantity and formula-safe Lot', async t => {
  const f = fixture(t);
  const {accessSpec} = await f.read('BPD-10');
  const report = await f.loadFinishedGoodsReport(f.request(), accessSpec, 'xlsx');
  assert.equal(report.rows.length, 3);
  assert.equal(report.readAt, accessSpec.readAt);
  assert.equal(report.columns.find(column => column.key === 'quantity').type, 'number');
  assert.equal(report.columns.find(column => column.key === 'productionDate').type, 'date');
  const {bytes, filename, mediaType} = await f.finishedGoodsWorkbook(f.request(), accessSpec);
  assert.match(filename, /BPD-10\.xlsx$/);
  assert.equal(mediaType, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  const book = XLSX.read(bytes, {type: 'array', cellStyles: true});
  const sheet = book.Sheets[book.SheetNames[0]];
  assert.equal(book.Workbook.Views[0].RTL, true);
  const entries = XLSX.utils.sheet_to_json(sheet, {header: 1});
  const headers = report.columns.map(column => column.label);
  assert.deepEqual(entries[0], headers);
  const column = key => report.columns.findIndex(entry => entry.key === key);
  const legacy = entries.findIndex(row => row[column('lot')] === '=1+1');
  const dated = entries.findIndex(row => row[column('lot')] === 'LOT-10-CARTON');
  const cell = (r, key) => sheet[XLSX.utils.encode_cell({r, c: column(key)})];
  assert.equal(cell(legacy, 'lot').t, 's');
  assert.equal(cell(legacy, 'lot').f, undefined);
  assert.equal(cell(dated, 'quantity').t, 'n');
  assert.equal(cell(dated, 'quantity').v, 12);
  assert.equal(cell(dated, 'productionDate').v, '1405/08/02');
  assert.equal(cell(legacy, 'productionDate')?.v ?? '', '');
});

test('different actual production dates for one stock Lot stay ambiguous and product lookup never guesses', async t => {
  const f = fixture(t);
  receive(f, {key: 'DATE-CONFLICT', rowId: 'STOCK-CARTON', warehouseId: 'fin', stockName: 'هویت موجودی بچ بسته‌بندی',
    lot: 'LOT-10-CARTON', date: '1405/08/04', qty: 1});
  const result = await f.read('تروکار ۱۰ دو قلو');
  const conflicted = result.preview.rows.find(row => row.lot === 'LOT-10-CARTON');
  assert.equal(conflicted.productionDate, null);
  assert.equal(conflicted.dateStatus, 'ambiguous');
  await assert.rejects(f.read('10'), {code: 'PRODUCT_AMBIGUOUS'});
  f.sql.exec("INSERT INTO products(id,code,name) VALUES ('DUP','BPD-DUP','تروکار ۱۰ دوقلو')");
  await assert.rejects(f.read(product), {code: 'PRODUCT_AMBIGUOUS'});
});

test('assistant recovers a mistaken stock selector from the question and offers only visible catalog matches', async t => {
  const f = fixture(t);
  f.sql.exec(`
    UPDATE products SET family='تروکار آزمون' WHERE id IN ('P','P12');
    INSERT INTO products(id,code,name,family) VALUES('FG-SECRET','FG-SECRET','تروکار مخفی','تروکار محرمانه');
    INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES('FG-SECRET','FG-SECRET','تروکار مخفی','عدد');
    INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,unit,lot_number,current_qty)
      VALUES('STOCK-SECRET','fin-hidden','FG-SECRET','تروکار مخفی','عدد','LOT-SECRET',80);
  `);
  const {createErpAssistantRoutes}=f.load(new URL('../app/server/erp-assistant-response.ts', import.meta.url));
  const cases = [
    {question:'موجودی تروکار ۱۰ دوقلو را بده؟', args:{family:'محصولات تمام‌شده'}, expected:'BPD-10'},
    {question:'BPD-10', args:{product:'تروکار ده دوقلو'}, expected:'BPD-10'},
    {question:'موجودی تروکار آزمون را بده؟', args:{product:'تروکار'}, expected:'تروکار آزمون'},
    {question:'موجودی تروکار رو بده؟', args:{product:'تروکار'}, choices:['BPD-10','BPD-12']},
  ];
  for (const {question, args, expected, choices} of cases) {
    const handler=createErpAssistantRoutes({async *respond() {
      const report=yield {type:'tool', name:'finished_goods_stock_snapshot', args};
      assert.equal(report.data.productCode || report.data.familyName, expected);
      yield {type:'delta',text:'پاسخ بر اساس موجودی ثبت‌شده'};
    }},{reserve:async()=>{}});
    const url='http://synthetic.invalid/api/erp-assistant';
    const response=await handler.POST(new Request(url,{method:'POST',headers:{
      Origin:new URL(url).origin,'Content-Type':'application/json',Cookie:'bpa_session=SYN-other',
    },body:JSON.stringify({mode:'auto',question})}));
    const frames=(await response.text()).trim().split('\n').map(line=>JSON.parse(line));
    if (expected) {
      assert.equal(frames[0].type,'source',JSON.stringify(frames));
      assert.deepEqual(frames.at(-1),{type:'done',mode:'erp'});
    } else {
      const text=frames.filter(frame=>frame.type==='delta').map(frame=>frame.text).join('');
      for (const choice of choices) assert.ok(text.includes(choice));
      assert.doesNotMatch(text,/FG-SECRET|مخفی|محرمانه/);
      assert.deepEqual(frames.at(-1),{type:'done',mode:'erp'});
    }
  }
});

test('read/export permissions are current, format-specific, and bound to the same owned snapshot', async t => {
  const f = fixture(t);
  const {accessSpec} = await f.read();
  await assert.rejects(f.finishedGoodsWorkbook(f.request('SYN-owner'), accessSpec), {code: 'ACCESS_DENIED'});
  f.sql.prepare("DELETE FROM access_operation_grants WHERE subject_id=? AND scope='lot-traceability' AND action='export'").run(role);
  const restricted = await f.read();
  assert.equal(restricted.canExport, false);
  assert.equal(restricted.canPrint, true);
  assert.equal((await f.loadFinishedGoodsReport(f.request(), accessSpec, 'pdf')).rows.length, 3);
  await assert.rejects(f.finishedGoodsWorkbook(f.request(), accessSpec), {code: 'ACCESS_DENIED'});
  f.sql.prepare("UPDATE role_permissions SET can_view=0 WHERE role_title=? AND view_id='lot-traceability'").run(role);
  await assert.rejects(f.authorizeFinishedGoodsSnapshot(f.request(), accessSpec, 'view'), {code: 'ACCESS_DENIED'});
  const stockOnly = await f.read();
  assert.equal(stockOnly.preview.dateAccess, 'denied');
  assert.equal(stockOnly.preview.total, 22);
  assert.equal(stockOnly.accessSpec.includeProductionDates, false);
  assert.equal(stockOnly.canExport, true);
  const stockReport = await f.loadFinishedGoodsReport(f.request(), stockOnly.accessSpec, 'xlsx');
  assert.equal(stockReport.columns.some(column => column.key === 'productionDate'), false);
  f.sql.exec("DELETE FROM warehouse_user_access WHERE user_id='other' AND warehouse_id='fin'");
  await assert.rejects(f.finishedGoodsWorkbook(f.request(), stockOnly.accessSpec), {code: 'ACCESS_DENIED'});
  f.sql.prepare("UPDATE role_permissions SET can_view=0 WHERE role_title=? AND view_id='warehouse:stock'").run(role);
  await assert.rejects(f.read(), {code: 'ACCESS_DENIED'});
});

test('changed balances refuse a workbook tied to an older snapshot digest', async t => {
  const f = fixture(t);
  const {accessSpec} = await f.read();
  f.sql.exec("UPDATE inventory_items SET current_qty=4 WHERE id='STOCK-OLD'");
  await assert.rejects(f.finishedGoodsWorkbook(f.request(), accessSpec), {code: 'SNAPSHOT_CHANGED'});
});

test('the inventory-only grant exports finished goods but does not bypass production-date authority',async t=>{
  const f=fixture(t),scope='warehouse:inventory-output';
  f.sql.exec("DELETE FROM access_operation_grants WHERE scope IN('warehouse','warehouse:stock','lot-traceability')");
  const stock=()=>f.readFinishedGoodsStock(f.request(),{product:'Trocar 10D',includeProductionDates:false});
  assert.equal((await stock()).canExport,false);
  f.sql.prepare(`INSERT INTO user_permission_overrides(user_id,view_id,can_view,can_record,can_edit,can_approve,updated_by_user_id) VALUES('other',?,1,0,0,0,'test')`).run(scope);
  const grant=f.sql.prepare("INSERT INTO access_operation_grants(subject_type,subject_id,scope,action,allowed) VALUES('user','other',?,?,1)");
  grant.run(scope,'export');grant.run(scope,'print');
  const granted=await stock();assert.equal(granted.canExport,true);assert.equal(granted.canPrint,true);
  const workbook=await f.finishedGoodsWorkbook(f.request(),granted.accessSpec);
  assert.equal(Buffer.from(workbook.bytes).subarray(0,2).toString(),'PK');
  const report=await f.loadFinishedGoodsReport(f.request(),granted.accessSpec,'pdf');
  assert.equal(report.columns.some(column=>column.key==='productionDate'),false);
  const dated=await f.read();assert.equal(dated.accessSpec.includeProductionDates,true);
  assert.equal(dated.canExport,false);assert.equal(dated.canPrint,false);
  await assert.rejects(f.loadFinishedGoodsReport(f.request(),dated.accessSpec,'pdf'),{code:'ACCESS_DENIED'});
});

test('explicit date selection distinguishes a stock-only request from a denied date request', async t => {
  const f = fixture(t);
  const stockOnly = await f.readFinishedGoodsStock(f.request(), {product: 'Trocar 10D', includeProductionDates: false});
  assert.equal(stockOnly.preview.dateAccess, 'not_requested');
  assert.equal(stockOnly.preview.total, 22);
  assert.equal(stockOnly.canExport, true);
  assert.equal(stockOnly.preview.rows.some(row => 'productionDate' in row), false);
  f.sql.prepare("UPDATE role_permissions SET can_view=0 WHERE role_title=? AND view_id='lot-traceability'").run(role);
  await assert.rejects(f.readFinishedGoodsStock(f.request(), {product: 'BPD-10', includeProductionDates: true}),
    {code: 'DATE_ACCESS_DENIED', status: 403});
});

test('contradictory approved product identity cannot be counted and revoked warehouse membership blocks readback', async t => {
  const f = fixture(t);
  f.sql.exec(`INSERT INTO catalog_identity_events(id,catalog_item_id,revision,product_id,product_code,
      product_name,reason,source_reference,created_by_user_id,created_by_name)
    VALUES('CONFLICT','FG-LINK',1,'P12','BPD-12','تروکار 12 دوقلو','مصوبه آزمایشی دوم','TEST','operator','PRIVATE-OPERATOR')`);
  await assert.rejects(f.read(), {code: 'STOCK_IDENTITY_AMBIGUOUS'});
  f.sql.exec("DELETE FROM catalog_identity_events WHERE id='CONFLICT'");
  f.beforeRecheck(() => f.sql.exec("DELETE FROM warehouse_user_access WHERE id='read-fin'"));
  await assert.rejects(f.read(), {code: 'ACCESS_DENIED'});
});

test('an oversized exact stock report is refused without truncating the workbook or preview', async t => {
  const f = fixture(t);
  const insert = f.sql.prepare(`INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,unit,lot_number,current_qty)
    VALUES (?,'fin','FG-OLD',?,'عدد',?,1)`);
  for (let i = 0; i < 498; i++) insert.run('EXTRA-' + i, product, 'EXTRA-' + i);
  await assert.rejects(f.read('BPD-10'), {code: 'REPORT_TOO_LARGE', status: 413});
});
