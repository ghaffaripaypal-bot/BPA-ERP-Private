import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import ts from 'typescript';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';

const sourceUrl=new URL('../app/components/SortableTable.tsx',import.meta.url);
function loadTs(url){
 const localRequire=createRequire(url),exports={};
 const require=name=>name==='./useWorkbookRows'?loadTs(new URL('./useWorkbookRows.ts',url)):localRequire(name);
 new Function('require','exports',ts.transpileModule(readFileSync(url,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX}}).outputText)(require,exports);
 return exports;
}
const exports=loadTs(sourceUrl);
const h=React.createElement;
const records=Array.from({length:100},(_,index)=>({id:index+1,date:new Date(Date.UTC(2026,0,index+1)).toISOString().slice(0,10)}));
function render({rowLimit,mode}={}){
  return renderToStaticMarkup(h(exports.SortableTable,{rowLimit},
    mode==='headless'?null:h('thead',null,h('tr',null,h('th',null,mode==='controlled'?h('button',null,'تاریخ'):'تاریخ'),h('th',null,'شرح'))),
    h('tbody',null,records.map(row=>h('tr',{key:row.id,'data-record':row.id},h('td',null,row.date),
      h('td',mode==='grouped'?{colSpan:2}:null,mode==='editable'?h('input',{defaultValue:String(row.id)}):String(row.id)))))));
}
const displayed=html=>[...html.matchAll(/data-record="(\d+)"/g)].map(match=>Number(match[1]));

test('initial date ordering sorts all 100 records before displaying the first 50',()=>{
  const html=render({rowLimit:50}),ids=displayed(html);
  assert.equal(ids.length,50);
  assert.deepEqual(ids,Array.from({length:50},(_,index)=>100-index));
  assert.doesNotMatch(html,/rowLimit|rowlimit/);
});

test('omitting the limit keeps every record and increasing it reveals the next globally sorted rows',()=>{
  assert.equal(displayed(render()).length,100);
  assert.deepEqual(displayed(render({rowLimit:75})),Array.from({length:75},(_,index)=>100-index));
  assert.deepEqual(displayed(render({rowLimit:0})),[]);
});

test('editable, grouped, controlled and headless tables preserve source order while applying the display limit',()=>{
  for(const mode of ['editable','grouped','controlled','headless']){
    const html=render({rowLimit:50,mode});
    assert.deepEqual(displayed(html),Array.from({length:50},(_,index)=>index+1),mode);
    assert.doesNotMatch(html,/table-sort-controls/);
    assert.equal(displayed(render({mode})).length,100);
  }
});
