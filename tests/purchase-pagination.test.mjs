import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import {createRequire} from 'node:module';import {pathToFileURL} from 'node:url';
async function fixtureApi(){
 const file=new URL('./purchase-actual-api.test.mjs',import.meta.url);
 let source=fs.readFileSync(file,'utf8').split("\ntest(")[0];
 source=source.replace("const root=new URL('../',import.meta.url)",`const root=new URL(${JSON.stringify(new URL('../',import.meta.url).href)})`).replace(/from (['"])(\.\.?\/[^'"]+)\1/g,(_,q,p)=>'from '+JSON.stringify(new URL(p,file).href)).replace("from 'typescript'",'from '+JSON.stringify(pathToFileURL(createRequire(import.meta.url).resolve('typescript')).href));
 return import('data:text/javascript;base64,'+Buffer.from(source+'\nexport {api,fixture};export const sql=()=>db;export const setActor=value=>{actor=value;};').toString('base64'));
}
test('purchase detail pages return complete authorized rows and all old pages remain reachable',async()=>{
 const f=await fixtureApi();f.fixture();const db=f.sql();
 try{
  for(let i=0;i<7;i++)db.prepare("INSERT INTO purchase_requests(id,request_no,status,subject,items,attachment_data,requested_by_user_id,requested_by_name) VALUES(?,?,'pending','synthetic',?,'data:text/plain;base64,QQ==','usr-milad-zamani','synthetic')").run('PAGE-'+i,'PAGE-'+i,JSON.stringify([{itemName:'قطعه',attachmentData:'data:text/plain;base64,QQ=='}]));
  let ids=[];for(let page=1;page<=3;page++){const r=await f.api.GET(new Request('http://test.invalid/api/purchase-requests?detailPage=1&pageSize=3&page='+page));assert.equal(r.status,200,await r.clone().text());const data=await r.json();assert.ok(data.requests.length<=3);assert.ok(data.requests.every(row=>'items' in row && !('attachmentData' in row) && !JSON.stringify(row.items).includes('data:text/plain')));assert.equal(data.pagination.hasMore,page<3);ids.push(...data.requests.map(row=>row.id));}
  assert.equal(new Set(ids).size,7);
  const detail=await f.api.GET(new Request('http://test.invalid/api/purchase-requests?requestId='+encodeURIComponent(ids[0])));
  assert.equal(detail.status,200,await detail.clone().text());
  const detailed=(await detail.json()).requests[0];
  assert.equal(detailed.attachmentData,'data:text/plain;base64,QQ==');
  f.setActor({id:'OTHER',roleTitle:'operator',accessResolved:true,permissions:[]});globalThis.__shortagePurchase.allow=(v,a)=>!['edit','approve'].includes(a);
  const before=db.prepare('SELECT total_changes() AS n').get().n,denied=await f.api.GET(new Request('http://test.invalid/api/purchase-requests?detailPage=1&pageSize=3'));assert.equal(denied.status,403);assert.equal(db.prepare('SELECT total_changes() AS n').get().n,before);
  f.setActor({id:'OTHER',roleTitle:'operator',accessResolved:true,permissions:[{viewId:'purchase',canView:1}]});const r=await f.api.GET(new Request('http://test.invalid/api/purchase-requests?detailPage=1&pageSize=3'));assert.equal(r.status,200);assert.equal((await r.json()).requests.length,0);
 }finally{db.close();}
});

test('purchase workspace pages stay separate from shared purchase consumers and remove its deadline',()=>{
 const source=fs.readFileSync(new URL('../app/page.tsx',import.meta.url),'utf8');
 assert.match(source,/purchaseListOwner===currentUser.id/);assert.match(source,/setPurchaseListRequests/);assert.match(source,/detailPage: "1"/);
 assert.match(source,/if\(view === "purchase"\)/);
 assert.match(source,/onLoadMore=\{/);
 const purchase=fs.readFileSync(new URL('../app/components/workspaces/PurchaseView.tsx',import.meta.url),'utf8');assert.match(purchase,/hasMore/);assert.match(purchase,/دریافت صفحهٔ بعد/);
});

import ts from 'typescript';import vm from 'node:vm';
test('focused purchase overlay belongs to the current account before any effect runs',()=>{
 const source=fs.readFileSync(new URL('../app/page.tsx',import.meta.url),'utf8'),ast=ts.createSourceFile('page.tsx',source,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX),wanted=new Set(['ownedFocusedPurchase','purchaseRequestsForView','purchaseHistoryForView']),parts=[];
 function visit(node){if(ts.isVariableDeclaration(node)&&ts.isIdentifier(node.name)&&wanted.has(node.name.text))parts.push('const '+node.getText(ast)+';');ts.forEachChild(node,visit);}visit(ast);assert.equal(parts.length,3);
 for(const owner of ['old-account','current-account']){
 const context={currentUser:{id:'current-account'},focusedPurchase:{owner,request:{id:'focused'},history:[{id:'private-history'}]},ownedPurchaseListRequests:[{id:'list'}],ownedPurchaseListHistory:[]};
 vm.runInNewContext(parts.join('\n')+';globalThis.result={requests:purchaseRequestsForView,history:purchaseHistoryForView}',context);
 assert.equal(context.result.requests.some(row=>row.id==='focused'),owner==='current-account');assert.equal(context.result.history.length,owner==='current-account'?1:0);
 }
 assert.match(source,/purchaseFocusAttempt,currentUser\?\.id/);
});
