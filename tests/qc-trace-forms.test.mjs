import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {qcTraceTemplates,qcTraceTemplateForProduct,validateQcTraceForm} from '../app/lib/qc-trace-forms.mjs';

test('FR-QC-04 keeps every column of six source sheets and selects a separate form per product',()=>{
 assert.equal(qcTraceTemplates.length,6);
 assert.equal(qcTraceTemplates.reduce((sum,row)=>sum+row.fields.length,0),258);
 for(const row of qcTraceTemplates){
  assert.deepEqual(row.fields.slice(0,4).map(field=>field.column),['A','B','C','D']);
  assert.equal(new Set(row.fields.map(field=>field.column)).size,row.fields.length);
  assert.match(row.sha256,/^[0-9a-f]{64}$/);
 }
 for(const [code,sheet] of [['BPS-5','تروکار سایز 5'],['BPD-05','تروکار سایز 5'],['BPS-10','تروکار سایز 10'],['BPD-12','تروکار سایز 12'],['HMC-M','هموکلیپس'],['HMC-XL','هموکلیپس']]){
  assert.equal(qcTraceTemplateForProduct({code,name:code})?.sheet,sheet);
 }
 assert.equal(qcTraceTemplateForProduct({code:'STP-60P',name:'استپلر 60P'}),null);
 assert.equal(qcTraceTemplateForProduct({code:'UNKNOWN',name:'فورسپس بیوپسی'}),null);
 const template=qcTraceTemplateForProduct({code:'HMC-M',name:'هموکلیپس Medium'});
 const values={A:{value:'HML0504001'},B:{value:'۱۴۰۵/۰۴/۲۳'},C:{value:'برنامه ۱'},D:{value:'D004'},E:{value:'PPA',detail:'PPA',date:'۱۴۰۵/۰۴/۰۱'}};
 assert.equal(validateQcTraceForm(template,values).E.value,'PPA');
 assert.throws(()=>validateQcTraceForm(template,{...values,ZZ:{value:'ناخواسته'}}),/ستون نامعتبر/);
 assert.throws(()=>validateQcTraceForm(template,{...values,A:{value:''}}),/لات نامبر/);
});

test('manual trace form schema allows correction revisions without replacing prior entries',()=>{
 const db=new DatabaseSync(':memory:');
 try{
  const sql=readFileSync(new URL('../drizzle/0059_qc_manual_trace_forms.sql',import.meta.url),'utf8');
  db.exec(sql);db.exec(sql);
  const insert=db.prepare(`INSERT INTO qc_manual_trace_forms(id,root_id,revision,request_id,payload_hash,source_sheet,source_sha256,product_id,product_code,product_name,lot_number,production_date,plan_no,counter,values_json,created_by_user_id,created_by_name)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
  const base=['R1','R1',1,'req1','hash1','هموکلیپس','a'.repeat(64),'P1','HMC-M','هموکلیپس Medium','LOT1','1405/07/01','PLAN1','D001','{}','QC1','مسئول QC'];
  insert.run(...base);
  insert.run(...['R2','R1',2,'req2','hash2',...base.slice(5,10),'LOT1','1405/07/02','PLAN1','D001','{"A":{"value":"LOT1"}}','QC1','مسئول QC']);
  assert.deepEqual(db.prepare('SELECT revision FROM qc_manual_trace_forms ORDER BY revision').all().map(row=>row.revision),[1,2]);
  assert.throws(()=>insert.run(...base),/UNIQUE constraint/);
 }finally{db.close();}
});
