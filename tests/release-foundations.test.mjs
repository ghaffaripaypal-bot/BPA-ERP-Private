import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import ts from 'typescript';
import { parseIntegerInput } from '../app/lib/integer-input.mjs';

const root = new URL('../', import.meta.url);
const moduleUrl = text => 'data:text/javascript;base64,' + Buffer.from(text).toString('base64');
let db, beforeBatch;
const user = { id: 'RELEASE-TEST', displayName: 'آزمایش محلی', roleTitle: 'مدیر تولید' };
const adapter = {
  prepare(sql) {
    let args = [];
    return { sql, bind(...values) { args = values; return this; },
      async first() { return db.prepare(sql).get(...args) ?? null; },
      async all() { return { results: db.prepare(sql).all(...args) }; },
      async run() { return { meta: { changes: db.prepare(sql).run(...args).changes } }; },
    };
  },
  async batch(statements) {
    if (beforeBatch && statements.some(s => /CONFLICT/.test(s.sql))) { const hook = beforeBatch; beforeBatch = null; await hook(); }
    db.exec('BEGIN');
    try { const results = []; for (const statement of statements) results.push(await statement.run()); db.exec('COMMIT'); return results; }
    catch (error) { db.exec('ROLLBACK'); throw error; }
  },
};
globalThis.__releaseTest = { adapter, user, manager: true };
async function route(name) {
  let source = readFileSync(new URL(`app/api/${name}/route.ts`, root), 'utf8');
  const auth = moduleUrl(`export const requireSessionUser = async () => globalThis.__releaseTest.user;
    export const requireRolePermission = async () => {}; export const hasRolePermission = async () => true;
    export const isProductionPlanner = () => true; export const canViewProductionData = () => true;
    export const isProductionManager = () => globalThis.__releaseTest.manager;`);
  source = source.replaceAll('"../../../db"', JSON.stringify(moduleUrl('export const getD1 = () => globalThis.__releaseTest.adapter;')))
    .replaceAll('"../../../db/runtime-schema"', JSON.stringify(moduleUrl('export const getRuntimeD1 = () => globalThis.__releaseTest.adapter;')))
    .replaceAll('"../../../db/auth"', JSON.stringify(auth))
    .replaceAll('"../../../db/audit"', JSON.stringify(moduleUrl('export const writeAudit = async () => {};')));
  source = source.replace(/"(\.\.\/\.\.\/lib\/[^"\n]+\.mjs)"/g, (_, relative) => JSON.stringify(new URL(relative, new URL(`app/api/${name}/route.ts`, root)).href));
  return import(moduleUrl(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText));
}
function setup() {
  db?.close(); db = new DatabaseSync(':memory:'); beforeBatch = null; globalThis.__releaseTest.manager = true;
  for (const file of readdirSync(new URL('drizzle/', root)).filter(f => /^\d{4}_.+\.sql$/.test(f)).sort()) db.exec(readFileSync(new URL(`drizzle/${file}`, root), 'utf8'));
}
const post = (api, payload) => api.POST(new Request('http://localhost/api/test', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload) }));
function stock(qty = 100) {
  db.exec(`INSERT INTO warehouses(id,code,name,warehouse_type) VALUES ('TEST-RAW','WH-RAW','آزمایشی','raw');
    INSERT INTO warehouses(id,code,name,warehouse_type) VALUES ('TEST-DST','TEST-DST','مقصد آزمایشی','raw');`);
  db.prepare("INSERT INTO inventory_items(id,warehouse_id,item_name,unit,current_qty) VALUES ('TEST-STOCK','TEST-RAW','آزمایشی','کیلوگرم',?)").run(qty);
}
async function injection() {
  setup(); stock(); const api = await route('injection-material-requests'); await api.GET(new Request('http://localhost/api/test'));
  db.exec(`INSERT INTO injection_material_requests(id,request_no,request_date,machine_code,material_item_id,material_name,requested_kg,approved_kg,status,requested_by_user_id,requested_by_name)
    VALUES ('TEST-IMR','TEST-IMR','1405/06/20','TEST','TEST-STOCK','آزمایشی',10,10,'approved','RELEASE-TEST','آزمایشی')`);
  return api;
}
test('integer entry accepts both Persian digit sets without changing decimal meaning', () => {
  for (const value of ['۱۲۳', '١٢٣', '123', '۱٬۲۳۴', '1,234']) assert.equal(parseIntegerInput(value).valid, true);
  for (const value of ['1.5', '۱٫۵', '12a3', '-4', '1,2', '۹۰۰۷۱۹۹۲۵۴۷۴۰۹۹۲']) assert.equal(parseIntegerInput(value).valid, false, value);
  assert.equal(parseIntegerInput('١٢٣').value, 123); assert.equal(parseIntegerInput('').empty, true);
});
test('injection delivery retry changes stock and movement once', async () => {
  const api = await injection();
  assert.equal((await post(api, { action: 'deliver', id: 'TEST-IMR', deliveredKg: 10 })).status, 201);
  assert.equal((await post(api, { action: 'deliver', id: 'TEST-IMR', deliveredKg: 10 })).status, 409);
  assert.equal(db.prepare("SELECT current_qty FROM inventory_items WHERE id='TEST-STOCK'").get().current_qty, 90);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM inventory_movements').get().n, 1);
});
test('stock changing between preflight and batch aborts the whole delivery', async () => {
  const api = await injection(); beforeBatch = () => db.exec("UPDATE inventory_items SET current_qty=5 WHERE id='TEST-STOCK'");
  assert.equal((await post(api, { action: 'deliver', id: 'TEST-IMR', deliveredKg: 10 })).status, 409);
  assert.equal(db.prepare("SELECT status FROM injection_material_requests WHERE id='TEST-IMR'").get().status, 'approved');
  assert.equal(db.prepare('SELECT COUNT(*) n FROM inventory_movements').get().n, 0);
  assert.equal(db.prepare("SELECT current_qty FROM inventory_items WHERE id='TEST-STOCK'").get().current_qty, 5);
});
test('concurrent transfer dispatch is rejected after the winning dispatch', async () => {
  setup(); stock(); const api = await route('warehouse-transfers'); await api.GET(new Request('http://localhost/api/test'));
  db.exec(`INSERT INTO warehouse_transfers(id,transfer_no,source_warehouse_id,target_warehouse_id,item_id,item_name,unit,quantity,requested_by_user_id,requested_by_name,requested_at)
    VALUES('TEST-TR','TEST-TR','TEST-RAW','TEST-DST','TEST-STOCK','آزمایشی','کیلوگرم',10,'RELEASE-TEST','آزمایشی','1405/06/20')`);
  beforeBatch = async () => { assert.equal((await post(api, { action: 'dispatch', id: 'TEST-TR' })).status, 200); };
  assert.equal((await post(api, { action: 'dispatch', id: 'TEST-TR' })).status, 409);
  assert.equal(db.prepare("SELECT current_qty FROM inventory_items WHERE id='TEST-STOCK'").get().current_qty, 90);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM inventory_movements').get().n, 1);
});
test('finance rejects negative, nonfinite, unknown and inactive account entries', async () => {
  setup(); const api = await route('finance'); await api.GET(new Request('http://localhost/api/test'));
  db.exec("INSERT INTO finance_accounts(id,account_type,name,created_by_user_id,created_by_name) VALUES('TEST-ACCOUNT','bank','آزمایشی','RELEASE-TEST','آزمایشی')");
  const valid = { action: 'save-transaction', accountId: 'TEST-ACCOUNT', transactionDate: '1405/06/20', debit: 100, credit: 0 };
  for (const bad of [{credit:-20}, {debit:'NaN'}, {debit:'Infinity'}, {accountId:'UNKNOWN'}]) assert.equal((await post(api, {...valid, ...bad})).status, 400);
  assert.equal((await post(api, valid)).status, 200);
  db.exec("UPDATE finance_accounts SET is_active=0 WHERE id='TEST-ACCOUNT'");
  assert.equal((await post(api, valid)).status, 400);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM finance_transactions').get().n, 1);
});
test('account balance includes transactions beyond the visible history limit', async () => {
  setup(); const api = await route('finance'); await api.GET(new Request('http://localhost/api/test'));
  db.exec("INSERT INTO finance_accounts(id,account_type,name,opening_balance,created_by_user_id,created_by_name) VALUES('TEST-ACCOUNT','bank','آزمایشی',50,'RELEASE-TEST','آزمایشی')");
  const insert = db.prepare("INSERT INTO finance_transactions(id,account_id,transaction_date,transaction_type,debit,created_by_user_id,created_by_name) VALUES(?,'TEST-ACCOUNT','1405/06/20','receipt',1,'RELEASE-TEST','آزمایشی')");
  for (let i=0; i<1005; i++) insert.run(`TX-${i}`);
  const data = await (await api.GET(new Request('http://localhost/api/test'))).json();
  assert.equal(data.transactions.length, 1000); assert.equal(data.accounts[0].balance, 1055);
});
test('QC warehouse receipt is atomic and does not merge a different unit', async () => {
  setup(); stock(); const api = await route('quality-releases');
  db.exec("UPDATE warehouses SET keeper_user_id='RELEASE-TEST' WHERE id='TEST-DST'");
  db.exec(`INSERT INTO quality_releases(id,release_no,source_type,source_record_id,target_warehouse_id,item_name,unit,quantity,status,created_by_user_id,created_by_name)
    VALUES('TEST-QR','TEST-QR','production','TEST-MODULE','TEST-DST','آزمایشی','عدد',10,'qc_approved','RELEASE-TEST','آزمایشی');
    INSERT INTO inventory_items(id,warehouse_id,item_name,unit,current_qty) VALUES('DIFFERENT-UNIT','TEST-DST','آزمایشی','کیلوگرم',5)`);
  beforeBatch = async () => { const r=await post(api, {action:'receive',id:'TEST-QR'}); assert.equal(r.status,200,await r.text()); };
  const r=await post(api, {action:'receive',id:'TEST-QR'}); assert.equal(r.status,409,await r.text());
  assert.equal(db.prepare("SELECT current_qty FROM inventory_items WHERE id='DIFFERENT-UNIT'").get().current_qty,5);
  assert.equal(db.prepare("SELECT SUM(current_qty) n FROM inventory_items WHERE warehouse_id='TEST-DST' AND unit='عدد'").get().n,10);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM inventory_movements').get().n,1);
});
test('catalog cardex respects warehouse scope and treats signed production use as outgoing', async () => {
  const injectionApi = await injection(); await post(injectionApi,{action:'deliver',id:'TEST-IMR',deliveredKg:10});
  db.exec(`INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES('TEST-CAT','TEST-CAT','آزمایشی','کیلوگرم');
    UPDATE inventory_items SET catalog_item_id='TEST-CAT' WHERE id='TEST-STOCK';
    UPDATE inventory_movements SET movement_type='production_consume',quantity=-10`);
  const api = await route('warehouses');
  let response = await api.GET(new Request('http://localhost/api/warehouses?catalogItemId=TEST-CAT'));
  assert.equal(response.status,200); const data=await response.json();
  assert.equal(data.cardex.totalOut,10); assert.equal(data.cardex.totalIn,0);
  globalThis.__releaseTest.manager=false;
  response=await api.GET(new Request('http://localhost/api/warehouses?catalogItemId=TEST-CAT'));
  assert.equal(response.status,403);
});
test('used catalog base unit cannot silently reinterpret stock', async () => {
  setup(); stock(); db.exec(`INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES('TEST-CAT','TEST-CAT','آزمایشی','کیلوگرم');
    UPDATE inventory_items SET catalog_item_id='TEST-CAT' WHERE id='TEST-STOCK'`);
  const api=await route('warehouses');
  const response=await post(api,{action:'update-catalog-item',id:'TEST-CAT',code:'TEST-CAT',name:'آزمایشی',baseUnit:'عدد'});
  assert.equal(response.status,409); assert.equal(db.prepare("SELECT unit FROM inventory_items WHERE id='TEST-STOCK'").get().unit,'کیلوگرم');
});
test('a monthly plan cannot be reduced below its allocated production orders', async () => {
  setup();
  db.exec(`INSERT INTO production_plans(id,plan_code,plan_month,product_name,target_count,start_date,due_date,created_by_user_id,created_by_name)
    VALUES('TEST-PLAN','TEST-PLAN','1405/06','آزمایشی',100,'1405/06/01','1405/06/31','RELEASE-TEST','آزمایشی');
    INSERT INTO production_orders(id,order_code,plan_id,plan_code,product_name,bom_revision_id,bom_revision_no,work_date,target_count,responsible_name,created_by_user_id,created_by_name)
    VALUES('TEST-ORDER','TEST-ORDER','TEST-PLAN','TEST-PLAN','آزمایشی','TEST-BOM',1,'1405/06/20',80,'آزمایشی','RELEASE-TEST','آزمایشی')`);
  const api=await route('production-plans'); const payload={action:'update',planId:'TEST-PLAN',targetCount:70,startDate:'1405/06/01',dueDate:'1405/06/31'};
  const rejected=await post(api,payload); assert.equal(rejected.status,409,await rejected.text());
  assert.equal(db.prepare("SELECT target_count n FROM production_plans WHERE id='TEST-PLAN'").get().n,100);
  const saved=await post(api,{...payload,targetCount:120}); assert.equal(saved.status,200,await saved.text());
  assert.equal(db.prepare("SELECT target_count n FROM production_plans WHERE id='TEST-PLAN'").get().n,120);
});
