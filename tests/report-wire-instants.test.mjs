import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readReportPage} from '../app/lib/report-page.mjs';
import * as time from '../app/lib/report-time.mjs';

test('explicit report DTO instant fields preserve business dates, opaque data and source objects',()=>{
 assert.equal(typeof time.reportWireRows,'function');
 const source={id:'A',createdAt:'2026-10-26 20:30:00',approvedAt:'',workDate:'1405/08/05',lastMovementAt:'1405/08/05',editHistory:'{"at":"raw"}',quantity:2};
 const result=time.reportWireRows([source],['createdAt','approvedAt']);
 assert.deepEqual(result,[{...source,createdAt:'2026-10-26T20:30:00.000Z',approvedAt:null}]);
 assert.equal(source.createdAt,'2026-10-26 20:30:00');
 assert.equal(Object.hasOwn(time.reportWireRows([{id:'B'}],['createdAt'])[0],'createdAt'),false);
});

test('real SQLite report page emits explicit ISO while cursor keeps the raw stored comparison key',async()=>{
 const db=new DatabaseSync(':memory:');db.exec('CREATE TABLE records(id TEXT,created_at TEXT,work_date TEXT)');
 for(const id of ['A','B','C'])db.prepare('INSERT INTO records VALUES(?,?,?)').run(id,'2026-10-26 20:30:00','1405/08/05');
 const adapter={prepare:sql=>({bind:(...args)=>({all:async()=>({results:db.prepare(sql).all(...args)})})})};
 const rows=[];let cursor=null;
 do{
  const q=new URLSearchParams({pageSize:'2'});if(cursor)q.set('cursor',cursor);
  const page=await readReportPage(adapter,'SELECT id,created_at AS createdAt,created_at AS pageAt,work_date AS workDate FROM records','created_at',q,['createdAt']);
  rows.push(...page.rows);cursor=page.nextCursor;
  if(cursor)assert.equal(JSON.parse(cursor)[0],'2026-10-26 20:30:00');
 }while(cursor);
 assert.deepEqual(rows.map(r=>r.id),['C','B','A']);
 assert.ok(rows.every(r=>r.createdAt==='2026-10-26T20:30:00.000Z'&&r.workDate==='1405/08/05'));
 assert.equal(db.prepare('SELECT COUNT(*) n FROM records').get().n,3);db.close();
});
