import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import * as policy from '../app/lib/qc-incoming-policy.mjs';
import {qcPartChoices} from '../app/lib/qc-entry.mjs';
const migration=readFileSync(new URL('../drizzle/0068_qc_incoming_policies.sql',import.meta.url),'utf8');
function fixture(){
 const sql=new DatabaseSync(':memory:');
 sql.exec(`PRAGMA foreign_keys=ON;CREATE TABLE inventory_catalog(id TEXT PRIMARY KEY,name TEXT,is_active INTEGER);
 CREATE TABLE inventory_movements(id TEXT PRIMARY KEY);CREATE TABLE qc_inspections(id TEXT PRIMARY KEY);
 INSERT INTO inventory_catalog VALUES('A','قطعه',1),('B','کالای بدون دسته',1),('C','نام اداری صرفاً برای آزمون',1),('D','غیرفعال',0);
 CREATE TABLE audit_events(id TEXT PRIMARY KEY,area TEXT,action TEXT,entity_type TEXT,entity_id TEXT,summary TEXT,before_data TEXT,after_data TEXT,created_by_user_id TEXT,created_by_name TEXT);`);
 sql.exec(migration);sql.exec(migration);
 const d1={prepare(query){let args=[];return {bind(...a){args=a;return this;},async all(){return {results:sql.prepare(query).all(...args)};},async first(){return sql.prepare(query).get(...args)||null;},execute(){return sql.prepare(query).run(...args);}};},async batch(statements){sql.exec('BEGIN');try{const results=statements.map(s=>s.execute());sql.exec('COMMIT');return results;}catch(e){sql.exec('ROLLBACK');throw e;}}};
 return {sql,d1};
}
const user={id:'QC',displayName:'مسئول آزمون',roleTitle:'سرپرست QC'};
test('incoming scope uses exact references and explicit decisions, never names or categories',()=>{
 const catalog=[{id:'A',code:'C1'},{id:'B',code:'C10'},{id:'C',code:'C3',name:'ابزار تولید',category:'مواد اولیه'}];
 const sources=[{stage:'incoming',entityCode:'C1'},{stage:'imported',entityCode:'C10'}];
 assert.deepEqual(qcPartChoices(catalog,[],sources,'incoming').map(r=>r.id),['A']);
 assert.equal(policy.incomingQcScope(catalog[2],[],[],[]).status,'unclassified');
 const templates=[{stage:'incoming',sourceType:'',isActive:1,catalogItemId:'B'}];
 assert.deepEqual(qcPartChoices(catalog,templates,sources,'incoming').map(r=>r.id),['A','B']);
 const decisions=[{catalogItemId:'A',status:'not_required',revision:1},{catalogItemId:'C',status:'required',revision:2}];
 assert.deepEqual(qcPartChoices(catalog,templates,sources,'incoming',decisions).map(r=>r.id),['B','C']);
 assert.equal(policy.incomingQcScope(catalog[0],templates,sources,[{catalogItemId:'A',status:'unclassified',revision:2}]).status,'required');
 const uncoded={stage:'incoming',key:'S',label:'مرجع بی‌کد',entityCode:''};
 assert.deepEqual(qcPartChoices(catalog,[],[uncoded],'incoming').map(r=>r.id),['source:S']);
 // Explicitly exempt source-coded items cannot return through a virtual source.
 assert.deepEqual(qcPartChoices(catalog,[],[{stage:'incoming',key:'X',label:'قطعه',entityCode:'C1'}],'incoming',decisions).map(row=>row.id),['C']);
 const conflicted={stage:'incoming',key:'X',label:'قطعه',entityCode:'C1',importIssues:['کد مشترک']};
 assert.deepEqual(qcPartChoices(catalog,[],[conflicted],'incoming',decisions).map(row=>row.id),['C']);
 assert.equal(policy.incomingSourceIsExempt(conflicted,catalog,decisions),true);
 assert.equal(policy.incomingSourceIsExempt(uncoded,catalog,decisions,[{sourceKey:'S',catalogItemId:'A'}]),true);
 assert.deepEqual(qcPartChoices(catalog,[],[uncoded],'incoming',decisions,[{sourceKey:'S',catalogItemId:'A'}]).map(row=>row.id),['C']);
});
test('decisions are append-only, audited and do not touch inspections or stock',async()=>{
 const {sql,d1}=fixture();try{
  await policy.saveIncomingPolicy(d1,user,{catalogItemId:'A',status:'required',reason:'مصرف تولید',expectedRevision:0});
  await policy.saveIncomingPolicy(d1,user,{catalogItemId:'A',status:'not_required',reason:'معاف طبق تصمیم QC',expectedRevision:1});
  assert.deepEqual((await policy.readIncomingPolicies(d1)).map(r=>[r.status,r.revision]),[['not_required',2]]);
  assert.equal(sql.prepare('SELECT count(*) n FROM qc_incoming_policy_events').get().n,2);
  assert.equal(sql.prepare('SELECT count(*) n FROM audit_events').get().n,2);
  for(const table of ['inventory_movements','qc_inspections'])assert.equal(sql.prepare(`SELECT count(*) n FROM ${table}`).get().n,0);
  await assert.rejects(policy.saveIncomingPolicy(d1,user,{catalogItemId:'A',status:'required',reason:'نسخه قدیمی',expectedRevision:0}),e=>e.status===409);
  await assert.rejects(policy.saveIncomingPolicy(d1,user,{catalogItemId:'D',status:'required',reason:'غیرفعال',expectedRevision:0}),e=>e.status===400);
  await assert.rejects(policy.saveIncomingPolicy(d1,user,{catalogItemId:'B',status:'arbitrary',reason:'غلط',expectedRevision:0}),e=>e.status===400);
  sql.exec(`CREATE TRIGGER deny_audit BEFORE INSERT ON audit_events BEGIN SELECT RAISE(ABORT,'audit failed');END;`);
  await assert.rejects(policy.saveIncomingPolicy(d1,user,{catalogItemId:'B',status:'required',reason:'تولیدی',expectedRevision:0}));
  assert.equal(sql.prepare("SELECT count(*) n FROM qc_incoming_policy_events WHERE catalog_item_id='B'").get().n,0);
 }finally{sql.close();}
});
test('policy API enforces edit permission, QC responsibility and same-origin before mutation',async()=>{
 const {sql,d1}=fixture();let allowed=true,role='سرپرست QC';try{
  const module={exports:{}};
  const code=ts.transpileModule(readFileSync(new URL('../app/api/qc-incoming-policies/route.ts',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
  vm.runInNewContext(code,{module,exports:module.exports,Request,Response,URL,Error,require:key=>{
   if(key.includes('runtime-schema'))return {getRuntimeD1:()=>d1};
   if(key.includes('/auth'))return {requireSessionUser:async()=>({...user,roleTitle:role}),requireRolePermission:async()=>{if(!allowed)throw Error('ROLE_PERMISSION_DENIED');},isProductionManager:()=>false};
   if(key.includes('qc-incoming-policy'))return policy;throw Error(key);
  }});
  const post=(origin='http://test.invalid')=>module.exports.POST(new Request('http://test.invalid/api/qc-incoming-policies',{method:'POST',headers:{origin,'Content-Type':'application/json'},body:JSON.stringify({catalogItemId:'A',status:'required',reason:'قطعه تولید',expectedRevision:0})}));
  allowed=false;assert.equal((await post()).status,403);allowed=true;role='اپراتور';assert.equal((await post()).status,403);
  role='سرپرست QC';assert.equal((await post('http://other.invalid')).status,403);
  assert.equal(sql.prepare('SELECT count(*) n FROM qc_incoming_policy_events').get().n,0);
  assert.equal((await post()).status,201);assert.equal((await post()).status,409);
 }finally{sql.close();}
});
