import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import ts from 'typescript';
import * as XLSX from 'xlsx';
import {setup} from './helpers/production-supply-db.mjs';
import {injectionMoldCatalog} from '../app/lib/injection-mold-catalog.mjs';
import {weightWorkbookParts} from '../app/lib/injection-weight-workbook.mjs';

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
 for(const module of ['injection-weight-standards','injection-weight-file'])text=text.replace(`'../../lib/${module}.mjs'`,JSON.stringify(new URL(`../app/lib/${module}.mjs`,import.meta.url).href));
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
