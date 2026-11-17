import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {previewWeightStandards,applyWeightStandards} from '../app/lib/injection-weight-standards.mjs';

const bindingPath=process.env.BPA_WEIGHT_SQLITE_BINDING;
test('production SQLite adapter applies once and rolls back atomically', {skip:!bindingPath},async()=>{
 const {SqliteBinding}=await import(pathToFileURL(bindingPath).href),db=new SqliteBinding(':memory:');
 try{
  for(const file of readdirSync(new URL('../drizzle/',import.meta.url)).filter(f=>/^\d{4}_.+\.sql$/.test(f)).sort())await db.exec(readFileSync(new URL('../drizzle/'+file,import.meta.url),'utf8'));
  await db.exec(`INSERT INTO factory_users(id,username,display_name,role_title,is_active) VALUES('OWNER-T','test-owner','مالک','ممیز جامع سامانه',1);
   INSERT INTO app_sessions(id,user_id,expires_at) VALUES('SESSION-T','OWNER-T','2999-01-01');
   INSERT OR REPLACE INTO role_permissions(id,role_title,view_id,can_view,can_edit) VALUES('RA','ممیز جامع سامانه','admin',1,1),('RO','ممیز جامع سامانه','admin:system-owner',1,0),('RM','ممیز جامع سامانه','master-definitions',1,1);
   INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES('P','ET014','part','عدد'),('M','MAT','ABS','کیلوگرم');
   INSERT INTO master_definitions(id,category,code,name) VALUES('MD','mold','TM01','آپرکپ');`);
  const actor={id:'OWNER-T',sessionId:'SESSION-T',roleTitle:'ممیز جامع سامانه',permissions:[{viewId:'admin',canView:1},{viewId:'admin:system-owner',canView:1},{viewId:'master-definitions',canView:1,canEdit:1}]};
  const input={operationId:'OP-HOST',sourceName:'fixture.xlsx',sourceSha256:'a'.repeat(64),effectiveDate:'1405/08/01',reason:'ثبت وزن آزمایشی',rows:[{partCode:'ET014',moldCode:'TM01',materialName:'ABS',gramsPerPiece:2,sourceSheet:'sheet',sourceRow:7}]};
  const revision=async()=>(await db.prepare('SELECT revision FROM operation_revision WHERE id=1').first()).revision,before=await revision();
  const preview=await previewWeightStandards(db,input,actor),result=await applyWeightStandards(db,{...input,previewHash:preview.previewHash},actor);
  assert.equal(result.replayed,false);assert.equal(await revision(),before+1);
  assert.equal((await applyWeightStandards(db,{...input,previewHash:preview.previewHash},actor)).replayed,true);assert.equal(await revision(),before+1);
  const next={...input,operationId:'OP-HOST-2',sourceSha256:'b'.repeat(64)},p=await previewWeightStandards(db,next,actor);
  await db.exec("CREATE TRIGGER fail_weight_audit BEFORE INSERT ON audit_events BEGIN SELECT RAISE(ABORT,'failure'); END");
  await assert.rejects(applyWeightStandards(db,{...next,previewHash:p.previewHash},actor),/CONFLICT/);assert.equal(await revision(),before+1);
  assert.equal((await db.prepare('SELECT COUNT(*) n FROM injection_weight_batches').first()).n,1);
 }finally{db.close();}
});
