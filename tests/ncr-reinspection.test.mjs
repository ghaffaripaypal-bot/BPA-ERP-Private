import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {ncrReinspectionDisposition} from '../app/lib/ncr-reinspection.mjs';

test('a partial passing reinspection keeps the NCR open for the remaining rejected quantity', () => {
  assert.deepEqual(ncrReinspectionDisposition({overall:'pass', existingRejectedQty:10, receivedQty:3}), {
    status:'awaiting_disposition', rejectedQty:7, closed:false, clearFollowup:true,
  });
  assert.deepEqual(ncrReinspectionDisposition({overall:'pass', existingRejectedQty:3, receivedQty:3}), {
    status:'closed_released', rejectedQty:0, closed:true, clearFollowup:false,
  });
  assert.equal(ncrReinspectionDisposition({overall:'fail', existingRejectedQty:10, receivedQty:3}).status, 'reopened');
});

test('qc reinspection close uses remaining rejected quantity instead of always closing', () => {
  const source=readFileSync(new URL('../app/api/qc-inspections/route.ts',import.meta.url),'utf8');
  assert.match(source,/ncrReinspectionDisposition/);
  assert.doesNotMatch(source,/overall === "pass" \? "closed_released"/);
});
test('actual QC release inspection keeps unresolved units after a failed partial reinspection',async t=>{
  const {DatabaseSync}=await import('node:sqlite');
  const {readdirSync}=await import('node:fs');
  const {default:ts}=await import('typescript');
  const root=new URL('../',import.meta.url), routeUrl=new URL('app/api/qc-inspections/route.ts',root);
  const sql=new DatabaseSync(':memory:');t.after(()=>sql.close());
  for(const file of readdirSync(new URL('drizzle/',root)).filter(f=>/^\d{4}_.+\.sql$/.test(f)).sort())
    sql.exec(readFileSync(new URL('drizzle/'+file,root),'utf8'));
  const d1={prepare(query){let args=[];return {bind(...values){args=values;return this;},async first(){return sql.prepare(query).get(...args)||null;},async all(){return {results:sql.prepare(query).all(...args)};},async run(){return sql.prepare(query).run(...args);}};},async batch(stmts){sql.exec('BEGIN');try{for(const stmt of stmts)await stmt.run();sql.exec('COMMIT');}catch(e){sql.exec('ROLLBACK');throw e;}}};
  globalThis.__ncrDb=d1;t.after(()=>delete globalThis.__ncrDb);
  const moduleUrl=code=>'data:text/javascript;base64,'+Buffer.from(code).toString('base64');
  const source=readFileSync(routeUrl,'utf8').replace(/(['"])(\.\.\/\.\.\/lib\/[^'"]+\.mjs)\1/g,(_,q,path)=>JSON.stringify(new URL(path,routeUrl).href))
    .replace('"../../../db/runtime-schema"',JSON.stringify(moduleUrl('export const getRuntimeD1=()=>globalThis.__ncrDb;')))
    .replace('"../../../db/auth"',JSON.stringify(moduleUrl('export const requireSessionUser=()=>({id:"inspector",displayName:"QC",roleTitle:"مسئول QC"}),requireRolePermission=()=>{},hasRolePermission=()=>true,isProductionManager=()=>false;')))
    .replace('"../../../db/qc-definitions"',JSON.stringify(moduleUrl('export class QcDefinitionError extends Error{};export function handleQcDefinition(){}')));
  const route=await import(moduleUrl(ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext}}).outputText));
  sql.exec(`INSERT INTO qc_templates(id,name,stage,governance_status,erp_ready) VALUES('T-TEST','fixture','injection','Candidate',0);
    INSERT INTO qc_template_items(id,template_id,criterion,specification,result_type) VALUES('I-TEST','T-TEST','fixture','fixture','pass_fail');
    INSERT INTO qc_template_versions(template_id,source_reference,approved_by_user_id) VALUES('T-TEST','fixture','inspector');
    UPDATE qc_templates SET product_pattern='fixture',governance_status='Official Controlled Current',erp_ready=1 WHERE id='T-TEST';
    INSERT INTO quality_releases(id,release_no,source_type,source_record_id,target_warehouse_id,item_name,quantity,lot_number,created_by_user_id,created_by_name)
      VALUES('R-TEST','R-TEST','injection','source','W','fixture',4,'LOT','maker','fixture');
    INSERT INTO quality_nonconformities(id,ncr_no,inspection_id,source_release_id,product_name,rejected_qty,followup_release_id,created_by_user_id,created_by_name)
      VALUES('N-TEST','N-TEST','old','original','fixture',10,'R-TEST','maker','fixture');`);
  const request=()=>new Request('http://localhost/api/qc-inspections',{method:'POST',body:JSON.stringify({action:'inspect-release',sourceReleaseId:'R-TEST',templateId:'T-TEST',invoiceNo:'  00009  ',sampleSize:2,rejectedQty:1,inspectionDate:'1405/08/01',inspectionTime:'10:00',results:[{templateItemId:'I-TEST',status:'fail'}]})});
  const response=await route.POST(request());
  assert.equal(response.status,201,await response.text());
  const {inspections}=await (await route.GET(new Request('http://localhost/api/qc-inspections?history=1&stage=injection'))).json();
  assert.deepEqual(inspections.map(({invoiceNo,lotNumber})=>[invoiceNo,lotNumber]),[['00009','LOT']]);
  assert.equal((await route.POST(request())).status,400);
  assert.equal(sql.prepare("SELECT COUNT(*) n FROM qc_inspections").get().n,1);
  assert.equal(sql.prepare("SELECT COUNT(*) n FROM inventory_movements").get().n,0);
  assert.deepEqual({...sql.prepare("SELECT rejected_qty,status FROM quality_nonconformities WHERE id='N-TEST'").get()},{rejected_qty:10,status:'reopened'});
});
