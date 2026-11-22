import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import ts from 'typescript';

test('a regular submitter does not receive other users’ form corrections after posting one', async () => {
 const source = readFileSync(new URL('../app/api/form-corrections/route.ts', import.meta.url), 'utf8');
 assert.match(source, /WHERE created_by_user_id = \? ORDER BY created_at DESC LIMIT 100/);
 assert.match(source, /canViewManagementReports\(user\)/);
 const db = new DatabaseSync(':memory:');
 db.exec(`CREATE TABLE workflow_records(id TEXT PRIMARY KEY, created_by_user_id TEXT);
  INSERT INTO workflow_records VALUES('WF','usr-a');`);
 const user = {id:'usr-a', displayName:'الف', roleTitle:'QC'};
 const adapter={prepare(sql){let args=[];return{sql,bind(...a){args=a;return this;},async first(){return db.prepare(sql).get(...args)||null;},async all(){return{results:db.prepare(sql).all(...args)};},async run(){return{meta:{changes:db.prepare(sql).run(...args).changes}};}};},async batch(ss){return ss.map(s=>s.run());}};
 globalThis.__formCorrectionTest={adapter,user};
 const root=new URL('../',import.meta.url);
 const url=s=>'data:text/javascript;base64,'+Buffer.from(s).toString('base64');
 let code=source
  .replace('"../../../db"',JSON.stringify(url('export const getD1=()=>globalThis.__formCorrectionTest.adapter;')))
  .replace('"../../../db/auth"',JSON.stringify(url("export const requireSessionUser=async()=>globalThis.__formCorrectionTest.user;export const canViewManagementReports=()=>false;export const isProductionManager=()=>false;")));
 const api=await import(url(ts.transpileModule(code,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText));
 await api.GET(new Request('http://test.invalid/api/form-corrections'));
 db.exec("INSERT INTO form_corrections(id,source_type,source_id,reason,correction_data,created_by_user_id,created_by_name) VALUES('COR-OTHER','workflow','WF','شرح دیگران','{}','usr-b','ب')");
 const r=await api.POST(new Request('http://test.invalid/api/form-corrections',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({sourceType:'workflow',sourceId:'WF',reason:'اصلاح خودم',correctionData:{}})}));
 assert.equal(r.status,201,await r.clone().text());
 const body=await r.json();
 assert.equal(body.corrections.some(row=>row.reason==='شرح دیگران'),false);
 assert.equal(body.corrections.some(row=>row.reason==='اصلاح خودم'),true);
 const put=db.prepare("INSERT INTO form_corrections(id,source_type,source_id,reason,created_by_user_id,created_by_name,created_at) VALUES(?, 'workflow', ?, 'توضیح', ?, 'ثبت‌کننده',?)");
 put.run('A-OLD','OLD','usr-a','2024');
 put.run('B-OLD','OLD','usr-b','2024');
 for(let i=0;i<110;i++)put.run('RECENT-'+i,'OTHER','usr-a','2026');
 const scoped=await api.GET(new Request('http://test.invalid/api/form-corrections?sourceType=workflow&sourceId=OLD'));
 assert.equal(scoped.status,200);assert.deepEqual((await scoped.json()).corrections.map(row=>row.id),['A-OLD']);
 assert.equal((await api.GET(new Request('http://test.invalid/api/form-corrections?sourceId=OLD'))).status,400);
});
