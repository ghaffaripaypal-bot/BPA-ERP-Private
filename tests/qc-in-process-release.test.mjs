import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
import sources from '../app/data/qc-source-templates.json' with {type:'json'};
import {qcSourceOperationName,qcSourceProductCodes} from '../app/lib/qc-entry.mjs';

test('controlled in-process import is exact, complete for existing product variants, and repeatable',()=>{
 const db=new DatabaseSync(':memory:');
 try{
  db.exec(`CREATE TABLE products(id TEXT PRIMARY KEY,code TEXT,name TEXT,family TEXT,is_active INTEGER);
CREATE TABLE qc_templates(id TEXT PRIMARY KEY,name TEXT,stage TEXT,product_pattern TEXT,module_pattern TEXT,source_type TEXT,product_id TEXT,product_family TEXT,layout_json TEXT,governance_status TEXT,erp_ready INTEGER,created_by_user_id TEXT,created_by_name TEXT);
CREATE TABLE qc_template_items(id TEXT PRIMARY KEY,template_id TEXT,sort_order INTEGER,category TEXT,criterion TEXT,specification TEXT,result_type TEXT,min_value REAL,max_value REAL,unit TEXT,method_tool TEXT,is_required INTEGER);
CREATE TABLE qc_template_versions(template_id TEXT PRIMARY KEY,source_reference TEXT,approved_by_user_id TEXT,approved_by_name TEXT,approved_at TEXT);`);
  const codes=['STP-60P','HMC-M','HMC-L','HMC-XL','BPS-5','BPD-5','BPS-10','BPD-10','BPS-12','BPD-12'];
  const insert=db.prepare('INSERT INTO products VALUES(?,?,?,?,1)');
  codes.forEach(code=>insert.run(code,code,code,code.startsWith('HMC')?'هموکلیپس':code.startsWith('STP')?'استپلر':'تروکار'));
  const sql=readFileSync(new URL('../drizzle/0058_qc_in_process_operations.sql',import.meta.url),'utf8');
  db.exec(sql);db.exec(sql);
  const expected=sources.filter(row=>qcSourceOperationName(row)).flatMap(row=>qcSourceProductCodes(row).filter(code=>codes.includes(code)).map(code=>({source:row,code})));
  assert.equal(expected.length,67);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM qc_templates').get().n,expected.length);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM qc_template_items').get().n,expected.reduce((sum,row)=>sum+row.source.parameters.length,0));
  assert.equal(db.prepare('SELECT COUNT(*) n FROM qc_template_versions').get().n,expected.length);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM qc_templates WHERE governance_status='Candidate' AND erp_ready=0").get().n,expected.length);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM qc_template_versions WHERE approved_by_user_id<>''").get().n,0);
  for(const {source,code} of expected){
   const id=`QCT-SRC-${source.key}-${code}`;
   const template=db.prepare('SELECT * FROM qc_templates WHERE id=?').get(id);
   assert.equal(template.product_id,code);
   assert.equal(template.module_pattern,qcSourceOperationName(source));
   const items=db.prepare('SELECT criterion,specification,result_type,min_value,max_value FROM qc_template_items WHERE template_id=? ORDER BY sort_order').all(id);
   assert.deepEqual(items.map(item=>[item.criterion,item.specification,item.result_type,item.min_value,item.max_value]),source.parameters.map(p=>[p.criterion,p.specification,p.resultType,p.minValue,p.maxValue]));
  }
 }finally{db.close();}
});

test('source import satisfies actual QC approval guards on the complete schema',()=>{
 const db=new DatabaseSync(':memory:');
 try{
  const folder=new URL('../drizzle/',import.meta.url);
  for(const file of readdirSync(folder).filter(name=>/^\d{4}_.*\.sql$/.test(name)&&name<'0056').sort())db.exec(readFileSync(new URL(file,folder),'utf8'));
  db.exec(readFileSync(new URL('0056_qc_entity_workspace.sql',folder),'utf8'));
  db.exec(readFileSync(new URL('0057_payroll_leave_categories.sql',folder),'utf8'));
  for(const code of ['STP-60P','HMC-M','HMC-L','HMC-XL','BPS-5','BPD-5','BPS-10','BPD-10','BPS-12','BPD-12'])
   db.prepare('INSERT INTO products(id,code,name,family,variant) VALUES(?,?,?,?,?)').run(code,code,code,code.startsWith('HMC')?'هموکلیپس':code.startsWith('STP')?'استپلر':'تروکار','');
  const sql=readFileSync(new URL('0058_qc_in_process_operations.sql',folder),'utf8');
  db.exec(sql);db.exec(sql);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM qc_templates WHERE governance_status='Candidate' AND erp_ready=0").get().n,67);
  db.exec("UPDATE qc_template_versions SET approved_by_user_id='AUTH-QC',approved_by_name='مسئول QC',approved_at=CURRENT_TIMESTAMP WHERE template_id IN (SELECT id FROM qc_templates WHERE governance_status='Candidate')");
  db.exec("UPDATE qc_templates SET governance_status='Official Controlled Current',erp_ready=1 WHERE id LIKE 'QCT-SRC-%' AND governance_status='Candidate'");
  assert.equal(db.prepare("SELECT COUNT(*) n FROM qc_templates WHERE governance_status='Official Controlled Current' AND erp_ready=1").get().n,67);
 }finally{db.close();}
});
