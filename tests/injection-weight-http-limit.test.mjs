import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {pathToFileURL} from 'node:url';
import {readFileSync,readdirSync} from 'node:fs';
import ts from 'typescript';
import * as XLSX from 'xlsx';
import {weightWorkbookParts} from '../app/lib/injection-weight-workbook.mjs';
import {injectionMoldCatalog} from '../app/lib/injection-mold-catalog.mjs';

test('host limits the workbook endpoint before buffering both declared and chunked oversized bodies',async t=>{
 const {createHost}=await import(process.env.BPA_WEIGHT_HTTP_HOST?pathToFileURL(process.env.BPA_WEIGHT_HTTP_HOST).href:new URL('../deployment/node-host/http.mjs',import.meta.url).href);
 let calls=0;const route={POST:async request=>{calls++;return Response.json({length:(await request.arrayBuffer()).byteLength});}};
 const server=createHost({routes:{'/api/injection-weight-standards':route,'/api/other':route},publicDirectory:'.',origin:'http://localhost',environment:'liara-production',logger:{error(){}}});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(()=>new Promise(resolve=>server.close(resolve)));
 const port=server.address().port,send=(path,body,headers={})=>new Promise((resolve,reject)=>{
  const request=http.request({host:'127.0.0.1',port,path,method:'POST',headers},response=>{response.resume();response.on('end',()=>resolve(response.statusCode));});
  request.on('error',reject);if(body)request.end(body);else request.end();
 });
 assert.equal(await send('/api/injection-weight-standards',Buffer.from('{}'),{'content-length':'2'}),200);
 assert.equal(await send('/api/injection-weight-standards?preview=1',Buffer.alloc(1400000),{'transfer-encoding':'chunked'}),200);
 assert.equal(await send('/api/injection-weight-standards',Buffer.alloc(1400001),{'content-length':'1400001'}),413);
 assert.equal(await send('/api/injection-weight-standards',Buffer.alloc(1400001),{'transfer-encoding':'chunked'}),413);
 assert.equal(await send('/api/other',Buffer.alloc(1400001)),200);
 const early=await new Promise((resolve,reject)=>{const request=http.request({host:'127.0.0.1',port,path:'/api/injection-weight-standards',method:'POST',headers:{'content-length':'99999999'}},response=>{response.resume();response.on('end',()=>{resolve(response.statusCode);request.destroy();});});request.on('error',reject);request.flushHeaders();});
 assert.equal(early,413);assert.equal(calls,3);
});

test('HTTP host sends a real workbook through the real route and production SQLite adapter',{skip:!process.env.BPA_WEIGHT_SQLITE_BINDING},async t=>{
 const {createHost}=await import(process.env.BPA_WEIGHT_HTTP_HOST?pathToFileURL(process.env.BPA_WEIGHT_HTTP_HOST).href:new URL('../deployment/node-host/http.mjs',import.meta.url).href);
 const {SqliteBinding}=await import(pathToFileURL(process.env.BPA_WEIGHT_SQLITE_BINDING).href),db=new SqliteBinding(':memory:');t.after(()=>db.close());
 for(const f of readdirSync(new URL('../drizzle/',import.meta.url)).filter(f=>/^\d{4}_.+\.sql$/.test(f)).sort())await db.exec(readFileSync(new URL('../drizzle/'+f,import.meta.url),'utf8'));
 await db.exec(`INSERT INTO factory_users(id,username,display_name,role_title,is_active) VALUES('OWNER-T','test-owner','مالک','ممیز جامع سامانه',1);
  INSERT INTO app_sessions(id,user_id,expires_at) VALUES('SESSION-T','OWNER-T','2999-01-01');
  INSERT OR REPLACE INTO role_permissions(id,role_title,view_id,can_view,can_edit) VALUES('RA','ممیز جامع سامانه','admin',1,1),('RO','ممیز جامع سامانه','admin:system-owner',1,0),('RM','ممیز جامع سامانه','master-definitions',1,1);
  INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES('MAT','MAT','ABS','کیلوگرم');`);
 for(const [code,name] of weightWorkbookParts)await db.prepare('INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES(?,?,?,?)').bind('P-'+code,code,name,'عدد').run();
 for(const code of new Set(weightWorkbookParts.map(row=>row[2]))){const mold=injectionMoldCatalog.find(row=>row.code===code);await db.prepare("INSERT INTO master_definitions(id,category,code,name) VALUES(?,'mold',?,?)").bind('M-'+code,code,mold.name).run();}
 globalThis.__weightHttpDb=db;
 const data=s=>'data:text/javascript;base64,'+Buffer.from(s).toString('base64'),url=new URL('../app/api/injection-weight-standards/route.ts',import.meta.url);
 let source=readFileSync(url,'utf8').replace("'../../../db/runtime-schema'",JSON.stringify(data('export const getRuntimeD1=()=>globalThis.__weightHttpDb'))).replace("'../../../db/auth'",JSON.stringify(data("export const requireSessionUser=async()=>({id:'OWNER-T',roleTitle:'ممیز جامع سامانه',permissions:[{viewId:'admin',canView:1},{viewId:'admin:system-owner',canView:1},{viewId:'master-definitions',canView:1,canEdit:1}]});export const requireRolePermission=async()=>{};")));
 for(const name of ['injection-weight-standards','injection-weight-file','injection-weight-manual'])source=source.replace(`'../../lib/${name}.mjs'`,JSON.stringify(new URL(`../app/lib/${name}.mjs`,import.meta.url).href));
 const route=await import(data(ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText));let invoked=0;
 const server=createHost({routes:{'/api/injection-weight-standards':{POST:async request=>{invoked++;return route.POST(request);}}},publicDirectory:'.',origin:'http://localhost',environment:'liara-production',logger:{error(){}}});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(()=>new Promise(resolve=>server.close(resolve)));const port=server.address().port;
 const send=body=>new Promise((resolve,reject)=>{const request=http.request({host:'127.0.0.1',port,path:'/api/injection-weight-standards',method:'POST',headers:{origin:'http://localhost',cookie:'bpa_session=SESSION-T','content-type':'application/json'}},response=>{const chunks=[];response.on('data',chunk=>chunks.push(chunk));response.on('end',()=>resolve({status:response.statusCode,text:Buffer.concat(chunks).toString()}));});request.on('error',reject);request.end(body);});
 const rows=[[],[],[],[],[],['کد قطعه','نام قطعه','کد قالب','وزن یک قطعه (گرم)','نام و گرید ماده اصلی','توضیحات (اختیاری)'],...weightWorkbookParts.map(([code,name,mold])=>[code,name,mold,2,'ABS',''])],wb=XLSX.utils.book_new();
 XLSX.utils.book_append_sheet(wb,XLSX.utils.aoa_to_sheet(rows),'تکمیل وزن قطعات');
 const payload={action:'preview',sourceName:'fixture.xlsx',workbookBase64:XLSX.write(wb,{type:'base64',bookType:'xlsx',compression:true}),effectiveDate:'1405/08/01',reason:'ثبت وزن آزمایشی'};
 let response=await send(JSON.stringify(payload));assert.equal(response.status,200,response.text);const preview=JSON.parse(response.text);assert.equal(preview.rows.length,17);
 response=await send(JSON.stringify({...payload,action:'apply',previewHash:preview.previewHash}));assert.equal(response.status,200,response.text);
 assert.equal((await db.prepare('SELECT COUNT(*) n FROM injection_weight_standards').first()).n,17);
 response=await send(Buffer.alloc(1_400_001));assert.equal(response.status,413);assert.equal(invoked,2);
});
