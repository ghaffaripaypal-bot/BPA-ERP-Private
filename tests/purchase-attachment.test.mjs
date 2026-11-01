import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createRequire} from 'node:module';
import ts from 'typescript';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';

const require=createRequire(import.meta.url), exports={};
const source=fs.readFileSync(new URL('../app/components/PurchaseAttachment.tsx',import.meta.url),'utf8');
const compiled=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX}}).outputText;
new Function('require','exports',compiled)(require,exports);
const render=props=>renderToStaticMarkup(React.createElement(exports.PurchaseAttachment,props));

test('private purchase attachment has a native authenticated download link before JavaScript runs',()=>{
 const html=render({data:'r2:attachments/purchase/2026/file name.pdf',name:'مشخصات خرید.pdf'});
 assert.match(html,/href="\/api\/files\?key=attachments%2Fpurchase%2F2026%2Ffile\+name.pdf"/);
 assert.match(html,/download="مشخصات خرید.pdf"/);
 assert.match(html,/دریافت فایل/);
 assert.doesNotMatch(html,/<button/);
});
test('legacy attachments remain downloadable; unsafe or missing references never become misleading links',()=>{
 assert.match(render({data:'data:text/plain;base64,VEVTVA==',name:'قدیمی.txt'}),/href="data:text\/plain;base64,VEVTVA=="/);
 assert.match(render({url:'https://example.com/spec.pdf',name:'مشخصات.pdf'}),/rel="noopener noreferrer"/);
 for(const props of [{url:'javascript:alert(1)'},{data:'r2:attachments/chat/private'},{name:'نام تنها.pdf'}]){
  const html=render(props);assert.doesNotMatch(html,/<a\b/);assert.match(html,/فایل قابل دریافت موجود نیست/);
 }
 assert.equal(render({name:''}),'—');
});
