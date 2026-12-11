import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import ts from 'typescript';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
function loadComponent(file){
 const fixture={exports:{}},require=createRequire(file);
 const load=name=>name==='./ProductionPlanShortage'?loadComponent(new URL(name+'.tsx',file)).exports:require(name);
 const code=ts.transpileModule(readFileSync(file,'utf8'),{compilerOptions:{
  module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX,
 }}).outputText;
 new Function('require','module','exports',code)(load,fixture,fixture.exports);
 return fixture;
}
const fixtureModule=loadComponent(new URL('../app/components/PlanningMaterialOverview.tsx',import.meta.url));
const {planningMaterialState,planningMaterialDate,PlanningMaterialOverview,PlanningMaterialLine,DialogPreproductionDetails}=fixtureModule.exports;
test('dialog dates normalize ISO and Persian input to the same Jalali business date',()=>{
 assert.equal(planningMaterialDate('2026-10-23','1405/08/27'),'۱۴۰۵/۰۸/۰۱');
 assert.equal(planningMaterialDate('۱۴۰۵/۰۸/۰۱','1405/08/27'),'۱۴۰۵/۰۸/۰۱');
 assert.equal(planningMaterialDate('bad-date','1405/08/27'),'نامشخص');
});
const line={catalogItemId:'TEST',itemName:'قطعه آزمایشی',unit:'عدد',required:100,stock:200,allocated:20,moduleOffset:30,shortage:50};
test('classification fails closed for null lines, invalid quantities, missing units and unavailable reads',()=>{
 for(const summary of [undefined,{complete:false,lines:[line]},{complete:true,lines:[null]},{complete:true,lines:[{...line,shortage:NaN}]},{complete:true,lines:[{...line,shortage:-1}]},{complete:true,lines:[{...line,unit:''}]}])assert.equal(planningMaterialState(summary),'unknown');
 assert.equal(planningMaterialState({complete:true,lines:[line]},true),'unknown');
 assert.equal(planningMaterialState({complete:true,lines:[line]}),'shortage');
 assert.equal(planningMaterialState({complete:true,lines:[{...line,shortage:0}]}),'ok');
 assert.equal(planningMaterialState({complete:true,estimatedBomRevisionNo:2,lines:[{...line,shortage:60,stock:100,required:160}]}),'shortage');
 assert.equal(planningMaterialState({complete:false,estimatedBomRevisionNo:2,lines:[{...line,shortage:0}]}),'unknown');
});
const plans=[{id:'A',productName:'نمونه الف',planCode:'DEMO-A',planMonth:'1405/08',targetCount:100,dueDate:'1405/08/01'},{id:'B',productName:'نمونه ب',planCode:'DEMO-B',planMonth:'1405/08',targetCount:100,dueDate:'1405/08/30'}];
const summaries=new Map([['A',{complete:true,lines:[{...line,shortage:0}]}],['B',{complete:true,lines:[line]}]]);
// eslint-disable-next-line react/prop-types -- This host adapter only unwraps the SSR test table.
const props={plans,summaries,loading:false,error:'',today:'1405/08/27',onRetry(){},Table:({children})=>React.createElement('table',null,children)};
const render=changes=>renderToStaticMarkup(React.createElement(PlanningMaterialOverview,{...props,...changes}));
test('monthly overview uses real plan rows, counts records and keeps deadline independent of shortage',()=>{
 const h=render();for(const label of ['دارای کسری','بدون کسری','نیازمند بررسی','DEMO-A','DEMO-B','سررسید گذشته · مستقل از کسری','جزئیات نیاز و علت'])assert.ok(h.includes(label),label);
 assert.equal((h.match(/data-workbench-record=/g)||[]).length,2);
 assert.equal((h.match(/<table/g)||[]).length,1);
 assert.doesNotMatch(h,/SUM|ماندهٔ قابل درخواست: ۰/);
});
test('loading, read errors and no data render explicit states without a false successful zero',()=>{
 const failed=render({error:'دریافت آزمایشی ناموفق'});assert.match(failed,/role="alert"/);assert.match(failed,/دریافت آزمایشی ناموفق/);assert.equal((failed.match(/planning-material-badge unknown/g)||[]).length,2);
 assert.match(render({loading:true}),/در حال محاسبه/);
 assert.match(render({plans:[]}),/برنامهٔ فعالی وجود ندارد/);
});
test('read-only consumers receive details without edit controls; optional actions retain their permission boundary',()=>{
 assert.doesNotMatch(render(),/ویرایش مجاز/);
 assert.match(render({renderActions:()=>React.createElement('button',null,'ویرایش مجاز')}),/ویرایش مجاز/);
});
test('a known material row retains its shortage and stage coverage in an incomplete plan',()=>{
 const renderLine=patch=>renderToStaticMarkup(React.createElement(PlanningMaterialLine,{line:{...line,...patch},complete:false}));
 const exact=renderLine({shortageMin:50,shortageMax:50});
 assert.match(exact,/کسری فیزیکی این برنامه<\/small><strong><bdi>۵۰<\/bdi>/);
 assert.match(exact,/پوشش ماژول و آماده: <bdi>۳۰<\/bdi>/);
 const unknown=renderLine({shortage:null,shortageMin:null,shortageMax:null,allocated:null,moduleOffset:null});
 assert.match(unknown,/کسری فیزیکی این برنامه<\/small><strong>نامشخص<\/strong>/);
 assert.match(unknown,/پوشش ماژول و آماده: نامشخص/);
});
test('planning material dialog renders WH-ASSEMBLY preproduction inside closed details without leaking lot codes',()=>{
 assert.equal(renderToStaticMarkup(React.createElement(DialogPreproductionDetails,{preproduction:undefined})),'');
 const html=renderToStaticMarkup(React.createElement(DialogPreproductionDetails,{preproduction:{
  productName:'تروکار 5 دوقلو',targetCount:1000,rootNames:['بسته بندی سایز 5 دوقلو استیل'],ambiguous:false,uncertain:false,
  summary:{stageCount:2,stockedStageCount:1,coveredStageCount:1,totalCoveredUnits:1000,totalRemainingRawUnits:0,branchCoverageBreakdown:[{branchKey:'b1',shortTitle:'ماندرن استیل',covered:1000,remainingRawBuild:0,totalNeed:1000}]},
  branches:[{branchKey:'b1',branchTitle:'شاخهٔ ماندرن استیل',shortTitle:'ماندرن استیل',tone:'steel',multiplier:1,totalNeed:1000,unit:'عدد',coveredTotal:1000,remainingRawBuild:0,uncertain:false,stages:[
   {stageKey:'s1',stageName:'ماندرن استیل سایز 5',parentStageKey:null,parentStageName:null,depth:0,multiplier:1,effectiveMultiplier:1,unit:'عدد',lotCount:5,lotQty:950,baselineQty:1419,onHandQty:2369,availableQty:2369,grossNeed:1000,stageNeed:1000,coveredQty:1000,remainingToBuild:0,hasChildren:true,uncertain:false,status:'full_coverage'},
   {stageKey:'s2',stageName:'پیش تولید ماژول 1 استیل سایز 5',parentStageKey:'s1',parentStageName:'ماندرن استیل سایز 5',depth:1,multiplier:1,effectiveMultiplier:1,unit:'عدد',lotCount:0,lotQty:0,baselineQty:0,onHandQty:0,availableQty:0,grossNeed:1000,stageNeed:0,coveredQty:0,remainingToBuild:0,hasChildren:false,uncertain:false,status:'no_new_need'},
  ]}],
  otherAssemblyStock:[{stageKey:'r1',stageName:'بسته بندی سایز 5 دوقلو',unit:'عدد',lotCount:1,lotQty:66,baselineQty:0,onHandQty:66,category:'ready_packaging',shortTag:'بسته‌بندی',reason:'محصول بسته‌بندی‌شده در مونتاژ (صرفاً جهت رویت؛ از ابلاغ جدید کسر نمی‌شود)'}],
 }}));
 assert.match(html,/<details class="preproduction-details" data-preproduction-details(?:="true"|"")?>/);
 assert.doesNotMatch(html,/<details class="preproduction-details"[^>]*\bopen\b/);
 assert.match(html,/شاخهٔ ماندرن استیل/);
 assert.match(html,/ماندرن استیل سایز 5/);
 assert.match(html,/آمادهٔ قابل‌مصرف/);
 assert.match(html,/ماندهٔ ساخت پس از مونتاژ/);
 assert.match(html,/بسته بندی سایز 5 دوقلو/);
 assert.doesNotMatch(html,/LOT-/);
});
