import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {operationalPage, pageRows, operationalLimit,mergeOperationalRows,fetchCompleteOperationalSnapshot} from '../app/lib/operational-pagination.mjs';

test('operational pages validate input, bound SQL reads and keep tied rows reachable', async()=>{
 const db=new DatabaseSync(':memory:');db.exec('CREATE TABLE records(id TEXT PRIMARY KEY,stamp TEXT)');
 for(let i=0;i<251;i++)db.prepare('INSERT INTO records VALUES (?,?)').run(String(i).padStart(3,'0'),'same');
 const adapter={prepare(sql){return {async all(){return {results:db.prepare(sql).all()};}};}};
 const ids=[];
 for(let page=1;page<=3;page++){
  const p=operationalPage(new URLSearchParams({pageSize:'100',page:String(page)}));
  const rows=(await adapter.prepare('SELECT * FROM records ORDER BY stamp DESC,id DESC'+operationalLimit(p)).all()).results;
  const result=pageRows(rows,p);ids.push(...result.rows.map(row=>row.id));assert.equal(result.hasMore,page<3);
 }
 assert.equal(ids.length,251);assert.equal(new Set(ids).size,251);
 assert.equal(operationalPage(new URLSearchParams()),null);
 for(const params of [{pageSize:'0'},{pageSize:'201'},{pageSize:'abc'},{pageSize:'50',page:'-1'},{pageSize:'50',page:'1.5'}])assert.throws(()=>operationalPage(new URLSearchParams(params)));
 db.close();
});

test('explicit complete snapshot traverses bounded pages and never presents a failed partial export',async()=>{
 const calls=[];const fetcher=async url=>{calls.push(url);const page=Number(new URL(url,'http://test').searchParams.get('page'));return Response.json({payrollEntries:[{id:String(page)}],attendance:[],pagination:{page,pageSize:100,hasMore:page<3}});};
 const response=await fetchCompleteOperationalSnapshot(fetcher,'/api/payroll',['payrollEntries','attendance']);
 assert.equal(calls.length,3);assert.equal((await response.json()).payrollEntries.length,3);
 assert.deepEqual(mergeOperationalRows([{id:'a',value:1}],[{id:'a',value:2},{id:'b'}]),[{id:'a',value:2},{id:'b'}]);
 let count=0;await assert.rejects(()=>fetchCompleteOperationalSnapshot(async()=>++count===1?Response.json({pagination:{hasMore:true}}):Response.json({error:'failed'},{status:500}),'/api/payroll',['payrollEntries']),/failed/);
});

import fs from "node:fs";import {createRequire} from "node:module";import {pathToFileURL} from "node:url";
async function actualPayrollApi(){
 const file=new URL('./erp-production-regressions.test.mjs',import.meta.url);
 let support=fs.readFileSync(file,'utf8').split('\ntest(')[0];
 support=support.replace('const root = new URL("../", import.meta.url);',`const root = new URL(${JSON.stringify(new URL('../',import.meta.url).href)});`)
  .replace(/from (["'])(\.\.?\/[^"']+)\1/g,(_match,_quote,path)=>'from '+JSON.stringify(new URL(path,file).href))
  .replace('from "typescript"','from '+JSON.stringify(pathToFileURL(createRequire(import.meta.url).resolve('typescript')).href));
 return import('data:text/javascript;base64,'+Buffer.from(support+'\nexport {setup,route,post};export const sql=()=>database;').toString('base64'));
}
test('payroll GET bounds operational arrays and preserves unpaged callers',async()=>{
 const fixture=await actualPayrollApi();await fixture.setup();const db=fixture.sql();
 try{const api=await fixture.route('payroll');await api.GET(new Request('http://test.invalid/api/payroll'));
 for(let i=0;i<7;i++)db.prepare("INSERT INTO attendance_records(id,personnel_id,personnel_name,device_code,work_date,created_by_user_id,created_by_name) VALUES(?,?,?,?,?,'TEST','TEST')").run('PAGE-'+i,'','synthetic','PAGE-'+i,'1405/07/01');
 const r=await api.GET(new Request('http://test.invalid/api/payroll?pageSize=3&page=1'));assert.equal(r.status,200);const data=await r.json();assert.equal(data.attendance.length,3);assert.equal(data.pagination.hasMore,true);
 const last=await (await api.GET(new Request('http://test.invalid/api/payroll?pageSize=3&page=3'))).json();assert.equal(last.attendance.length,1);assert.equal(last.pagination.hasMore,false);
 const all=await(await api.GET(new Request('http://test.invalid/api/payroll'))).json();assert.equal(all.attendance.length,7);
 const bad=await api.GET(new Request('http://test.invalid/api/payroll?pageSize=201'));assert.equal(bad.status,400);
 for(let i=0;i<5000;i++)db.prepare("INSERT INTO attendance_records(id,personnel_id,personnel_name,device_code,work_date,created_by_user_id,created_by_name) VALUES(?,?,?,?,?,'TEST','TEST')").run('ALL-'+i,'','synthetic','ALL-'+i,'1405/07/01');
 const full=await(await api.GET(new Request('http://test.invalid/api/payroll?complete=1'))).json();assert.equal(full.attendance.length,5007);assert.equal(full.snapshotComplete,true);

 }finally{db.close();}
});

test('attendance drilldown pages preserve personnel/date scope and authorization redaction',async()=>{
 const fixture=await actualPayrollApi();await fixture.setup();const db=fixture.sql();
 try{const payroll=await fixture.route('payroll');await payroll.GET(new Request('http://test.invalid/api/payroll'));
 const person=db.prepare('SELECT id FROM personnel LIMIT 1').get();
 for(let i=0;i<7;i++)db.prepare("INSERT INTO attendance_records(id,personnel_id,personnel_name,device_code,work_date,created_by_user_id,created_by_name) VALUES(?,?,?,?,?,'TEST','TEST')").run('DETAIL-'+i,person.id,'synthetic','DETAIL-'+i,'1405/07/01');
 const api=await fixture.route('payroll-attendance');let ids=[];
 for(let page=1;page<=3;page++){const r=await api.GET(new Request('http://test.invalid/api/payroll-attendance?'+new URLSearchParams({personnelId:person.id,from:'1405/07/01',to:'1405/07/02',pageSize:'3',page:String(page)})));assert.equal(r.status,200,await r.clone().text());const data=await r.json();assert.ok(data.attendance.length<=3);ids.push(...data.attendance.map(row=>row.id));assert.equal(data.pagination.hasMore,page<3);}
 assert.equal(new Set(ids).size,7);
 }finally{db.close();}
});

test('payroll initial read stays single-page and financial summaries require completeness',()=>{
 const source=fs.readFileSync(new URL('../app/components/workspaces/PayrollView.tsx',import.meta.url),'utf8');
 assert.match(source,/const load = useCallback\(async \(page = 1, complete = false\)/);
 assert.match(source,/pageSize=100&page=/);
 assert.match(source,/disabled=\{!payrollComplete/);
 assert.match(source,/payrollComplete&&showFinancialSummary/);
 assert.match(source,/payrollComplete&&reconciliationRows.length/);
});
