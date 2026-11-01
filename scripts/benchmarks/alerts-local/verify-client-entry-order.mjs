// Fresh native-browser imports before hydration expose chunk initializer cycles.
// This loads actual public code; it never renders private UI or forwards APIs.
import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
const [origin,sessionFile,manifestFile,output]=process.argv.slice(2),url=new URL(origin);
if(url.protocol!=='http:'||url.hostname!=='127.0.0.1'||url.pathname!=='/')throw Error('LOCAL_ORIGIN_REQUIRED');
const credentials=JSON.parse(await fs.readFile(sessionFile,'utf8')),manifest=JSON.parse(await fs.readFile(manifestFile,'utf8'));
const targets=[['support',Object.values(manifest).find(chunk=>chunk.name==='initial-local-support')?.file,null],['management',manifest['app/components/workspaces/ManagementReportsView.tsx']?.file,'ManagementReportsView'],['audit',manifest['app/components/AuditReport.tsx']?.file,'AuditReport'],['page',manifest['app/page.tsx']?.file,'default']];
for(const [,file]of targets)if(!/^_next\/static\/chunks\/[A-Za-z0-9_.-]+\.js$/.test(file||''))throw Error('PUBLIC_ENTRY_MISSING');
const {chromium}=await import(pathToFileURL(join(process.env.USERPROFILE,'.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs')).href);
const browser=await chromium.launch({channel:'msedge',headless:true,args:['--host-resolver-rules=MAP * 127.0.0.1, EXCLUDE localhost','--disable-background-networking']}),checks=[];
try{
 for(const [name,file,componentExport]of targets){
  const context=await browser.newContext({serviceWorkers:'block'});
  await context.addCookies([{name:'bpa_migration',value:credentials.gate,url:origin,httpOnly:true}]);
  const page=await context.newPage(),api=[],errors=[];
  page.on('pageerror',error=>errors.push(error.message));page.on('request',request=>{const path=new URL(request.url()).pathname;if(path.startsWith('/api/'))api.push(path);});
  await page.route('**/api/**',route=>route.abort('blockedbyclient'));
  await page.route('**/__local_blank_entry_order.html',route=>route.fulfill({status:200,contentType:'text/html',body:'<!doctype html><html><body>Public module order check</body></html>'}));
  await page.goto(origin+'/__local_blank_entry_order.html');
  const result=await page.evaluate(async({target,componentExport})=>{try{const module=await import(target);return{ok:true,exports:Object.keys(module),componentType:componentExport?typeof module[componentExport]:null};}catch(error){return{ok:false,error:String(error),stack:error.stack};}},{target:origin+'/'+file,componentExport});
  checks.push({name,file,componentExport,result,api,errors});await context.close();
 }
}finally{await browser.close();await fs.writeFile(output,JSON.stringify({localOnly:true,codeOnly:true,beforeHydration:true,checks},null,2)+'\n',{flag:'wx'});}
console.log(JSON.stringify(checks.map(({name,result,api,errors})=>({name,ok:result.ok,error:result.error,api,errors}))));
for(const check of checks){assert.ok(check.result.ok,check.name+': '+check.result.error);assert.deepEqual(check.api,[]);assert.deepEqual(check.errors,[]);if(check.componentExport)assert.equal(check.result.componentType,'function');}
