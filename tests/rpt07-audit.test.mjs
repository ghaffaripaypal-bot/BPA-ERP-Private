import test from 'node:test';
import assert from 'node:assert/strict';
import * as data from '../app/lib/management-report-data.mjs';
import * as labels from '../app/lib/report-labels.mjs';
import {auditPageQuery} from '../app/lib/management-report-filters.mjs';
test('audit interactive loader requests just 50 rows and retains the raw cursor for next page',async()=>{
 const calls=[];const cursor=JSON.stringify(['2026-09-01 09:30:00','0551']);
 const result=await data.loadAuditPage(async url=>{calls.push(url);return Response.json({events:[{id:'0600'}],nextCursor:cursor,options:{areas:['production'],users:['ممیز']}});},{params:{user:'ممیز',q:'test'}});
 assert.equal(calls.length,1);assert.equal(new URL(calls[0],'http://local').searchParams.get('pageSize'),'50');assert.equal(result.nextCursor,cursor);
});
test('audit exact user and literal search are parameterized before pagination',()=>{
 const query=auditPageQuery(new URLSearchParams({user:"ممیز'",q:'50%_done'}));
 assert.equal(query.size,50);assert.match(query.where,/created_by_name = \?/);assert.match(query.where,/LIKE \? ESCAPE/);assert.ok(query.args.includes("ممیز'"));assert.ok(query.args.includes('%50\\%\\_done%'));assert.equal(query.where.includes('done'),false);
});
test('unknown audit codes have Persian fallback and one diagnosable warning, never raw code in label',()=>{
 const warnings=[],original=console.warn;console.warn=(...args)=>warnings.push(args);
 try {assert.equal(typeof labels.auditReportLabel,'function');assert.match(labels.auditReportLabel('rpt07_missing'),/نامشخص/);assert.doesNotMatch(labels.auditReportLabel('rpt07_missing'),/rpt07_missing/);assert.equal(warnings.length,1);assert.match(JSON.stringify(warnings),/rpt07_missing/);assert.equal(labels.auditReportLabel('review'),'ارزیابی');}finally{console.warn=original;}
});
import {rpt07Fixture} from './fixtures/rpt07-audit-api.mjs';
import {readFileSync} from 'node:fs';
import {releaseMigrations} from '../deployment/node-host/release-migrations.mjs';
test('audit API serialization, keyset and every filter/options enforce confidential scope without snapshots or writes',async()=>{
 const fixture=rpt07Fixture();try{
 const first=await (await fixture.GET(new Request('http://local/api/audit-log?report=1'))).json();assert.equal(first.events.length,50);assert.equal(first.events[0].createdAt,'2026-09-01T09:30:00.000Z');assert.equal(JSON.parse(first.nextCursor)[0],'2026-09-01 09:30:00');assert.equal(JSON.stringify(first).includes('PRIVATE'),false);
 for(const query of ['area=private-area','user=PRIVATE-USER','q=PRIVATE','q=PRIVATE-BEFORE','q=50%25_']){const data=await (await fixture.GET(new Request('http://local/api/audit-log?report=1&'+query))).json();assert.equal(data.events.length,0,query);assert.equal(JSON.stringify(data).includes('PRIVATE'),false);}

 let cursor=null;const all=[];do{const query=new URLSearchParams({report:'1',pageSize:'50'});if(cursor)query.set('cursor',cursor);const data=await(await fixture.GET(new Request('http://local/api/audit-log?'+query))).json();all.push(...data.events.map(row=>row.id));cursor=data.nextCursor;}while(cursor);assert.equal(all.length,601);assert.equal(new Set(all).size,601);assert.deepEqual(all,[...all].sort().reverse());
 assert.equal((await fixture.GET(new Request('http://local/api/audit-log',{headers:{'x-test-auth':'none'}}))).status,401);
 const owner=await (await fixture.GET(new Request('http://local/api/audit-log?report=1&area=private-area',{headers:{'x-test-owner':'1'}}))).json();assert.equal(owner.events.length,3);assert.equal(JSON.stringify(owner).includes('PRIVATE-BEFORE'),false);assert.equal(JSON.stringify(owner).includes('PRIVATE-AFTER'),false);
 assert.equal(fixture.db.prepare('SELECT COUNT(*) AS n FROM audit_events').get().n,fixture.stats.before);assert.ok(fixture.stats.reads.every(sql=>/^SELECT /i.test(sql)));assert.equal(fixture.stats.reads.some(sql=>/before_data|after_data/.test(sql)),false);
 }finally{fixture.db.close();}
});
test('new additive116 indexes match all schema mirrors and remove keyset temporary sorts',()=>{
 const name='0116_audit_report_keyset.sql',sql=readFileSync(new URL('../drizzle/'+name,import.meta.url),'utf8');assert.equal(sql,readFileSync(new URL('../deployment/node-host/release-migrations/'+name,import.meta.url),'utf8'));assert.equal(releaseMigrations.find(row=>row.file===name)?.mode,'additive');
 const fixture=rpt07Fixture();try{const before=fixture.db.prepare('SELECT * FROM audit_events ORDER BY id').all();fixture.db.exec(sql);fixture.db.exec(sql);assert.deepEqual(fixture.db.prepare('SELECT * FROM audit_events ORDER BY id').all(),before);
 for(const where of ['','WHERE area = ?','WHERE created_by_name = ?']){const args=where.includes('area')?['inventory']:where?['ممیز الف']:[];const plan=fixture.db.prepare('EXPLAIN QUERY PLAN SELECT id,created_at FROM audit_events '+where+' ORDER BY created_at DESC,id DESC LIMIT 51').all(...args).map(r=>r.detail).join(' ');assert.match(plan,/idx_audit_report_/);assert.doesNotMatch(plan,/TEMP B-TREE/);}
 for(const index of ['idx_audit_report_created_id','idx_audit_report_area_created_id','idx_audit_report_user_created_id']){assert.ok(readFileSync(new URL('../db/audit.ts',import.meta.url),'utf8').includes(index));assert.ok(readFileSync(new URL('../db/schema.ts',import.meta.url),'utf8').includes(index));}
 }finally{fixture.db.close();}
});
test('known payroll personnel actions, including the PDF create_personnel example, have readable audit labels',()=>{
 assert.equal(labels.auditReportLabel('create_personnel'),'ایجاد پرونده پرسنلی');assert.equal(labels.auditReportLabel('update_personnel'),'ویرایش پرونده پرسنلی');assert.equal(labels.auditReportLabel('reveal_personnel_iban'),'مشاهده شبای پرسنل');
});

test('aborted full report traversal stops before another page even if the fetch adapter finishes its response',async()=>{
 const controller=new AbortController();let calls=0;
 await assert.rejects(data.loadReportData(async()=>{calls++;controller.abort();return Response.json({events:[{id:'E'}],nextCursor:calls===1?'still-more':null});},'audit',{signal:controller.signal}),{name:'AbortError'});
 assert.equal(calls,1);
});
