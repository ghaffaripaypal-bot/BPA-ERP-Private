import test from 'node:test';
import assert from 'node:assert/strict';
import {setup} from './helpers/production-supply-db.mjs';
import {previewWeightStandards,applyWeightStandards,readWeightEntryOptions} from '../app/lib/injection-weight-standards.mjs';

const actor={id:'OWNER-T',sessionId:'SESSION-T',displayName:'مالک آزمایشی',roleTitle:'ممیز جامع سامانه',permissions:[
 {viewId:'admin',canView:1},{viewId:'admin:system-owner',canView:1},
 {viewId:'master-definitions',canView:1,canEdit:1}
]};
const input={operationId:'OP-1',sourceName:'weights.xlsx',sourceSha256:'a'.repeat(64),effectiveDate:'1405/08/01',reason:'ثبت وزن بررسی شده',rows:[{partCode:'ET014',moldCode:'TM01',materialName:'ABS',gramsPerPiece:2,sourceSheet:'تکمیل وزن قطعات',sourceRow:7}]};
function fixture(){
 const f=setup({itemCode:'ET014'});
 f.sql.exec(`INSERT INTO factory_users(id,username,display_name,role_title,is_active) VALUES('OWNER-T','test-owner','مالک آزمایشی','ممیز جامع سامانه',1);
 INSERT INTO app_sessions(id,user_id,expires_at) VALUES('SESSION-T','OWNER-T','2999-01-01 00:00:00');
 INSERT OR REPLACE INTO role_permissions(id,role_title,view_id,can_view,can_edit) VALUES('R-ADMIN','ممیز جامع سامانه','admin',1,1),('R-OWNER','ممیز جامع سامانه','admin:system-owner',1,0),('R-MASTER','ممیز جامع سامانه','master-definitions',1,1);
 INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES('MAT','RAW-T','ABS','کیلوگرم');
 INSERT INTO master_definitions(id,category,code,name) VALUES('MOLD','mold','TM01','آپرکپ');`);
 return f;
}
test('table options expose only the latest exact reference and keep missing mold rows visible',async()=>{
 const {sql,db}=fixture();try{
  sql.exec("INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES('PENDING','ET017','قطعه با قالب تأییدنشده','عدد'),('UNMAPPED','SECTION-NO-MOLD','قطعه خارج از مرجع','عدد')");
  const first=await previewWeightStandards(db,input,actor);
  await applyWeightStandards(db,{...input,previewHash:first.previewHash},actor);
  const replacement={...input,operationId:'OP-2',rows:[{...input.rows[0],gramsPerPiece:2.5,note:'تأیید اندازه‌گیری'}]};
  const second=await previewWeightStandards(db,replacement,actor);
  await applyWeightStandards(db,{...replacement,previewHash:second.previewHash,acknowledgeNotes:true},actor);
  sql.exec("UPDATE inventory_catalog SET is_active=0 WHERE id='MAT'");
  const options=await readWeightEntryOptions(db,actor);
  assert.deepEqual(options.parts.find(row=>row.code==='ET017')?.molds,[]);
  assert.deepEqual(options.workbookReferences,[{partCode:'ET014',moldCode:'TM01',sourceRow:4,gramsPerPiece:5.19}]);
  assert.equal(options.parts.some(row=>row.code==='SECTION-NO-MOLD'),false);
  assert.deepEqual(options.materials,[]);
  assert.deepEqual(options.standards,[{partCode:'ET014',materialId:'MAT',materialName:'ABS',moldCode:'TM01',gramsPerPiece:2.5,effectiveDate:'1405/08/01',revision:2,note:'تأیید اندازه‌گیری'}]);
  await assert.rejects(readWeightEntryOptions(db,{...actor,permissions:[]}),/FORBIDDEN/);
 }finally{sql.close();}
});
function productionWeight(sql,{id,grams,date='1405/08/03',created='2026-10-25 09:30:00',mold='TM01',result='registered',receipt=true}){
 sql.prepare("INSERT INTO workflow_records(id,form_type,plan_id,plan_code,work_order_code,product_name,work_date,mold_code,result,created_by_user_id,created_by_name,created_at) VALUES(?,'injection','','','','قطعه واقعی',?,?,?,'TEST','آزمون',?)").run(id,date,mold,result,created);
 sql.prepare("INSERT INTO record_operation_details(record_id,record_type,details_json) VALUES(?,'production',?)").run(id,JSON.stringify({injection:{consumption:{version:1,pieceWeightGrams:grams}}}));
 if(!receipt)return;
 const stock='OUT-'+id;
 sql.prepare("INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,unit) VALUES(?,'clean','C','قطعه واقعی','عدد')").run(stock);
 sql.prepare("INSERT INTO injection_output_receipts(workflow_record_id,warehouse_id,catalog_item_id,inventory_item_id,quantity,created_by_user_id,created_by_name) VALUES(?,'clean','C',?,1,'TEST','آزمون')").run(id,stock);
}

test('weight options show the latest exact production receipt separately from manual reference and detect ties',async()=>{
 const {sql,db}=fixture();try{
  productionWeight(sql,{id:'P-OLD',grams:1,date:'1405/08/01',created:'2026-10-26 09:31:00'});
  productionWeight(sql,{id:'P-NEW',grams:1.5});
  productionWeight(sql,{id:'P-CANCELLED',grams:8,date:'1405/08/05',result:'cancelled'});
  productionWeight(sql,{id:'P-WITHOUT-RECEIPT',grams:9,date:'1405/08/06',receipt:false});
  productionWeight(sql,{id:'P-WRONG-MOLD',grams:10,date:'1405/08/06',mold:'TM03'});
  productionWeight(sql,{id:'P-BOOLEAN',grams:true,date:'1405/08/06'});
  productionWeight(sql,{id:'P-STRING',grams:'1.7',date:'1405/08/06'});
  const preview=await previewWeightStandards(db,input,actor);
  await applyWeightStandards(db,{...input,previewHash:preview.previewHash},actor);
  const before=sql.prepare('SELECT total_changes() n').get().n;
  const options=await readWeightEntryOptions(db,actor);
  const observation=options.observations.find(row=>row.partCode==='ET014');
  assert.deepEqual(observation,{partCode:'ET014',moldCode:'TM01',materialId:null,gramsPerPiece:1.5,workDate:'1405/08/03',varied:true});
  assert.equal(options.standards.find(row=>row.partCode==='ET014').gramsPerPiece,2);
  assert.equal(sql.prepare('SELECT total_changes() n').get().n,before);
  productionWeight(sql,{id:'P-TIE',grams:1.7});
  const tied=(await readWeightEntryOptions(db,actor)).observations.find(row=>row.partCode==='ET014');
  assert.deepEqual(tied,{partCode:'ET014',moldCode:'TM01',materialId:null,gramsPerPiece:null,workDate:'1405/08/03',varied:true,conflictingReadings:[{moldCode:'TM01',gramsPerPiece:1.5},{moldCode:'TM01',gramsPerPiece:1.7}]});
 }finally{sql.close();}
});

test('effective date must be a real past Jalali date including correct leap days',async()=>{
 const {sql,db}=fixture();try{
  await previewWeightStandards(db,{...input,effectiveDate:'1403/12/30'},actor);
  for(const date of ['1404/12/30','1404/07/31','2025/01/01','1499/01/01'])
   await assert.rejects(previewWeightStandards(db,{...input,effectiveDate:date},actor),/INVALID/,date);
 }finally{sql.close();}
});
test('reference commit bumps the report revision once; replay and rollback never bump',async()=>{
 const {sql,db}=fixture();try{
  const revision=()=>sql.prepare('SELECT revision FROM operation_revision WHERE id=1').get().revision;
  const before=revision(),p=await previewWeightStandards(db,input,actor);
  await applyWeightStandards(db,{...input,previewHash:p.previewHash},actor);assert.equal(revision(),before+1);
  await applyWeightStandards(db,{...input,previewHash:p.previewHash},actor);assert.equal(revision(),before+1);
  const next={...input,operationId:'OP-2',sourceSha256:'b'.repeat(64)},q=await previewWeightStandards(db,next,actor);
  sql.exec("CREATE TRIGGER break_weight_audit BEFORE INSERT ON audit_events BEGIN SELECT RAISE(ABORT,'broken'); END");
  await assert.rejects(applyWeightStandards(db,{...next,previewHash:q.previewHash},actor),/CONFLICT/);assert.equal(revision(),before+1);
 }finally{sql.close();}
});
test('owner previews and atomically records an audited reference once without production writes',async()=>{
 const {sql,db}=fixture();try{
  const preview=await previewWeightStandards(db,input,actor);assert.equal(preview.rows.length,1);assert.equal(preview.rows[0].partId,'C');
  assert.equal(sql.prepare('SELECT COUNT(*) n FROM injection_weight_standards').get().n,0);
  const result=await applyWeightStandards(db,{...input,previewHash:preview.previewHash},actor);assert.equal(result.replayed,false);
  const row=sql.prepare('SELECT * FROM injection_weight_standards').get();assert.equal(row.grams_per_piece,2);assert.equal(row.material_id,'MAT');assert.equal(row.revision,1);
  assert.equal(sql.prepare('SELECT COUNT(*) n FROM workflow_records').get().n,0);assert.equal(sql.prepare('SELECT COUNT(*) n FROM injection_output_receipts').get().n,0);
  assert.equal(sql.prepare("SELECT COUNT(*) n FROM audit_events WHERE area='injection-weight-standards'").get().n,1);
  assert.equal((await applyWeightStandards(db,{...input,previewHash:preview.previewHash},actor)).replayed,true);
 }finally{sql.close();}
});
test('missing role authority, ambiguous identity and stale preview fail without changes',async()=>{
 const {sql,db}=fixture();try{
  await assert.rejects(previewWeightStandards(db,input,{...actor,permissions:[]}),/FORBIDDEN/);
  await assert.rejects(previewWeightStandards(db,{...input,rows:[{...input.rows[0],moldCode:'TM99'}]},actor),/INVALID/);
  const preview=await previewWeightStandards(db,input,actor);
  sql.exec("UPDATE inventory_catalog SET is_active=0 WHERE id='MAT'");
  await assert.rejects(applyWeightStandards(db,{...input,previewHash:preview.previewHash},actor),/CONFLICT|INVALID/);
  assert.equal(sql.prepare('SELECT COUNT(*) n FROM injection_weight_standards').get().n,0);
 }finally{sql.close();}
});

test('duplicate part, invalid material unit, invalid weight and reused key cannot create records',async()=>{
 const {sql,db}=fixture();try{
  for(const change of [{rows:[input.rows[0],input.rows[0]]},{rows:[{...input.rows[0],gramsPerPiece:0}]},{rows:[{...input.rows[0],gramsPerPiece:'2'}]},{sourceSha256:'bad'}])
   await assert.rejects(previewWeightStandards(db,{...input,...change},actor),/INVALID/);
  sql.exec("UPDATE inventory_catalog SET base_unit='عدد' WHERE id='MAT'");await assert.rejects(previewWeightStandards(db,input,actor),/INVALID/);
  sql.exec("UPDATE inventory_catalog SET base_unit='کیلوگرم' WHERE id='MAT'");
  const p=await previewWeightStandards(db,input,actor);await applyWeightStandards(db,{...input,previewHash:p.previewHash},actor);
  await assert.rejects(applyWeightStandards(db,{...input,rows:[{...input.rows[0],gramsPerPiece:3}],previewHash:p.previewHash},actor),/CONFLICT/);
  assert.equal(sql.prepare('SELECT COUNT(*) n FROM injection_weight_standards').get().n,1);
 }finally{sql.close();}
});

test('catalog or role changes in the transaction are fenced and audit failure rolls back all rows',async()=>{
 for(const mutation of ["UPDATE inventory_catalog SET is_active=0 WHERE id='MAT'","UPDATE factory_users SET role_title='کاربر' WHERE id='OWNER-T'","UPDATE role_permissions SET can_edit=0 WHERE id='R-MASTER'","CREATE TRIGGER test_audit_failure BEFORE INSERT ON audit_events BEGIN SELECT RAISE(ABORT,'test failure'); END"]){
  const {sql,db}=fixture();try{
   const p=await previewWeightStandards(db,input,actor),original=db.batch.bind(db);
   db.batch=async statements=>{sql.exec(mutation);return original(statements);};
   await assert.rejects(applyWeightStandards(db,{...input,previewHash:p.previewHash},actor),/CONFLICT/);
   assert.equal(sql.prepare('SELECT COUNT(*) n FROM injection_weight_standards').get().n,0);
   assert.equal(sql.prepare('SELECT COUNT(*) n FROM injection_weight_batches').get().n,0);
  }finally{sql.close();}
 }
});

test('a previously resolved owner session cannot write after its persisted grant is revoked',async()=>{
 const {sql,db}=fixture();try{
  sql.exec("UPDATE role_permissions SET can_edit=0 WHERE id='R-MASTER'");
  await assert.rejects(previewWeightStandards(db,input,actor),/FORBIDDEN/);
  assert.equal(sql.prepare('SELECT COUNT(*) n FROM injection_weight_batches').get().n,0);
 }finally{sql.close();}
});

test('a revoked or expired session cannot preview or commit even when the resolved role remains valid',async()=>{
 for(const mutation of ["UPDATE app_sessions SET revoked_at='2026-01-01 00:00:00' WHERE id='SESSION-T'","UPDATE app_sessions SET expires_at='2000-01-01 00:00:00' WHERE id='SESSION-T'"]){
  const {sql,db}=fixture();try{
   const p=await previewWeightStandards(db,input,actor);sql.exec(mutation);
   await assert.rejects(previewWeightStandards(db,input,actor),/FORBIDDEN/);
   await assert.rejects(applyWeightStandards(db,{...input,previewHash:p.previewHash},actor),/FORBIDDEN|CONFLICT/);
   assert.equal(sql.prepare('SELECT COUNT(*) n FROM injection_weight_standards').get().n,0);
  }finally{sql.close();}
 }
});

test('session revocation between preview and the write transaction aborts the whole batch',async()=>{
 const {sql,db}=fixture();try{
  const p=await previewWeightStandards(db,input,actor),original=db.batch.bind(db);
  db.batch=async statements=>{sql.exec("UPDATE app_sessions SET revoked_at='2026-01-01 00:00:00' WHERE id='SESSION-T'");return original(statements);};
  await assert.rejects(applyWeightStandards(db,{...input,previewHash:p.previewHash},actor),/CONFLICT/);
  assert.equal(sql.prepare('SELECT COUNT(*) n FROM injection_weight_batches').get().n,0);
 }finally{sql.close();}
});

test('a valid session belonging to another account cannot be used for an owner preview',async()=>{
 const {sql,db}=fixture();try{
  sql.exec("INSERT INTO factory_users(id,username,display_name,role_title,is_active) VALUES('OTHER','other-test','دیگری','ممیز جامع سامانه',1); INSERT INTO app_sessions(id,user_id,expires_at) VALUES('OTHER-SESSION','OTHER','2999-01-01 00:00:00')");
  await assert.rejects(previewWeightStandards(db,input,{...actor,sessionId:'OTHER-SESSION'}),/FORBIDDEN/);
  assert.equal(sql.prepare('SELECT COUNT(*) n FROM injection_weight_standards').get().n,0);
 }finally{sql.close();}
});

test('a preview cannot be applied through a different valid session of the same owner',async()=>{
 const {sql,db}=fixture();try{
  sql.exec("INSERT INTO app_sessions(id,user_id,expires_at) VALUES('SESSION-2','OWNER-T','2999-01-01 00:00:00')");
  const p=await previewWeightStandards(db,input,actor);
  await assert.rejects(applyWeightStandards(db,{...input,previewHash:p.previewHash},{...actor,sessionId:'SESSION-2'}),/CONFLICT/);
  assert.equal(sql.prepare('SELECT COUNT(*) n FROM injection_weight_standards').get().n,0);
 }finally{sql.close();}
});

test('a confirmed revision retains its previous immutable reference and audits before and after',async()=>{
 const {sql,db}=fixture();try{
  let p=await previewWeightStandards(db,input,actor);await applyWeightStandards(db,{...input,previewHash:p.previewHash},actor);
  const changed={...input,operationId:'OP-2',rows:[{...input.rows[0],gramsPerPiece:3}]};p=await previewWeightStandards(db,changed,actor);
  assert.equal(p.rows[0].revision,2);assert.equal(p.rows[0].before.weight,2);
  await assert.rejects(previewWeightStandards(db,{...changed,effectiveDate:'1405/07/01'},actor),/INVALID/);
  await applyWeightStandards(db,{...changed,previewHash:p.previewHash},actor);
  assert.deepEqual(sql.prepare('SELECT grams_per_piece,revision FROM injection_weight_standards ORDER BY revision').all().map(r=>[r.grams_per_piece,r.revision]),[[2,1],[3,2]]);
  assert.throws(()=>sql.exec('DELETE FROM injection_weight_standards'),/IMMUTABLE/);
 }finally{sql.close();}
});

test('owner notes require explicit acknowledgement and remain attached to the immutable revision',async()=>{
 const {sql,db}=fixture();try{
  const noted={...input,rows:[{...input.rows[0],note:'وزن نیازمند بازبینی است'}]};const p=await previewWeightStandards(db,noted,actor);
  assert.equal(p.rows[0].note,'وزن نیازمند بازبینی است');assert.ok(p.warnings.length);
  await assert.rejects(applyWeightStandards(db,{...noted,previewHash:p.previewHash},actor),/ACK_REQUIRED/);
  assert.equal(sql.prepare('SELECT COUNT(*) n FROM injection_weight_standards').get().n,0);
  await applyWeightStandards(db,{...noted,previewHash:p.previewHash,acknowledgeNotes:true},actor);
  assert.equal(sql.prepare('SELECT note FROM injection_weight_standards').get().note,'وزن نیازمند بازبینی است');
  const audit=JSON.parse(sql.prepare("SELECT after_data FROM audit_events WHERE area='injection-weight-standards'").get().after_data);
  assert.equal(audit.rows[0].note,'وزن نیازمند بازبینی است');assert.equal(audit.notesAcknowledged,true);
 }finally{sql.close();}
});

test('multi-part batch is all-or-nothing if one part changes after preview',async()=>{
 const {sql,db}=fixture();try{
  sql.exec("INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES('P2','ET050','قطعه دوم','عدد')");
  const two={...input,rows:[input.rows[0],{...input.rows[0],partCode:'ET050',sourceRow:8}]};
  const p=await previewWeightStandards(db,two,actor),original=db.batch.bind(db);
  db.batch=async statements=>{sql.exec("UPDATE inventory_catalog SET is_active=0 WHERE id='P2'");return original(statements);};
  await assert.rejects(applyWeightStandards(db,{...two,previewHash:p.previewHash},actor),/CONFLICT/);
  assert.equal(sql.prepare('SELECT COUNT(*) n FROM injection_weight_standards').get().n,0);assert.equal(sql.prepare('SELECT COUNT(*) n FROM injection_weight_batches').get().n,0);
 }finally{sql.close();}
});

test('a lost response after commit replays without a second batch, audit or version',async()=>{
 const {sql,db}=fixture();try{
  const p=await previewWeightStandards(db,input,actor),original=db.batch.bind(db);
  db.batch=async statements=>{await original(statements);throw Error('simulated lost response');};
  const result=await applyWeightStandards(db,{...input,previewHash:p.previewHash},actor);assert.equal(result.replayed,true);
  assert.equal(sql.prepare('SELECT COUNT(*) n FROM injection_weight_standards').get().n,1);assert.equal(sql.prepare('SELECT COUNT(*) n FROM injection_weight_batches').get().n,1);
  assert.equal(sql.prepare("SELECT COUNT(*) n FROM audit_events WHERE area='injection-weight-standards'").get().n,1);
 }finally{sql.close();}
});
