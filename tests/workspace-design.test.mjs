import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import ts from 'typescript';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
const require=createRequire(import.meta.url);
function load(){const exports={};const source=readFileSync(new URL('../app/components/Workspace.tsx',import.meta.url),'utf8');new Function('require','exports',ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX}}).outputText)(require,exports);return exports;}
test('workspace heading keeps one semantic title and optional contextual actions',()=>{
 const {WorkspaceHeading}=load();const html=renderToStaticMarkup(React.createElement(WorkspaceHeading,{title:'ثبت تولید',description:'دستور انتخاب‌شده',meta:'فقط مشاهده'},React.createElement('button',null,'سوابق')));
 assert.equal((html.match(/<h1/g)||[]).length,1);assert.match(html,/<h1>ثبت تولید<\/h1>/);assert.match(html,/دستور انتخاب‌شده/);assert.match(html,/سوابق/);
});
test('busy actions cannot resubmit and notices expose failure without losing context',()=>{
 const {ActionButton,StatusNotice}=load();const html=renderToStaticMarkup(React.createElement(ActionButton,{busy:true,type:'submit',busyLabel:'در حال ثبت'},'ثبت'));
 assert.match(html,/type="submit"/);assert.match(html,/disabled=""/);assert.match(html,/aria-busy="true"/);assert.match(html,/در حال ثبت/);
 assert.match(renderToStaticMarkup(React.createElement(ActionButton,null,'نمایش')),/type="button"/);
 assert.match(renderToStaticMarkup(React.createElement(StatusNotice,{tone:'error'},'ثبت نشد؛ اطلاعات محفوظ است')),/role="alert"/);
});
test('workspace tabs have one keyboard entry and keep manual activation',()=>{
 const {WorkspaceSubnav}=load();const html=renderToStaticMarkup(React.createElement(WorkspaceSubnav,{label:'بخش‌ها',items:[{id:'a',label:'ثبت'},{id:'b',label:'سوابق'}],active:'b',onChange:()=>{}}));
 assert.match(html,/role="tablist"/);assert.equal((html.match(/tabindex="0"/g)||[]).length,1);assert.match(html,/aria-selected="true"[^>]*tabindex="0"/);
});
