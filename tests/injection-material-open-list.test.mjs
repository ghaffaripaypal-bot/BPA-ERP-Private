import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';

test('actionable injection requests remain listed after 250 newer closed rows', () => {
 const source = readFileSync(new URL('../app/api/injection-material-requests/route.ts', import.meta.url), 'utf8');
 const match = source.match(/WHERE id IN \(SELECT id FROM injection_material_requests ORDER BY created_at DESC LIMIT 250\) OR status IN \('requested','approved','delivered','in_use'\) OR id IN \(SELECT m\.request_id FROM injection_material_program_links m JOIN injection_weekly_plans p ON p\.id=m\.program_row_id WHERE p\.status IN \('approved','in_progress'\)\)/);
 assert.ok(match, 'list filter must always include requested and approved requests');
 const db = new DatabaseSync(':memory:');
 db.exec(`CREATE TABLE injection_material_requests (
   id TEXT PRIMARY KEY,
   status TEXT NOT NULL,
   created_at TEXT NOT NULL
 );
 CREATE TABLE injection_weekly_plans (id TEXT PRIMARY KEY, status TEXT NOT NULL);
 CREATE TABLE injection_material_program_links (request_id TEXT, program_row_id TEXT);`);
 const insert = db.prepare('INSERT INTO injection_material_requests(id,status,created_at) VALUES(?,?,?)');
 insert.run('REQ-OLD', 'requested', '2020-01-01 00:00:00');
 insert.run('APR-OLD', 'approved', '2020-01-02 00:00:00');
 insert.run('CLOSED-OLD', 'closed', '2020-01-03 00:00:00');
 for (let i = 0; i < 250; i += 1) {
  insert.run('NEW-' + String(i).padStart(3, '0'), 'closed', '2026-06-01 12:00:' + String(i).padStart(2, '0'));
 }
 const ids = db.prepare('SELECT id FROM injection_material_requests ' + match[0] + ' ORDER BY created_at DESC').all().map((row) => row.id);
 assert.ok(ids.includes('REQ-OLD'));
 assert.ok(ids.includes('APR-OLD'));
 assert.equal(ids.includes('CLOSED-OLD'), false);
 assert.equal(ids.length, 252);
});
