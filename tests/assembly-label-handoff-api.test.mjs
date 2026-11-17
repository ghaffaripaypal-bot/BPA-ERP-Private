import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, readdirSync } from 'node:fs';
import ts from 'typescript';
import { DANESH_LABEL_HANDOFF_RULE, DANESH_LABEL_HANDOFF_SOURCE } from '../app/lib/assembly-label-handoff.mjs';
import {PHYSICAL_PACKAGING_VERSION} from '../app/lib/physical-packaging-policy.mjs';
const root = new URL('../', import.meta.url), codeUrl = code => 'data:text/javascript;base64,' + Buffer.from(code).toString('base64');
const marker = { rule: DANESH_LABEL_HANDOFF_RULE, source: DANESH_LABEL_HANDOFF_SOURCE, sourceModuleId: 'SOURCE-MODULE', deferredInputs: [] };
const user = { id: 'usr-danesh', displayName: 'دانش', roleTitle: 'مسئول بسته‌بندی' };

async function fixture(t, marked = true, badAuthBinding = false) {
  const sql = new DatabaseSync(':memory:'); t.after(() => sql.close());
  for (const file of readdirSync(new URL('drizzle/', root)).filter(name => /^\d{4}_.+\.sql$/.test(name)).sort()) sql.exec(readFileSync(new URL('drizzle/' + file, root), 'utf8'));
  let hook;
  const db = { prepare(query) { let args = []; return { sql: query, bind(...values) { args = values; return this; }, async all() { return { results: sql.prepare(query).all(...args) }; }, async first() { return sql.prepare(query).get(...args) || null; }, async run() { const result = sql.prepare(query).run(...args); return { meta: { changes: result.changes } }; } }; }, async batch(statements) { if (hook && statements.some(s => /PACKAGING_TRANSACTION_CONFLICT/.test(s.sql))) { const run = hook; hook = null; run(); } sql.exec('BEGIN'); try { const results = []; for (const statement of statements) results.push(/^\s*(SELECT|PRAGMA)/.test(statement.sql) ? await statement.all() : await statement.run()); sql.exec('COMMIT'); return results; } catch (error) { sql.exec('ROLLBACK'); throw error; } } };
  sql.exec("INSERT INTO warehouses(id,code,name) VALUES('P','WH-PACK','بسته‌بندی'),('F','WH-FP','نهایی'); INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES('PRODUCT-C','STP-60P','استپلر 60P','عدد'); INSERT INTO products(id,code,name,family,variant) VALUES('PR','STP-60P','استپلر 60P','استپلر','60P'); INSERT INTO bom_revisions(id,product_id,revision_no,status) VALUES('BR','PR',1,'active'); INSERT INTO inventory_items(id,warehouse_id,item_name,unit,current_qty,lot_number) VALUES('SRC','P','استپلر 60P','عدد',100,'SOURCE-LOT');");
  sql.exec("INSERT OR IGNORE INTO factory_users(id,username,display_name,role_title) VALUES('usr-danesh','danesh','دانش','مسئول بسته‌بندی');UPDATE warehouses SET keeper_user_id='usr-danesh' WHERE id='P';UPDATE inventory_items SET catalog_item_id='PRODUCT-C' WHERE id='SRC'");
  const materials = [['L8', 'EL009', 'لیبل محصول', 'رول', 'C8', '1.175'], ['L4', 'EL012', 'لیبل چهار تکه', 'رول', 'C4', '1'], ['AUTH', 'EL004', 'Cلیبل اصالت استپلر', 'عدد', 'CAT-AO-EL004', '1'], ['J', 'EL005', 'J لیبل اصالت استپلر', 'عدد', 'CAT-AO-EL005', null], ['BOX', 'EP015', 'جعبه استپلر AZ', 'عدد', 'CAT-FE5713E0-B', '1/6'], ['CARTON', 'EP037', 'کارتن مادر استپلر', 'عدد', 'CAT-23C332BC-A', '1/120'], ['BL', 'BL-TEST', 'بلیستر استپلر', 'عدد', 'CBL', '1'], ['TY', 'TY-TEST', 'تایوک استپلر', 'عدد', 'CTY', '1'], ['IND', 'IND-TEST', 'اندیکاتور', 'عدد', 'CIND', '1'], ['PRO', 'PRO-TEST', 'محافظ قفل', 'عدد', 'CPRO', '1']];
  for (const [id, code, name, unit, catalogId, quantity] of materials) {
    sql.prepare('INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES(?,?,?,?)').run(catalogId, code, name, unit);
    sql.prepare("INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,unit,current_qty,lot_number) VALUES(?,'P',?,?,?,1000,?)").run(id, catalogId, name, unit, 'LOT-' + id);
    if (quantity && !['BL','TY','IND','PRO'].includes(id)) sql.prepare("INSERT INTO bom_lines(id,bom_revision_id,section,item_name,item_code,quantity,unit) VALUES(?,'BR','بسته‌بندی',?,?,?,?)").run(id, name, code, quantity, ['L8', 'L4'].includes(id) && marked ? 'عدد' : unit);
  }
  if(badAuthBinding){
    if(!sql.prepare('PRAGMA table_info(bom_lines)').all().some(c=>c.name==='catalog_item_id'))sql.exec("ALTER TABLE bom_lines ADD COLUMN catalog_item_id TEXT NOT NULL DEFAULT ''");
    sql.exec("INSERT INTO bom_lines(id,bom_revision_id,section,item_name,item_code,catalog_item_id,quantity,unit) VALUES('AUTH-C','BR','بسته‌بندی','لیبل اصالت استپلر سی','EL004','CBL','1','عدد')");
  }
  sql.exec("INSERT INTO workflow_records(id,form_type,plan_id,plan_code,work_order_code,product_name,work_date,created_by_user_id,created_by_name,bom_revision_id,bom_revision_no) VALUES('WF','production','','','','استپلر 60P','1405/08/03','usr-danesh','دانش','BR',1); INSERT INTO quality_releases(id,release_no,source_type,source_record_id,target_warehouse_id,item_name,unit,quantity,lot_number,status,created_by_user_id,created_by_name) VALUES('Q','Q','production','WF','P','استپلر 60P','عدد',100,'SOURCE-LOT','received','usr-danesh','دانش');");
  sql.exec("CREATE TABLE IF NOT EXISTS packaging_receipts(source_release_id TEXT PRIMARY KEY,declared_qty INTEGER,received_qty INTEGER,discrepancy_reason TEXT DEFAULT '',received_by_user_id TEXT,received_by_name TEXT,received_at TEXT DEFAULT CURRENT_TIMESTAMP);INSERT INTO packaging_receipts(source_release_id,declared_qty,received_qty,received_by_user_id,received_by_name) VALUES('Q',100,100,'usr-danesh','دانش')");
  sql.prepare("INSERT INTO record_operation_details(record_id,record_type,details_json) VALUES('WF','production',?)").run(JSON.stringify(marked ? { labelsDeferred: marker } : {}));
  const actor = {...user};
  globalThis.__assemblyLabelHandoffTest = { db, user:actor };
  let source = readFileSync(new URL('app/api/packaging-batches/route.ts', root), 'utf8')
    .replaceAll('"../../../db"', JSON.stringify(codeUrl('export const getD1=()=>globalThis.__assemblyLabelHandoffTest.db;')))
    .replaceAll('"../../../db/auth"', JSON.stringify(codeUrl('export const requireSessionUser=async()=>globalThis.__assemblyLabelHandoffTest.user; export const requireRolePermission=async()=>{}; export const hasRolePermission=async()=>true;')))
    .replace(/(['"])(\.\.\/\.\.\/lib\/[^'"\n]+\.mjs)\1/g, (_, quote, relative) => JSON.stringify(new URL(relative, new URL('app/api/packaging-batches/route.ts', root)).href));
  source=source.replace('"../../../db/warehouse-access"',JSON.stringify(codeUrl('export const warehouseActionScope=async()=>true;')));
  const api = await import(codeUrl(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText));
  const post = (payload, key = crypto.randomUUID()) => api.POST(new Request('http://local-test.invalid/api/packaging-batches', { method: 'POST', headers: { 'Content-Type': 'application/json', 'Idempotency-Key': key }, body: JSON.stringify(payload) }));
  const stock = () => sql.prepare('SELECT id,current_qty FROM inventory_items ORDER BY id').all();
  return { sql, api, post, stock, actor, race: callback => { hook = callback; } };
}
const payload = () => ({ flowVersion:PHYSICAL_PACKAGING_VERSION,sourceReleaseId: 'Q', packagingDate: '1405/08/03', finalLot: 'SOURCE-LOT', packedQty: 13, deliveredQty: 13, consumptions: [{ bomLineId: 'L8', inventoryItemId: 'L8', quantity: 999 }, { bomLineId: 'L4', inventoryItemId: 'L4', quantity: 999 }, { bomLineId: 'BOX', inventoryItemId: 'BOX', quantity: 999 }, { bomLineId: 'AUTH', inventoryItemId: 'AUTH', quantity: 999 }] });

test('packaging sources expose the server-loaded handoff provenance', async t => {
  const f = await fixture(t), data = await (await f.api.GET(new Request('http://local-test.invalid/api'))).json();
  assert.deepEqual(data.sources[0].labelHandoff, marker);
});

test('new marked packaging consumes only labels and actual containers exactly once with chosen BOM quantities', async t => {
  const f = await fixture(t), master = JSON.stringify(f.sql.prepare('SELECT * FROM bom_lines ORDER BY id').all()), key = crypto.randomUUID(), input = payload();
  const response = await f.post(input, key); assert.equal(response.status, 201, await response.clone().text());
  const qty = id => f.sql.prepare('SELECT current_qty FROM inventory_items WHERE id=?').get(id).current_qty;
  assert.equal(qty('L8'), 999.974, 'L8 uses 13 labels at 500 per roll');
  for (const id of ['L4', 'AUTH']) assert.equal(qty(id), 987, id);
  assert.equal(qty('BOX'), 997); assert.equal(qty('CARTON'), 1000); assert.equal(qty('SRC'), 87);
  for (const id of ['BL', 'TY', 'IND', 'PRO', 'J']) assert.equal(qty(id), 1000, id);
  assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM packaging_consumptions').get().n, 4);
  const labelNote=f.sql.prepare("SELECT notes FROM inventory_movements WHERE item_id='L8' AND movement_type='out'").get().notes;
  assert.match(labelNote,/۵۰۰/);assert.match(labelNote,/1\.175/);assert.match(labelNote,/تصمیم|تأیید مدیر/);
  assert.match(f.sql.prepare('SELECT notes FROM packaging_batches').get().notes, /مسئول بسته‌بندی|بدون لیبل/);
  assert.equal(JSON.stringify(f.sql.prepare('SELECT * FROM bom_lines ORDER BY id').all()), master);
  const before = f.stock(); const retry = await f.post(input, key); assert.equal(retry.status, 201); assert.equal(retry.headers.get('Idempotency-Status'), 'replayed'); assert.deepEqual(f.stock(), before);
});

test('old unversioned form is rejected without rewriting its unmarked source', async t => {
 const f=await fixture(t,false),input=payload();delete input.flowVersion;const before=f.stock();
 const response=await f.post(input);assert.equal(response.status,409);assert.deepEqual(f.stock(),before);
 assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM packaging_batches').get().n,0);
});
test('an evidence movement failure rolls back label consumption and batch creation atomically',async t=>{
 const f=await fixture(t),before=f.stock();
 f.race(()=>f.sql.exec("CREATE TRIGGER local_stop_label_evidence BEFORE INSERT ON inventory_movements WHEN NEW.item_id='L8' BEGIN SELECT RAISE(ABORT,'LOCAL_LABEL_EVIDENCE_FAILURE'); END"));
 const r=await f.post(payload());assert.ok(r.status>=400);assert.deepEqual(f.stock(),before);
 assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM packaging_batches').get().n,0);
 assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM packaging_consumptions').get().n,0);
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


test('old received source without an actual counted receipt stays visible and cannot create new output',async t=>{
 const f=await fixture(t);f.sql.exec('DELETE FROM packaging_receipts');const response=await f.post(payload());assert.equal(response.status,409);assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM packaging_batches').get().n,0);
 const data=await(await f.api.GET(new Request('http://local/api'))).json();assert.equal(data.sources.length,1);assert.equal(data.sources[0].receivedQty,null);
});

test('delegated physical packaging uses the same stock rules and records the actual actor and keeper separately', async t => {
  const f = await fixture(t);
  f.actor.id = 'delegate'; f.actor.displayName = 'آزمون';
  f.sql.exec("INSERT INTO factory_users(id,username,display_name,role_title) VALUES('delegate','delegate','آزمون','مسئول بسته‌بندی'); UPDATE warehouses SET keeper_name='دانش' WHERE id='P'; INSERT INTO warehouse_user_access(id,warehouse_id,user_id,can_view,can_record) VALUES('WA','P','delegate',1,1)");
  const request = new Request('http://local-test.invalid/api');
  assert.equal((await (await f.api.GET(request)).json()).canRecord,false);
  const before = f.stock();
  assert.equal((await f.post(payload())).status,403);
  assert.deepEqual(f.stock(),before);
  f.sql.exec("INSERT INTO user_permission_overrides(user_id,view_id,can_view,can_record,can_edit,can_approve,updated_by_user_id) VALUES('delegate','packaging:physical-custody',1,1,0,0,'owner')");
  assert.equal((await (await f.api.GET(request)).json()).canRecord,true);
  const key=crypto.randomUUID(),response=await f.post(payload(),key);
  assert.equal(response.status,201,await response.clone().text());
  assert.equal(f.sql.prepare('SELECT created_by_user_id FROM packaging_batches').get().created_by_user_id,'delegate');
  const movements=f.sql.prepare("SELECT created_by_user_id,keeper_user_id FROM inventory_movements WHERE created_by_user_id='delegate'").all();
  assert.ok(movements.length && movements.every(row=>row.keeper_user_id==='usr-danesh'));
  const after=f.stock();
  assert.equal((await f.post(payload(),key)).headers.get('Idempotency-Status'),'replayed');
  assert.deepEqual(f.stock(),after);
  f.sql.exec("DELETE FROM user_permission_overrides WHERE user_id='delegate'");
  assert.equal((await f.post(payload(),key)).status,403);
  assert.deepEqual(f.stock(),after);
});

test('delegated counted receipt preserves the QC status and rolls back when custody is revoked before commit', async t => {
  const f = await fixture(t);
  f.actor.id='delegate';
  f.sql.exec("INSERT INTO factory_users(id,username,display_name,role_title) VALUES('delegate','delegate','Delegate','Packaging'); INSERT INTO warehouse_user_access(id,warehouse_id,user_id,can_view,can_record) VALUES('WA','P','delegate',1,1); DELETE FROM packaging_receipts WHERE source_release_id='Q'; UPDATE quality_releases SET status='qc_rejected',qc_status='qc_rejected' WHERE id='Q'");
  const grant="INSERT INTO user_permission_overrides(user_id,view_id,can_view,can_record,can_edit,can_approve,updated_by_user_id) VALUES('delegate','packaging:physical-custody',1,1,0,0,'owner')";
  const data=async()=>(await f.api.GET(new Request('http://local-test.invalid/api'))).json();
  const input={action:'receive',sourceReleaseId:'Q',receivedQty:100};
  assert.equal((await data()).pendingReceipts[0].canReceive,false);
  assert.equal((await f.post(input)).status,403);
  f.sql.exec(grant);
  assert.equal((await data()).pendingReceipts[0].canReceive,true);
  const before=f.stock();
  f.race(()=>f.sql.exec("DELETE FROM user_permission_overrides WHERE user_id='delegate'"));
  assert.equal((await f.post(input)).status,409);
  assert.deepEqual(f.stock(),before);
  f.sql.exec(grant);
  const key=crypto.randomUUID();
  const response=await f.post(input,key);
  assert.equal(response.status,201,await response.clone().text());
  const release=f.sql.prepare("SELECT status,qc_status,received_by_user_id FROM quality_releases WHERE id='Q'").get();
  assert.deepEqual({...release},{status:'received',qc_status:'qc_rejected',received_by_user_id:'delegate'});
  f.sql.exec("DELETE FROM user_permission_overrides WHERE user_id='delegate'");
  assert.equal((await f.post(input,key)).status,403);
});

test('counted receipt and packing preserve the release Lot and resolve its canonical product code only through exact provenance', async t => {
  const f=await fixture(t);
  const historical='نام تاریخی همان استپلر';
  f.sql.prepare("UPDATE products SET name=? WHERE id='PR'").run(historical);
  f.sql.prepare("UPDATE workflow_records SET product_name=?,plan_id='PLAN',work_order_code='ORDER',record_mode='operational' WHERE id='WF'").run(historical);
  f.sql.prepare("UPDATE quality_releases SET item_name=?,status='pending_qc' WHERE id='Q'").run(historical);
  f.sql.exec("DELETE FROM packaging_receipts WHERE source_release_id='Q'; DELETE FROM inventory_items WHERE id='SRC'");
  const receipt={action:'receive',sourceReleaseId:'Q',receivedQty:100};
  const before=f.stock();
  assert.equal((await f.post(receipt)).status,409);
  assert.deepEqual(f.stock(),before);
  f.sql.prepare("INSERT INTO production_orders(id,order_code,plan_id,plan_code,product_name,bom_revision_id,bom_revision_no,work_date,target_count,responsible_name,created_by_user_id,created_by_name) VALUES('PO','ORDER','PLAN','PLAN',?,'BR',1,'1405/08/03',100,'دانش','usr-danesh','دانش')").run(historical);
  f.sql.exec("INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES('DUP','stp-60p','کالای هم‌کد آزمون','عدد')");
  assert.equal((await f.post(receipt)).status,409);
  assert.deepEqual(f.stock(),before);
  f.sql.exec("UPDATE inventory_catalog SET base_unit='رول' WHERE id='DUP'");
  assert.equal((await f.post(receipt)).status,409);
  assert.deepEqual(f.stock(),before);
  f.sql.exec("DELETE FROM inventory_catalog WHERE id='DUP'");
  f.sql.prepare("INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES('WRONG','WRONG',?,'عدد')").run(historical);
  assert.equal((await f.post(receipt)).status,409);
  assert.deepEqual(f.stock(),before);
  f.sql.exec("DELETE FROM inventory_catalog WHERE id='WRONG'");
  f.sql.exec("INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,unit,lot_number,current_qty) VALUES('SAME-LOT','P','PRODUCT-C','استپلر 60P','عدد','SOURCE-LOT',1)");
  const aliasStock=f.stock();
  assert.equal((await f.post(receipt)).status,409);
  assert.deepEqual(f.stock(),aliasStock);
  f.sql.exec("DELETE FROM inventory_items WHERE id='SAME-LOT'");
  f.race(()=>f.sql.exec("UPDATE production_orders SET order_code='CHANGED' WHERE id='PO'"));
  assert.equal((await f.post(receipt)).status,409);
  assert.deepEqual(f.stock(),before);
  f.sql.exec("UPDATE production_orders SET order_code='ORDER' WHERE id='PO'");
  const r=await f.post(receipt);
  assert.equal(r.status,201,await r.clone().text());
  assert.deepEqual({...f.sql.prepare("SELECT catalog_item_id,item_name,current_qty FROM inventory_items WHERE lot_number='SOURCE-LOT'").get()},{catalog_item_id:'PRODUCT-C',item_name:historical,current_qty:100});
  const packaged=await f.post(payload());
  assert.equal(packaged.status,201,await packaged.clone().text());
  const release=f.sql.prepare("SELECT item_name,lot_number FROM quality_releases WHERE source_type='packaging'").get();
  assert.deepEqual({...release},{item_name:'استپلر 60P',lot_number:'SOURCE-LOT'});
  assert.equal(f.sql.prepare("SELECT item_name FROM quality_releases WHERE id='Q'").get().item_name,historical);
});
