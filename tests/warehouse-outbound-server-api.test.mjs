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
async function fixture(id, run) {
  const file = new URL(id + '.sqlite', output);
  // The external-connection case always keeps a real file and real second connection.
  const memoryCase=inMemory&&id!=='wh03-lot-race';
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
    assert.match((await responses.find(response => response.status === 409).json()).error, /موجودی.*هم‌زمان/);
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

after(() => {
  writeFileSync(new URL('results.json', output), JSON.stringify({actualRoute: 'app/api/warehouses/route.ts', actualAuth: 'db/auth.ts',
    actualAudit: 'db/audit.ts', actualBinding: 'deployment/node-host/sqlite.mjs', synthetic: true, liveWrites: false, cases: results}, null, 2) + '\n');
  console.log('WH01 server evidence: ' + fileURLToPath(new URL('results.json', output)));
});
