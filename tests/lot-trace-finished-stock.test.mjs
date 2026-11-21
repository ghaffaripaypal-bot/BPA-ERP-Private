import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';

test('lot finished stock includes every active finished warehouse, not only WH-FIN/WH-FP', () => {
 const source = readFileSync(new URL('../app/api/lot-traceability/route.ts', import.meta.url), 'utf8');
 const view = readFileSync(new URL('../app/components/workspaces/LotTraceabilityView.tsx', import.meta.url), 'utf8');
 assert.match(source, /warehouse_type='finished' OR w\.code IN \('WH-FIN','WH-FP'\)/);
 assert.match(view, /view=work-orders&task=/);
 assert.doesNotMatch(view, /view=production-orders&task=/);
 const db = new DatabaseSync(':memory:');
 db.exec(`CREATE TABLE warehouses(id TEXT PRIMARY KEY, code TEXT, warehouse_type TEXT, is_active INTEGER);
  CREATE TABLE inventory_items(id TEXT PRIMARY KEY, warehouse_id TEXT, lot_number TEXT, current_qty REAL);
  INSERT INTO warehouses VALUES('FIN','WH-FIN','finished',1),('OTHER','WH-FG','finished',1),('PACK','WH-PACK','packaging',1);
  INSERT INTO inventory_items VALUES('A','FIN','LOT-1',2),('B','OTHER','LOT-1',5),('C','PACK','LOT-1',9);`);
 const match = source.match(/WHERE w\.is_active=1 AND \(w\.warehouse_type='finished' OR w\.code IN \('WH-FIN','WH-FP'\)\) AND i\.lot_number IN/);
 assert.ok(match);
 const total = db.prepare(`SELECT SUM(i.current_qty) q FROM inventory_items i JOIN warehouses w ON w.id=i.warehouse_id
  WHERE w.is_active=1 AND (w.warehouse_type='finished' OR w.code IN ('WH-FIN','WH-FP')) AND i.lot_number='LOT-1'`).get().q;
 assert.equal(total, 7);
});
