// Report evidence only: reads source and executes source-derived SQL in memory.
// No live API, network, on-disk database, or application mutation is performed.
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../../../');
const files = {
  injection: 'app/api/injection-material-requests/route.ts',
  transfers: 'app/api/warehouse-transfers/route.ts',
  warehouses: 'app/api/warehouses/route.ts',
  modules: 'app/api/module-records/route.ts',
};
const source = Object.fromEntries(Object.entries(files).map(([key, path]) =>
  [key, readFileSync(resolve(root, path), 'utf8')]));

function sql(key, prefix) {
  const match = [...source[key].matchAll(/d1\.prepare\("([^"]+)"\)/g)]
    .map(row => row[1]).find(statement => statement.startsWith(prefix));
  if (!match) throw new Error(`Source SQL changed or unavailable: ${key}: ${prefix}`);
  return match;
}

const db = new DatabaseSync(':memory:');
db.exec(`
  CREATE TABLE inventory_items(id TEXT PRIMARY KEY,current_qty REAL,last_movement_at TEXT);
  CREATE TABLE injection_material_requests(id TEXT PRIMARY KEY,approved_kg REAL,
    delivered_kg REAL,status TEXT,delivered_by_name TEXT,delivered_at TEXT);
  INSERT INTO inventory_items VALUES ('i',100,'');
  INSERT INTO injection_material_requests VALUES ('r',10,0,'approved','','');
`);
const deliveryState = db.prepare(sql('injection', 'UPDATE injection_material_requests SET delivered_kg = ?, status'));
const deliveryStock = db.prepare(sql('injection', 'UPDATE inventory_items SET current_qty = current_qty - ?'));
const requestUpdates = [];
for (let repeat = 0; repeat < 2; repeat++) {
  const current = db.prepare("SELECT approved_kg FROM injection_material_requests WHERE id='r'").get();
  const stock = db.prepare("SELECT current_qty FROM inventory_items WHERE id='i'").get();
  if (current.approved_kg < 10 || stock.current_qty < 10) throw new Error('Unexpected delivery precondition');
  db.exec('BEGIN');
  requestUpdates.push(Number(deliveryState.run(10, 'test', 'r').changes));
  deliveryStock.run(10, '1405/06/20', 'i');
  db.exec('COMMIT');
}
const repeatedDeliveryStock = db.prepare("SELECT current_qty FROM inventory_items WHERE id='i'").get().current_qty;

db.exec(`
  CREATE TABLE warehouse_transfers(id TEXT PRIMARY KEY,status TEXT,
    dispatched_by_user_id TEXT,dispatched_by_name TEXT,dispatched_at TEXT);
  INSERT INTO warehouse_transfers VALUES ('t','requested','','','');
  UPDATE inventory_items SET current_qty=10;
`);
const dispatchStock = db.prepare(sql('transfers', 'UPDATE inventory_items SET current_qty = current_qty - ?'));
const dispatchState = db.prepare(sql('transfers', "UPDATE warehouse_transfers SET status = 'dispatched'"));
// Both request handlers complete their pre-batch reads before either batch.
const checks = [0, 1].map(() => ({
  status: db.prepare("SELECT status FROM warehouse_transfers WHERE id='t'").get().status,
  quantity: db.prepare("SELECT current_qty FROM inventory_items WHERE id='i'").get().current_qty,
}));
if (!checks.every(row => row.status === 'requested' && row.quantity >= 8)) throw new Error('Unexpected dispatch precondition');
for (const _check of checks) {
  db.exec('BEGIN');
  dispatchStock.run(8, '1405/06/20', 'i');
  dispatchState.run('test', 'test', '1405/06/20', 't');
  db.exec('COMMIT');
}
const concurrentDispatchStock = db.prepare("SELECT current_qty FROM inventory_items WHERE id='i'").get().current_qty;
db.close();

// Extract only the known, bounded equality predicates; do not eval source code.
const outgoingExpression = source.warehouses.match(/const outgoing = ([^;]+);/)?.[1];
if (!outgoingExpression) throw new Error('Cardex classification source changed');
const outgoingTypes = [...outgoingExpression.matchAll(/row\.movementType === "([^"]+)"/g)].map(row => row[1]);
if (!outgoingTypes.length || !source.modules.includes("VALUES (?, 'production_consume'") || !source.modules.includes('stock.unit, -used')) {
  throw new Error('Expected source movement representation changed');
}
const movements = [{type:'in', quantity:100}, {type:'production_consume', quantity:-20}];
const cardex = {incoming:0, outgoing:0, balance:0};
for (const row of movements) {
  const outgoing = outgoingTypes.includes(row.type);
  cardex[outgoing ? 'outgoing' : 'incoming'] += row.quantity;
  cardex.balance += outgoing ? -row.quantity : row.quantity;
}

console.log(JSON.stringify({
  evidence: 'source-derived in-memory simulation; not a live D1 or HTTP test',
  auditedCommit: '17c76c041718086b162a7646e11d4219a2d24485',
  sources: Object.entries(files).map(([key, path]) => ({path, sha256:createHash('sha256').update(source[key]).digest('hex')})),
  cases: [
    {id:'D01-injection-repeat', initialStock:100, deliveredQuantity:10, repeats:2, requestUpdates,
      expectedStock:90, actualStock:repeatedDeliveryStock, defectPresent:repeatedDeliveryStock !== 90},
    {id:'D01-transfer-interleaving', initialStock:10, dispatchedQuantity:8, prevalidatedRequests:2,
      expectedStock:2, actualStock:concurrentDispatchStock, defectPresent:concurrentDispatchStock !== 2},
    {id:'D05-cardex', movements, extractedOutgoingTypes:outgoingTypes,
      expected:{incoming:100,outgoing:20,balance:80}, actual:cardex,
      defectPresent:cardex.incoming !== 100 || cardex.outgoing !== 20},
  ],
}, null, 2));
