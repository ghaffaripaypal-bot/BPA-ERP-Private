import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, readdirSync } from 'node:fs';
import ts from 'typescript';
import { DANESH_LABEL_HANDOFF_RULE, DANESH_LABEL_HANDOFF_SOURCE } from '../app/lib/assembly-label-handoff.mjs';
const root = new URL('../', import.meta.url), codeUrl = code => 'data:text/javascript;base64,' + Buffer.from(code).toString('base64');
const marker = { rule: DANESH_LABEL_HANDOFF_RULE, source: DANESH_LABEL_HANDOFF_SOURCE, sourceModuleId: 'SOURCE-MODULE', deferredInputs: [] };
const user = { id: 'usr-danesh', displayName: 'دانش', roleTitle: 'مسئول بسته‌بندی' };

async function fixture(t, marked = true, badAuthBinding = false) {
  const sql = new DatabaseSync(':memory:'); t.after(() => sql.close());
  for (const file of readdirSync(new URL('drizzle/', root)).filter(name => /^\d{4}_.+\.sql$/.test(name)).sort()) sql.exec(readFileSync(new URL('drizzle/' + file, root), 'utf8'));
  let hook;
  const db = { prepare(query) { let args = []; return { sql: query, bind(...values) { args = values; return this; }, async all() { return { results: sql.prepare(query).all(...args) }; }, async first() { return sql.prepare(query).get(...args) || null; }, async run() { const result = sql.prepare(query).run(...args); return { meta: { changes: result.changes } }; } }; }, async batch(statements) { if (hook && statements.some(s => /PACKAGING_TRANSACTION_CONFLICT/.test(s.sql))) { const run = hook; hook = null; run(); } sql.exec('BEGIN'); try { const results = []; for (const statement of statements) results.push(/^\s*(SELECT|PRAGMA)/.test(statement.sql) ? await statement.all() : await statement.run()); sql.exec('COMMIT'); return results; } catch (error) { sql.exec('ROLLBACK'); throw error; } } };
  sql.exec("INSERT INTO warehouses(id,code,name) VALUES('P','WH-PACK','بسته‌بندی'),('F','WH-FP','نهایی'); INSERT INTO products(id,code,name,family,variant) VALUES('PR','STP-60P','استپلر 60P','استپلر','60P'); INSERT INTO bom_revisions(id,product_id,revision_no,status) VALUES('BR','PR',1,'active'); INSERT INTO inventory_items(id,warehouse_id,item_name,unit,current_qty,lot_number) VALUES('SRC','P','استپلر 60P','عدد',100,'SOURCE-LOT');");
  const materials = [['L8', 'EL009', 'لیبل محصول', 'رول', 'C8', '1.175'], ['L4', 'EL012', 'لیبل چهار تکه', 'رول', 'C4', '1'], ['AUTH', 'EL004', 'Cلیبل اصالت استپلر', 'عدد', 'CAT-AO-EL004', null], ['J', 'EL005', 'J لیبل اصالت استپلر', 'عدد', 'CAT-AO-EL005', null], ['BOX', 'EP015', 'جعبه استپلر AZ', 'عدد', 'CAT-FE5713E0-B', null], ['CARTON', 'EP037', 'کارتن مادر استپلر', 'عدد', 'CAT-23C332BC-A', null], ['BL', 'BL-TEST', 'بلیستر استپلر', 'عدد', 'CBL', '1'], ['TY', 'TY-TEST', 'تایوک استپلر', 'عدد', 'CTY', '1'], ['IND', 'IND-TEST', 'اندیکاتور', 'عدد', 'CIND', '1'], ['PRO', 'PRO-TEST', 'محافظ قفل', 'عدد', 'CPRO', '1']];
  for (const [id, code, name, unit, catalogId, quantity] of materials) {
    sql.prepare('INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES(?,?,?,?)').run(catalogId, code, name, unit);
    sql.prepare("INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,unit,current_qty,lot_number) VALUES(?,'P',?,?,?,1000,?)").run(id, catalogId, name, unit, 'LOT-' + id);
    if (quantity) sql.prepare("INSERT INTO bom_lines(id,bom_revision_id,section,item_name,item_code,quantity,unit) VALUES(?,'BR','بسته‌بندی',?,?,?,?)").run(id, name, code, quantity, ['L8', 'L4'].includes(id) && marked ? 'عدد' : unit);
  }
  if(badAuthBinding)sql.exec("ALTER TABLE bom_lines ADD COLUMN catalog_item_id TEXT NOT NULL DEFAULT '';INSERT INTO bom_lines(id,bom_revision_id,section,item_name,item_code,catalog_item_id,quantity,unit) VALUES('AUTH-C','BR','بسته‌بندی','لیبل اصالت استپلر سی','EL004','CBL','1','عدد')");
  sql.exec("INSERT INTO workflow_records(id,form_type,plan_id,plan_code,work_order_code,product_name,work_date,created_by_user_id,created_by_name,bom_revision_id,bom_revision_no) VALUES('WF','production','','','','استپلر 60P','1405/08/03','usr-danesh','دانش','BR',1); INSERT INTO quality_releases(id,release_no,source_type,source_record_id,target_warehouse_id,item_name,unit,quantity,lot_number,status,created_by_user_id,created_by_name) VALUES('Q','Q','production','WF','P','استپلر 60P','عدد',100,'SOURCE-LOT','received','usr-danesh','دانش');");
  sql.prepare("INSERT INTO record_operation_details(record_id,record_type,details_json) VALUES('WF','production',?)").run(JSON.stringify(marked ? { labelsDeferred: marker } : {}));
  globalThis.__assemblyLabelHandoffTest = { db, user };
  let source = readFileSync(new URL('app/api/packaging-batches/route.ts', root), 'utf8')
    .replaceAll('"../../../db"', JSON.stringify(codeUrl('export const getD1=()=>globalThis.__assemblyLabelHandoffTest.db;')))
    .replaceAll('"../../../db/auth"', JSON.stringify(codeUrl('export const requireSessionUser=async()=>globalThis.__assemblyLabelHandoffTest.user; export const requireRolePermission=async()=>{}; export const hasRolePermission=async()=>true;')))
    .replace(/(['"])(\.\.\/\.\.\/lib\/[^'"\n]+\.mjs)\1/g, (_, quote, relative) => JSON.stringify(new URL(relative, new URL('app/api/packaging-batches/route.ts', root)).href));
  const api = await import(codeUrl(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText));
  const post = (payload, key = crypto.randomUUID()) => api.POST(new Request('http://local-test.invalid/api/packaging-batches', { method: 'POST', headers: { 'Content-Type': 'application/json', 'Idempotency-Key': key }, body: JSON.stringify(payload) }));
  const stock = () => sql.prepare('SELECT id,current_qty FROM inventory_items ORDER BY id').all();
  return { sql, api, post, stock, race: callback => { hook = callback; } };
}
const payload = () => ({ sourceReleaseId: 'Q', packagingDate: '1405/08/03', finalLot: 'FINAL-LOT', packedQty: 13, deliveredQty: 13, consumptions: [{ bomLineId: 'L8', inventoryItemId: 'L8', quantity: 999 }, { bomLineId: 'L4', inventoryItemId: 'L4', quantity: 999 }, { bomLineId: 'STP-PACK-BOX-6', inventoryItemId: 'BOX', quantity: 999 }, { bomLineId: 'STP-PACK-CARTON-120', inventoryItemId: 'CARTON', quantity: 999 }, { bomLineId: 'STP-PACK-AUTH-C-EL004', inventoryItemId: 'AUTH', quantity: 999 }] });

test('packaging sources expose the server-loaded handoff provenance', async t => {
  const f = await fixture(t), data = await (await f.api.GET(new Request('http://local-test.invalid/api'))).json();
  assert.deepEqual(data.sources[0].labelHandoff, marker);
});

test('new marked packaging consumes only labels and actual containers exactly once with chosen BOM quantities', async t => {
  const f = await fixture(t), master = JSON.stringify(f.sql.prepare('SELECT * FROM bom_lines ORDER BY id').all()), key = crypto.randomUUID(), input = payload();
  const response = await f.post(input, key); assert.equal(response.status, 201, await response.clone().text());
  const qty = id => f.sql.prepare('SELECT current_qty FROM inventory_items WHERE id=?').get(id).current_qty;
  for (const id of ['L8', 'L4', 'AUTH']) assert.equal(qty(id), 987, id);
  assert.equal(qty('BOX'), 997); assert.equal(qty('CARTON'), 999); assert.equal(qty('SRC'), 87);
  for (const id of ['BL', 'TY', 'IND', 'PRO', 'J']) assert.equal(qty(id), 1000, id);
  assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM packaging_consumptions').get().n, 5);
  assert.match(f.sql.prepare('SELECT notes FROM packaging_batches').get().notes, /دانش|بدون لیبل/);
  assert.equal(JSON.stringify(f.sql.prepare('SELECT * FROM bom_lines ORDER BY id').all()), master);
  const before = f.stock(); const retry = await f.post(input, key); assert.equal(retry.status, 201); assert.equal(retry.headers.get('Idempotency-Status'), 'replayed'); assert.deepEqual(f.stock(), before);
});

test('unmarked legacy packaging retains the full material recipe and its manual ancillary label quantities', async t => {
  const f = await fixture(t, false), input = payload(); input.labelHandoff = marker;
  input.consumptions = input.consumptions.filter(row => row.bomLineId !== 'STP-PACK-AUTH-C-EL004');
  for (const row of input.consumptions) if (['L8', 'L4'].includes(row.bomLineId)) row.quantity = 2;
  for (const id of ['BL', 'TY', 'IND', 'PRO']) input.consumptions.push({ bomLineId: id, inventoryItemId: id, quantity: 13 });
  const response = await f.post(input); assert.equal(response.status, 201, await response.clone().text());
  for (const id of ['BL', 'TY', 'IND', 'PRO']) assert.equal(f.sql.prepare('SELECT current_qty FROM inventory_items WHERE id=?').get(id).current_qty, 987);
  assert.equal(f.sql.prepare("SELECT current_qty FROM inventory_items WHERE id='L8'").get().current_qty, 998);
  assert.equal(f.sql.prepare("SELECT current_qty FROM inventory_items WHERE id='AUTH'").get().current_qty, 1000);
});

test('marked packaging rejects a J label and an already-consumed prepacking line before any deduction', async t => {
  for (const variant of ['J', 'BL']) {
    const f = await fixture(t), input = payload(), before = f.stock();
    if (variant === 'J') input.consumptions.at(-1).inventoryItemId = 'J';
    else input.consumptions.push({ bomLineId: 'BL', inventoryItemId: 'BL', quantity: 13 });
    const response = await f.post(input); assert.equal(response.status, 400, await response.clone().text());
    assert.match((await response.json()).error, variant === 'J' ? /هویت.*اصالت/ : /نامعتبر|تکراری/); assert.deepEqual(f.stock(), before);
    assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM packaging_batches').get().n, 0);
  }
});
test('an authenticity BOM catalog binding cannot override its actual required C code',async t=>{
 const f=await fixture(t,true,true),input=payload(),before=f.stock();
 input.consumptions.at(-1).bomLineId='AUTH-C';input.consumptions.at(-1).inventoryItemId='BL';
 const response=await f.post(input);assert.equal(response.status,400,await response.clone().text());assert.deepEqual(f.stock(),before);
 assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM packaging_batches').get().n,0);
});

test('a concurrent handoff provenance change rolls back marked packaging atomically', async t => {
  const f = await fixture(t), before = f.stock(); f.race(() => f.sql.prepare("UPDATE record_operation_details SET details_json='{}' WHERE record_id='WF'").run());
  const response = await f.post(payload()); assert.equal(response.status, 409, await response.clone().text()); assert.deepEqual(f.stock(), before);
  assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM packaging_batches').get().n, 0);
  assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM operation_requests').get().n, 0);
});

test('a label catalog identity changing during commit rolls back the complete handoff', async t => {
  const f = await fixture(t), before = f.stock(); f.race(() => f.sql.prepare("UPDATE inventory_catalog SET code='CHANGED-EL009' WHERE id='C8'").run());
  const response = await f.post(payload()); assert.equal(response.status, 409, await response.clone().text()); assert.deepEqual(f.stock(), before);
  assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM packaging_consumptions').get().n, 0);
});
test('a competing case-variant catalog code cannot make a marked label identity ambiguous during commit',async t=>{
 const f=await fixture(t),before=f.stock();f.race(()=>f.sql.exec("INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES('OTHER-C','el004','لیبل مبهم','عدد')"));
 const response=await f.post(payload());assert.equal(response.status,409,await response.clone().text());assert.deepEqual(f.stock(),before);
 assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM packaging_batches').get().n,0);
});
