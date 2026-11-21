import test from 'node:test';
import assert from 'node:assert/strict';
import {moduleFixFixture} from './fixtures/operational-modules-api.mjs';

function ensureListSchema(sql) {
  const columns = new Set(sql.prepare('PRAGMA table_info(module_records)').all().map((column) => column.name));
  if (!columns.has('activity_type')) sql.exec("ALTER TABLE module_records ADD COLUMN activity_type TEXT NOT NULL DEFAULT 'production'");
  if (!columns.has('activity_name')) sql.exec("ALTER TABLE module_records ADD COLUMN activity_name TEXT NOT NULL DEFAULT ''");
  sql.exec(`CREATE TABLE IF NOT EXISTS production_record_revisions(
    id TEXT PRIMARY KEY NOT NULL, source_type TEXT NOT NULL, source_id TEXT NOT NULL, revision INTEGER NOT NULL,
    reason TEXT NOT NULL, before_data TEXT NOT NULL, after_data TEXT NOT NULL,
    created_by_user_id TEXT NOT NULL, created_by_name TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(source_type, source_id, revision)
  )`);
  sql.exec(`CREATE TABLE IF NOT EXISTS module_record_helpers (
    id INTEGER PRIMARY KEY AUTOINCREMENT, module_record_id TEXT NOT NULL, personnel_id TEXT,
    name_snapshot TEXT, start_time TEXT, end_time TEXT, downtime_minutes REAL, actual_minutes REAL, created_at TEXT
  )`);
}

test('module list still recognizes an applied forceps scrap after list details are redacted', async () => {
  const f = await moduleFixFixture({ synthetic: true });
  try {
    ensureListSchema(f.sql);
    const id = 'REC-FORCEPS-1';
    const defect = { movementId: 'MOV-F1', itemId: 'ITEM-F', warehouseId: 'WH-1', count: 2, lot: 'L1' };
    f.sql.exec(`INSERT INTO module_records(
      id, work_date, operator_user_id, operator_name, shift, module_name, product_name,
      activity_type, activity_name, work_order, total_count, healthy_count, repaired_count,
      repair_pending_count, washing_count, returned_count, start_time, end_time,
      actual_minutes, downtime_minutes, downtime_reason, scrap_details, notes, created_at
    ) VALUES (
      '${id}', '1405/08/04', 'usr-azizi', 'آزمون', '1', 'کنترل کیفیت', 'محصول',
      'production', '', '', 10, 8, 0,
      0, 0, 0, '08:00', '09:00',
      60, 0, '', '[]', '', '2026-11-21T00:00:00.000Z'
    )`);
    f.sql.prepare('INSERT INTO record_operation_details(record_id, record_type, details_json) VALUES(?,?,?)')
      .run(id, 'module', JSON.stringify({ forcepsDefect: defect }));
    f.sql.prepare('INSERT INTO inventory_movements(id, movement_type, warehouse_id, item_id, item_name, unit, quantity, supplier, lot_number, movement_date, reference_no, notes, created_by_user_id, created_by_name) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
      .run(defect.movementId, 'production_consume', defect.warehouseId, defect.itemId, 'فورسپس', 'عدد', -defect.count, '', defect.lot, '2026-11-21', id, '', 'usr-azizi', 'آزمون');

    const response = await f.dispatch('/api/module-records');
    assert.equal(response.status, 200, await response.clone().text());
    const body = await response.json();
    const record = body.records.find((row) => row.id === id);
    assert.ok(record, 'forceps record should appear in the list');
    assert.equal(record.consumption?.sourceKind, 'forceps_defective');
    assert.equal(record.consumption?.status, 'applied');
    assert.equal(record.consumption?.message, 'فورسپس معیوب از انبار مونتاژ کسر شد');
    assert.deepEqual(JSON.parse(record.operationDetails).forcepsDefect, { count: 2 });
  } finally {
    f.sql.close();
  }
});