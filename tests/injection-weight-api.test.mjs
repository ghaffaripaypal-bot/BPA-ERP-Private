import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import ts from 'typescript';
import {setup} from './helpers/production-supply-db.mjs';

const data=s=>'data:text/javascript;base64,'+Buffer.from(s).toString('base64');
const owner={id:'OWNER-T',displayName:'مالک آزمایشی',roleTitle:'ممیز جامع سامانه',permissions:[{viewId:'admin',canView:1},{viewId:'admin:system-owner',canView:1},{viewId:'master-definitions',canView:1,canEdit:1}]};
const input={action:'preview',operationId:'OP-API',sourceName:'weights.xlsx',sourceSha256:'a'.repeat(64),effectiveDate:'1405/08/01',reason:'ثبت وزن بررسی شده',rows:[{partCode:'ET014',moldCode:'TM01',materialName:'ABS',gramsPerPiece:2,sourceSheet:'تکمیل وزن قطعات',sourceRow:7}]};
async function load(db,user){
 globalThis.__weightDb=db;globalThis.__weightUser=user;
 const url=new URL('../app/api/injection-weight-standards/route.ts',import.meta.url);
 let text=readFileSync(url,'utf8').replace("'../../../db/runtime-schema'",JSON.stringify(data('export const getRuntimeD1=()=>globalThis.__weightDb'))).replace("'../../../db/auth'",JSON.stringify(data("export const requireSessionUser=async()=>{if(!globalThis.__weightUser)throw Error('AUTH_REQUIRED');return globalThis.__weightUser};export const requireRolePermission=async()=>{};")));
 text=text.replace("'../../lib/injection-weight-standards.mjs'",JSON.stringify(new URL('../app/lib/injection-weight-standards.mjs',import.meta.url).href));
 return import(data(ts.transpileModule(text,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText));
}
test('API denies unauthenticated or non-owner, then previews, applies and replays for owner',async()=>{
 const {sql,db}=setup({itemCode:'ET014'});try{
  sql.exec(`INSERT INTO factory_users(id,username,display_name,role_title,is_active) VALUES('OWNER-T','test-owner','مالک آزمایشی','ممیز جامع سامانه',1);
  INSERT INTO app_sessions(id,user_id,expires_at) VALUES('SESSION-T','OWNER-T','2999-01-01 00:00:00');
  INSERT OR REPLACE INTO role_permissions(id,role_title,view_id,can_view,can_edit) VALUES('R-ADMIN','ممیز جامع سامانه','admin',1,1),('R-OWNER','ممیز جامع سامانه','admin:system-owner',1,0),('R-MASTER','ممیز جامع سامانه','master-definitions',1,1);
  INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES('MAT','RAW-T','ABS','کیلوگرم'); INSERT INTO master_definitions(id,category,code,name) VALUES('MOLD','mold','TM01','آپرکپ');`);
  const req=body=>new Request('http://localhost/api/injection-weight-standards',{method:'POST',headers:{'content-type':'application/json','cookie':'bpa_session=SESSION-T'},body:JSON.stringify(body)});
  let route=await load(db,null),response=await route.POST(req(input));assert.equal(response.status,401);
  route=await load(db,{...owner,permissions:[]});response=await route.POST(req(input));assert.equal(response.status,403);
  route=await load(db,owner);response=await route.POST(req(input));assert.equal(response.status,200,await response.clone().text());const preview=await response.json();
  assert.doesNotMatch(JSON.stringify(preview),/SESSION-T/);
  response=await route.POST(req({...input,action:'apply',previewHash:preview.previewHash}));assert.equal(response.status,200,await response.clone().text());
  response=await route.POST(req({...input,action:'apply',previewHash:preview.previewHash}));assert.equal((await response.json()).replayed,true);
  assert.equal(sql.prepare('SELECT COUNT(*) n FROM injection_weight_standards').get().n,1);
  assert.doesNotMatch(sql.prepare("SELECT after_data FROM audit_events WHERE area='injection-weight-standards'").get().after_data,/SESSION-T/);
 }finally{sql.close();}
});
