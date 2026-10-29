import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {createHash} from 'node:crypto';
import {mkdirSync,writeFileSync} from 'node:fs';
import path from 'node:path';
import XLSX from 'xlsx-js-style';
import {parsePlanScope,readPlanKpis} from '../app/lib/report-plan-scope.mjs';
import {scopeSheets} from '../app/lib/report-plan-scope-client.mjs';
import {erpWorkbookBytes} from '../app/lib/erp-workbook.mjs';

// Removing resolver fields from pre-filter issues, or reconstructing identity
// from raw BOM IDs in the client, must break these SQLite -> binary XLSX cases.
const cases=[
 {id:'parent-conflict',parent:'RA',children:['RB'],selected:'A',resolution:'plan_bom',label:'BOM خود برنامه',reason:'conflicting_plan_order_product_id',parentProduct:'A',rawParent:'A',childProducts:['B'],cohort:false},
 {id:'missing-parent-child',parent:'MISSING',children:['RA'],selected:'A',resolution:'child_order_bom',label:'BOM دستور اجرایی مرتبط',reason:'invalid_parent_bom_product_id',parentProduct:null,rawParent:null,childProducts:['A'],cohort:true},
 {id:'dangling-parent-child',parent:'DANGLING',children:['RA'],selected:'A',resolution:'child_order_bom',label:'BOM دستور اجرایی مرتبط',reason:'invalid_parent_bom_product_id',parentProduct:null,rawParent:'missing-master',childProducts:['A'],cohort:true},
 {id:'missing-parent-unknown',parent:'MISSING',children:[],selected:null,resolution:'unresolved',label:'هویت محصول نامشخص',reason:'unresolved_bom_product_id',parentProduct:null,rawParent:null,childProducts:[],cohort:false},
 {id:'dangling-parent-unknown',parent:'DANGLING',children:[],selected:null,resolution:'unresolved',label:'هویت محصول نامشخص',reason:'unresolved_bom_product_id',parentProduct:null,rawParent:'missing-master',childProducts:[],cohort:false},
 {id:'dangling-child',parent:'RA',children:['DANGLING'],selected:'A',resolution:'plan_bom',label:'BOM خود برنامه',reason:'unresolved_child_bom_product_id',parentProduct:'A',rawParent:'A',childProducts:[null],cohort:false},
 {id:'explicit-conflict',parent:'RA',children:['RB'],explicit:'A',selected:null,resolution:'unresolved',label:'هویت محصول نامشخص',reason:'conflicting_explicit_plan_order_product_id',parentProduct:'A',rawParent:'A',childProducts:['B'],cohort:false},
];
const now=new Date('2026-10-26T12:00:00Z');
async function reports(c){
 const sqlite=new DatabaseSync(':memory:');
 try{
  sqlite.exec(`CREATE TABLE production_plans(id TEXT,plan_code TEXT,plan_month TEXT,status TEXT,target_count INTEGER,bom_revision_id TEXT,product_name TEXT,product_id TEXT);
   CREATE TABLE products(id TEXT);CREATE TABLE bom_revisions(id TEXT,product_id TEXT);
   CREATE TABLE production_orders(id TEXT,plan_id TEXT,bom_revision_id TEXT,status TEXT);
   CREATE TABLE workflow_records(id TEXT,plan_id TEXT,form_type TEXT,result TEXT,work_date TEXT,accepted_count INTEGER,repaired_count INTEGER,scrap_count INTEGER);
   INSERT INTO products VALUES('A'),('B');INSERT INTO bom_revisions VALUES('RA','A'),('RB','B'),('DANGLING','missing-master');
   INSERT INTO production_plans VALUES('BASE','BASE','آبان 1405','active',20,'RB','نام مشترک',NULL);
   INSERT INTO workflow_records VALUES('BASE-W','BASE','production','pending_qc','1405/08/01',6,1,0),('CASE-W','CASE','production','pending_qc','1405/08/01',2,1,0);`);
  sqlite.prepare("INSERT INTO production_plans VALUES('CASE','CASE','آبان 1405','active',10,?,'نام مشترک',?)").run(c.parent,c.explicit??null);
  c.children.forEach((bom,i)=>sqlite.prepare("INSERT INTO production_orders VALUES(?,'CASE',?,'released')").run('ORDER-'+i,bom));
  const before=sqlite.prepare('SELECT * FROM production_plans').all();
  const db={prepare:sql=>({bind:(...args)=>({first:async()=>sqlite.prepare(sql).get(...args)})})};
  const filtered=await readPlanKpis(db,parsePlanScope(new URLSearchParams('period=1405/08&product_id=B'),now),now);
  const all=await readPlanKpis(db,parsePlanScope(new URLSearchParams('period=1405/08'),now),now);
  assert.deepEqual(sqlite.prepare('SELECT * FROM production_plans').all(),before,'report reads do not mutate source rows');
  // Literal expectations protect the numeric cohort/filter contract, separately
  // from the newly carried diagnostic identity.
  assert.deepEqual([filtered.plan_count,filtered.target,filtered.produced,filtered.produced_in_period,filtered.plans.map(p=>p.id)],[1,20,7,7,['BASE']]);
  assert.equal(filtered.complete,false);assert.equal(filtered.cohort_complete,c.cohort);
  assert.deepEqual([all.plan_count,all.target,all.produced,all.produced_in_period],[2,30,10,10]);
  return {filtered,all};
 }finally{sqlite.close();}
}

for(const c of cases){
 test(`excluded ${c.id}: API issue retains actual resolver and raw provenance before product filtering`,async()=>{
  const {filtered,all}=await reports(c),issue=filtered.issues.find(i=>i.plan_id==='CASE'&&i.reason===c.reason);
  assert.ok(issue);assert.equal(issue.product_id,c.selected);assert.equal(issue.product_resolution,c.resolution);
  const source=issue.product_lineage;
  assert.equal(source.parent_bom_revision_id,c.parent);assert.equal(source.parent_product_id,c.parentProduct);assert.equal(source.parent_bom_product_id,c.rawParent);
  assert.deepEqual(source.child_orders.map(o=>o.product_id),c.childProducts);
  assert.deepEqual(source.child_orders.map(o=>o.bom_product_id),c.children.map(b=>b==='DANGLING'?'missing-master':b==='RA'?'A':'B'));
  assert.equal(source.explicit_product_id,c.explicit??null);assert.equal(source.explicit_master_product_id,c.explicit??null);
  for(const i of filtered.issues.filter(i=>i.plan_id==='CASE')){assert.equal(i.product_id,c.selected);assert.equal(i.product_resolution,c.resolution);assert.deepEqual(i.product_lineage,source);}
  const selected=all.plans.find(p=>p.id==='CASE');assert.equal(selected.product_id,c.selected);assert.equal(selected.product_resolution,c.resolution);assert.deepEqual(selected.product_lineage,source);
 });
 test(`excluded ${c.id}: real RTL binary XLSX distinguishes selected identity from unknown and preserves diagnostic columns`,async t=>{
  const {filtered,all}=await reports(c),book=XLSX.utils.book_new();
  for(const sheet of scopeSheets(filtered))XLSX.utils.book_append_sheet(book,XLSX.utils.aoa_to_sheet(sheet.rows),sheet.name);
  const bytes=erpWorkbookBytes(XLSX,book),parsed=XLSX.read(bytes,{type:'array'});
  const numeric=XLSX.utils.sheet_to_json(parsed.Sheets['برنامه و تولید'],{header:1,defval:''});
  assert.equal(numeric.length,2);assert.deepEqual(numeric[1].slice(5,8),[20,7,7]);assert.equal(parsed.Sheets['برنامه و تولید'].F2.t,'n');
  const rows=XLSX.utils.sheet_to_json(parsed.Sheets['ردیابی هویت محصول'],{header:1,defval:''});
  assert.deepEqual(rows[0],['شناسه برنامه','مبنای هویت','شناسه محصول منتخب','BOM خود برنامه','محصول BOM برنامه','شناسه دستور واقعی','BOM دستور','محصول BOM دستور','سازگاری ارتباط']);
  const actual=rows.filter(r=>r[0]==='CASE');assert.equal(actual.length,c.children.length||1);
  actual.forEach((r,i)=>{assert.equal(r[1],c.label);assert.equal(r[2],c.selected||'نامشخص');assert.equal(r[3],c.parent);assert.equal(r[4],c.parentProduct||'');assert.equal(r[5],c.children.length?'ORDER-'+i:'');assert.equal(r[6],c.children[i]||'');assert.equal(r[7],c.childProducts[i]||'');});
  // The same wrapper used by the actual download must retain Persian styling.
  const archive=XLSX.CFB.read(bytes,{type:'array'}),decode=p=>new TextDecoder().decode(XLSX.CFB.find(archive,p).content);
  assert.match(decode('/xl/styles.xml'),/Vazir/);assert.match(decode('/xl/worksheets/sheet4.xml'),/rightToLeft="1"/);
  const defaultBook=XLSX.utils.book_new();
  for(const sheet of scopeSheets(all))XLSX.utils.book_append_sheet(defaultBook,XLSX.utils.aoa_to_sheet(sheet.rows),sheet.name);
  const defaultBytes=erpWorkbookBytes(XLSX,defaultBook),defaultParsed=XLSX.read(defaultBytes,{type:'array'});
  const defaultRows=XLSX.utils.sheet_to_json(defaultParsed.Sheets['برنامه و تولید'],{header:1,defval:''});
  assert.deepEqual(defaultRows.slice(1).map(r=>[r[0],...r.slice(5,8)]),[['BASE',20,7,7],['CASE',10,3,3]]);
  assert.deepEqual(XLSX.utils.sheet_to_json(defaultParsed.Sheets['ردیابی هویت محصول'],{header:1,defval:''}).filter(r=>r[0]==='CASE'),actual,'filtering only removes CASE from the numeric cohort, not its resolver provenance');
  t.diagnostic(`binary=${c.id}.xlsx bytes=${bytes.length} sha256=${createHash('sha256').update(bytes).digest('hex')}`);
  t.diagnostic(`binary=default-${c.id}.xlsx bytes=${defaultBytes.length} sha256=${createHash('sha256').update(defaultBytes).digest('hex')}`);
  if(process.env.BPA_EXCLUDED_LINEAGE_ARTIFACT_DIR){mkdirSync(process.env.BPA_EXCLUDED_LINEAGE_ARTIFACT_DIR,{recursive:true});writeFileSync(path.join(process.env.BPA_EXCLUDED_LINEAGE_ARTIFACT_DIR,c.id+'.xlsx'),bytes);writeFileSync(path.join(process.env.BPA_EXCLUDED_LINEAGE_ARTIFACT_DIR,'default-'+c.id+'.xlsx'),defaultBytes);}
 });
}
