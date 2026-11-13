import test, {after} from 'node:test';
import assert from 'node:assert/strict';
import {copyFileSync, mkdirSync, readFileSync, readdirSync, writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import ts from 'typescript';
import {SqliteBinding} from '../deployment/node-host/sqlite.mjs';

// Exercises the actual route, actual audit and actual host transaction; only
// connection/auth resolution is bound to this isolated synthetic fixture.
const root = new URL('../', import.meta.url);
const inMemory=process.env.BPA_TEST_IN_MEMORY==='1';
const output = new URL(`output/next93-warehouse/test-run-${Date.now()}/`, root);
mkdirSync(output, {recursive: true});
const data = source => 'data:text/javascript;base64,' + Buffer.from(source).toString('base64');
const transpile = source => ts.transpileModule(source, {
  compilerOptions: {module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022},
}).outputText;
let binding;
const context = {
  get db() { return binding; },
  user: {id: 'synthetic-manager', displayName: 'Synthetic manager', roleTitle: 'مدیر تولید'},
};
globalThis.__warehouseIdentityTest = context;
const database = data('export const getD1=()=>globalThis.__warehouseIdentityTest.db;export const getRuntimeD1=getD1;export {runtimeSchemaErrorMessage} from '+JSON.stringify(new URL('tests/helpers/runtime-schema-errors.mjs',root).href)+';');
const auth = data(`export const requireSessionUser=async()=>globalThis.__warehouseIdentityTest.user;
export const requireRolePermission=async()=>{};export const hasRolePermission=async()=>true;
export const isProductionManager=u=>u.id==='synthetic-manager';`);
const audit = data(transpile(readFileSync(new URL('db/audit.ts', root), 'utf8')
  .replace('from "."', 'from ' + JSON.stringify(database))));
const routePath = new URL('app/api/warehouses/route.ts', root);
const source = readFileSync(routePath, 'utf8')
  .replace('"../../../db"', JSON.stringify(database))
  .replace('"../../../db/runtime-schema"', JSON.stringify(database))
  .replace('"../../../db/audit"', JSON.stringify(audit))
  .replace('"../../../db/auth"', JSON.stringify(auth))
  .replace(/(['"])(\.\.\/\.\.\/lib\/[^'"\n]+\.mjs)\1/g, (_, quote, path) => JSON.stringify(new URL(path, routePath).href));
const api = await import(data(transpile(source)));
const post = payload => api.POST(new Request('http://synthetic.invalid/api/warehouses', {
  method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(payload),
}));
const seed = new URL('seed.sqlite', output);
binding = new SqliteBinding(inMemory?':memory:':fileURLToPath(seed));
for (const file of readdirSync(new URL('drizzle/', root)).filter(file => /^\d{4}_.+\.sql$/.test(file)).sort()) {
  await binding.exec(readFileSync(new URL('drizzle/' + file, root), 'utf8'));
}
await binding.exec(`INSERT INTO factory_users(id,username,display_name,role_title)
  VALUES('synthetic-manager','warehouseidentitysynthetic','Synthetic manager','مدیر تولید');
INSERT INTO warehouses(id,code,name,warehouse_type)
  VALUES('W','WH-IDENTITY-W','Synthetic W','general'),('Z','WH-IDENTITY-Z','Synthetic Z','general');
INSERT INTO inventory_catalog(id,code,name,base_unit)
  VALUES('C','IDENTITY-C','Synthetic Part','عدد'),('D','IDENTITY-D','Synthetic Other','عدد');`);
assert.equal((await post({action: '__identity_bootstrap__'})).status, 400);
const memorySeed=inMemory?binding.database.serialize():null;
binding.close();
binding = null;

const stock = (id, extra = {}) => ({id, warehouse: 'W', catalog: 'C', name: 'Synthetic Part', unit: 'عدد', supplier: '', lot: 'LOT-1', qty: 10, ...extra});
const payload = (extra = {}) => ({action: 'record-movement', movementType: 'out', warehouseId: 'W', catalogItemId: 'C', lotNumber: 'LOT-1', supplier: '', quantity: 2, movementDate: '1405/08/05', ...extra});
function insertStock(db, row) {
  db.prepare('INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,unit,supplier,lot_number,current_qty) VALUES(?,?,?,?,?,?,?,?)')
    .run(row.id, row.warehouse, row.catalog, row.name, row.unit, row.supplier, row.lot, row.qty);
}
function snapshot() {
  const db = binding.database;
  return {
    schema: db.prepare("SELECT type,name,tbl_name,sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' ORDER BY type,name").all(),
    tables: db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all()
      .map(({name}) => [name, db.prepare('SELECT * FROM "' + name.replaceAll('"', '""') + '" ORDER BY rowid').all()]),
  };
}
const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const results = [];
async function exercise(id, stocks, request, status, selectedId, {setup, race, rejectMessage} = {}) {
  const file = new URL(id + '.sqlite', output);
  // A requested external race still uses a real independent disk connection.
  const memoryCase=inMemory&&!race;
  if(!memoryCase){if(inMemory)writeFileSync(file,memorySeed);else copyFileSync(seed,file);}
  binding = new SqliteBinding(memoryCase?memorySeed:fileURLToPath(file));
  try {
    for (const row of stocks) insertStock(binding.database, row);
    // Legacy catalog attachment is an existing ordinary bootstrap side effect;
    // finish it before measuring the requested movement, as in the copy probe.
    assert.equal((await post({action: '__identity_bootstrap__'})).status, 400);
    await setup?.(binding.database);
    let before = snapshot();
    let raced = false;
    if (race) {
      const originalBatch = binding.batch.bind(binding);
      binding.batch = statements => {
        if (!raced && statements.some(statement => /^UPDATE inventory_items SET current_qty =/.test(statement.sql))) {
          // A separate real connection commits first. The loser's snapshot is
          // measured AFTER that commit, including the external trigger revisions.
          const external = new SqliteBinding(fileURLToPath(file));
          try { race(external.database); } finally { external.close(); }
          raced = true;
          before = snapshot();
        }
        return originalBatch(statements);
      };
    }
    const response = await post(request);
    const body = await response.json();
    const afterState = snapshot();
    results.push({id, status: response.status, expectedStatus: status, error: body.error ?? null,
      raced, beforeSha256: digest(before), afterSha256: digest(afterState), unchanged: digest(before) === digest(afterState)});
    assert.equal(response.status, status, id + ': ' + JSON.stringify(body));
    if (race) assert.equal(raced, true, 'actual movement batch was reached');
    const movements = binding.database.prepare('SELECT * FROM inventory_movements ORDER BY rowid').all();
    const audits = binding.database.prepare('SELECT * FROM audit_events ORDER BY rowid').all();
    if (status >= 400) {
      assert.deepEqual(afterState, before, id + ': request changed complete schema/table snapshot');
      assert.equal(movements.length, 0);
      assert.equal(audits.length, 0);
      if (rejectMessage) assert.match(body.error, rejectMessage);
    } else {
      assert.deepEqual(afterState.schema, before.schema);
      const changedTables = afterState.tables.filter(([name, rows]) => JSON.stringify(rows) !== JSON.stringify(before.tables.find(([oldName]) => oldName === name)?.[1])).map(([name]) => name);
      assert.deepEqual(changedTables.sort(), ['audit_events', 'inventory_items', 'inventory_movements', 'operation_revision', 'production_supply_revision']);
      assert.equal(movements.length, 1);
      assert.equal(audits.length, 1);
      assert.equal(movements[0].item_id, selectedId);
      const selected = stocks.find(row => row.id === selectedId);
      assert.equal(movements[0].item_name, selected.name);
      assert.equal(movements[0].unit, selected.unit);
      assert.equal(movements[0].lot_number, selected.lot);
      assert.equal(movements[0].warehouse_id, selected.warehouse);
      assert.equal(movements[0].quantity, request.quantity);
      for (const row of stocks) {
        const actual = binding.database.prepare('SELECT current_qty FROM inventory_items WHERE id=?').get(row.id);
        assert.equal(actual.current_qty, row.qty - (row.id === selectedId ? request.quantity : 0));
      }
    }
  } finally {
    binding.close();
    binding = null;
  }
}
after(() => {
  writeFileSync(new URL('results.json', output), JSON.stringify({actualBinding: 'SqliteBinding', actualRoute: 'app/api/warehouses/route.ts', actualAudit: 'db/audit.ts', synthetic: true, liveWrites: false, cases: results}, null, 2) + '\n');
  console.log('Warehouse identity evidence: ' + fileURLToPath(new URL('results.json', output)));
});

// Removing the fallback ambiguity check must break all three tests regardless
// of insertion order or whether the arbitrarily first row has enough stock.
for (const [id, rows] of [
  ['ambiguous-a-b', [stock('A'), stock('B')]],
  ['ambiguous-b-a', [stock('B'), stock('A')]],
  ['ambiguous-first-insufficient', [stock('A', {qty: 1}), stock('B')]],
]) {
  test('rejects ' + id + ' before any write', () => exercise(id, rows, payload(), 409, undefined, {rejectMessage: /ردیف|انتخاب/}));
}
test('unique catalog fallback remains usable', () => exercise('unique-catalog', [stock('A')], payload(), 201, 'A'));
test('unique legacy name fallback remains usable', () => exercise('unique-name', [stock('A', {catalog: ''})], payload({catalogItemId: '', itemName: 'Synthetic Part'}), 201, 'A'));
test('legacy name fallback also rejects ambiguous physical rows', () => exercise('ambiguous-name', [stock('A', {catalog: ''}), stock('B', {catalog: ''})], payload({catalogItemId: '', itemName: 'Synthetic Part'}), 409));
test('explicit item ID chooses requested row despite duplicate identity', () => exercise('explicit-b', [stock('A'), stock('B')], payload({itemId: 'B'}), 201, 'B'));
test('supplier disambiguates fallback without pooling suppliers', () => exercise('supplier-unique', [stock('A', {supplier: 'SUP-A'}), stock('B', {supplier: 'SUP-B'})], payload({supplier: ' SUP-B '}), 201, 'B'));
test('fallback chooses exact requested catalog with shared Lot', () => exercise('other-catalog', [stock('A'), stock('DROW', {catalog: 'D', name: 'Synthetic Other'})], payload({catalogItemId: 'D'}), 201, 'DROW'));
test('explicit ID in another warehouse still fails without writes', () => exercise('wrong-warehouse', [stock('ZITEM', {warehouse: 'Z'})], payload({itemId: 'ZITEM'}), 400));
test('wrong nonblank Lot with explicit ID still conflicts', () => exercise('wrong-lot', [stock('A')], payload({itemId: 'A', lotNumber: 'WRONG'}), 409));
test('unknown fallback Lot never consumes another Lot', () => exercise('unknown-lot', [stock('A')], payload({lotNumber: 'UNKNOWN'}), 400));
test('explicit ID canonicalizes stale catalog name and unit hints', () => exercise('canonical-explicit', [stock('A', {name: 'Renamed physical part', unit: 'بسته'}), stock('DROW', {catalog: 'D', name: 'Synthetic Other'})], payload({itemId: 'A', catalogItemId: 'D', itemName: 'Stale text', unit: 'kg'}), 201, 'A'));
test('real blank Lot with explicit ID stays warning-only', () => exercise('blank-explicit', [stock('BLANK', {lot: ''})], payload({itemId: 'BLANK', lotNumber: ''}), 201, 'BLANK'));
test('unique blank Lot fallback stays warning-only', () => exercise('blank-fallback', [stock('BLANK', {lot: ''})], payload({lotNumber: ''}), 201, 'BLANK'));

// Removing the in-transaction uniqueness guard must consume A and create a MOV
// after the external B insert, which these complete-snapshot checks reject.
test('duplicate inserted after preflight aborts and preserves external row and revisions', () => exercise('race-duplicate', [stock('A')], payload(), 409, undefined, {
  race: db => insertStock(db, stock('B')),
}));
test('legacy-name duplicate inserted after preflight also aborts atomically', () => exercise('race-name-duplicate', [stock('A', {catalog: ''})], payload({catalogItemId: '', itemName: 'Synthetic Part'}), 409, undefined, {
  race: db => insertStock(db, stock('B', {catalog: ''})),
}));
for (const [field, value] of [['catalog_item_id', 'D'], ['supplier', 'OTHER'], ['lot_number', 'NEW-LOT'], ['warehouse_id', 'Z']]) {
  test('prepared fallback identity change ' + field + ' aborts without undoing external metadata', () => exercise('race-' + field, [stock('A')], payload(), 409, undefined, {
    race: db => db.prepare(`UPDATE inventory_items SET ${field}=? WHERE id='A'`).run(value),
  }));
}
test('prepared legacy name change aborts without undoing external rename', () => exercise('race-legacy-name', [stock('A', {catalog: ''})], payload({catalogItemId: '', itemName: 'Synthetic Part'}), 409, undefined, {
  race: db => db.prepare("UPDATE inventory_items SET item_name='Renamed externally' WHERE id='A'").run(),
}));
test('replacement uniquely matching row cannot replace prepared physical ID', () => exercise('race-replacement', [stock('A')], payload(), 409, undefined, {
  race: db => { db.prepare("DELETE FROM inventory_items WHERE id='A'").run(); insertStock(db, stock('B')); },
}));
test('different supplier inserted after preflight leaves exact fallback usable', () => exercise('race-other-supplier', [stock('A')], payload(), 201, 'A', {
  race: db => insertStock(db, stock('B', {supplier: 'OTHER'})),
}));
test('explicit ID keeps canonical authority even if duplicate arrives before commit', () => exercise('race-explicit', [stock('A')], payload({itemId: 'A'}), 201, 'A', {
  race: db => insertStock(db, stock('B')),
}));
test('stock decreases after preflight preserve existing atomic stock guard', () => exercise('race-insufficient', [stock('A')], payload(), 409, undefined, {
  race: db => db.prepare("UPDATE inventory_items SET current_qty=1 WHERE id='A'").run(),
}));
// The selected physical row must retain its Lot/item identity until commit.
// Otherwise a valid preflight can deduct a different Lot and leave a false MOV.
for (const [field, value] of [['lot_number', 'NEW-LOT'], ['catalog_item_id', 'D'], ['unit', 'بسته'], ['item_name', 'Renamed externally']]) {
  test('explicit outbound identity ' + field + ' is rechecked atomically', () => exercise('race-explicit-' + field, [stock('A')], payload({itemId: 'A'}), 409, undefined, {
    race: db => db.prepare(`UPDATE inventory_items SET ${field}=? WHERE id='A'`).run(value),
  }));
}
test('direct overstock reports the selected Lot balance without pooling another Lot', () => exercise('overstock-lot', [stock('A', {qty: 1}), stock('B', {lot: 'LOT-2', qty: 100})], payload({itemId: 'A'}), 422, undefined, {
  rejectMessage: /Lot.*LOT-1.*1.*عدد/,
}));

// Scope by the selected physical row, including raw/component stock with no
// Lot. Other warehouses must never provide headroom for this withdrawal.
for (const type of ['raw','cleanroom','assembly','injection','packaging','finished','label','scrap','consumable','general']) {
  for (const quantity of [2.2504, 2.25]) {
    test(`WH01 ${type}: ${quantity > 2.25 ? 'rejects excess' : 'allows exact balance'} with blank Lot`, async () => {
      const priorUser=context.user;
      try {
        await exercise(`all-warehouses-${type}-${quantity}`, [stock('A',{qty:2.25,lot:''}),stock('OTHER',{warehouse:'Z',qty:1000,lot:''})],
          payload({itemId:'A',lotNumber:'',quantity}), quantity>2.25?422:201, quantity>2.25?undefined:'A', {
            setup: async db => {
              db.prepare('UPDATE warehouses SET warehouse_type=? WHERE id=?').run(type,'W');
              if(['cleanroom','injection'].includes(type)) {
                db.exec("INSERT OR IGNORE INTO factory_users(id,username,display_name,role_title) VALUES('usr-vahedi','synthetic-custodian','Synthetic custodian','انبار کلین‌روم')");
                db.exec("UPDATE warehouses SET code='FIXTURE-PRIOR-CLEAN' WHERE code='WH-CLEAN'");
                db.prepare('UPDATE warehouses SET code=?,keeper_user_id=? WHERE id=?').run(type==='cleanroom'?'WH-CLEAN':'WH-INJECTION','usr-vahedi','W');
                if(type==='injection')db.prepare("UPDATE warehouses SET code='WH-CLEAN',keeper_user_id='usr-vahedi' WHERE id='Z'").run();
                context.user={id:'usr-vahedi',displayName:'Synthetic custodian',roleTitle:'انبار کلین‌روم'};
                // Finish the existing custody grant bootstrap for this newly
                // configured fixture before taking the no-write snapshot.
                assert.equal((await post({action:'__identity_bootstrap__'})).status,400);
              }
            },
            ...(quantity>2.25?{rejectMessage:/کافی نیست.*2\.25.*عدد/}:{}),
          });
      } finally {context.user=priorUser;}
    });
  }
}

for(const quantity of ['2.2504','2.2504e0','2.2500000000000000001'])test('unrounded string overstock is rejected: '+quantity,()=>exercise('unrounded-'+quantity,[stock('A',{qty:2.25})],payload({itemId:'A',quantity}),422,undefined,{rejectMessage:quantity==='2.2500000000000000001'?/کافی نیست/:/مقدار.*معتبر|دقت قابل ثبت/}));
test('decimal text beyond double precision cannot bypass the atomic guard',()=>exercise('text-exact-race',[stock('A',{qty:3})],payload({itemId:'A',quantity:'2.2500000000000000001'}),409,undefined,{
 race:db=>db.prepare("UPDATE inventory_items SET current_qty=2.25 WHERE id='A'").run(),
}));
test('unrounded outbound bound survives a concurrent stock decrease',()=>exercise('unrounded-race',[stock('A',{qty:3})],payload({itemId:'A',quantity:2.2504}),409,undefined,{
 race:db=>db.prepare("UPDATE inventory_items SET current_qty=2.2502 WHERE id='A'").run(),
}));
test('unrounded outbound bound survives a concurrent pooled reservation',()=>exercise('unrounded-reservation-race',[stock('A',{qty:3})],payload({itemId:'A',quantity:2.2504}),409,undefined,{
 race:db=>db.exec("INSERT INTO stock_reservations(id,warehouse_id,catalog_item_id,item_name,quantity,fulfilled_qty,source_type,source_id,source_line_id,status,created_by_user_id,created_by_name) VALUES('R','W','C','Synthetic Part',0.7498,0,'fixture','fixture','line','active','synthetic-manager','Synthetic manager')"),
}));
test('two direct outgoing requests cannot jointly exceed the same physical Lot', async () => {
  const file = new URL('concurrent-outbound.sqlite', output);
  if(!inMemory)copyFileSync(seed,file);
  binding = new SqliteBinding(inMemory?memorySeed:fileURLToPath(file));
  try {
    insertStock(binding.database, stock('A'));
    const responses = await Promise.all([post(payload({itemId: 'A', quantity: 6})), post(payload({itemId: 'A', quantity: 6}))]);
    assert.deepEqual(responses.map(r => r.status).sort(), [201, 409]);
    const rejected = await responses.find(r => r.status === 409).json();
    assert.match(rejected.error, /موجودی|Lot/);
    assert.doesNotMatch(rejected.error, /کاردکس/);
    assert.equal(binding.database.prepare("SELECT current_qty FROM inventory_items WHERE id='A'").get().current_qty, 4);
    assert.equal(binding.database.prepare('SELECT COUNT(*) n FROM inventory_movements').get().n, 1);
    assert.equal(binding.database.prepare('SELECT COUNT(*) n FROM audit_events').get().n, 1);
  } finally { binding.close(); binding = null; }
});
const reserve = db => db.exec(`INSERT INTO stock_reservations(id,warehouse_id,catalog_item_id,item_name,quantity,fulfilled_qty,source_type,source_id,source_line_id,status,created_by_user_id,created_by_name)
  VALUES('R','W','C','Synthetic Part',9,0,'fixture','synthetic','line','active','synthetic-manager','Synthetic manager')`);
test('active reservations still reject before writes', () => exercise('reservation-preflight', [stock('A')], payload(), 409, undefined, {setup: reserve}));
test('reservation inserted after preflight still rejects atomically', () => exercise('race-reservation', [stock('A')], payload(), 409, undefined, {race: reserve}));
test('later movement insert failure rolls back prior stock update and revisions', () => exercise('rollback-after-stock', [stock('A')], payload(), 500, undefined, {
  setup: db => db.exec("CREATE TRIGGER identity_test_movement_failure BEFORE INSERT ON inventory_movements BEGIN SELECT RAISE(ABORT, 'SYNTHETIC_MOVEMENT_FAILURE'); END"),
}));

const quality = (db, status) => db.prepare(`INSERT INTO quality_releases(id,release_no,source_type,source_record_id,target_warehouse_id,item_name,quantity,lot_number,status,qc_status,created_by_user_id,created_by_name)
  VALUES('Q','Q','packaging','synthetic','W','Synthetic Part',10,'LOT-1',?,?,'synthetic-manager','Synthetic manager')`).run(status, status);
const grace = (db, active) => db.prepare(`INSERT INTO qc_receipt_policies(id,starts_at,expires_at)
  VALUES('finished-products-7-days','2000-01-01T00:00:00Z',?)`).run(active ? '2999-01-01T00:00:00Z' : '2001-01-01T00:00:00Z');
const ncr = db => db.exec(`INSERT INTO quality_nonconformities(id,ncr_no,inspection_id,source_release_id,product_name,lot_number,status,created_by_user_id,created_by_name)
  VALUES('N','N','I','Q','Synthetic Part','LOT-1','quarantined','synthetic-manager','Synthetic manager')`);
test('rejected QC does not block unique fallback', () => exercise('qc-rejected', [stock('A')], payload(), 201, 'A', {
  setup: db => quality(db, 'qc_rejected'),
}));
test('pending QC within existing grace stays usable', () => exercise('qc-grace-active', [stock('A')], payload(), 201, 'A', {
  setup: db => { quality(db, 'pending_qc'); grace(db, true); },
}));
test('expired grace does not block pending QC', () => exercise('qc-grace-expired', [stock('A')], payload(), 201, 'A', {
  setup: db => { quality(db, 'pending_qc'); grace(db, false); },
}));
test('open NCR is informational for stockout', () => exercise('ncr-open', [stock('A')], payload(), 201, 'A', {
  setup: db => { quality(db, 'qc_approved'); ncr(db); },
}));
test('NCR inserted after preflight remains recorded while valid stockout proceeds', () => exercise('race-ncr', [stock('A')], payload(), 201, 'A', {race: ncr}));
test('unsafe existing physical balance still fails the atomic result guard', () => exercise('unsafe-balance', [stock('A', {qty: Number.MAX_SAFE_INTEGER + 1})], payload(), 409));
for (const movementType of ['in', 'return']) {
  test(movementType + ' fallback keeps fractional headroom guard at safe boundary', () => exercise('headroom-' + movementType, [stock('A', {qty: Number.MAX_SAFE_INTEGER})], payload({movementType, quantity: '0.125'}), 409));
}
