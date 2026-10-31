import {ensureBomRuntimeColumns} from './helpers/bom-runtime-columns.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import ts from 'typescript';
import {monthlyFixture} from './fixtures/monthly-product-api.mjs';
import {auditPageQuery,reportDate} from '../app/lib/management-report-filters.mjs';
import {formatReportInstant,reportInstantIso} from '../app/lib/report-time.mjs';
import {readFlowSnapshot} from '../app/lib/flow-report-data.mjs';
import {buildFlowReport} from '../app/lib/flow-report.mjs';

// Literal independently specified Tehran calendar boundaries, including the
// missing midnight in spring and the repeated 23:00 hour in autumn 2022.
const days=[
 ['1401/03/12','2022-06-01 19:30:00','2022-06-02 19:30:00',24],
 ['1400/10/12','2022-01-01 20:30:00','2022-01-02 20:30:00',24],
 ['1405/08/08','2026-10-29 20:30:00','2026-10-30 20:30:00',24],
 ['1401/01/02','2022-03-21 20:30:00','2022-03-22 19:30:00',23],
 ['1401/06/30','2022-09-20 19:30:00','2022-09-21 20:30:00',25],
];
const stamp=ms=>new Date(ms).toISOString().replace('T',' ').slice(0,19);
const instant=s=>Date.parse(s.replace(' ','T')+'Z');
const latin=s=>s.replace(/[۰-۹]/g,d=>'۰۱۲۳۴۵۶۷۸۹'.indexOf(d));
for(const [day,start,end,hours] of days){
 test(`audit real API/SQLite matches UI date on ${day} (${hours}h), TZ=${process.env.TZ||'default'}`,async()=>{
  const f=monthlyFixture();try{
   f.raw.exec('DELETE FROM audit_events');
   const samples=[instant(start)-1000,instant(start),instant(start)+15*60000,instant(end)-1000,instant(end),instant(end)+15*60000];
   if(hours===25)samples.push(instant('2022-09-21 19:45:00'),instant('2022-09-21 20:15:00'));
   for(const [i,ms] of samples.entries())f.raw.prepare("INSERT INTO audit_events(id,area,action,entity_type,entity_id,summary,created_by_user_id,created_by_name,created_at) VALUES(?,'production','edit','workflow','SYN','synthetic','usr-milad-zamani','synthetic',?)").run('SYN-'+i,stamp(ms));
   const before=JSON.stringify(f.raw.prepare('SELECT * FROM audit_events ORDER BY id').all());
   const require=createRequire(new URL('../app/api/audit-log/route.ts',import.meta.url)),mod={exports:{}};
   new Function('require','module','exports',ts.transpileModule(readFileSync(new URL('../app/api/audit-log/route.ts',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText)(name=>name==='../../../db/auth'?{requireSessionUser:async()=>({id:'usr-milad-zamani'}),hasRolePermission:async()=>true}:name==='../../../db/audit'?{ensureAuditSchema:async()=>f.db}:require(name),mod,mod.exports);
   const q=new URLSearchParams({from:day,to:day,report:'1',pageSize:'2'});
   const rows=[];let cursor;
   do{if(cursor)q.set('cursor',cursor);const response=await mod.exports.GET(new Request('http://synthetic.invalid/api/audit-log?'+q));assert.equal(response.status,200);const data=await response.json();rows.push(...data.events);cursor=data.nextCursor;if(cursor)assert.match(JSON.parse(cursor)[0],/^\d{4}-\d\d-\d\d /,'cursor remains raw SQLite UTC');}while(cursor);
   const expected=samples.map((ms,i)=>({ms,id:'SYN-'+i})).filter(x=>x.ms>=instant(start)&&x.ms<instant(end)).map(x=>x.id).sort();
   assert.deepEqual(rows.map(r=>r.id).sort(),expected);
   for(const row of rows)assert.equal(latin(formatReportInstant(row.createdAt)).slice(0,10),day);
   assert.deepEqual(auditPageQuery(new URLSearchParams({from:day,to:day})).args,[start,end]);
   assert.equal((instant(end)-instant(start))/3600000,hours);
   assert.equal(JSON.stringify(f.raw.prepare('SELECT * FROM audit_events ORDER BY id').all()),before);
  }finally{f.close();}
 });
 test(`Flow actual orphan receipt belongs only to ${day} (${hours}h)`,async()=>{
  const f=monthlyFixture();try{
   ensureBomRuntimeColumns(f.raw);
   const received=stamp(instant(start)+15*60000);
   f.raw.prepare("INSERT INTO packaging_receipts(source_release_id,declared_qty,received_qty,received_by_user_id,received_by_name,received_at) VALUES('SYN-ORPHAN',5,5,'usr-milad-zamani','synthetic',?)").run(received);
   const before=JSON.stringify(f.raw.prepare('SELECT * FROM packaging_receipts').all());
   const correct={from:day,to:day,product:''},snapshot=await readFlowSnapshot(f.db,correct);
   assert.equal(snapshot.receipts.some(r=>r.source_release_id==='SYN-ORPHAN'),true);
   const evidence=buildFlowReport(snapshot,correct).evidence.find(r=>r.sourceId==='SYN-ORPHAN');
   assert.ok(evidence);assert.equal(evidence.quantity,5);assert.equal(evidence.date,day);
   for(const adjacent of [reportDate(stamp(instant(start)-1000)),reportDate(end)]){
    const scope={from:adjacent,to:adjacent,product:''},other=await readFlowSnapshot(f.db,scope);
    assert.equal(other.receipts.some(r=>r.source_release_id==='SYN-ORPHAN'),false);
    assert.equal(buildFlowReport(other,scope).evidence.some(r=>r.sourceId==='SYN-ORPHAN'),false);
   }
   assert.equal(latin(formatReportInstant(reportInstantIso(received))).slice(0,10),day);
   assert.equal(JSON.stringify(f.raw.prepare('SELECT * FROM packaging_receipts').all()),before);
  }finally{f.close();}
 });
}
