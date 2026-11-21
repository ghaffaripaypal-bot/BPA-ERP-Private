import test, {after} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, readFileSync, readdirSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import ts from 'typescript';
import {SqliteBinding} from '../deployment/node-host/sqlite.mjs';
import {productionSupplyProjection} from '../app/lib/production-supply.mjs';

const root = new URL('../', import.meta.url);
const data = source => 'data:text/javascript;base64,' + Buffer.from(source).toString('base64');
const directory = mkdtempSync(join(tmpdir(), 'bpa-purchase-cold-'));
const legacyColumns = ['approval_comment', 'attachment_name', 'attachment_type', 'attachment_data'];
let binding, db, adapter, sequence = 0;
// Authentication, SMS and files are synthetic; primary concurrency uses the unmodified host binding.
globalThis.__purchaseColdSchema = {get adapter() { return adapter; },
  actor: {id: 'usr-milad-zamani', displayName: 'synthetic manager', roleTitle: 'مدیر تولید'}};
const auth = data("export const requireSessionUser=async()=>globalThis.__purchaseColdSchema.actor;export const hasRolePermission=async()=>true;export const requireRolePermission=async()=>{};export const permissionsForUser=async u=>u.id==='usr-milad-zamani'?[{viewId:'purchase',canView:1},{viewId:'purchase:decision',canView:1}]:[];export const canCreatePurchaseRequest=()=>true;export const isProductionManager=()=>true;export const isPurchaser=()=>false;export const isPurchaseWarehouseReceiver=()=>false;");
const scope = data(ts.transpileModule(readFileSync(new URL('db/purchase-access.ts', root), 'utf8')
  .replace("'./auth'", JSON.stringify(auth)), {compilerOptions: {module: ts.ModuleKind.ESNext}}).outputText);
// Keep the actual runtime getter/error formatter; only inject its environment DB binding.
const runtime=data(ts.transpileModule(readFileSync(new URL('db/runtime-schema.ts',root),'utf8').replace('from "."', 'from '+JSON.stringify(data('export const getD1=()=>globalThis.__purchaseColdSchema.adapter;'))),{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText);
const routePath = 'app/api/purchase-requests/route.ts';
const routeSource = readFileSync(new URL(routePath, root), 'utf8')
  .replace(/(['"])cloudflare:workers\1/, JSON.stringify(data('export const env={}')))
  .replace(/(['"])\.\.\/\.\.\/\.\.\/db\/auth\1/, JSON.stringify(auth))
  .replace(/(['"])\.\.\/\.\.\/\.\.\/db\/purchase-access\1/, JSON.stringify(scope))
  .replace(/(['"])\.\.\/\.\.\/\.\.\/db(?:\/runtime-schema)?\1/, JSON.stringify(runtime))
  .replace(/(['"])\.\.\/\.\.\/\.\.\/db\/files\1/, JSON.stringify(data('export const storePrivateAttachment=async(c,n,t,d)=>d;')))
  .replace(/(['"])\.\.\/\.\.\/\.\.\/db\/sms\1/, JSON.stringify(data('export const sendWorkflowSms=async()=>({sent:false});export const workflowSmsDateTime=()=>"test";')))
  .replace(/(['"])(\.\.\/\.\.\/lib\/[^'"\n]+\.mjs)\1/g, (_, quote, path) => JSON.stringify(new URL(path, new URL(routePath, root)).href));
const api = await import(data(ts.transpileModule(routeSource, {
  compilerOptions: {module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022},
}).outputText));

function fixture({without102 = false} = {}) {
  binding?.close();
  binding = new SqliteBinding(join(directory, 'case-' + (++sequence) + '.sqlite'));
  adapter = binding;
  db = binding.database;
  for (const file of readdirSync(new URL('drizzle/', root)).filter(file => /^\d{4}_.+\.sql$/.test(file)).sort()) {
    if (without102 && file.startsWith('0102_')) continue;
    const sqlText = readFileSync(new URL('drizzle/' + file, root), 'utf8');
    // Later migrations (0106, 0112, 0131...) extend the receipt tables; a cold database without 0102 cannot have them either.
    if (without102 && /purchase_receipt_lines|purchase_receipt/.test(sqlText)) continue;
    db.exec(sqlText);
  }
  db.exec("" +
    "INSERT INTO warehouses(id,code,name) VALUES('W','W','synthetic warehouse');" +
    "INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES('C','EC1','synthetic part','عدد');" +
    "INSERT INTO products(id,code,name) VALUES('P','BPD-10','synthetic product');" +
    "INSERT INTO bom_revisions(id,product_id,revision_no,status) VALUES('R1','P',1,'active');" +
    "INSERT INTO bom_lines(id,bom_revision_id,item_name,item_code,unit,quantity) VALUES('L1','R1','synthetic part','EC1','عدد','1');" +
    "INSERT INTO production_orders(id,order_code,plan_id,plan_code,product_name,bom_revision_id,bom_revision_no,work_date,target_count,responsible_name,created_by_user_id,created_by_name) VALUES" +
    "('O1','DT1','PRIVATE-PLAN','PRIVATE-CODE','synthetic product','R1',1,'1405/08/01',4,'test','test','test')," +
    "('O2','DT2','PRIVATE-PLAN','PRIVATE-CODE','synthetic product','R1',1,'1405/08/01',6,'test','test','test');");
  assert.equal(db.pragma('foreign_keys', {simple: true}), 1);
}
after(() => {
  binding?.close();
  rmSync(directory, {recursive: true, force: true});
  delete globalThis.__purchaseColdSchema;
});
const columns = () => db.prepare('PRAGMA table_info(purchase_requests)').all();
const count = table => db.prepare('SELECT count(*) n FROM ' + table).get().n;
const read = () => api.GET(new Request('http://localhost/api/purchase-requests'));
const linked = (item, key = crypto.randomUUID()) => api.POST(new Request('http://localhost/api/purchase-requests', {
  method: 'POST', headers: {'Idempotency-Key': key},
  body: JSON.stringify({action: 'create', sourceType: 'production_shortage', items: [item]}),
}));
async function sourceLine(ids = ['O1', 'O2']) {
  const projection = await productionSupplyProjection(binding);
  return {
    catalogItemId: 'C', itemName: 'synthetic part', unit: 'عدد', quantity: 2, warehouseId: 'W',
    sourceType: 'production_shortage', workOrderIds: ids,
    orderQuantities: ids.map(orderId => ({orderId, quantity: 2 / ids.length})),
    expectedShortage: projection.orders.filter(order => ids.includes(order.id))
      .reduce((total, order) => total + order.lines.find(line => line.catalogItemId === 'C').shortage, 0),
    readRevision: projection.orders[0].readRevision,
  };
}
function assertCounts(documents = 1, claims = 2) {
  for (const table of ['purchase_requests', 'purchase_request_history', 'operation_requests', 'purchase_request_sources']) {
    assert.equal(count(table), documents, table);
  }
  assert.equal(count('purchase_shortage_claims'), claims);
  for (const table of ['inventory_items', 'inventory_movements', 'stock_reservations', 'finance_transactions']) {
    assert.equal(count(table), 0, table);
  }
}
async function assertStatuses(responses, expected) {
  assert.deepEqual(responses.map(response => response.status).sort(), expected,
    JSON.stringify(await Promise.all(responses.map(response => response.clone().json()))));
}
function assertLegacyDefinitions() {
  for (const name of legacyColumns) {
    const column = columns().find(column => column.name === name);
    assert.ok(column, name);
    assert.equal(column.type, 'TEXT', name);
    assert.equal(column.notnull, 1, name);
    assert.equal(column.dflt_value, "''", name);
  }
}
// Current contract: request handlers never repair schema. Record exact SQL to prove it.
function observeSql(failRead='') {
 const statements=[];let fired=false;
 adapter={prepare(sql){statements.push(sql);if(failRead&&sql==='SELECT revision FROM production_supply_revision WHERE id=1'&&!fired){fired=true;throw Error(failRead);}return binding.prepare(sql);},batch:rows=>binding.batch(rows)};
 return {statements,fired:()=>fired};
}
function snapshot(){return {schema:db.prepare("SELECT type,name,sql FROM sqlite_schema ORDER BY type,name").all(),tables:Object.fromEntries(db.prepare("SELECT name FROM sqlite_schema WHERE type='table' ORDER BY name").all().map(({name})=>[name,db.prepare('SELECT * FROM "'+name.replaceAll('"','""')+'"').all()]))};}
function noDdl(log){assert.ok(!log.some(sql=>/^\s*(ALTER|CREATE|DROP|REINDEX|VACUUM)\b/i.test(sql)),JSON.stringify(log));}
function applyControlledColumnMigration(names){const sql=readFileSync(new URL('drizzle/0044_controlled_runtime_schema.sql',root),'utf8');for(const name of names){const statement=sql.match(new RegExp('ALTER TABLE `purchase_requests` ADD `'+name+'`[^;]+;'))?.[0];assert.ok(statement,name);db.exec(statement);}}
for (let repeat = 1; repeat <= 3; repeat++) {
  test('actual host cold Promise.all independent keys preserve downstream overlap 201/409 (' + repeat + ')', async () => {
    fixture();
    assertLegacyDefinitions();
    const item = {...await sourceLine(), quantity: 6, orderQuantities: [{orderId:'O1',quantity:3},{orderId:'O2',quantity:3}]};
    await assertStatuses(await Promise.all([linked(item), linked(item)]), [201, 409]);
    assertCounts();
    assert.deepEqual(db.prepare('SELECT order_id,active FROM purchase_shortage_claims ORDER BY order_id').all(),
      [{order_id: 'O1', active: 1}, {order_id: 'O2', active: 1}]);
    assertLegacyDefinitions();
  });
}
test('actual host warm overlap keeps one document and exact claims', async () => {
  fixture();
  assert.equal((await read()).status, 200);
  const item = {...await sourceLine(), quantity: 6, orderQuantities: [{orderId:'O1',quantity:3},{orderId:'O2',quantity:3}]};
  await assertStatuses(await Promise.all([linked(item), linked(item)]), [201, 409]);
  assertCounts();
});
test('actual host cold nonoverlapping orders both create', async () => {
  fixture();
  const first = await sourceLine(['O1']), second = await sourceLine(['O2']);
  await assertStatuses(await Promise.all([linked(first), linked(second)]), [201, 201]);
  assertCounts(2, 2);
});
test('actual host first concurrent GET and mixed GET/POST use pre-migrated schema without DDL', async () => {
  fixture();
  await assertStatuses(await Promise.all([read(), read()]), [200, 200]);
  assertCounts(0, 0);
  fixture();
  const item = await sourceLine();
  await assertStatuses(await Promise.all([read(), linked(item)]), [200, 201]);
  assertCounts();
});
test('actual host cold same-key requests and later replay create only one document', async () => {
  fixture();
  const item = await sourceLine(), key = crypto.randomUUID();
  const responses = await Promise.all([linked(item, key), linked(item, key)]);
  assert.ok(responses.every(response => response.ok),
    JSON.stringify(await Promise.all(responses.map(response => response.clone().json()))));
  assert.ok(responses.some(response => response.headers.get('Idempotency-Status') === 'replayed'));
  const replay = await linked(item, key);
  assert.equal(replay.headers.get('Idempotency-Status'), 'replayed');
  assertCounts();
});
for(const missing of [...legacyColumns.map(name=>[name]),legacyColumns,['attachment_name','attachment_data'],[]]){
 test('missing '+(missing.join(',')||'none')+' preserves every row and schema; only external controlled migration repairs it',async()=>{
  fixture();const item=await sourceLine();assert.equal((await linked(item)).status,201);
  db.exec("UPDATE purchase_requests SET approval_comment='approval sentinel',attachment_name='name sentinel',attachment_type='type sentinel',attachment_data='data sentinel'");
  for(const name of missing)db.exec('ALTER TABLE purchase_requests DROP COLUMN '+name);
  const before=snapshot(),log=observeSql();
  const listBlocked=missing.some(name=>name!=='attachment_data');
  const responses=await Promise.all([read(),read()]);
  await assertStatuses(responses,listBlocked?[503,503]:[200,200]);
  if(listBlocked)for(const response of responses)assert.match((await response.json()).error,/^RUNTIME_SCHEMA_MISSING:/);
  else for(const response of responses){const body=await response.json();assert.ok(Array.isArray(body.requests));assert.equal(body.requests[0]?.attachmentData,undefined);}
  assert.deepEqual(snapshot(),before);noDdl(log.statements);
  if(missing.includes('attachment_data')){
   const id=before.tables.purchase_requests[0].id;
   const detail=await api.GET(new Request('http://localhost/api/purchase-requests?requestId='+encodeURIComponent(id)));
   assert.equal(detail.status,503);
   assert.match((await detail.json()).error,/^RUNTIME_SCHEMA_MISSING:/);
   assert.deepEqual(snapshot(),before);noDdl(log.statements);
  }
  if(missing.length){
   const failed=await linked(item);assert.equal(failed.status,500,'POST retains its existing unformatted schema failure');
   assert.deepEqual(snapshot(),before);noDdl(log.statements);
   // Exact reviewed 0044 ADD statements run in the isolated fixture, outside HTTP.
   adapter=binding;applyControlledColumnMigration(missing);assertLegacyDefinitions();
   assert.equal((await read()).status,200);assert.equal((await linked({...await sourceLine(),quantity:1,orderQuantities:[{orderId:'O1',quantity:.5},{orderId:'O2',quantity:.5}]})).status,201);
   for(const row of before.tables.purchase_requests)for(const [key,value]of Object.entries(row))assert.deepEqual(db.prepare('SELECT * FROM purchase_requests WHERE id=?').get(row.id)[key],value,key);
  }
 });
}
for(const message of ['database is locked','attempt to write a readonly database','disk I/O error','not authorized','near "ADD": syntax error','duplicate column name: attachment_name']){
 test('real preflight read failure propagates without writes and clean retry succeeds: '+message,async()=>{
  fixture();const item=await sourceLine(),before=snapshot(),log=observeSql(message),response=await linked(item);
  assert.equal(log.fired(),true,'injected read must execute');assert.equal(response.status,500);assert.equal((await response.json()).error,message);
  assert.deepEqual(snapshot(),before);noDdl(log.statements);assertCounts(0,0);
  adapter=binding;assert.equal((await linked(item)).status,201);assertCounts();
 });
}
for(const definition of ['INTEGER NOT NULL DEFAULT 0',"TEXT DEFAULT ''","TEXT NOT NULL DEFAULT 'wrong'"]){
 test('request does not validate or repair wrong legacy shape when another required column is absent: '+definition,async()=>{
  fixture();db.exec('ALTER TABLE purchase_requests DROP COLUMN approval_comment;ALTER TABLE purchase_requests ADD COLUMN approval_comment '+definition+';ALTER TABLE purchase_requests DROP COLUMN attachment_name');
  const before=snapshot(),log=observeSql(),response=await read();assert.equal(response.status,503);assert.match((await response.json()).error,/^RUNTIME_SCHEMA_MISSING:/);
  assert.deepEqual(snapshot(),before);noDdl(log.statements);assertCounts(0,0);
 });
}

test('actual host transaction failure rolls back document claims history operation and permits clean retry', async () => {
  fixture();
  assert.equal((await read()).status, 200);
  db.exec("CREATE TRIGGER purchase_cold_abort BEFORE INSERT ON purchase_request_history BEGIN SELECT RAISE(ABORT,'STOCK_TRANSACTION_CONFLICT');END");
  const item = await sourceLine(), response = await linked(item);
  assert.equal(response.status, 409, await response.clone().text());
  assertCounts(0, 0);
  db.exec('DROP TRIGGER purchase_cold_abort');
  assert.equal((await linked(item)).status, 201);
  assertCounts();
});
test('missing receipt schema fails closed and HTTP never installs receipt migration 0102', async () => {
  fixture({without102: true});
  const response = await read();
  assert.equal(response.status, 503);
  assert.match((await response.json()).error,/^RUNTIME_SCHEMA_MISSING:/);
  assertLegacyDefinitions();
  assert.ok(!columns().some(column => column.name === 'receipt_tracking_version'));
  assert.equal(db.prepare("SELECT count(*) n FROM sqlite_master WHERE name IN ('purchase_receipts','purchase_receipt_lines')").get().n, 0);
  assert.equal(count('purchase_requests'), 0);
});
