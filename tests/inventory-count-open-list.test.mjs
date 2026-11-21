import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {inventoryCountListSelectSql} from '../app/lib/inventory-count-list.mjs';

test('open inventory counts stay in the list after 100 newer approved documents', () => {
 const source = readFileSync(new URL('../app/api/inventory-counts/route.ts', import.meta.url), 'utf8');
 assert.match(source, /inventoryCountListSelectSql\(countFields, placeholders\)/);
 const db = new DatabaseSync(':memory:');
 db.exec(`CREATE TABLE inventory_counts (
   id TEXT PRIMARY KEY,
   warehouse_id TEXT NOT NULL,
   status TEXT NOT NULL,
   updated_at TEXT NOT NULL
 );`);
 const insert = db.prepare('INSERT INTO inventory_counts(id,warehouse_id,status,updated_at) VALUES(?,?,?,?)');
 insert.run('OPEN-OLD', 'WH', 'draft', '2020-01-01 00:00:00');
 for (let i = 0; i < 100; i += 1) {
  insert.run(`APR-${String(i).padStart(3, '0')}`, 'WH', 'approved', `2026-01-01 00:${String(Math.floor(i / 60)).padStart(2, '0')}:${String(i % 60).padStart(2, '0')}`);
 }
 insert.run('OPEN-NEW', 'WH', 'submitted', '2026-02-01 00:00:00');
 const sql = inventoryCountListSelectSql('SELECT c.id, c.status FROM inventory_counts c', '?');
 const ids = db.prepare(sql).all('WH', 'WH').map((row) => row.id);
 assert.ok(ids.includes('OPEN-OLD'), 'old draft must remain visible');
 assert.ok(ids.includes('OPEN-NEW'), 'open submitted count must remain visible');
 assert.equal(ids.length, 101);
 assert.equal(ids.includes('APR-000'), false, 'the oldest approved document may age off the recent window');
 assert.ok(ids.includes('APR-099'));
});
