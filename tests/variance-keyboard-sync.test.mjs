import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import vm from 'node:vm';import ts from 'typescript';
import {tableSearchText} from '../app/lib/ui-feedback.mjs';
const testFile=new URL('./consumption-variance.browser.test.mjs',import.meta.url);
const source=ts.createSourceFile('test.mjs',fs.readFileSync(testFile,'utf8'),ts.ScriptTarget.Latest,true,ts.ScriptKind.JS);
let predicate;
const visit=node=>{
 if(ts.isCallExpression(node)&&node.expression.getText(source)==='test'&&node.arguments[0]?.text==='keyboard active options scroll into the visible long-list viewport'){
  const find=child=>{if(ts.isCallExpression(child)&&ts.isPropertyAccessExpression(child.expression)&&child.expression.name.text==='waitForFunction')predicate=child.arguments[0].getText(source);ts.forEachChild(child,find);};find(node.arguments.at(-1));
 }
 ts.forEachChild(node,visit);
};visit(source);assert.ok(predicate,'real keyboard wait predicate must exist');
function ready({busy='false',count=49,requests=0,responses=[],error=false}={}){
 const list={getAttribute:name=>name==='aria-busy'?busy:null,querySelectorAll:()=>Array.from({length:count})};
 const document={querySelector:selector=>selector==='[role=listbox]'?list:selector.includes('role=alert')&&error?{}:null};
 return vm.runInNewContext('('+predicate+')()',{document,window:{varianceOrderSearches:Array(requests).fill('synthetic-query'),varianceOrderSearchResponses:responses}});
}
const completed={requestIndex:1,ok:true,status:200,count:50};
test('keyboard readiness rejects the initial not-busy list before any response',()=>assert.equal(ready(),false));
test('keyboard readiness rejects a started but unsettled search even if not-busy is stale',()=>assert.equal(ready({requests:1}),false));
test('keyboard readiness rejects response completion until matching DOM is rendered',()=>assert.equal(ready({requests:1,responses:[completed],count:49}),false));
test('keyboard readiness accepts the first successful response and complete matching DOM',()=>assert.equal(ready({requests:1,responses:[completed],count:50}),true));
test('keyboard readiness rejects an unsettled busy render',()=>assert.equal(ready({requests:1,responses:[completed],count:50,busy:'true'}),false));
test('keyboard readiness fails on the first failed response instead of accepting stale options',()=>assert.throws(()=>ready({requests:1,responses:[{requestIndex:1,ok:false,status:503,count:0}],count:50,error:true}),/first.*search.*failed/i));
test('keyboard readiness cannot replace a failed first response with a retry success',()=>assert.throws(()=>ready({requests:2,responses:[{requestIndex:1,ok:false,status:503,count:0},{...completed,requestIndex:2}],count:50}),/first.*search.*failed/i));
function loadFixture(search){
 const file=new URL('./fixtures/consumption-variance-harness.tsx',import.meta.url),text=fs.readFileSync(file,'utf8'),tree=ts.createSourceFile('fixture.tsx',text,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
 // Execute the real fixture data/fetch code; exclude only imports and the React
 // mount expression so the existing synthetic API runs without a browser DOM.
 const body=tree.statements.filter(node=>!ts.isImportDeclaration(node)&&!node.getText(tree).startsWith('createRoot(')).map(node=>node.getText(tree)).join('\n');
 const js=ts.transpileModule(body,{compilerOptions:{module:ts.ModuleKind.None,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}}).outputText;
 const window={},context={window,location:{hostname:'127.0.0.1',origin:'http://127.0.0.1',search},URL,URLSearchParams,Response,setTimeout,tableSearchText};vm.runInNewContext(js,context);return window;
}
test('real fixture records no success until its first synthetic response is complete',async()=>{
 const fixture=loadFixture('?long');const pending=fixture.fetch('/api/consumption-variance?ordersOnly=1&outputOnly=1');
 assert.equal(fixture.varianceOrderSearches.length,1);assert.equal((fixture.varianceOrderSearchResponses||[]).length,0);
 const response=await pending,body=await response.json();assert.equal(response.status,200);assert.equal(body.orders.length,50);
 assert.equal((fixture.varianceOrderSearchResponses||[]).length,1);assert.deepEqual(JSON.parse(JSON.stringify(fixture.varianceOrderSearchResponses[0])),completed);
});
test('real fixture records its first search failure truthfully without retry',async()=>{
 const fixture=loadFixture('?long&searchErrorOnce');const response=await fixture.fetch('/api/consumption-variance?ordersOnly=1&outputOnly=1');assert.equal(response.status,503);
 assert.equal(fixture.varianceOrderSearches.length,1);assert.equal((fixture.varianceOrderSearchResponses||[]).length,1);assert.deepEqual(JSON.parse(JSON.stringify(fixture.varianceOrderSearchResponses[0])),{requestIndex:1,ok:false,status:503,count:0});
});
