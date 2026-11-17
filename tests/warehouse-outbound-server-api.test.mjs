import test, {after} from 'node:test';
import assert from 'node:assert/strict';
import {copyFileSync, mkdirSync, readFileSync, readdirSync, writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import ts from 'typescript';
import {SqliteBinding} from '../deployment/node-host/sqlite.mjs';
import {runtimeSchemaErrorMessage, RUNTIME_SCHEMA_MISSING} from './helpers/runtime-schema-errors.mjs';

// Execute the current route, authentication/BASE-14 permissions, audit and host
// transaction. Only the database connection points at isolated synthetic data.
const root = new URL('../', import.meta.url);
const inMemory=process.env.BPA_TEST_IN_MEMORY==='1';
const output = new URL(`output/wh01-release-next-20261104/server-${Date.now()}/`, root);
mkdirSync(output, {recursive: true});
let binding;
const database = {getD1: () => binding};
const runtime = {getRuntimeD1: () => binding, runtimeSchemaErrorMessage, RUNTIME_SCHEMA_MISSING};
const cache = new Map();
function load(file) {
  if (file.href === new URL('db', root).href) return database;
  if (file.href === new URL('db/runtime-schema.ts', root).href) return runtime;
  if (cache.has(file.href)) return cache.get(file.href).exports;
  assert.ok(file.href.startsWith(root.href), 'test module must stay in this checkout');
  const loaded = {exports: {}};
  cache.set(file.href, loaded);
  const code = ts.transpileModule(readFileSync(file, 'utf8'), {
    compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022},
    fileName: file.pathname + '.ts',
  }).outputText;
  new Function('require', 'module', 'exports', code)(name => {
    assert.ok(name.startsWith('.'), 'unexpected external dependency: ' + name);
    const target = new URL(name, file);
    if (target.href === new URL('db/', root).href || target.href === new URL('db', root).href) return database;
    if (!/\.(?:ts|mjs)$/.test(target.pathname)) target.pathname += '.ts';
    return load(target);
  }, loaded, loaded.exports);
  return loaded.exports;
}
const api = load(new URL('app/api/warehouses/route.ts', root));
const post = (body, session = 'synthetic-session') => api.POST(new Request('http://synthetic.invalid/api/warehouses', {
  method: 'POST',
  headers: {'Content-Type': 'application/json', ...(session ? {Cookie: 'bpa_session=' + session} : {})},
  body: JSON.stringify(body),
}));
const movement = (extra = {}) => ({action: 'record-movement', movementType: 'out', warehouseId: 'W', itemId: 'A',
  catalogItemId: 'C', lotNumber: 'LOT-1', quantity: 2, movementDate: '1405/08/13', ...extra});
const seed = new URL('seed.sqlite', output);
binding = new SqliteBinding(inMemory?':memory:':fileURLToPath(seed));
for (const file of readdirSync(new URL('drizzle/', root)).filter(file => /^\d{4}_.+\.sql$/.test(file)).sort()) {
  await binding.exec(readFileSync(new URL('drizzle/' + file, root), 'utf8'));
}
await binding.exec(`INSERT INTO factory_users(id,username,display_name,role_title) VALUES
 ('synthetic-manager','wh01-server-manager','Synthetic manager','مدیر تولید'),
 ('synthetic-viewer','wh01-server-viewer','Synthetic viewer','Synthetic warehouse viewer');
 INSERT INTO app_sessions(id,user_id,expires_at) VALUES
 ('synthetic-session','synthetic-manager','2999-01-01 00:00:00'),
 ('synthetic-view-session','synthetic-viewer','2999-01-01 00:00:00');
 INSERT INTO role_permissions(id,role_title,view_id,can_view,can_record,can_edit,can_approve) VALUES
 ('wh01-manager','مدیر تولید','warehouse',1,1,1,0),
 ('wh01-viewer','Synthetic warehouse viewer','warehouse',1,0,0,0);
 INSERT INTO warehouses(id,code,name,warehouse_type) VALUES
 ('W','WH01-SERVER-W','Synthetic warehouse','general'),('Z','WH01-SERVER-Z','Synthetic other warehouse','general');
 UPDATE warehouses SET keeper_user_id='synthetic-manager' WHERE id='W';
 INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES('C','WH01-SERVER-C','Synthetic Part','عدد');`);
assert.equal((await post({action: '__server_test_bootstrap__'})).status, 400);
// Audit schema/index setup is an ordinary bootstrap; finish it before measuring
// rejected requests, without inserting a movement or audit event.
await load(new URL('db/audit.ts', root)).ensureAuditSchema();
const memorySeed=inMemory?binding.database.serialize():null;
binding.close();
binding = null;

const results = [];
function snapshot() {
  const db = binding.database;
  return {
    schema: db.prepare("SELECT type,name,tbl_name,sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' ORDER BY type,name").all(),
    tables: db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all()
      .map(({name}) => [name, db.prepare('SELECT * FROM "' + name.replaceAll('"', '""') + '" ORDER BY rowid').all()]),
  };
}
const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
function stock(id, lot = 'LOT-1', qty = 10, warehouse = 'W') {
  binding.database.prepare('INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,unit,lot_number,current_qty) VALUES(?,?,?,?,?,?,?)')
    .run(id, warehouse, 'C', 'Synthetic Part', 'عدد', lot, qty);
}
function reserve(quantity) {
  binding.database.prepare(`INSERT INTO stock_reservations(id,warehouse_id,catalog_item_id,item_name,quantity,source_type,source_id,source_line_id,status,created_by_user_id,created_by_name)
    VALUES('R','W','C','Synthetic Part',?,'fixture','synthetic','line','active','synthetic-manager','Synthetic manager')`).run(quantity);
}
async function fixture(id, run, {external=false}={}) {
  const file = new URL(id + '.sqlite', output);
  // The external-connection case always keeps a real file and real second connection.
  const memoryCase=inMemory&&!external&&id!=='wh03-lot-race';
  if(!memoryCase){if(inMemory)writeFileSync(file,memorySeed);else copyFileSync(seed,file);}
  binding = new SqliteBinding(memoryCase?memorySeed:fileURLToPath(file));
  try { await run(file); } finally { binding.close(); binding = null; }
}
async function reject(id, request, status, message, session) {
  const before = snapshot();
  const response = await post(request, session);
  const body = await response.json();
  const afterState = snapshot();
  results.push({id, status: response.status, expectedStatus: status, error: body.error,
    beforeSha256: digest(before), afterSha256: digest(afterState), unchanged: digest(before) === digest(afterState)});
  assert.equal(response.status, status, JSON.stringify(body));
  assert.match(body.error, message);
  assert.deepEqual(afterState, before, 'rejected request must leave the complete database and schema unchanged');
  return body;
}

test('actual authenticated API rejects direct overstock on the selected Lot without borrowing other stock', () => fixture('direct-overstock', async () => {
  stock('A', 'LOT-1', 2.25); stock('B', 'LOT-2', 100); stock('Z', 'LOT-1', 1000, 'Z');
  for (const quantity of [3, 2.2504, '2.2500000000000000001']) {
    const body=await reject('overstock-' + quantity, movement({quantity}), 422, /موجودی.*کافی نیست.*LOT-1.*2\.25.*عدد/);
    assert.deepEqual({...body,error:undefined},{error:undefined,code:'INSUFFICIENT_STOCK',availableQty:2.25,itemId:'A',warehouseId:'W',lotNumber:'LOT-1',unit:'عدد'});
  }
}));

test('WH01 precision rejects unrepresentable incoming and outgoing balances without ledger or audit writes',()=>fixture('precision-large',async()=>{
  stock('A','LOT-1',Number.MAX_SAFE_INTEGER-1);
  for(const movementType of ['in','return','out']){
    const body=await reject('precision-'+movementType,movement({movementType,quantity:'0.125'}),409,/دقت موجودی.*ثبت نیست.*گردشی ثبت نشد/);
    assert.equal(body.code,'STOCK_PRECISION_CONFLICT');
  }
}));

test('WH01 exact decimal balance and large whole boundary remain valid',()=>fixture('precision-exact',async()=>{
  stock('A','LOT-1',0.1);
  let response=await post(movement({movementType:'in',quantity:'0.2'}));
  assert.equal(response.status,201,await response.clone().text());
  assert.equal(binding.database.prepare("SELECT current_qty q FROM inventory_items WHERE id='A'").get().q,0.3);
  response=await post(movement({quantity:'0.1'}));assert.equal(response.status,201,await response.clone().text());
  assert.equal(binding.database.prepare("SELECT current_qty q FROM inventory_items WHERE id='A'").get().q,0.2);
  binding.database.prepare("UPDATE inventory_items SET current_qty=? WHERE id='A'").run(Number.MAX_SAFE_INTEGER-1);
  response=await post(movement({movementType:'in',quantity:1}));assert.equal(response.status,201,await response.clone().text());
  assert.equal(binding.database.prepare("SELECT current_qty q FROM inventory_items WHERE id='A'").get().q,Number.MAX_SAFE_INTEGER);
}));

test('WH01 legacy binary fraction noise preserves ordinary incoming return and outgoing movements',()=>fixture('precision-legacy-noise',async()=>{
  stock('A','LOT-1',0.30000000000000004);
  for(const movementType of ['in','return','out']){
    binding.database.prepare("UPDATE inventory_items SET current_qty=? WHERE id='A'").run(0.30000000000000004);
    const response=await post(movement({movementType,quantity:'0.1'}));
    assert.equal(response.status,201,await response.clone().text());
    assert.equal(binding.database.prepare("SELECT current_qty q FROM inventory_items WHERE id='A'").get().q,movementType==='out'?0.20000000000000004:0.4);
  }
}));

test('WH01 generic roundoff uses the existing tolerance without rejecting canonical large fractions',()=>fixture('precision-tolerance',async()=>{
  stock('A','LOT-1',9000000000);
  let response=await post(movement({movementType:'in',quantity:'0.001'}));
  assert.equal(response.status,201,await response.clone().text());
  assert.equal(binding.database.prepare("SELECT current_qty q FROM inventory_items WHERE id='A'").get().q,9000000000.001);
  binding.database.prepare("UPDATE inventory_items SET current_qty=? WHERE id='A'").run(1000000000.0000002);
  response=await post(movement({movementType:'in',quantity:'0.1'}));assert.equal(response.status,201,await response.clone().text());
  assert.equal(binding.database.prepare("SELECT current_qty q FROM inventory_items WHERE id='A'").get().q,1000000000.1000001);
  binding.database.prepare("UPDATE inventory_items SET current_qty=? WHERE id='A'").run(9000000000.000002);
  const body=await reject('precision-over-tolerance',movement({movementType:'in',quantity:'0.001'}),409,/دقت موجودی.*ثبت نیست/);
  assert.equal(body.code,'STOCK_PRECISION_CONFLICT');
}));

test('WH01 generic option never changes strict transfer behavior or permits an unchanged balance',()=>fixture('precision-default',async()=>{
  const {exactTransferBalance}=load(new URL('app/lib/warehouse-transfer-exact.mjs',root));
  assert.throws(()=>exactTransferBalance(binding,'A','W',0.30000000000000004,0.1),/unrepresentable/);
  assert.equal(exactTransferBalance(binding,'A','W',0.30000000000000004,0.1,true).nextQuantity,0.4);
  assert.throws(()=>exactTransferBalance(binding,'A','W',1000000000,0.00000001,true),/unrepresentable/);
  assert.throws(()=>exactTransferBalance(binding,'A','W',Number.MAX_SAFE_INTEGER,0.00000001,true),/unrepresentable/);
}));

test('actual authenticated API rejects zero, negative and nonnumeric outbound without writes', () => fixture('invalid-outbound', async () => {
  stock('A');
  for (const quantity of [0, -1]) await reject('invalid-' + quantity, movement({quantity}), 400, /مقدار/);
  for (const quantity of ['not-a-number', '۲٫۲۵۰۴']) await reject('invalid-text-' + quantity, movement({quantity}), 422, /مقدار.*معتبر/);
}));

test('actual authenticated API normalizes Persian digits and accepts an exact 3-decimal outbound', () => fixture('persian-outbound-exact', async () => {
  stock('A', 'LOT-1', 10);
  const response = await post(movement({quantity: '۲٫۲۵'}));
  assert.equal(response.status, 201, await response.clone().text());
  assert.equal(binding.database.prepare("SELECT current_qty q FROM inventory_items WHERE id='A'").get().q, 7.75);
  assert.equal(binding.database.prepare("SELECT quantity q FROM inventory_movements WHERE item_id='A'").get().q, 2.25);
}));

test('actual session and role/warehouse section permissions reject direct requests before stock writes', () => fixture('authorization', async () => {
  stock('A');
  await reject('no-session', movement(), 401, /وارد سامانه/, '');
  await reject('role-record-denied', movement(), 403, /مجوز/, 'synthetic-view-session');
  binding.database.exec("UPDATE role_permissions SET can_record=1 WHERE id='wh01-viewer'");
  await reject('warehouse-record-denied', movement(), 403, /دسترسی/, 'synthetic-view-session');
  binding.database.exec("INSERT INTO user_permission_overrides(user_id,view_id,can_view,can_record,can_edit,can_approve,updated_by_user_id) VALUES('synthetic-manager','warehouse:out',1,0,0,0,'synthetic-manager')");
  await reject('section-record-denied', movement(), 403, /مجوز/);
}));

test('actual authenticated API allows the exact unreserved stock boundary and audits its identity once', () => fixture('exact-physical', async () => {
  stock('A', 'LOT-1', 2.25); stock('B', 'LOT-2', 100);
  const response = await post(movement({quantity: 2.25}));
  assert.equal(response.status, 201, await response.clone().text());
  assert.equal(binding.database.prepare("SELECT current_qty q FROM inventory_items WHERE id='A'").get().q, 0);
  assert.equal(binding.database.prepare("SELECT current_qty q FROM inventory_items WHERE id='B'").get().q, 100);
  const rows = binding.database.prepare('SELECT item_id,warehouse_id,lot_number,unit,quantity FROM inventory_movements').all();
  assert.deepEqual(rows, [{item_id: 'A', warehouse_id: 'W', lot_number: 'LOT-1', unit: 'عدد', quantity: 2.25}]);
  assert.equal(binding.database.prepare("SELECT COUNT(*) n FROM audit_events WHERE action='record_movement' AND created_by_user_id='synthetic-manager'").get().n, 1);
}));

test('actual authenticated API preserves the pooled reservation and permits only its exact free boundary', () => fixture('exact-free', async () => {
  stock('A'); stock('B', 'LOT-2'); reserve(12);
  await reject('reserved-overstock', movement({quantity: 9}), 409, /رزرو.*قابل خروج آزاد نیست/);
  const reservation = binding.database.prepare('SELECT * FROM stock_reservations').all();
  const response = await post(movement({quantity: 8}));
  assert.equal(response.status, 201, await response.clone().text());
  assert.deepEqual(binding.database.prepare('SELECT * FROM stock_reservations').all(), reservation);
  assert.equal(binding.database.prepare("SELECT SUM(current_qty) q FROM inventory_items WHERE warehouse_id='W'").get().q, 12);
  await reject('reserved-exhausted', movement({quantity: 1}), 409, /رزرو.*قابل خروج آزاد نیست/);
}));

for (const differentLots of [false, true]) {
  test(`actual authenticated overlapping withdrawals preserve ${differentLots ? 'the free pool across two Lots' : 'the same physical Lot'}`, {timeout: 10000}, () => fixture('overlap-' + differentLots, async () => {
    stock('A');
    if (differentLots) { stock('B', 'LOT-2'); reserve(12); }
    const originalBatch = binding.batch.bind(binding);
    let reached = 0;
    let release;
    const bothPreflighted = new Promise(resolve => { release = resolve; });
    let loserBefore;
    let loserAfter;
    binding.batch = async statements => {
      if (!statements.some(statement => /^UPDATE inventory_items SET current_qty =/.test(statement.sql))) return originalBatch(statements);
      // Both requests must pass preflight before either real transaction runs.
      if (++reached === 2) release();
      await bothPreflighted;
      const before = snapshot();
      try { return await originalBatch(statements); } catch (error) {
        loserBefore = before; loserAfter = snapshot(); throw error;
      }
    };
    const responses = await Promise.all([
      post(movement({quantity: 6})),
      post(movement({itemId: differentLots ? 'B' : 'A', lotNumber: differentLots ? 'LOT-2' : 'LOT-1', quantity: 6})),
    ]);
    assert.equal(reached, 2, 'two authorized requests actually reached the stock transaction');
    assert.deepEqual(responses.map(response => response.status).sort(), [201, 409]);
    const conflictResponse = responses.find(response => response.status === 409);
    assert.match(conflictResponse.headers.get('X-BPA-Diagnostic-Id')||'', /^[0-9a-f-]{36}$/);
    const conflict = await conflictResponse.json();
    assert.match(conflict.error, /موجودی.*هم‌زمان/);
    assert.equal(conflict.code, 'STOCK_TRANSACTION_CONFLICT');
    assert.ok(loserBefore && loserAfter, 'real losing transaction must have been observed');
    assert.deepEqual(loserAfter, loserBefore, 'losing transaction must roll back all tables, schema, audit and revisions');
    const db = binding.database;
    assert.equal(db.prepare('SELECT COUNT(*) n FROM inventory_movements').get().n, 1);
    assert.equal(db.prepare('SELECT COUNT(*) n FROM audit_events').get().n, 1);
    assert.equal(db.prepare("SELECT SUM(current_qty) q FROM inventory_items WHERE warehouse_id='W'").get().q, differentLots ? 14 : 4);
    assert.equal(db.prepare('SELECT COUNT(*) n FROM inventory_items WHERE current_qty < 0').get().n, 0);
    if (differentLots) assert.equal(db.prepare("SELECT quantity FROM stock_reservations WHERE id='R'").get().quantity, 12);
    results.push({id: 'overlap-' + differentLots, statuses: responses.map(response => response.status), reached,
      beforeSha256: digest(loserBefore), afterSha256: digest(loserAfter), unchanged: digest(loserBefore) === digest(loserAfter)});
  }));
}

test('an unclassified SQLite JSON error keeps the generic response and does not refresh as a stock fence', () => fixture('unclassified-json', async () => {
  stock('A');
  const originalBatch = binding.batch.bind(binding);
  binding.batch = statements => {
    if (!statements.some(statement => /^UPDATE inventory_items SET current_qty =/.test(statement.sql))) return originalBatch(statements);
    return originalBatch([binding.prepare("SELECT json('malformed fixture value')"), ...statements]);
  };
  const before = snapshot();
  const response = await post(movement());
  const body = await response.json();
  assert.equal(response.status, 409);
  assert.equal(body.code, undefined);
  assert.equal(response.headers.has('X-BPA-Diagnostic-Id'), false);
  assert.match(body.error, /وضعیت سند یا موجودی/);
  assert.deepEqual(snapshot(), before);
}));

test('WH03 actual authenticated API rejects unknown or unrelated Lot references without writes', () => fixture('wh03-unrelated-lots', async () => {
  stock('A'); stock('Z', 'LOT-1', 100, 'Z');
  binding.database.exec("INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES('D','WH03-OTHER','Synthetic Other','عدد'); INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,unit,lot_number,current_qty) VALUES('DROW','W','D','Synthetic Other','عدد','OTHER-ITEM-LOT',10)");
  for (const [id, fields, status, message] of [
    ['unknown-row', {itemId: 'MISSING'}, 400, /کالا.*Lot.*این انبار موجود نیست/],
    ['wrong-warehouse', {itemId: 'Z'}, 400, /کالا.*Lot.*این انبار موجود نیست/],
    ['unknown-lot', {itemId: '', lotNumber: 'NONEXISTENT-LOT'}, 400, /کالا.*Lot.*این انبار موجود نیست/],
    ['other-item-lot', {itemId: '', lotNumber: 'OTHER-ITEM-LOT'}, 400, /کالا.*Lot.*این انبار موجود نیست/],
    ['explicit-unrelated-lot', {itemId: 'A', lotNumber: 'OTHER-ITEM-LOT'}, 409, /Lot.*تطابق ندارد/],
  ]) await reject('wh03-' + id, movement(fields), status, message);
}));

test('WH03 actual authenticated API uses the selected physical identity and preserves real blank Lot stock', () => fixture('wh03-valid-lots', async () => {
  stock('A'); stock('BLANK', '', 3);
  binding.database.exec("INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES('D','WH03-STALE','Synthetic stale hint','بسته')");
  // An explicit physical ID remains authoritative over stale display hints;
  // rejecting these hints would break the existing legacy canonical contract.
  const canonical = await post(movement({catalogItemId: 'D', itemName: 'Stale hint', unit: 'kg'}));
  assert.equal(canonical.status, 201, await canonical.clone().text());
  const blank = await post(movement({itemId: 'BLANK', lotNumber: '', quantity: 1}));
  assert.equal(blank.status, 201, await blank.clone().text());
  assert.deepEqual(binding.database.prepare('SELECT item_id,warehouse_id,item_name,unit,lot_number,quantity FROM inventory_movements ORDER BY rowid').all(), [
    {item_id: 'A', warehouse_id: 'W', item_name: 'Synthetic Part', unit: 'عدد', lot_number: 'LOT-1', quantity: 2},
    {item_id: 'BLANK', warehouse_id: 'W', item_name: 'Synthetic Part', unit: 'عدد', lot_number: '', quantity: 1},
  ]);
  assert.equal(binding.database.prepare('SELECT COUNT(*) n FROM audit_events').get().n, 2);
  assert.equal(binding.database.prepare("SELECT current_qty q FROM inventory_items WHERE id='A'").get().q, 8);
  assert.equal(binding.database.prepare("SELECT current_qty q FROM inventory_items WHERE id='BLANK'").get().q, 2);
}));

test('WH03 actual authenticated API rechecks Lot identity after another connection commits a change', () => fixture('wh03-lot-race', async file => {
  stock('A');
  const originalBatch = binding.batch.bind(binding);
  let externalState;
  binding.batch = statements => {
    if (!externalState && statements.some(statement => /^UPDATE inventory_items SET current_qty =/.test(statement.sql))) {
      const external = new SqliteBinding(fileURLToPath(file));
      try { external.database.prepare("UPDATE inventory_items SET lot_number='LOT-CHANGED' WHERE id='A'").run(); }
      finally { external.close(); }
      externalState = snapshot();
    }
    return originalBatch(statements);
  };
  const response = await post(movement());
  const body = await response.json();
  assert.ok(externalState, 'authorized request must reach the actual stock transaction after preflight');
  assert.equal(response.status, 409, JSON.stringify(body));
  assert.match(body.error, /موجودی.*هم‌زمان/);
  const afterState = snapshot();
  assert.deepEqual(afterState, externalState, 'rejected request must preserve the externally committed Lot and all tables/schema/revisions');
  assert.equal(binding.database.prepare("SELECT current_qty q FROM inventory_items WHERE id='A'").get().q, 10);
  assert.equal(binding.database.prepare('SELECT COUNT(*) n FROM inventory_movements').get().n, 0);
  assert.equal(binding.database.prepare('SELECT COUNT(*) n FROM audit_events').get().n, 0);
  results.push({id: 'wh03-lot-race', status: response.status, actualExternalConnection: true,
    beforeSha256: digest(externalState), afterSha256: digest(afterState), unchanged: digest(externalState) === digest(afterState)});
}));

function qcReceipt(id,itemId,{status='pending_qc',warehouse='W'}={}){
  const row=binding.database.prepare('SELECT * FROM inventory_items WHERE id=?').get(itemId);
  binding.database.prepare(`INSERT INTO quality_releases(id,release_no,source_type,source_record_id,target_warehouse_id,item_name,unit,quantity,lot_number,status,qc_status,qc_comment,created_by_user_id,created_by_name)
    VALUES(?,?,'production',?,?,?,?,?,?,'received',?,'QC_PRIVATE_COMMENT','synthetic-manager','PRIVATE_SOURCE_ACTOR')`).run(id,id,'SRC-'+id,warehouse,row.item_name,row.unit,10,row.lot_number,status);
  binding.database.prepare(`INSERT INTO inventory_movements(id,movement_type,warehouse_id,item_id,item_name,unit,quantity,lot_number,movement_date,reference_no,created_by_user_id,created_by_name)
    VALUES(?,'in',?,?,?,?,?,?, '1405/08/13',?,'synthetic-manager','Synthetic manager')`).run(id+'-IN',warehouse,itemId,row.item_name,row.unit,10,row.lot_number,id);
}

test('WH03 QC metadata and FIFO are exact-row projections with minimal source descriptors',()=>fixture('wh03-qc-metadata',async()=>{
  stock('A');stock('B');qcReceipt('Q','A',{status:'qc_rejected'});
  binding.database.exec("UPDATE inventory_items SET created_at='2026-01-01 00:00:00' WHERE id='A';UPDATE inventory_items SET created_at='' WHERE id='B'");
  const response=await api.GET(new Request('http://synthetic.invalid/api/warehouses',{headers:{Cookie:'bpa_session=synthetic-session'}}));
  assert.equal(response.status,200);const body=await response.json(),a=body.items.find(row=>row.id==='A'),b=body.items.find(row=>row.id==='B');
  assert.equal(a.outboundLot.blocked,true);assert.equal(b.outboundLot.blocked,false);assert.equal(b.outboundLot.qcStatus,'unknown');
  assert.equal(a.outboundLot.fifoAt,'2026-01-01T00:00:00.000Z');assert.equal(b.outboundLot.fifoAt,null);assert.equal(a.outboundLot.expiryDate,null);
  assert.deepEqual(a.outboundLot.sources,[{kind:'release',id:'Q',status:'qc_rejected'}]);
  assert.doesNotMatch(JSON.stringify(a.outboundLot),/QC_PRIVATE_COMMENT|PRIVATE_SOURCE_ACTOR|source_record|warehouse_id|snapshot/);
}));

test('WH03 explicit linked rejected receipt blocks only its physical row, pending QC stays usable',()=>fixture('wh03-qc-blocked',async()=>{
  stock('A');stock('B');qcReceipt('Q','A',{status:'qc_rejected'});
  const body=await reject('wh03-explicit-rejected',movement(),409,/قرنطینه|مردود/);assert.equal(body.code,'OUTBOUND_LOT_BLOCKED');
  const other=await post(movement({itemId:'B'}));assert.equal(other.status,201,await other.clone().text());
  binding.database.exec("UPDATE quality_releases SET qc_status='pending_qc' WHERE id='Q'");
  const pending=await post(movement());assert.equal(pending.status,201,await pending.clone().text());
}));

test('WH03 current direct-row NCR quarantine blocks a blank Lot without making Lot mandatory',()=>fixture('wh03-qc-blank-ncr',async()=>{
  stock('A','');stock('B','');
  binding.database.exec(`INSERT INTO qc_inspections(id,inspection_no,template_id,template_name,stage,inventory_item_id,product_name,lot_number,result,inspected_by_user_id,inspected_by_name)
    VALUES('I','I','','Synthetic','incoming','A','Synthetic Part','','fail','synthetic-manager','Synthetic manager');
    INSERT INTO quality_nonconformities(id,ncr_no,inspection_id,source_release_id,product_name,lot_number,unit,status,disposition,created_by_user_id,created_by_name)
    VALUES('N','N','I','','Synthetic Part','','عدد','quarantined','quarantine','synthetic-manager','Synthetic manager')`);
  await reject('wh03-blank-ncr',movement({lotNumber:''}),409,/قرنطینه|مردود/);
  const blank=await post(movement({itemId:'B',lotNumber:''}));assert.equal(blank.status,201,await blank.clone().text());
  binding.database.exec("UPDATE quality_nonconformities SET status='closed_released' WHERE id='N'");
  const released=await post(movement({lotNumber:''}));assert.equal(released.status,201,await released.clone().text());
}));

test('WH03 received revision compensation and smaller rereceipt retain current rejected QC',()=>fixture('wh03-qc-revision',async()=>{
  stock('A','LOT-1',8);qcReceipt('Q','A',{status:'qc_rejected'});
  binding.database.exec(`UPDATE quality_releases SET quantity=8 WHERE id='Q';
    INSERT INTO inventory_movements(id,movement_type,warehouse_id,item_id,item_name,unit,quantity,lot_number,movement_date,reference_no,created_by_user_id,created_by_name)
    VALUES('REV','adjustment','W','A','Synthetic Part','عدد',-10,'LOT-1','1405/08/13','Q','synthetic-manager','Synthetic manager'),
    ('NEW-IN','in','W','A','Synthetic Part','عدد',8,'LOT-1','1405/08/13','Q','synthetic-manager','Synthetic manager')`);
  const body=await reject('wh03-revised-receipt',movement(),409,/قرنطینه|مردود/);assert.equal(body.code,'OUTBOUND_LOT_BLOCKED');
}));

test('WH03 actual positive-quantity outgoing movement preserves remaining source after a later rejection',()=>fixture('wh03-qc-positive-out',async()=>{
  stock('A');qcReceipt('Q','A');
  const first=await post(movement({quantity:3,referenceNo:'Q'}));assert.equal(first.status,201,await first.clone().text());
  assert.equal(binding.database.prepare("SELECT quantity FROM inventory_movements WHERE movement_type='out'").get().quantity,3);
  binding.database.exec("UPDATE quality_releases SET qc_status='qc_rejected' WHERE id='Q'");
  await reject('wh03-remaining-seven',movement(),409,/قرنطینه|مردود/);
  assert.equal(binding.database.prepare("SELECT current_qty q FROM inventory_items WHERE id='A'").get().q,7);
}));

function transferFixture({injection=false}={}){
  stock('S','LOT-1',0,'Z');stock('A','LOT-1',injection?8:10);
  if(injection)qcReceipt('Q','A',{status:'qc_rejected'});else qcReceipt('Q','S',{status:'qc_rejected',warehouse:'Z'});
  const ref=injection?'Q':'TX',quantity=injection?8:10;
  binding.database.prepare(`INSERT INTO warehouse_transfers(id,transfer_no,status,source_warehouse_id,target_warehouse_id,item_id,item_name,unit,quantity,lot_number,qc_status,requested_by_user_id,requested_by_name)
    VALUES('T',?,'received','Z','W','S','Synthetic Part','عدد',?,'LOT-1','pending','synthetic-manager','Synthetic manager')`).run(ref,quantity);
  binding.database.prepare(`INSERT INTO inventory_movements(id,movement_type,warehouse_id,item_id,item_name,unit,quantity,lot_number,movement_date,reference_no,created_by_user_id,created_by_name)
    VALUES('DISPATCH','out','Z','S','Synthetic Part','عدد',?,'LOT-1','1405/08/13',?,'synthetic-manager','PRIVATE_SOURCE_ACTOR')`).run(quantity,ref);
  if(!injection)binding.database.exec(`INSERT INTO inventory_movements(id,movement_type,warehouse_id,item_id,item_name,unit,quantity,lot_number,movement_date,reference_no,created_by_user_id,created_by_name)
    VALUES('DEST-IN','in','W','A','Synthetic Part','عدد',10,'LOT-1','1405/08/13','TX','synthetic-manager','Synthetic manager')`);
}
function injectionFixture({withHandoff=true}={}){
  transferFixture({injection:true});
  binding.database.exec(`UPDATE quality_releases SET source_type='injection',source_record_id='WF' WHERE id='Q';UPDATE inventory_movements SET quantity=8 WHERE id='Q-IN';
    INSERT INTO workflow_records(id,form_type,plan_id,plan_code,work_order_code,product_name,work_date,accepted_count,record_mode,created_by_user_id,created_by_name)
    VALUES('WF','injection','','','','Synthetic Part','1405/08/13',10,'operational','synthetic-manager','Synthetic manager');
    INSERT INTO inventory_movements(id,movement_type,warehouse_id,item_id,item_name,unit,quantity,lot_number,movement_date,reference_no,created_by_user_id,created_by_name)
    VALUES('ORIGIN','in','Z','S','Synthetic Part','عدد',10,'LOT-1','1405/08/13','WF','synthetic-manager','Synthetic manager'),
    ('SCRAP','processing_scrap','Z','S','Synthetic Part','عدد',-2,'LOT-1','1405/08/13','Q','synthetic-manager','Synthetic manager');
    INSERT INTO injection_output_receipts(workflow_record_id,warehouse_id,catalog_item_id,inventory_item_id,quantity,created_movement_id,created_by_user_id,created_by_name)
    VALUES('WF','Z','C','S',10,'ORIGIN','synthetic-manager','Synthetic manager')`);
  if(withHandoff)binding.database.exec(`INSERT INTO injection_output_handoffs(workflow_record_id,release_id,transfer_id,source_movement_id,scrap_movement_id,received_quantity,scrap_quantity,actor_id,actor_name)
    VALUES('WF','Q','T','DISPATCH','SCRAP',8,2,'synthetic-manager','Synthetic manager')`);
}
test('WH03 actual injection shared release/transfer number requires its explicit receipt and workflow pointers',()=>fixture('wh03-qc-injection-alias',async()=>{
  injectionFixture();
  const body=await reject('wh03-injection-alias',movement(),409,/قرنطینه|مردود/);assert.equal(body.code,'OUTBOUND_LOT_BLOCKED');
}));

test('WH03 inherited upstream QC is visible without exposing hidden warehouse or private source payload',()=>fixture('wh03-qc-private-upstream',async()=>{
  transferFixture();binding.database.exec(`INSERT INTO warehouse_user_access(id,warehouse_id,user_id,can_view,can_record,can_edit,can_approve)
    VALUES('VIEW-W','W','synthetic-viewer',1,0,0,0)`);
  const response=await api.GET(new Request('http://synthetic.invalid/api/warehouses',{headers:{Cookie:'bpa_session=synthetic-view-session'}}));
  assert.equal(response.status,200);const body=await response.json();assert.deepEqual(body.items.map(row=>row.id),['A']);
  assert.ok(!body.warehouses.some(row=>row.id==='Z'));assert.equal(body.items[0].outboundLot.blocked,true);
  assert.ok(body.items[0].outboundLot.sources.some(source=>source.kind==='release'&&source.id==='Q'));
  assert.doesNotMatch(JSON.stringify(body),/QC_PRIVATE_COMMENT|PRIVATE_SOURCE_ACTOR|"snapshot"|"source_record_id"|"source_warehouse_id"/);
}));

for(const change of ['status','new-release','new-ncr','upstream-status','new-dispatch','new-injection-handoff'])test('WH03 exact QC '+change+' after preflight is fenced through a real independent connection',()=>fixture('wh03-qc-race-'+change,async file=>{
  if(change==='new-injection-handoff')injectionFixture({withHandoff:false});
  else if(change==='upstream-status'||change==='new-dispatch'){
    transferFixture();if(change==='upstream-status')binding.database.exec("UPDATE quality_releases SET qc_status='pending_qc' WHERE id='Q'");else binding.database.exec("DELETE FROM inventory_movements WHERE id='DISPATCH'");
  }else{stock('A');if(change!=='new-release')qcReceipt('Q','A');}
  if(change==='new-release')binding.database.exec(`INSERT INTO inventory_movements(id,movement_type,warehouse_id,item_id,item_name,unit,quantity,lot_number,movement_date,reference_no,created_by_user_id,created_by_name)
    VALUES('Q-IN','in','W','A','Synthetic Part','عدد',10,'LOT-1','1405/08/13','Q','synthetic-manager','Synthetic manager')`);
  const original=binding.batch.bind(binding);let externalState;
  binding.batch=async statements=>{
    if(!externalState&&statements.some(statement=>statement.sql.includes('OUTBOUND_LOT_STATE_CHANGED'))){
      const external=new SqliteBinding(fileURLToPath(file));try{
        if(change==='status'||change==='upstream-status')external.database.exec("UPDATE quality_releases SET qc_status='qc_rejected' WHERE id='Q'");
        if(change==='new-release')external.database.exec(`INSERT INTO quality_releases(id,release_no,source_type,source_record_id,target_warehouse_id,item_name,unit,quantity,lot_number,status,qc_status,created_by_user_id,created_by_name)
          VALUES('Q','Q','production','S','W','Synthetic Part','عدد',10,'LOT-1','received','qc_rejected','synthetic-manager','Synthetic manager')`);
        if(change==='new-ncr')external.database.exec(`INSERT INTO quality_nonconformities(id,ncr_no,inspection_id,source_release_id,product_name,lot_number,unit,status,disposition,created_by_user_id,created_by_name)
          VALUES('N','N','','Q','Synthetic Part','LOT-1','عدد','quarantined','quarantine','synthetic-manager','Synthetic manager')`);
        if(change==='new-dispatch')external.database.exec(`INSERT INTO inventory_movements(id,movement_type,warehouse_id,item_id,item_name,unit,quantity,lot_number,movement_date,reference_no,created_by_user_id,created_by_name)
          VALUES('DISPATCH','out','Z','S','Synthetic Part','عدد',10,'LOT-1','1405/08/13','TX','synthetic-manager','Synthetic manager')`);
        if(change==='new-injection-handoff')external.database.exec(`INSERT INTO injection_output_handoffs(workflow_record_id,release_id,transfer_id,source_movement_id,scrap_movement_id,received_quantity,scrap_quantity,actor_id,actor_name)
          VALUES('WF','Q','T','DISPATCH','SCRAP',8,2,'synthetic-manager','Synthetic manager')`);
      }finally{external.close();}externalState=snapshot();
    }
    return original(statements);
  };
  const response=await post(movement()),body=await response.json();assert.ok(externalState,'the real guarded transaction must be reached');
  assert.equal(response.status,409,JSON.stringify(body));assert.match(body.error,/تغییر|هم‌زمان|تازه/);
  assert.deepEqual(snapshot(),externalState,'losing transaction preserves all externally committed QC and every other table');
},{external:true}));

test('WH03 unrelated-row QC race stays independent and does not cause a false stockout conflict',()=>fixture('wh03-qc-race-unrelated',async file=>{
  stock('A');stock('Z','LOT-1',10,'Z');qcReceipt('Q','A');qcReceipt('OTHER','Z',{warehouse:'Z'});
  const original=binding.batch.bind(binding);let reached=false;
  binding.batch=async statements=>{
    if(!reached&&statements.some(statement=>statement.sql.includes('OUTBOUND_LOT_STATE_CHANGED'))){
      reached=true;const external=new SqliteBinding(fileURLToPath(file));try{external.database.exec("UPDATE quality_releases SET qc_status='qc_rejected' WHERE id='OTHER'");}finally{external.close();}
    }return original(statements);
  };
  const response=await post(movement());assert.ok(reached,'a real QC guard must be observed');assert.equal(response.status,201,await response.clone().text());
  assert.equal(binding.database.prepare("SELECT current_qty q FROM inventory_items WHERE id='A'").get().q,8);
  assert.equal(binding.database.prepare("SELECT qc_status s FROM quality_releases WHERE id='OTHER'").get().s,'qc_rejected');
},{external:true}));

after(() => {
  writeFileSync(new URL('results.json', output), JSON.stringify({actualRoute: 'app/api/warehouses/route.ts', actualAuth: 'db/auth.ts',
    actualAudit: 'db/audit.ts', actualBinding: 'deployment/node-host/sqlite.mjs', synthetic: true, liveWrites: false, cases: results}, null, 2) + '\n');
  console.log('WH01 server evidence: ' + fileURLToPath(new URL('results.json', output)));
});

function markUnknownStock(db,itemId){
 db.exec("CREATE TABLE IF NOT EXISTS injection_return_stock_origins(item_id TEXT PRIMARY KEY,return_audit_id TEXT NOT NULL);INSERT INTO audit_events(id,area,action,entity_type,entity_id,summary,created_by_user_id,created_by_name) VALUES('synthetic-return','injection','confirm_report_return','workflow','synthetic-report','fixture','synthetic','fixture');");
 db.prepare("INSERT INTO injection_return_stock_origins(item_id,return_audit_id) VALUES(?,'synthetic-return')").run(itemId);
}

test('unknown return stock cannot absorb ordinary manual inbound, but explicit outbound preserves identity', () => fixture('unknown-raw-manual', async () => {
 stock('A','',10);
 markUnknownStock(binding.database,'A');
 const rejected=await post(movement({movementType:'in',lotNumber:'',quantity:2}));
 assert.equal(rejected.status,409,await rejected.clone().text());
 assert.equal((await post(movement({movementType:'in',itemId:'',lotNumber:'',quantity:2}))).status,201);
 assert.equal(binding.database.prepare("SELECT current_qty q FROM inventory_items WHERE id='A'").get().q,10);
 assert.equal(binding.database.prepare("SELECT count(*) n FROM inventory_items WHERE warehouse_id='W' AND lot_number=''").get().n,2);
 assert.equal((await post(movement({lotNumber:'',quantity:1,supplier:'not-a-source'}))).status,201);
 assert.deepEqual(binding.database.prepare("SELECT current_qty q,supplier,lot_number FROM inventory_items WHERE id='A'").get(),{q:9,supplier:'',lot_number:''});
 const movementRow=binding.database.prepare("SELECT item_id,supplier,lot_number FROM inventory_movements WHERE movement_type='out'").get();
 assert.deepEqual(movementRow,{item_id:'A',supplier:'',lot_number:''});
}));
