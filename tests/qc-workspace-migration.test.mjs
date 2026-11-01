import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
import {prepareQcWorkspaceSchema} from '../scripts/qc-workspace-schema.mjs';
test('QC 0056 preparation upgrades existing schema twice without rewriting historical definitions or inspections',async()=>{
 const db=new DatabaseSync(':memory:');
 try{
  const folder=new URL('../drizzle/',import.meta.url);
  for(const file of readdirSync(folder).filter(f=>/^\d{4}_.*\.sql$/.test(f)&&f<'0056').sort())db.exec(readFileSync(new URL(file,folder),'utf8'));
  db.exec("INSERT INTO qc_templates(id,name,stage,governance_status) VALUES('OLD','Historical','injection','Candidate')");
  const before={...db.prepare("SELECT * FROM qc_templates WHERE id='OLD'").get()};
  const query=async sql=>{if(sql.startsWith('PRAGMA'))return [{success:true,results:db.prepare(sql).all()}];db.exec(sql);return [{success:true,results:[]}];};
  await prepareQcWorkspaceSchema(query);await prepareQcWorkspaceSchema(query);
  const after=db.prepare("SELECT * FROM qc_templates WHERE id='OLD'").get();
  for(const [key,value] of Object.entries(before))assert.equal(after[key],value,key);
  assert.equal(after.catalog_item_id,'');assert.equal(after.layout_json,'{}');
  assert.equal(db.prepare('SELECT COUNT(*) n FROM qc_templates').get().n,1);
  assert.ok(db.prepare('PRAGMA table_info(qc_inspection_results)').all().some(c=>c.name==='visit_no'));
 }finally{db.close();}
});
