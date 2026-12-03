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

test('SQL production filters select the same Tehran day as the report before pagination',()=>{
 const db=new DatabaseSync(':memory:');
 try{
  db.exec('CREATE TABLE records(work_date TEXT,product_name TEXT)');
  const add=db.prepare("INSERT INTO records VALUES (?,'test')");
  const dates=['۱۴۰۵/۷/۲۸','١٤٠٥-٧-٢٨','1405/07/28','1405/07/2','1405/7/29','2026-10-20','2026/10/20','2026-10-19 20:30:00','2026-10-19T20:29:59Z','2026-10-20T23:00:00+05:00','2026-10-20 21:00:00','1405/7/28garbage','2026-10-20t02:00:00+0330','2026-10-19T20:29:59.99999Z'];
  dates.forEach(value=>add.run(value));
  const q=progressFilter(new URLSearchParams({from:'۱۴۰۵/۷/۲۸',to:'1405/07/28'}),'w.');
  assert.deepEqual(db.prepare('SELECT work_date FROM records w'+q.where+' ORDER BY rowid').all(...q.args).map(row=>row.work_date),
    [dates[0],dates[1],dates[2],dates[5],dates[6],dates[7],dates[9],dates[12]]);
 }finally{db.close();}
});

test('open-ended production ranges exclude invalid days and use the actual last day of Esfand',()=>{
 const db=new DatabaseSync(':memory:');
 try{
  db.exec('CREATE TABLE orders(work_date TEXT)');
  const add=db.prepare('INSERT INTO orders VALUES(?)');
  for(const date of ['۱۴۰۳/۱۲/۳۰','1404/12/29','1404/12/30','1404/13/1','1404/7/31','2026-02-30','1404/12/junk'])add.run(date);
  for(const params of [{from:'1403/12/29'},{to:'۱۴۰۴/۱۲/۲۹'}]){
   const filter=progressFilter(new URLSearchParams(params));
   assert.deepEqual(db.prepare('SELECT work_date FROM orders'+filter.where+' ORDER BY rowid').all(...filter.args).map(r=>r.work_date),['۱۴۰۳/۱۲/۳۰','1404/12/29']);
  }
 }finally{db.close();}
});
