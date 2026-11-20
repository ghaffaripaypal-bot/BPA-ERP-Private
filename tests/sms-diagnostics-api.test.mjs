import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import ts from 'typescript';
import {createRequire} from 'node:module';
const require=createRequire(new URL('../app/api/purchase-requests/route.ts',import.meta.url));
let user,approve=true,dbCalls=0;
const settings={SMS_RELAY_URL:'https://relay.example/private-path?key=secret',SMS_RELAY_SECRET:'private-signing-key'};
const module={exports:{}};
const source=fs.readFileSync(new URL('../app/api/purchase-requests/route.ts',import.meta.url),'utf8');
const auth={requireSessionUser:async()=>{if(!user)throw Error('AUTH_REQUIRED');return user;},requireRolePermission:async()=>{},hasRolePermission:async()=>approve};
new Function('require','module','exports',ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText)(name=>{
 if(name==='cloudflare:workers')return {env:settings};
 if(name==='../../../db/auth')return auth;
 if(name==='../../../db/runtime-schema')return {getRuntimeD1:()=>{dbCalls++;throw Error('Diagnostic must not initialize or write schema');},RUNTIME_SCHEMA_MISSING:'RUNTIME_SCHEMA_MISSING',runtimeSchemaErrorMessage:(_e,fallback)=>fallback};
 if(name==='../../../db')return {getD1:()=>{dbCalls++;throw Error('Diagnostic must not initialize or write schema');}};
 if(name==='../../../db/sms')return {sendWorkflowSms:()=>assert.fail('Must not send SMS'),workflowSmsDateTime:()=>''};
 if(name==='../../../db/files')return {storePrivateAttachment:()=>assert.fail('Must not save file')};
 if(name==='../../../db/purchase-access')return {purchaseReadScope:()=>assert.fail('Must not load orders')};
 return require(name);
},module,module.exports);
const request=()=>new Request('https://erp.evotecmed.com/api/purchase-requests?smsDiagnostics=1');
test('SMS diagnostic denies anonymous and other accounts before accessing relay or database',async()=>{
 user=null;assert.equal((await module.exports.GET(request())).status,401);
 user={id:'usr-abdoli'};assert.equal((await module.exports.GET(request())).status,403);
 user={id:'usr-milad-zamani'};approve=false;assert.equal((await module.exports.GET(request())).status,403);assert.equal(dbCalls,0);
});
test('authorized diagnostic makes one preflight and no database write or SMS send',async()=>{
 user={id:'usr-milad-zamani'};approve=true;
 const previous=globalThis.fetch;let calls=0;
 globalThis.fetch=async(_url,init)=>{calls++;assert.equal(init.method,'OPTIONS');return new Response(null,{status:204,headers:{'Access-Control-Allow-Origin':'https://erp.evotecmed.com','Access-Control-Allow-Methods':'POST, OPTIONS','Access-Control-Allow-Headers':'content-type,x-bpa-timestamp,x-bpa-signature'}});};
 try{const r=await module.exports.GET(request());assert.equal(r.status,200);const data=await r.json();assert.equal(data.ready,true);assert.equal(data.host,'relay.example');assert.equal(calls,1);assert.equal(dbCalls,0);assert.match(r.headers.get('cache-control'),/private, no-store/);assert.doesNotMatch(JSON.stringify(data),/private-path|signing-key|key=secret/);}finally{globalThis.fetch=previous;}
});
