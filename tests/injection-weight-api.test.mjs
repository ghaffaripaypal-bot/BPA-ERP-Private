import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import ts from 'typescript';
import * as XLSX from 'xlsx';
import {setup} from './helpers/production-supply-db.mjs';
import {injectionMoldCatalog} from '../app/lib/injection-mold-catalog.mjs';
import {weightWorkbookParts} from '../app/lib/injection-weight-workbook.mjs';
import {productionSupplyProjection,reservationStock} from '../app/lib/production-supply.mjs';
import {readInjectionEligibility} from '../app/lib/injection-mold-catalog.mjs';
import {readInjectionMaterialEstimates} from '../app/lib/injection-material-estimate.mjs';

const data=s=>'data:text/javascript;base64,'+Buffer.from(s).toString('base64');
const owner={id:'OWNER-T',displayName:'مالک آزمایشی',roleTitle:'ممیز جامع سامانه',permissions:[{viewId:'admin',canView:1},{viewId:'admin:system-owner',canView:1},{viewId:'master-definitions',canView:1,canEdit:1}]};
function workbook(change,compression=false){
 const rows=[[],[],[],[],[],['کد قطعه','نام قطعه','کد قالب','وزن یک قطعه (گرم)','نام و گرید ماده اصلی','توضیحات (اختیاری)'],...weightWorkbookParts.map(([code,name,mold])=>[code,name,mold,2,'ABS',''])];
 const sheet=XLSX.utils.aoa_to_sheet(rows);if(change)change(sheet);const wb=XLSX.utils.book_new();XLSX.utils.book_append_sheet(wb,sheet,'تکمیل وزن قطعات');return XLSX.write(wb,{type:'base64',bookType:'xlsx',compression});
}
const input={action:'preview',sourceName:'weights.xlsx',workbookBase64:workbook(),effectiveDate:'1405/08/01',reason:'ثبت وزن بررسی شده'};
async function load(db,user){
 globalThis.__weightDb=db;globalThis.__weightUser=user;
 const url=new URL('../app/api/injection-weight-standards/route.ts',import.meta.url);
 let text=readFileSync(url,'utf8').replace("'../../../db/runtime-schema'",JSON.stringify(data('export const getRuntimeD1=()=>globalThis.__weightDb'))).replace("'../../../db/auth'",JSON.stringify(data("export const requireSessionUser=async()=>{if(!globalThis.__weightUser)throw Error('AUTH_REQUIRED');return globalThis.__weightUser};export const requireRolePermission=async()=>{};")));
 for(const moduleName of ['injection-weight-standards','injection-weight-file','injection-weight-manual'])text=text.replace(`'../../lib/${moduleName}.mjs'`,JSON.stringify(new URL(`../app/lib/${moduleName}.mjs`,import.meta.url).href));
 return import(data(ts.transpileModule(text,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText));
}
function fixture(){
 const f=setup({itemCode:'ET014'});f.sql.exec(`INSERT INTO factory_users(id,username,display_name,role_title,is_active) VALUES('OWNER-T','test-owner','مالک آزمایشی','ممیز جامع سامانه',1);
 INSERT INTO app_sessions(id,user_id,expires_at) VALUES('SESSION-T','OWNER-T','2999-01-01 00:00:00');
 INSERT OR REPLACE INTO role_permissions(id,role_title,view_id,can_view,can_edit) VALUES('R-ADMIN','ممیز جامع سامانه','admin',1,1),('R-OWNER','ممیز جامع سامانه','admin:system-owner',1,0),('R-MASTER','ممیز جامع سامانه','master-definitions',1,1);
 INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES('MAT','RAW-T','ABS','کیلوگرم');`);
 for(const [code,name] of weightWorkbookParts){if(code!=='ET014')f.sql.prepare('INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES(?,?,?,?)').run('P-'+code,code,name,'عدد');}
 for(const moldCode of new Set(weightWorkbookParts.map(row=>row[2]))){const mold=injectionMoldCatalog.find(row=>row.code===moldCode);f.sql.prepare("INSERT INTO master_definitions(id,category,code,name) VALUES(?,'mold',?,?)").run('M-'+moldCode,moldCode,mold.name);}
 return f;
}
const req=(body,headers={})=>new Request('http://localhost/api/injection-weight-standards',{method:'POST',headers:{'content-type':'application/json','cookie':'bpa_session=SESSION-T','origin':'http://localhost',...headers},body:JSON.stringify(body)});
test('manual entry lists eligible identities and records one owner-confirmed part without inventing a workbook',async()=>{
 const {sql,db}=fixture();try{
  const route=await load(db,owner),optionsResponse=await route.GET(new Request('http://localhost/api/injection-weight-standards',{headers:{cookie:'bpa_session=SESSION-T'}}));
  assert.equal(optionsResponse.status,200);const options=await optionsResponse.json();assert.ok(options.parts.some(p=>p.code==='ET014'&&p.molds.some(m=>m.code==='TM01')));assert.ok(options.materials.some(m=>m.id==='MAT'));
  const manual={mode:'manual',action:'preview',operationId:'IWM-11111111-1111-4111-8111-111111111111',partCode:'ET014',moldCode:'TM01',materialId:'MAT',materialName:'ABS',gramsPerPiece:2.5,effectiveDate:'1405/08/01',reason:'وزن و ماده تایید شده',note:''};
  let response=await route.POST(req(manual));assert.equal(response.status,200,await response.clone().text());const preview=await response.json();assert.equal(preview.rows.length,1);assert.equal(preview.rows[0].materialId,'MAT');assert.equal(preview.sourceKind,'manual');assert.equal(preview.sourceSha256,undefined);
  response=await route.POST(req({...manual,action:'apply',previewHash:preview.previewHash}));assert.equal(response.status,200,await response.clone().text());
  const stored=sql.prepare('SELECT * FROM injection_weight_standards').all();assert.equal(stored.length,1);assert.equal(stored[0].grams_per_piece,2.5);
  const audit=JSON.parse(sql.prepare("SELECT after_data FROM audit_events WHERE area='injection-weight-standards'").get().after_data);assert.equal(audit.sourceKind,'manual');assert.equal(audit.sourceName,'ثبت دستی در سامانه');assert.equal(audit.sourceSha256,undefined);
  assert.equal((await (await route.POST(req({...manual,action:'apply',previewHash:preview.previewHash}))).json()).replayed,true);assert.equal(sql.prepare('SELECT COUNT(*) n FROM injection_weight_batches').get().n,1);
 }finally{sql.close();}
});
test('manual entry denies unprivileged people and rejects stale or forged selections without writes',async()=>{
 const {sql,db}=fixture();try{
  const manual={mode:'manual',action:'preview',operationId:'IWM-22222222-2222-4222-8222-222222222222',partCode:'ET014',moldCode:'TM01',materialId:'MAT',materialName:'ABS',gramsPerPiece:1,effectiveDate:'1405/08/01',reason:'ثبت مقدار تایید شده',note:''};
  let route=await load(db,{...owner,permissions:[]});assert.equal((await route.GET(new Request('http://localhost/api/injection-weight-standards',{headers:{cookie:'bpa_session=SESSION-T'}}))).status,403);assert.equal((await route.POST(req(manual))).status,403);
  route=await load(db,owner);const preview=await (await route.POST(req(manual))).json();
  assert.equal((await route.POST(req({...manual,action:'apply',gramsPerPiece:2,previewHash:preview.previewHash}))).status,409);
  for(const change of [{partCode:'fake'},{moldCode:'TM02'},{materialId:'missing'},{gramsPerPiece:0},{sourceSha256:'a'.repeat(64)}])assert.equal((await route.POST(req({...manual,...change}))).status,400);
  assert.equal(sql.prepare('SELECT COUNT(*) n FROM injection_weight_standards').get().n,0);
 }finally{sql.close();}
});
test('manual entry can deliberately restore a prior value as a new revision and retries stay idempotent',async()=>{
 const {sql,db}=fixture();try{const route=await load(db,owner),base={mode:'manual',action:'preview',partCode:'ET014',moldCode:'TM01',materialId:'MAT',materialName:'ABS',effectiveDate:'1405/08/01',reason:'ثبت وزن تایید شده',note:''};
  for(const [operationId,gramsPerPiece] of [['IWM-11111111-1111-4111-8111-111111111111',1],['IWM-22222222-2222-4222-8222-222222222222',2],['IWM-33333333-3333-4333-8333-333333333333',1]]){
   const input={...base,operationId,gramsPerPiece};const response=await route.POST(req(input));assert.equal(response.status,200);const preview=await response.json();assert.ok(preview.previewHash);
   const saved=await route.POST(req({...input,action:'apply',previewHash:preview.previewHash}));assert.equal(saved.status,200);const replay=await route.POST(req({...input,action:'apply',previewHash:preview.previewHash}));assert.equal((await replay.json()).replayed,true);
  }
  assert.deepEqual(sql.prepare('SELECT grams_per_piece,revision FROM injection_weight_standards ORDER BY revision').all().map(r=>[r.grams_per_piece,r.revision]),[[1,1],[2,2],[1,3]]);
 }finally{sql.close();}
});
test('manual entry revalidates session and persisted role, and requires notes acknowledgement without partial writes',async()=>{
 const {sql,db}=fixture();try{const route=await load(db,owner),input={mode:'manual',action:'preview',operationId:'IWM-44444444-4444-4444-8444-444444444444',partCode:'ET014',moldCode:'TM01',materialId:'MAT',materialName:'ABS',gramsPerPiece:1.25,effectiveDate:'1405/08/01',reason:'ثبت وزن تایید شده',note:'اندازه از نمونه بررسی شود'};
  let response=await route.POST(req(input));assert.equal(response.status,200);const preview=await response.json();assert.equal(preview.warnings.length,1);
  assert.equal((await route.POST(req({...input,action:'apply',previewHash:preview.previewHash}))).status,409);
  sql.prepare("INSERT INTO app_sessions(id,user_id,expires_at) VALUES('SESSION-U','OWNER-T','2999-01-01 00:00:00')").run();
  assert.equal((await route.POST(req({...input,action:'apply',previewHash:preview.previewHash,acknowledgeNotes:true},{cookie:'bpa_session=SESSION-U'}))).status,409);
  sql.prepare("UPDATE role_permissions SET can_edit=0 WHERE id='R-MASTER'").run();
  assert.equal((await route.GET(new Request('http://localhost/api/injection-weight-standards',{headers:{cookie:'bpa_session=SESSION-T'}}))).status,403);
  assert.equal((await route.POST(req({...input,action:'apply',previewHash:preview.previewHash,acknowledgeNotes:true}))).status,403);
  assert.equal(sql.prepare('SELECT COUNT(*) n FROM injection_weight_standards').get().n,0);assert.equal(sql.prepare('SELECT COUNT(*) n FROM injection_weight_batches').get().n,0);
 }finally{sql.close();}
});
test('manual entry rejects a mismatched or inactive selected material identity',async()=>{
 const {sql,db}=fixture();try{const route=await load(db,owner);sql.prepare("INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES('MAT2','RAW-T2','ABS درجه دوم','کیلوگرم')").run();
  const input={mode:'manual',action:'preview',operationId:'IWM-55555555-5555-4555-8555-555555555555',partCode:'ET014',moldCode:'TM01',materialId:'MAT2',materialName:'ABS درجه دوم',gramsPerPiece:1,effectiveDate:'1405/08/01',reason:'ثبت وزن تایید شده',note:''};
  assert.equal((await route.POST(req({...input,materialName:'ABS'}))).status,400);
  let response=await route.POST(req(input));assert.equal(response.status,200);const preview=await response.json();assert.equal(preview.rows[0].materialId,'MAT2');
  sql.prepare("UPDATE inventory_catalog SET is_active=0 WHERE id='MAT2'").run();response=await route.POST(req({...input,action:'apply',previewHash:preview.previewHash}));assert.ok([400,409].includes(response.status));assert.equal(sql.prepare('SELECT COUNT(*) n FROM injection_weight_standards').get().n,0);
 }finally{sql.close();}
});
test('manual reference immediately feeds shortage estimation without inventing production or moving inventory',async()=>{
 const {sql,db}=fixture();try{const route=await load(db,owner);sql.prepare("UPDATE inventory_items SET current_qty=0 WHERE id='S'").run();
  const beforeStock=JSON.stringify(sql.prepare('SELECT id,current_qty FROM inventory_items ORDER BY id').all()),beforeMoves=sql.prepare('SELECT COUNT(*) n FROM inventory_movements').get().n;
  const input={mode:'manual',action:'preview',operationId:'IWM-66666666-6666-4666-8666-666666666666',partCode:'ET014',moldCode:'TM01',materialId:'MAT',materialName:'ABS',gramsPerPiece:2.5,effectiveDate:'1405/08/01',reason:'ثبت وزن تایید شده',note:''};
  const preview=await (await route.POST(req(input))).json();assert.ok(preview.previewHash);const saved=await route.POST(req({...input,action:'apply',previewHash:preview.previewHash}));assert.equal(saved.status,200,await saved.clone().text());
  const p=await productionSupplyProjection(db,{stockScope:'all-active'}),rows=await readInjectionMaterialEstimates(db,p,await readInjectionEligibility(db),reservationStock);
  assert.equal(rows[0].sourceKind,'approved-standard');assert.equal(rows[0].requiredKg,.2);assert.equal(sql.prepare('SELECT COUNT(*) n FROM workflow_records').get().n,0);assert.equal(sql.prepare('SELECT COUNT(*) n FROM injection_output_receipts').get().n,0);
  assert.equal(JSON.stringify(sql.prepare('SELECT id,current_qty FROM inventory_items ORDER BY id').all()),beforeStock);assert.equal(sql.prepare('SELECT COUNT(*) n FROM inventory_movements').get().n,beforeMoves);
 }finally{sql.close();}
});
test('manual save fences role revocation at commit and rejects a reused operation id with different values',async()=>{
 const {sql,db}=fixture();try{const route=await load(db,owner),input={mode:'manual',action:'preview',operationId:'IWM-77777777-7777-4777-8777-777777777777',partCode:'ET014',moldCode:'TM01',materialId:'MAT',materialName:'ABS',gramsPerPiece:2,effectiveDate:'1405/08/01',reason:'ثبت وزن تایید شده',note:''};
  const preview=await (await route.POST(req(input))).json();assert.ok(preview.previewHash);const original=db.batch.bind(db);let injected=false;
  db.batch=async statements=>{if(!injected){injected=true;sql.prepare("UPDATE role_permissions SET can_edit=0 WHERE id='R-MASTER'").run();}return original(statements);};
  let response=await route.POST(req({...input,action:'apply',previewHash:preview.previewHash}));assert.equal(response.status,409);assert.equal(sql.prepare('SELECT COUNT(*) n FROM injection_weight_standards').get().n,0);assert.equal(sql.prepare("SELECT COUNT(*) n FROM audit_events WHERE area='injection-weight-standards'").get().n,0);
  db.batch=original;sql.prepare("UPDATE role_permissions SET can_edit=1 WHERE id='R-MASTER'").run();const valid=await (await route.POST(req(input))).json();assert.ok(valid.previewHash);response=await route.POST(req({...input,action:'apply',previewHash:valid.previewHash}));assert.equal(response.status,200);
  response=await route.POST(req({...input,gramsPerPiece:3}));assert.equal(response.status,409);assert.equal(sql.prepare('SELECT COUNT(*) n FROM injection_weight_standards').get().n,1);
 }finally{sql.close();}
});
test('API hashes actual workbook bytes, denies forged manifest, and applies/replays once for owner',async()=>{
 const {sql,db}=fixture();try{
  let route=await load(db,null),response=await route.POST(req(input));assert.equal(response.status,401);
  route=await load(db,{...owner,permissions:[]});response=await route.POST(req(input));assert.equal(response.status,403);
  route=await load(db,owner);response=await route.POST(req(input));assert.equal(response.status,200,await response.clone().text());const preview=await response.json();
  assert.equal(preview.rows.length,17);assert.match(preview.sourceSha256,/^[a-f0-9]{64}$/);assert.doesNotMatch(JSON.stringify(preview),/SESSION-T/);
  for(const payload of [{...input,rows:[{partCode:'ET014',gramsPerPiece:999}]},{...input,sourceSha256:'a'.repeat(64)},{...input,workbookBase64:'ZmFrZQ=='},{...input,workbookBase64:workbook(sheet=>{sheet.D7={t:'n',v:2,f:'1+1'};})},{...input,workbookBase64:workbook(sheet=>{sheet.A8={t:'s',v:'ES010'};})}])assert.equal((await route.POST(req(payload))).status,400);
  assert.equal((await route.POST(req(input,{'origin':'https://evil.example'}))).status,403);
  assert.equal((await route.POST(req(input,{'content-type':'text/plain'}))).status,415);
  response=await route.POST(req({...input,action:'apply',previewHash:preview.previewHash,workbookBase64:workbook(sheet=>{sheet.D7={t:'n',v:3};})}));assert.equal(response.status,409);
  response=await route.POST(req({...input,action:'apply',previewHash:preview.previewHash}));assert.equal(response.status,200,await response.clone().text());
  response=await route.POST(req({...input,action:'apply',previewHash:preview.previewHash}));assert.equal((await response.json()).replayed,true);
  response=await route.POST(req(input));assert.equal((await response.json()).replayed,true);
  assert.equal(sql.prepare('SELECT COUNT(*) n FROM injection_weight_standards').get().n,17);
  assert.doesNotMatch(sql.prepare("SELECT after_data FROM audit_events WHERE area='injection-weight-standards'").get().after_data,/SESSION-T/);
 }finally{sql.close();}
});
test('compressed workbook is accepted but forged ZIP inflated length is rejected',async()=>{
 const {sql,db}=fixture();try{
  const route=await load(db,owner),compressed=workbook(null,true);
  assert.equal((await route.POST(req({...input,workbookBase64:compressed}))).status,200);
  const bytes=Buffer.from(compressed,'base64');let at=bytes.indexOf(Buffer.from([0x50,0x4b,0x01,0x02]));assert.ok(at>=0);
  assert.equal(bytes.readUInt16LE(at+10),8);bytes.writeUInt32LE(1,at+24);
  assert.equal((await route.POST(req({...input,workbookBase64:bytes.toString('base64')}))).status,400);
 }finally{sql.close();}
});
test('re-preparing identical workbook results in one batch and one revision per part',async()=>{
 const {sql,db}=fixture();try{
  const route=await load(db,owner),a=await (await route.POST(req(input))).json(),b=await (await route.POST(req(input))).json();
  assert.equal(a.previewHash,b.previewHash);
  const first=await route.POST(req({...input,action:'apply',previewHash:a.previewHash}));assert.equal(first.status,200);
  const second=await route.POST(req({...input,action:'apply',previewHash:b.previewHash}));assert.equal(second.status,200);assert.equal((await second.json()).replayed,true);
  assert.equal(sql.prepare('SELECT COUNT(*) n FROM injection_weight_batches').get().n,1);assert.equal(sql.prepare('SELECT COUNT(*) n FROM injection_weight_standards').get().n,17);
 }finally{sql.close();}
});
test('two competing applies of the same workbook commit only one batch',async()=>{
 const {sql,db}=fixture();try{
  const route=await load(db,owner),preview=await (await route.POST(req(input))).json();
  const payload={...input,action:'apply',previewHash:preview.previewHash},original=db.batch.bind(db);let competing;
  db.batch=async statements=>{if(!competing)competing=route.POST(req(payload));if(competing instanceof Promise){const pending=competing;competing='running';competing=await pending;}return original(statements);};
  const result=await route.POST(req(payload));assert.equal(result.status,200,await result.clone().text());assert.equal(competing.status,200);
  assert.equal(sql.prepare('SELECT COUNT(*) n FROM injection_weight_batches').get().n,1);assert.equal(sql.prepare('SELECT COUNT(*) n FROM injection_weight_standards').get().n,17);
 }finally{sql.close();}
});

test('owner workbook note requires acknowledgement and is preserved in revision and audit',async()=>{
 const {sql,db}=fixture();try{
  const route=await load(db,owner),payload={...input,workbookBase64:workbook(sheet=>{sheet.F7={t:'s',v:'پیش از تولید کنترل شود'};})};
  let response=await route.POST(req(payload));assert.equal(response.status,200);const preview=await response.json();assert.equal(preview.rows[0].note,'پیش از تولید کنترل شود');assert.equal(preview.warnings.length,1);
  response=await route.POST(req({...payload,action:'apply',previewHash:preview.previewHash}));assert.equal(response.status,409);assert.equal(sql.prepare('SELECT COUNT(*) n FROM injection_weight_standards').get().n,0);
  response=await route.POST(req({...payload,action:'apply',previewHash:preview.previewHash,acknowledgeNotes:true}));assert.equal(response.status,200,await response.clone().text());
  assert.equal(sql.prepare("SELECT note FROM injection_weight_standards WHERE note<>''").get().note,'پیش از تولید کنترل شود');
  const after=JSON.parse(sql.prepare("SELECT after_data FROM audit_events WHERE area='injection-weight-standards'").get().after_data);assert.equal(after.notesAcknowledged,true);assert.equal(after.rows.filter(row=>row.note)[0].note,'پیش از تولید کنترل شود');
 }finally{sql.close();}
});
