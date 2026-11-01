import test from 'node:test';import assert from 'node:assert/strict';import {DatabaseSync} from 'node:sqlite';
import {readReportPage} from '../app/lib/report-page.mjs';import {auditPageQuery,progressFilter} from '../app/lib/management-report-filters.mjs';
const adapter=db=>({prepare:sql=>({bind:(...args)=>({all:async()=>({results:db.prepare(sql).all(...args)})})})});
test('all 601 equal-timestamp audit events remain reachable without duplicates',async()=>{
 const db=new DatabaseSync(':memory:');db.exec('CREATE TABLE audit_events(id TEXT,created_at TEXT,area TEXT)');
 const add=db.prepare('INSERT INTO audit_events VALUES (?, ?, ?)');for(let i=0;i<601;i++)add.run(String(i).padStart(4,'0'),'2026-10-19 09:30:00','production');
 const ids=[];let cursor=null;do{const params=new URLSearchParams({pageSize:'100'});if(cursor)params.set('cursor',cursor);const q=auditPageQuery(params);const rows=db.prepare(`SELECT id,created_at AS createdAt FROM audit_events ${q.where} ORDER BY created_at DESC,id DESC LIMIT ?`).all(...q.args,q.size+1);const page=rows.slice(0,q.size);ids.push(...page.map(r=>r.id));cursor=rows.length>q.size?JSON.stringify([page.at(-1).createdAt,page.at(-1).id]):null;}while(cursor);
 assert.equal(ids.length,601);assert.equal(new Set(ids).size,601);assert.equal(ids[0],'0600');assert.equal(ids.at(-1),'0000');db.close();
});
test('report-only pages include old data beyond historical UI cap and never write',async()=>{
 const db=new DatabaseSync(':memory:');db.exec('CREATE TABLE records(id TEXT,created_at TEXT)');for(let i=0;i<251;i++)db.prepare('INSERT INTO records VALUES (?,?)').run(String(i).padStart(4,'0'),'2026-10-01');
 let cursor=null,ids=[];do{const params=new URLSearchParams({pageSize:'100'});if(cursor)params.set('cursor',cursor);const page=await readReportPage(adapter(db),'SELECT id,created_at AS pageAt FROM records','created_at',params);ids.push(...page.rows.map(r=>r.id));cursor=page.nextCursor;}while(cursor);
 assert.equal(ids.length,251);assert.equal(new Set(ids).size,251);assert.equal(db.prepare('SELECT COUNT(*) AS n FROM records').get().n,251);db.close();
});
test('progress product and Jalali range filter before the order limit',()=>{
 const db=new DatabaseSync(':memory:');db.exec('CREATE TABLE orders(product_name TEXT,work_date TEXT)');
 for(const row of [['الف','۱۴۰۵/۰۷/۲۷'],['الف','2026-10-19'],['ب','1405/07/27'],['الف','1405/07/26']])db.prepare('INSERT INTO orders VALUES (?,?)').run(...row);
 const q=progressFilter(new URLSearchParams({product:'الف',from:'1405/07/27',to:'1405/07/27'}));
 assert.equal(db.prepare('SELECT * FROM orders'+q.where+' LIMIT 200').all(...q.args).length,2);db.close();
});
