import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import ts from 'typescript';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {qcFormReview,refreshCommittedRecord,COMMITTED_REFRESH_WARNING} from '../app/lib/form-review.mjs';
import {resolveQcTemplate} from '../app/lib/qc-workspace.mjs';

const template={id:'T',stage:'imported',sourceType:'imported',isActive:1,ready:1,governanceStatus:'Official Controlled Current',catalogItemId:'C',items:[{id:'I',criterion:'ظاهر',resultType:'pass_fail',isRequired:1}]};
const form=(changes={})=>({section:'imported',identity:'C',template,operator:'PERSON',supplier:'ثبت‌شده',suppliers:['ثبت‌شده'],received:'100',sampleTotal:'10',healthy:'10',rejected:'0',visits:[{inspectionDate:'1405/07/10',inspectionTime:'09:00',sampleSize:10}],results:[{templateItemId:'I',visitNo:0,status:'pass'}],...changes});

test('QC guide accepts independent healthy/rejected Persian counts and preserves failed criteria',()=>{
  assert.deepEqual(qcFormReview(form({received:'۱۰۰',sampleTotal:'۱۰',healthy:'۸',rejected:'۲',results:[{templateItemId:'I',visitNo:0,status:'fail'}]})),[]);
  assert.ok(qcFormReview(form({results:[{templateItemId:'I',visitNo:0,status:'fail'}]})).some(row=>row.target==='qc-balance'&&row.message.includes('ردشده')));
  for(const rejected of ['-1','1.2','', 'متن'])assert.ok(qcFormReview(form({rejected})).some(row=>row.target==='qc-balance'));
});
test('QC guide explains the entity, controlled template, supplier and draft prerequisites',()=>{
  assert.deepEqual(qcFormReview(form({identity:''})).map(row=>row.target),['qc-identity']);
  const resolved=resolveQcTemplate([{...template,stage:'incoming',ready:0}],{stage:'imported',catalogItemId:'C'});
  assert.equal(resolved.template,null);
  assert.ok(qcFormReview(form({template:resolved.template,templateMessage:resolved.message})).some(row=>row.message===resolved.message));
  assert.ok(qcFormReview(form({supplier:'نامعتبر'})).some(row=>row.target==='qc-identity'));
  assert.deepEqual(qcFormReview(form({section:'in_process',reportStatus:'draft'})),[]);
  assert.ok(qcFormReview(form({section:'in_process',reportStatus:'final'})).some(row=>row.target==='qc-identity'));
  assert.ok(qcFormReview(form({section:'injection',operator:''})).some(row=>row.target==='qc-identity'));
  assert.deepEqual(qcFormReview(form({identity:'source:UNCODED'})),[]);
});
test('each inspection visit needs its own time, sample and required results',()=>{
  const visits=[{inspectionDate:'1405/07/10',inspectionTime:'08:00',sampleSize:4},{inspectionDate:'1405/07/10',inspectionTime:'10:00',sampleSize:6}];
  const results=[0,1].map(visitNo=>({templateItemId:'I',visitNo,status:'pass'}));
  assert.deepEqual(qcFormReview(form({visits,results})),[]);
  assert.ok(qcFormReview(form({visits,results:results.slice(0,1)})).some(row=>row.target==='qc-result-1-I'&&row.message.includes('2')));
  assert.ok(qcFormReview(form({visits:visits.map(row=>({...row,inspectionTime:''})),results})).some(row=>row.target==='qc-visit-0'));
  assert.ok(qcFormReview(form({visits,results,received:'9'})).some(row=>row.target==='qc-visits'));
  assert.ok(qcFormReview(form({visits,results,sampleTotal:'8'})).some(row=>row.target==='qc-sample'));
});
test('injection stops are optional but every added row must be complete and chronological',()=>{
  assert.deepEqual(qcFormReview(form({section:'injection',stops:[{start:'08:00',end:'08:10',reason:'تنظیم'},{start:'09:00',end:'09:15',reason:'تعویض'}]})),[]);
  for(const stops of [[{start:'08:00',end:'07:00',reason:'تنظیم'}],[{start:'08:00',end:'08:10',reason:''}],[{start:'',end:'',reason:''}]])assert.ok(qcFormReview(form({section:'injection',stops})).some(row=>row.target==='qc-stops'));
});

test('QC guidance sends a later-visit error to its own criterion without changing entered results',()=>{
  const visits=[{inspectionDate:'1405/07/10',inspectionTime:'08:00',sampleSize:4},{inspectionDate:'1405/07/10',inspectionTime:'10:00',sampleSize:6}];
  const results=[{templateItemId:'I',visitNo:0,status:'pass'},{templateItemId:'SECOND',visitNo:0,resultValue:'checked',status:'pass'},{templateItemId:'I',visitNo:1,status:'pass'},{templateItemId:'SECOND',visitNo:1,resultValue:'typed note'}];
  const input=form({template:{...template,items:[template.items[0],{id:'SECOND',criterion:'شرح کنترل',resultType:'text',isRequired:1}]},visits,results});
  const before=JSON.stringify(input);
  const issue=qcFormReview(input).find(row=>row.message.includes('نوبت 2'));
  assert.ok(issue);
  assert.equal(issue.target,'qc-result-1-SECOND');
  assert.equal(JSON.stringify(input),before);
});

test('QC guidance targets the later visit with invalid time and retains aggregate sample guidance',()=>{
  const visits=[{inspectionDate:'1405/07/10',inspectionTime:'08:00',sampleSize:4},{inspectionDate:'1405/07/10',inspectionTime:'',sampleSize:6}];
  const results=[0,1].map(visitNo=>({templateItemId:'I',visitNo,status:'pass'}));
  assert.ok(qcFormReview(form({visits,results})).some(row=>row.target==='qc-visit-1'));
  assert.ok(qcFormReview(form({visits:visits.map(row=>({...row,inspectionTime:'08:00'})),results,received:'9'})).some(row=>row.target==='qc-visits'));
});
test('module scrap guidance uses the existing BOM identities',()=>{
  const changes={section:'in_process',reportStatus:'draft',scrapFields:[{label:'شفت'}],scrap:[{label:'شفت',quantity:1,catalogItemId:'WRONG'}],parts:[{catalogItemId:'SHAFT',name:'شفت'}]};
  assert.ok(qcFormReview(form(changes)).some(row=>row.target==='qc-scrap'));
  assert.deepEqual(qcFormReview(form({...changes,scrap:[{label:'شفت',quantity:1,catalogItemId:'SHAFT'}]})),[]);
});
test('a failed refresh after a committed receipt never retries or reports a failed save',async()=>{
  let writes=1,reads=0;
  const warning=await refreshCommittedRecord(async()=>{reads++;throw Error('READ_FAILED');});
  assert.equal(warning,COMMITTED_REFRESH_WARNING);assert.match(warning,/فرم ثبت شد/);assert.match(warning,/دوباره ثبت نکنید/);
  assert.equal(writes,1);assert.equal(reads,1);
  assert.equal(await refreshCommittedRecord(async()=>{reads++;}), '');assert.equal(reads,2);
});

const source=readFileSync(new URL('../app/components/FormReview.tsx',import.meta.url),'utf8');
const output=ts.transpileModule(source,{compilerOptions:{jsx:ts.JsxEmit.ReactJSX,module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText;
const module={exports:{}};new Function('require','module','exports',output)(createRequire(import.meta.url),module,module.exports);
const {FormReview,focusReviewTarget}=module.exports;
test('review markup provides named guidance and non-submit controls, without promising server acceptance',()=>{
  const html=renderToStaticMarkup(React.createElement(FormReview,{issues:[{target:'qc-totals',message:'جمع نمونه‌ها را اصلاح کنید.'}],formRef:{current:null},busy:true}));
  assert.match(html,/aria-label="راهنمای تکمیل فرم"/);assert.match(html,/type="button"/);assert.match(html,/disabled=""/);assert.match(html,/جمع نمونه/);
  const ready=renderToStaticMarkup(React.createElement(FormReview,{issues:[],formRef:{current:null}}));assert.match(ready,/اعتبارسنجی نهایی هنگام ثبت/);
});
test('review navigation is scoped to this form and respects reduced motion',()=>{
  let focused=0,scrolled=null;
  const target={dataset:{reviewTarget:'qc-results'},scrollIntoView(value){scrolled=value;},matches(){return false;},querySelector(){return{focus(){focused++;}};}};
  const prior=globalThis.window;
  try{globalThis.window={matchMedia:()=>({matches:true})};focusReviewTarget({querySelectorAll:()=>[target]},'qc-results');assert.equal(scrolled.behavior,'instant');assert.equal(focused,1);focusReviewTarget(null,'qc-results');assert.equal(focused,1);}finally{if(prior===undefined)delete globalThis.window;else globalThis.window=prior;}
});
