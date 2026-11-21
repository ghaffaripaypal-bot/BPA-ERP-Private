import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {auditInstantSql,auditPageQuery} from '../app/lib/management-report-filters.mjs';

test('mixed ISO and SQLite audit timestamps sort and stay inside the Tehran day',()=>{
 const db=new DatabaseSync(':memory:');
 db.exec('CREATE TABLE audit_events (id TEXT PRIMARY KEY, created_at TEXT NOT NULL)');
 const insert=db.prepare('INSERT INTO audit_events(id,created_at) VALUES(?,?)');
 insert.run('before','2026-10-18T20:00:00.000Z');
 insert.run('early','2026-10-18 21:00:00');
 insert.run('morning','2026-10-19T08:00:00.000Z');
 insert.run('afternoon','2026-10-19 15:00:00');
 insert.run('after','2026-10-19T21:00:00.000Z');
 const q=auditPageQuery(new URLSearchParams({from:'1405/07/27',to:'1405/07/27',pageSize:'25'}));
 const rows=db.prepare(`SELECT id FROM audit_events ${q.where} ORDER BY ${auditInstantSql()} DESC, id DESC`).all(...q.args);
 assert.deepEqual(rows.map(row=>row.id),['afternoon','morning','early']);
});
