import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import ts from 'typescript';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';

const require=createRequire(import.meta.url),exports={};
const source=readFileSync(new URL('../app/components/CollectionFilterStatus.tsx',import.meta.url),'utf8');
new Function('require','exports',ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX}}).outputText)(require,exports);
const render=props=>renderToStaticMarkup(React.createElement(exports.CollectionFilterStatus,{resultCount:12,loadedCount:55,recordLabel:'مساعده',active:false,onClear:()=>{},...props}));

test('filter status names matching and loaded records without claiming all matches are displayed',()=>{
  const html=render({active:true});
  assert.match(html,/۱۲ نتیجه از ۵۵ مساعده بارگذاری‌شده/);
  assert.match(html,/role="status"/);
  assert.match(html,/فیلتر فعال است/);
  assert.doesNotMatch(html,/disabled/);
  assert.match(html,/type="button"/);
});

test('default filters keep a discoverable disabled reset and no active announcement',()=>{
  const html=render({resultCount:0,loadedCount:0,recordLabel:'درخواست'});
  assert.match(html,/۰ نتیجه از ۰ درخواست بارگذاری‌شده/);
  assert.match(html,/<button[^>]+disabled=""/);
  assert.doesNotMatch(html,/فیلتر فعال است/);
});

test('summary can accompany an existing reset without adding a duplicate button',()=>{
  const html=render({onClear:undefined,active:true});
  assert.match(html,/فیلتر فعال است/);
  assert.doesNotMatch(html,/<button/);
});
