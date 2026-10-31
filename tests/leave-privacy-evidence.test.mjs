import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import vm from 'node:vm';
import {existsSync} from 'node:fs';
import {EventEmitter} from 'node:events';
import ts from 'typescript';

const file=new URL('./leave-privacy.browser.test.mjs',import.meta.url),source=await fs.readFile(file,'utf8');
const ast=ts.createSourceFile(file.pathname,source,ts.ScriptTarget.Latest,true,ts.ScriptKind.JS);
const declaration=ast.statements.find(node=>ts.isFunctionDeclaration(node)&&node.name?.text==='open');
assert.ok(declaration,'Exercise the actual browser-test helper');
const canary='PRIVATE_CANARY_DO_NOT_LOG',root=path.resolve('output/leave-privacy-evidence-unit');

for(const [phase,actor,invalidDOM,encodedPath] of [['navigation','rostami',false,false],['wait','rostami',false,false],['wait','constructor',false,false],['wait','rostami',true,false],['wait','rostami',false,true]])test(`open preserves ${phase} failure with ${encodedPath?'encoded source path':invalidDOM?'invalid DOM':actor==='constructor'?'unknown role':'sanitized events'}`,async t=>{
  await fs.mkdir(root,{recursive:true});const directory=await fs.mkdtemp(path.join(root,phase+'-'));
  const previous=process.env.BPA_BROWSER_ARTIFACT_ROOT;process.env.BPA_BROWSER_ARTIFACT_ROOT=directory;
  t.after(()=>{if(previous===undefined)delete process.env.BPA_BROWSER_ARTIFACT_ROOT;else process.env.BPA_BROWSER_ARTIFACT_ROOT=previous;});
  const original=new Error(canary);original.name=phase==='wait'?'TimeoutError':'Error';
  const page=new EventEmitter();page.setDefaultTimeout=()=>{};
  page.url=()=>`http://127.0.0.1:4185/tests/fixtures/payroll-leave.html?personnelId=${canary}`;
  page.evaluate=async()=>invalidDOM?{readyState:canary,rootCount:canary,payrollCount:-1,errorOverlay:canary}:{readyState:'complete',rootCount:1,payrollCount:0,errorOverlay:true};
  page.goto=async()=>{
    const error=new Error(canary);error.stack=`Error: ${canary}\n at render (http://127.0.0.1:4185/app/components/workspaces/PayrollView.tsx?secret=${canary}:12:34)`;
    page.emit('pageerror',error);
    page.emit('console',{type:()=> 'error',text:()=>canary,location:()=>({url:encodedPath?`http://127.0.0.1:4185/app/${canary}%2f..%2fpage.tsx`:`http://127.0.0.1:4185/app/page.tsx?secret=${canary}`,lineNumber:11,columnNumber:3})});
    page.emit('requestfailed',{url:()=>`http://127.0.0.1:4185/api/payroll/${canary}?iban=${canary}`,method:()=> 'POST',resourceType:()=> 'fetch',failure:()=>({errorText:`net::ERR_FAILED ${canary}`})});
    page.emit('response',{status:()=>503,url:()=>`http://127.0.0.1:4185/api/personnel-summary?salary=${canary}`});
    if(phase==='navigation')throw original;return{status:()=>200};
  };
  page.locator=()=>({waitFor:async()=>{throw original;}});
  const open=vm.runInNewContext('('+declaration.getText(ast)+')',{URL,URLSearchParams,process,path,existsSync,setTimeout,clearTimeout,output:directory,base:'http://127.0.0.1:4185',mkdir:fs.mkdir,mkdtemp:fs.mkdtemp,writeFile:fs.writeFile,console});
  await assert.rejects(open({newPage:async()=>page},390,`leaveOnly&privacyCases&actor=${actor}&personnelId=${canary}`),error=>error===original);
  const folders=await fs.readdir(directory);assert.equal(folders.length,1,'A failing open must leave one evidence artifact');
  const text=await fs.readFile(path.join(directory,folders[0],'evidence.json'),'utf8'),evidence=JSON.parse(text);
  assert.equal(text.includes(canary),false);assert.equal(text.includes('rostami'),false);
  assert.equal(evidence.role,actor==='constructor'?'unknown':'manager-2');assert.equal(evidence.width,390);
  assert.equal(evidence.navigation.path,'/tests/fixtures/payroll-leave.html');
  assert.equal(evidence.navigation.status,phase==='navigation'?null:200);
  assert.deepEqual(evidence.document,invalidDOM?{readyState:null,rootCount:null,payrollCount:null,errorOverlay:null}:{readyState:'complete',rootCount:1,payrollCount:0,errorOverlay:true});
  assert.deepEqual(evidence.events.map(event=>event.kind),['pageerror','console','requestfailed','response-error']);
  assert.equal(evidence.events[1].location.path,'/app/page.tsx');
  assert.equal(evidence.events[1].location.lineNumber,11);
  assert.equal(evidence.events[2].path,'/api/payroll/[redacted]');
  assert.equal(evidence.events[3].status,503);
});
