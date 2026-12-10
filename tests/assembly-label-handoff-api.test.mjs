import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, readdirSync } from 'node:fs';
import ts from 'typescript';
import { DANESH_LABEL_HANDOFF_RULE, DANESH_LABEL_HANDOFF_SOURCE } from '../app/lib/assembly-label-handoff.mjs';
import {PHYSICAL_PACKAGING_VERSION} from '../app/lib/physical-packaging-policy.mjs';
import {payloadHash} from '../app/lib/operation-payload.mjs';
import {recordPhysicalPackaging} from '../app/lib/physical-packaging.mjs';
const root = new URL('../', import.meta.url), codeUrl = code => 'data:text/javascript;base64,' + Buffer.from(code).toString('base64');
const marker = { rule: DANESH_LABEL_HANDOFF_RULE, source: DANESH_LABEL_HANDOFF_SOURCE, sourceModuleId: 'SOURCE-MODULE', deferredInputs: [] };
const user = { id: 'usr-danesh', displayName: 'دانش', roleTitle: 'مسئول بسته‌بندی' };

async function fixture(t, marked = true, badAuthBinding = false, configureBom = () => {}) {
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
  configureBom(sql);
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
  return { sql, db, api, post, stock, actor, race: callback => { hook = callback; } };
}
const payload = () => ({ flowVersion:PHYSICAL_PACKAGING_VERSION,sourceReleaseId: 'Q', packagingDate: '1405/08/03', finalLot: 'SOURCE-LOT', packedQty: 13, deliveredQty: 13, consumptions: [{ bomLineId: 'L8', inventoryItemId: 'L8', quantity: 999 }, { bomLineId: 'L4', inventoryItemId: 'L4', quantity: 999 }, { bomLineId: 'BOX', inventoryItemId: 'BOX', quantity: 999 }] });
const oldPayload = () => {
  const p = payload();
  p.consumptions.push({ bomLineId: 'AUTH', inventoryItemId: 'AUTH', quantity: 999 });
  return p;
};

test('packaging sources expose the server-loaded handoff provenance', async t => {
  const f = await fixture(t), data = await (await f.api.GET(new Request('http://local-test.invalid/api'))).json();
  assert.deepEqual(data.sources[0].labelHandoff, marker);
});

test('new marked packaging requires ordinary labels and real containers even when authenticity stock is unavailable', async t => {
  const f = await fixture(t), master = JSON.stringify(f.sql.prepare('SELECT * FROM bom_lines ORDER BY id').all()), key = crypto.randomUUID(), input = payload();
  f.sql.exec("UPDATE inventory_items SET current_qty=0 WHERE id='AUTH'");
  const response = await f.post(input, key); assert.equal(response.status, 201, await response.clone().text());
  const qty = id => f.sql.prepare('SELECT current_qty FROM inventory_items WHERE id=?').get(id).current_qty;
  assert.equal(qty('L8'), 999.974, 'L8 uses 13 labels at 500 per roll');
  assert.equal(qty('L4'), 987);
  assert.equal(qty('AUTH'), 0);
  assert.equal(qty('BOX'), 997); assert.equal(qty('CARTON'), 1000); assert.equal(qty('SRC'), 87);
  for (const id of ['BL', 'TY', 'IND', 'PRO', 'J']) assert.equal(qty(id), 1000, id);
  assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM packaging_consumptions').get().n, 3);
  const labelNote=f.sql.prepare("SELECT notes FROM inventory_movements WHERE item_id='L8' AND movement_type='out'").get().notes;
  assert.match(labelNote,/۵۰۰/);assert.match(labelNote,/1\.175/);assert.match(labelNote,/تصمیم|تأیید مدیر/);
  assert.match(f.sql.prepare('SELECT notes FROM packaging_batches').get().notes, /مسئول بسته‌بندی|بدون لیبل/);
  assert.equal(JSON.stringify(f.sql.prepare('SELECT * FROM bom_lines ORDER BY id').all()), master);
  const projection = await response.json();
  assert.deepEqual(projection.batches[0].consumptions.map(line => line.bomLineId).sort(), ['BOX','L4','L8']);
  assert.equal(projection.packagingItems.some(item => ['AUTH','J'].includes(item.id)),false);
  assert.equal(projection.packagingItems.some(item => item.id==='L8'),true);
  assert.equal(projection.authenticityBatches[0].finalLot,'SOURCE-LOT');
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

test('old form with an authenticity row or guessed prepacking material cannot post any deduction', async t => {
  for (const variant of ['AUTH', 'BL']) {
    const f = await fixture(t), input = payload(), before = f.stock();
    input.consumptions.push({ bomLineId: variant, inventoryItemId: variant, quantity: 13 });
    const response = await f.post(input); assert.equal(response.status, variant==='AUTH'?409:400, await response.clone().text());
    assert.match((await response.json()).error, variant === 'AUTH' ? /برچسب اصالت.*فرم را تازه/ : /نامعتبر|تکراری/); assert.deepEqual(f.stock(), before);
    assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM packaging_batches').get().n, 0);
  }
});
test('an archived authenticity BOM row remains excluded despite an unrelated catalog binding',async t=>{
 const f=await fixture(t,true,true),input=payload(),before=f.stock();
 f.sql.exec("UPDATE bom_revisions SET status='archived' WHERE id='BR'");
 const stale=await f.post({...input,consumptions:[...input.consumptions,{bomLineId:'AUTH-C',inventoryItemId:'BL'}]});
 assert.equal(stale.status,409,await stale.clone().text());assert.deepEqual(f.stock(),before);
 const response=await f.post(input);assert.equal(response.status,201,await response.clone().text());
 const recipe=JSON.parse(f.sql.prepare('SELECT recipe_json FROM packaging_carton_stages').get().recipe_json);
 assert.deepEqual(recipe.authenticityExcludedBomLineIds,['AUTH','AUTH-C']);
 assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM packaging_consumptions WHERE bom_line_id IN ('AUTH','AUTH-C')").get().n,0);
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
test('case-variant duplicate of an ordinary label still aborts the complete transaction',async t=>{
 const f=await fixture(t),before=f.stock();f.race(()=>f.sql.exec("INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES('OTHER-C','el012','لیبل مبهم','رول')"));
 const response=await f.post(payload());assert.equal(response.status,409,await response.clone().text());assert.deepEqual(f.stock(),before);
 assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM packaging_batches').get().n,0);
});

test('old issued remainder keeps its exact archived BOM, prior authenticity movement, reservation and committed replay',async t=>{
 const f=await fixture(t),historicInput=oldPayload(),historicKey=crypto.randomUUID();
 f.sql.exec(`UPDATE bom_revisions SET status='archived' WHERE id='BR';
 INSERT INTO bom_revisions(id,product_id,revision_no,status) VALUES('BR-2','PR',2,'active');
 UPDATE inventory_items SET current_qty=0 WHERE id='AUTH';
 UPDATE inventory_items SET current_qty=87 WHERE id='SRC';
 INSERT INTO packaging_batches(id,batch_no,source_release_id,source_workflow_record_id,source_inventory_item_id,product_name,bom_revision_id,bom_revision_no,source_lot,final_lot,packed_qty,packaging_date,created_by_user_id,created_by_name)
 VALUES('B-OLD','B-OLD','Q','WF','SRC','استپلر 60P','BR',1,'SOURCE-LOT','SOURCE-LOT',13,'1405/08/03','usr-danesh','دانش');
 INSERT INTO packaging_consumptions(id,packaging_batch_id,bom_line_id,inventory_item_id,item_name,lot_number,unit,quantity)
 VALUES('PC-OLD','B-OLD','AUTH','AUTH','Cلیبل اصالت استپلر','LOT-AUTH','عدد',13);
 INSERT INTO inventory_movements(id,movement_type,warehouse_id,item_id,item_name,unit,quantity,lot_number,movement_date,reference_no,created_by_user_id,created_by_name)
 VALUES('MOV-OLD','out','P','AUTH','Cلیبل اصالت استپلر','عدد',13,'LOT-AUTH','1405/08/03','B-OLD','usr-danesh','دانش');
 INSERT INTO stock_reservations(id,warehouse_id,catalog_item_id,item_name,source_type,source_id,source_line_id,quantity,created_by_user_id,created_by_name)
 VALUES('RES-OLD','P','CAT-AO-EL004','Cلیبل اصالت استپلر','production','ORDER','ORD-LINE',13,'usr-danesh','دانش');`);
 f.sql.prepare("INSERT INTO operation_requests(user_id,scope,request_key,payload_hash,entity_id) VALUES('usr-danesh','packaging:create',?,?,'B-OLD')").run(historicKey,await payloadHash(historicInput));
 const previous = () => [
  f.sql.prepare("SELECT * FROM packaging_batches WHERE id='B-OLD'").get(),
  f.sql.prepare("SELECT * FROM packaging_consumptions WHERE id='PC-OLD'").get(),
  f.sql.prepare("SELECT * FROM inventory_movements WHERE id='MOV-OLD'").get(),
  f.sql.prepare("SELECT * FROM stock_reservations WHERE id='RES-OLD'").get(),
  f.sql.prepare("SELECT * FROM bom_lines WHERE bom_revision_id='BR' ORDER BY id").all(),
 ];
 const before = previous(), stock = f.stock();
 let response = await f.post(historicInput,historicKey);
 assert.equal(response.status,201,await response.clone().text());
 assert.equal(response.headers.get('Idempotency-Status'),'replayed');
 assert.deepEqual(f.stock(),stock);
 response = await f.post(payload());
 assert.equal(response.status,201,await response.clone().text());
 const data = await response.json();
 const fresh = data.batches.find(batch => batch.id!=='B-OLD');
 assert.deepEqual([fresh.bomRevisionId,fresh.bomRevisionNo,fresh.sourceLot,fresh.finalLot],['BR',1,'SOURCE-LOT','SOURCE-LOT']);
 assert.equal(data.sources[0].remainingReleaseQty,74);
 assert.deepEqual(data.authenticityBatches.map(batch => batch.finalLot),['SOURCE-LOT','SOURCE-LOT']);
 assert.deepEqual(previous(),before);
 assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM inventory_movements WHERE item_id='AUTH'").get().n,1);
});

test('archived pending release can be counted and packed, then finishes exact carton and ordinary carton label without authenticity',async t=>{
 const f=await fixture(t,true,false,sql=>sql.exec(`
 UPDATE bom_lines SET notes='packingStage=carton' WHERE id='AUTH';
 INSERT INTO bom_lines(id,bom_revision_id,section,item_name,item_code,quantity,unit)
 VALUES('CL','BR','بسته‌بندی','لیبل سایز کارتن مادر','CL','1','عدد');`));
 f.sql.exec(`UPDATE bom_revisions SET status='archived' WHERE id='BR';
 DELETE FROM packaging_receipts WHERE source_release_id='Q';
 DELETE FROM inventory_items WHERE id='SRC';
 UPDATE quality_releases SET status='pending_qc' WHERE id='Q';
 UPDATE inventory_items SET current_qty=0 WHERE id='AUTH';
 UPDATE warehouses SET keeper_user_id='usr-ghavamzadeh' WHERE id='F';
 INSERT INTO warehouses(id,code,name,keeper_user_id) VALUES('RAW','WH-RAW','مواد اولیه','usr-ghavamzadeh');
 UPDATE inventory_items SET warehouse_id='RAW' WHERE id='CARTON';
 INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES('C-CL','CL','لیبل سایز کارتن مادر','عدد');
 INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,unit,current_qty,lot_number)
 VALUES('CL','RAW','C-CL','لیبل سایز کارتن مادر','عدد',100,'LOT-CL');`);
 const open = await (await f.api.GET(new Request('http://local/api'))).json();
 assert.equal(open.pendingReceipts[0].bomRevisionId,'BR');
 assert.equal(open.pendingReceipts[0].lotNumber,'SOURCE-LOT');
 const receipt = {action:'receive',sourceReleaseId:'Q',receivedQty:100};
 const receiptKey = crypto.randomUUID(), received = await f.post(receipt,receiptKey);
 assert.equal(received.status,201,await received.clone().text());
 assert.equal((await f.post(receipt,receiptKey)).headers.get('Idempotency-Status'),'replayed');
 const stage = await f.post(payload());
 assert.equal(stage.status,201,await stage.clone().text());
 const [batch] = (await stage.json()).batches;
 const frozen = f.sql.prepare("SELECT recipe_json FROM packaging_carton_stages WHERE packaging_batch_id=?").get(batch.id).recipe_json;
 const recipe = JSON.parse(frozen);
 assert.deepEqual(recipe.lines.map(line=>line.id).sort(),['CARTON','CL']);
 assert.deepEqual(recipe.authenticityExcludedBomLineIds,['AUTH']);
 assert.equal(recipe.bomRevisionId,'BR');
 const req = key => new Request('http://local/api/physical-packaging',{method:'POST',headers:{'Idempotency-Key':key}});
 const actor = {id:'usr-ghavamzadeh',displayName:'قوام‌زاده'}, options = {canUseWarehouse:async id=>['F','RAW'].includes(id)};
 const common = {batchId:batch.id,flowVersion:PHYSICAL_PACKAGING_VERSION};
 const counted = await recordPhysicalPackaging(f.db,actor,{...common,action:'receive-carton',receivedQty:13},req(crypto.randomUUID()),options);
 assert.equal(counted.status,201,await counted.clone().text());
 const completion = {...common,action:'complete-carton',completionDate:'1405/08/03',materials:{CARTON:'CARTON',CL:'CL'}};
 const completeKey = crypto.randomUUID(), done = await recordPhysicalPackaging(f.db,actor,completion,req(completeKey),options);
 assert.equal(done.status,201,await done.clone().text());
 assert.equal((await recordPhysicalPackaging(f.db,actor,completion,req(completeKey),options)).headers.get('Idempotency-Status'),'replayed');
 assert.deepEqual(f.stock().filter(row=>['AUTH','CARTON','CL'].includes(row.id)).map(({id,current_qty})=>[id,current_qty]),[['AUTH',0],['CARTON',999],['CL',87]]);
 assert.deepEqual({...f.sql.prepare("SELECT lot_number,current_qty FROM inventory_items WHERE warehouse_id='F'").get()},{lot_number:'SOURCE-LOT',current_qty:13});
 assert.equal(f.sql.prepare("SELECT recipe_json FROM packaging_carton_stages WHERE packaging_batch_id=?").get(batch.id).recipe_json,frozen);
});

test('an auth-only first stage can pass to a real carton but a competing change to the pinned recipe rolls back',async t=>{
 const f=await fixture(t,true,false,sql=>{
  if(!sql.prepare('PRAGMA table_info(bom_lines)').all().some(c=>c.name==='catalog_item_id'))sql.exec("ALTER TABLE bom_lines ADD COLUMN catalog_item_id TEXT NOT NULL DEFAULT ''");
  sql.exec(`DELETE FROM bom_lines WHERE id NOT IN ('AUTH','CARTON');
   INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES('HISTORIC-CATALOG','UNKNOWN-LABEL','لیبل اصالت کالا','عدد');
   UPDATE bom_lines SET item_name='لیبل تاریخی بسته‌بندی',item_code='',catalog_item_id='HISTORIC-CATALOG' WHERE id='AUTH';`);
 });
 f.sql.exec("UPDATE bom_revisions SET status='archived' WHERE id='BR'");
 const input={...payload(),consumptions:[]},before=f.stock();
 f.race(()=>f.sql.exec("UPDATE inventory_catalog SET name='لیبل عادی جایگزین' WHERE id='HISTORIC-CATALOG'"));
 const race=await f.post(input);assert.equal(race.status,409,await race.clone().text());
 assert.deepEqual(f.stock(),before);
 assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM operation_requests').get().n,0);
 assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM packaging_batches").get().n,0);
 const noAuth=await f.post(input);assert.equal(noAuth.status,400,await noAuth.clone().text());
 f.sql.exec("UPDATE inventory_catalog SET name='لیبل اصالت کالا' WHERE id='HISTORIC-CATALOG'");
 const valid=await f.post(input);assert.equal(valid.status,201,await valid.clone().text());
 assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM packaging_consumptions').get().n,0);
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
