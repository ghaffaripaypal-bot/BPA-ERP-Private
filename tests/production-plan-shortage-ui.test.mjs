import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';import {createRequire} from 'node:module';import ts from 'typescript';import React from 'react';import {renderToStaticMarkup} from 'react-dom/server';
import {planDeadline} from '../app/lib/production-plan-deadline.mjs';
import {formatStockQuantity} from '../app/lib/stock-quantity.mjs';
const file=new URL('../app/components/ProductionPlanShortage.tsx',import.meta.url);
function render(props,component='ProductionPlanShortage'){const fixtureModule={exports:{}},require=createRequire(file);new Function('require','module','exports',ts.transpileModule(readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}}).outputText)(require,fixtureModule,fixtureModule.exports);return renderToStaticMarkup(React.createElement(fixtureModule.exports[component],props));}
const base={dueDate:'1405/08/02',today:'1405/08/12',summary:{complete:true,issues:[],lines:[{catalogItemId:'C',itemName:'قطعه آزمایشی',unit:'عدد',shortage:0}]}};

test('monthly summary exposes every reason and never turns multiple unknown causes into a zero',()=>{const h=render({...base,summary:{complete:false,issues:[{reason:'مرجع ساخت نامعتبر'},{reason:'واحد قطعه نامشخص'}],lines:[]}});assert.match(h,/مرجع ساخت نامعتبر/);assert.match(h,/واحد قطعه نامشخص/);assert.match(h,/کسری قطعات: نامشخص/);assert.doesNotMatch(h,/کسری قطعات ندارد/);});
test('monthly unknown reasons deduplicate and invalid empty reasons preserve the fallback',()=>{const h=render({...base,summary:{complete:false,issues:[{reason:'مرجع ساخت نامعتبر'},{reason:'مرجع ساخت نامعتبر'},{reason:''}],lines:[]}});assert.equal((h.match(/مرجع ساخت نامعتبر/g)||[]).length,1);const fallback=render({...base,summary:{complete:false,issues:[{reason:''},{reason:'   '}],lines:[]}});assert.match(fallback,/منبع کامل و معتبر کسری قطعات دریافت نشده است/);});
test('past deadline with sufficient stock shows known no-shortage and its independent Jalali deadline',()=>{const h=render(base);assert.match(h,/کسری قطعات ندارد/);assert.match(h,/مهلت پایان/);assert.match(h,/۱۴۰۵\/۰۸\/۰۲/);assert.match(h,/موعد گذشته/);assert.doesNotMatch(h,/کسری قطعات: نامشخص/);});
test('loading, failed, incomplete, missing or invalid numerical stock evidence never displays known-zero',()=>{for(const change of [{summary:undefined},{loading:true},{error:'دریافت نشد'},{summary:{complete:false,issues:[{reason:'مرجع قطعی نیست'}],lines:[]}},{summary:{complete:true,lines:[{itemName:'قطعه',unit:'عدد',shortage:NaN}]}}]){const h=render({...base,...change});assert.match(h,/کسری قطعات: نامشخص|دریافت کسری قطعات|در حال محاسبهٔ کسری/);assert.doesNotMatch(h,/کسری قطعات ندارد/);assert.match(h,/مهلت پایان/);}});
test('part quantities with different units stay distinct and a positive shortage is unrelated to deadline status',()=>{const h=render({...base,dueDate:'1405/08/20',summary:{complete:true,issues:[],lines:[{catalogItemId:'C',itemName:'قطعه شمارشی',unit:'عدد',shortage:2},{catalogItemId:'M',itemName:'ماده وزنی',unit:'گرم',shortage:0.25}]}});assert.match(h,/قطعه شمارشی/);assert.match(h,/ماده وزنی/);assert.match(h,/عدد/);assert.match(h,/گرم/);assert.doesNotMatch(h,/موعد گذشته/);});
test('executive order view explains basis, shows selected plan shortage and warns on another BOM',()=>{const h=render({...base,loading:false,error:'',onRefresh(){},bomChanged:true,summary:{complete:true,lines:[{catalogItemId:'C',itemName:'قطعه الف',unit:'عدد',shortage:12}]}},'OrderPlanShortage');assert.match(h,/کسری قطعات برنامه ماهانه/);assert.match(h,/قطعه الف/);assert.match(h,/مختص تعداد این ابلاغ نیست/);assert.match(h,/کسری BOM انتخابی را نشان نمی‌دهد/);assert.match(h,/تازه‌سازی کسری قطعات/);});
test('executive order view does not report zero when shortage unavailable',()=>{const h=render({...base,summary:undefined,loading:false,error:'مجوز مشاهده فعال نیست',onRefresh(){}},'OrderPlanShortage');assert.match(h,/نامشخص/);assert.match(h,/مجوز مشاهده فعال نیست/);assert.doesNotMatch(h,/کسری قطعات ندارد/);});
test('executive order view shows on-hand stock before splitting and does not treat an incomplete shortage as zero',()=>{const h=render({...base,loading:false,error:'',onRefresh(){},summary:{complete:false,issues:[{reason:'پوشش مشترک موجودی نامشخص است.'}],lines:[{catalogItemId:'C',itemName:'جعبه آزمایشی',unit:'عدد',shortage:0,stock:1906,required:71.5}]}},'OrderPlanShortage');assert.match(h,/جعبه آزمایشی/);assert.match(h,new RegExp(formatStockQuantity(1906)));assert.match(h,new RegExp(formatStockQuantity(71.5)));assert.match(h,/موجودی/);assert.match(h,/کسری نامشخص/);assert.doesNotMatch(h,/کسری قطعات ندارد/);assert.doesNotMatch(h,/کسری ۰|کسری 0/);});
test('actual monthly workbook status uses the same normalized business deadline as the table',async()=>{const s=ts.createSourceFile('ProductionPlan.tsx',readFileSync(new URL('../app/components/workspaces/ProductionPlan.tsx',import.meta.url),'utf8'),ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX),f=s.statements.find(n=>ts.isFunctionDeclaration(n)&&n.name?.text==='ProductionPlan'),d=f.body.statements.filter(ts.isVariableStatement).flatMap(v=>[...v.declarationList.declarations]).find(v=>v.name.getText(s)==='exportPlans');assert.ok(d);const code=ts.transpileModule('const extracted='+d.initializer.getText(s),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;let rows;const loadXlsx=async()=>({utils:{book_new:()=>({}),json_to_sheet:r=>{rows=r;return r;},book_append_sheet(){}}});const run=new Function('plans','materialShortages','loadXlsx','normalizeJalaliDate','toJalaliString','writeRtlWorkbook','planDeadline',code+';return extracted;')([{status:'active',dueDate:'2026-10-24'},{status:'active',dueDate:'۱۴۰۵/۰۸/۱۲'},{status:'closed',dueDate:'1405/08/01'}],{today:'1405/08/12'},loadXlsx,String,()=> '1405/08/12',async()=>{},planDeadline);await run();assert.deepEqual(rows.map(r=>r['وضعیت']),['سررسید گذشته','فعال','بسته']);});

test('order preview has one RTL table with stock, need and shortage in distinct columns', () => {
  const html = render({...base, loading: false, error: '', onRefresh() {}, summary: {
    complete: true, lines: [
      {catalogItemId: 'OUT', itemName: 'قطعه با کسری', unit: 'عدد', stock: 3, required: 12, shortage: 9},
      {catalogItemId: 'OK', itemName: 'ماده کافی', unit: 'گرم', stock: 20, required: 10, shortage: 0},
    ],
  }}, 'OrderPlanShortage');
  assert.equal((html.match(/<table\b/g) || []).length, 1);
  assert.match(html, /dir="rtl"/);
  for (const label of ['قطعه', 'واحد', 'موجودی فعلی', 'نیاز مانده', 'کسری']) {
    assert.match(html, new RegExp('<th scope="col">' + label + '</th>'));
  }
  assert.match(html, /<tbody>[\s\S]*قطعه با کسری[\s\S]*ماده کافی[\s\S]*<\/tbody>/);
  assert.equal((html.match(/قطعه با کسری/g) || []).length, 1);
});

test('missing on-hand evidence does not hide material or claim its stock is zero', () => {
  const html = render({...base, loading: false, error: '', onRefresh() {}, summary: {
    complete: false, issues: [{reason: 'نسخهٔ مصرف بخش ابلاغ‌نشده ثبت نشده است.'}], lines: [
      {catalogItemId: 'X', itemName: 'ماده با اطلاعات ناقص', unit: 'گرم', required: 10, shortage: 0},
    ],
  }}, 'OrderPlanShortage');
  assert.match(html, /نسخهٔ مصرف بخش ابلاغ‌نشده ثبت نشده است/);
  const row = html.match(/<tbody>([\s\S]*?)<\/tbody>/)?.[1];
  assert.match(row || '', /ماده با اطلاعات ناقص[\s\S]*نامشخص[\s\S]*نامشخص/);
});

test('monthly estimate keeps SKU, stock, need, shortage and active BOM visible in an incomplete plan',()=>{
 const html=render({...base,summary:{complete:false,estimatedBomRevisionNo:5,issues:[{reason:'کد کالا نامشخص است',itemName:'قطعه خام'}],lines:[
  {catalogItemId:'C',itemCode:'PT-C',itemName:'قطعه آزمایشی',unit:'عدد',required:20,stock:14,
   shortage:null,shortageMin:6,shortageMax:20,estimatedShortage:9},
 ]}});
 assert.match(html,/برآورد با نسخهٔ فعال ۵/);
 assert.match(html,/جزئیات موجودی و نیاز/);
 assert.match(html,/قطعه خام · کد کالا نامشخص است/);
 assert.match(html,/PT-C/);
 assert.match(html,/برآورد کسری با داده‌های مستند/);
 assert.match(html,/>۹<\/bdi>/);
 assert.doesNotMatch(html,/کسری قطعات ندارد/);
 assert.match(html,/حدود کسری با این نسخه/);
});

test('a determined active-BOM estimate shows one stock row and the revision, without calling the shortage unknown',()=>{
 const line={catalogItemId:'C',itemName:'قطعه واقعی',unit:'عدد',required:160,stock:100,shortage:60,shortageMin:60,shortageMax:60};
 const html=render({...base,loading:false,error:'',onRefresh(){},summary:{complete:true,estimatedBomRevisionNo:2,issues:[],lines:[line,line]}},'OrderPlanShortage');
 assert.equal((html.match(/قطعه واقعی/g)||[]).length,1);
 assert.match(html,/کسری قطعات دارد/);
 assert.match(html,new RegExp(formatStockQuantity(100)));
 assert.match(html,new RegExp(formatStockQuantity(60)));
 assert.match(html,/برآورد با نسخهٔ فعال ۲/);
 assert.match(html,/<th scope="col">کسری<\/th>/);
 assert.doesNotMatch(html,/کسری قطعات: نامشخص/);
 assert.doesNotMatch(html,/قابل ابلاغ/);
});

test('a known numeric row stays a number when only preproduction contents are incomplete',()=>{
 const html=render({...base,loading:false,error:'',onRefresh(){},summary:{complete:true,issues:[{itemName:'پرس کانولا',reason:'محتوای قطعات موجودی پیش‌تولید از مرجع ساخت قطعی نیست؛ پوشش کامل نامشخص است.'}],lines:[
  {catalogItemId:'C',itemName:'شفت',unit:'عدد',stock:16193,required:4000,shortage:0,shortageMin:0,shortageMax:0},
 ]}},'OrderPlanShortage');
 assert.match(html,/کسری قطعات ندارد/);
 assert.match(html,/پرس کانولا/);
 assert.match(html,/پیش‌تولید/);
 assert.doesNotMatch(html,/کسری قطعات: نامشخص/);
 assert.doesNotMatch(html,/production-preview-range/);
});

test('announcement coverage is said only for a known count and is silent when the source is incomplete',()=>{
 const {announcementCoverageSentence}=(()=>{const fixtureModule={exports:{}},require=createRequire(file);new Function('require','module','exports',ts.transpileModule(readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}}).outputText)(require,fixtureModule,fixtureModule.exports);return fixtureModule.exports;})();
 const line={catalogItemId:'C',itemName:'قطعه واقعی',unit:'عدد',stock:100,required:20};
 assert.equal(announcementCoverageSentence({complete:true,lines:[{...line,shortage:0}]}),'این تعداد با موجودی همین محاسبه قابل ابلاغ است.');
 assert.equal(announcementCoverageSentence({complete:true,lines:[{...line,shortage:20}]}),'این تعداد با موجودی فعلی کسری دارد و به‌تنهایی قابل ابلاغ نیست.');
 assert.equal(announcementCoverageSentence({complete:false,lines:[{...line,shortage:0}]}),'');
 assert.equal(announcementCoverageSentence({complete:true,lines:[{...line,shortage:null}]}),'');
});

test('the plan table labels the free balance as the remainder left for this plan, and the note closes need minus remainder into shortage',()=>{
 const html=render({...base,loading:false,error:'',onRefresh(){},summary:{complete:true,lines:[
  {catalogItemId:'ST',itemName:'منگنهٔ C سایز ۳',unit:'عدد',stock:486092,share:192122,required:240000,shortage:47878},
 ]}},'OrderPlanShortage');
 assert.match(html,/<th scope="col">باقیمانده برای این برنامه<\/th>/);
 assert.doesNotMatch(html,/سهم این برنامه/);
 const row=html.match(/<tbody>([\s\S]*?)<\/tbody>/)?.[1]||'';
 const cells=[...row.matchAll(/<td>([\s\S]*?)<\/td>/g)].map(match=>match[1]);
 assert.equal(cells.length,5);
 assert.equal(cells[0],'عدد');
 const expected=[486092,192122,240000,47878].map(value=>new RegExp(formatStockQuantity(value)));
 expected.forEach((pattern,index)=>assert.match(cells[index+1],pattern));
 assert.match(html,/موجودی فعلی، موجودی کل انبار است/);
 assert.match(html,/مقدار مصرفی خود این برنامه از آن کم نشده است/);
 assert.match(html,/دستورهای ابلاغ‌شده و ماندهٔ برنامه‌های قبلی/);
 assert.match(html,/کسری، نیاز منهای همین باقیمانده است/);
});

test('a share with no source stays unknown and is never printed as zero',()=>{
 const html=render({...base,loading:false,error:'',onRefresh(){},summary:{complete:false,issues:[{itemName:'قطعه',reason:'واحد موجودی تطبیق ندارد'}],lines:[
  {catalogItemId:'X',itemName:'قطعهٔ بی‌منبع',unit:'عدد',required:10,stock:30,share:null,shortage:null,shortageMin:0,shortageMax:10},
 ]}},'OrderPlanShortage');
 const row=html.match(/<tbody>([\s\S]*?)<\/tbody>/)?.[1]||'';
 assert.match(row,/نامشخص/);
 assert.doesNotMatch(row,new RegExp('<td><bdi>'+formatStockQuantity(0)+'</bdi></td>'));
});

test('the only-shortage filter is off by default, keeps every row, and is a labelled keyboard checkbox',()=>{
 const html=render({summary:{complete:true,lines:[
  {catalogItemId:'A',itemName:'قطعهٔ کسری‌دار',unit:'عدد',stock:3,required:12,shortage:9},
  {catalogItemId:'B',itemName:'قطعهٔ کافی',unit:'عدد',stock:20,required:10,shortage:0},
 ]},label:'موجودی و کسری',needLabel:'نیاز مانده',onlyShort:false,onOnlyShortChange(){}},'ShortageMaterialTable');
 assert.match(html,/فقط کسری/);
 assert.match(html,/<label class="inline-check"><input type="checkbox" aria-describedby="[^"]+"\/>فقط کسری<\/label>/);
 assert.doesNotMatch(html,/checked=""/,'the filter starts off so the page behaves as before');
 assert.match(html,/قطعهٔ کسری‌دار/);
 assert.match(html,/قطعهٔ کافی/);
 assert.match(html,/قطعه‌هایی که کسری قطعی بیشتر از صفر دارند/);
});

test('the only-shortage filter on keeps a definite positive shortage and drops zero, ranged and unknown rows',()=>{
 const html=render({summary:{complete:true,lines:[
  {catalogItemId:'A',itemName:'قطعهٔ کسری‌دار',unit:'عدد',stock:3,required:12,shortage:9},
  {catalogItemId:'B',itemName:'قطعهٔ کافی',unit:'عدد',stock:20,required:10,shortage:0},
  {catalogItemId:'C',itemName:'قطعهٔ نامشخص',unit:'عدد',stock:5,required:10,shortage:null,shortageMin:0,shortageMax:10},
  {catalogItemId:'D',itemName:'قطعهٔ بازه‌ای',unit:'عدد',stock:5,required:10,shortage:null,shortageMin:2,shortageMax:10},
 ]},label:'موجودی و کسری',needLabel:'نیاز مانده',onlyShort:true,onOnlyShortChange(){}},'ShortageMaterialTable');
 const body=html.match(/<tbody>([\s\S]*?)<\/tbody>/)?.[1]||'';
 assert.match(body,/قطعهٔ کسری‌دار/);
 assert.doesNotMatch(body,/قطعهٔ کافی/);
 assert.doesNotMatch(body,/قطعهٔ نامشخص/,'an unknown row has no numeric shortage and is never shown as short');
 assert.doesNotMatch(body,/قطعهٔ بازه‌ای/,'a ranged row is not a definite number');
 assert.match(html,/checked=""/);
 assert.match(html,/<bdi dir="ltr">۱<\/bdi> از <bdi dir="ltr">۴<\/bdi> قطعه/);
});

test('the only-shortage filter shows a clear empty state and a way back when nothing is short',()=>{
 const html=render({summary:{complete:true,lines:[
  {catalogItemId:'B',itemName:'قطعهٔ کافی',unit:'عدد',stock:20,required:10,shortage:0},
  {catalogItemId:'C',itemName:'قطعهٔ نامشخص',unit:'عدد',stock:5,required:10,shortage:null,shortageMin:0,shortageMax:10},
 ]},label:'موجودی و کسری',needLabel:'نیاز مانده',onlyShort:true,onOnlyShortChange(){}},'ShortageMaterialTable');
 assert.match(html,/قطعهٔ کسری‌داری در این محاسبه نیست/);
 assert.match(html,/نمایش همهٔ قطعات/);
 assert.match(html,/role="status"/);
 assert.doesNotMatch(html,/<tbody>/,'no empty table is rendered');
 assert.doesNotMatch(html,/قطعهٔ کافی/);
});

const samplePreproduction={
 productName:'تروکار 5 دوقلو',targetCount:1000,rootNames:['بسته بندی سایز 5 دوقلو استیل'],ambiguous:false,uncertain:false,
 summary:{stageCount:5,stockedStageCount:2,coveredStageCount:2,totalCoveredUnits:1345,totalRemainingRawUnits:1655,branchCoverageBreakdown:[
  {branchKey:'trocar:پرس کانولا سایز 5',shortTitle:'کانولا',covered:345,remainingRawBuild:1655,totalNeed:2000},
  {branchKey:'trocar:ماندرن استیل سایز 5',shortTitle:'ماندرن استیل',covered:1000,remainingRawBuild:0,totalNeed:1000},
 ]},
 branches:[
  {branchKey:'trocar:پرس کانولا سایز 5',branchTitle:'شاخهٔ کانولا',shortTitle:'کانولا',tone:'primary',multiplier:2,totalNeed:2000,unit:'عدد',coveredTotal:345,remainingRawBuild:1655,uncertain:false,stages:[
   {stageKey:'trocar:پرس کانولا سایز 5',stageName:'پرس کانولا سایز 5',parentStageKey:null,parentStageName:null,depth:0,multiplier:2,effectiveMultiplier:2,unit:'عدد',lotCount:0,lotQty:0,baselineQty:0,onHandQty:0,availableQty:0,grossNeed:2000,stageNeed:2000,coveredQty:0,remainingToBuild:2000,hasChildren:true,uncertain:false,status:'cascade_to_child'},
   {stageKey:'trocar:پیش تولید کانولا سایز 5',stageName:'پیش تولید کانولا سایز 5',parentStageKey:'trocar:پرس کانولا سایز 5',parentStageName:'پرس کانولا سایز 5',depth:1,multiplier:1,effectiveMultiplier:2,unit:'عدد',lotCount:2,lotQty:345,baselineQty:0,onHandQty:345,availableQty:345,grossNeed:2000,stageNeed:2000,coveredQty:345,remainingToBuild:1655,hasChildren:true,uncertain:false,status:'partial_cascade'},
   {stageKey:'trocar:کانولا شیرخورده سایز 5',stageName:'کانولا شیرخورده سایز 5',parentStageKey:'trocar:پیش تولید کانولا سایز 5',parentStageName:'پیش تولید کانولا سایز 5',depth:2,multiplier:1,effectiveMultiplier:2,unit:'عدد',lotCount:0,lotQty:0,baselineQty:0,onHandQty:0,availableQty:0,grossNeed:2000,stageNeed:1655,coveredQty:0,remainingToBuild:1655,hasChildren:false,uncertain:false,status:'build_from_raw'},
  ]},
  {branchKey:'trocar:ماندرن استیل سایز 5',branchTitle:'شاخهٔ ماندرن استیل',shortTitle:'ماندرن استیل',tone:'steel',multiplier:1,totalNeed:1000,unit:'عدد',coveredTotal:1000,remainingRawBuild:0,uncertain:false,stages:[
   {stageKey:'trocar:ماندرن استیل سایز 5',stageName:'ماندرن استیل سایز 5',parentStageKey:null,parentStageName:null,depth:0,multiplier:1,effectiveMultiplier:1,unit:'عدد',lotCount:5,lotQty:950,baselineQty:1419,onHandQty:2369,availableQty:2369,grossNeed:1000,stageNeed:1000,coveredQty:1000,remainingToBuild:0,hasChildren:true,uncertain:false,status:'full_coverage'},
   {stageKey:'trocar:پیش تولید ماژول 1 استیل سایز 5',stageName:'پیش تولید ماژول 1 استیل سایز 5',parentStageKey:'trocar:ماندرن استیل سایز 5',parentStageName:'ماندرن استیل سایز 5',depth:1,multiplier:1,effectiveMultiplier:1,unit:'عدد',lotCount:0,lotQty:0,baselineQty:0,onHandQty:0,availableQty:0,grossNeed:1000,stageNeed:0,coveredQty:0,remainingToBuild:0,hasChildren:false,uncertain:false,status:'no_new_need'},
  ]},
 ],
 otherAssemblyStock:[
  {stageKey:'trocar:بسته بندی سایز 5 دوقلو',stageName:'بسته بندی سایز 5 دوقلو',unit:'عدد',lotCount:1,lotQty:66,baselineQty:0,onHandQty:66,category:'ready_packaging',shortTag:'بسته‌بندی',reason:'محصول بسته‌بندی‌شده در مونتاژ (صرفاً جهت رویت؛ از ابلاغ جدید کسر نمی‌شود)'},
  {stageKey:'trocar:ماندرن پلی کربنات سایز 5',stageName:'ماندرن پلی کربنات سایز 5',unit:'عدد',lotCount:1,lotQty:84,baselineQty:0,onHandQty:84,category:'other_variant',shortTag:'گونهٔ دیگر',reason:'گونهٔ پلی‌کربنات (غیرهم‌گونه با BOM انتخابی)'},
 ],
};

test('preproduction panel renders open in announcement mode with KPI cards, 7 columns, and other assembly stock without raw lot codes',()=>{
 const html=render({preproduction:samplePreproduction,mode:'announcement',collapsible:false,bomName:'BOM1'},'PreproductionDetailPanel');
 assert.match(html,/data-preproduction-panel/);
 assert.doesNotMatch(html,/data-preproduction-details/);
 assert.doesNotMatch(html,/<details/);
 for(const label of ['پیش‌تولیدهای موجود در مونتاژ','تأمین مستقیم از انبار مونتاژ','مانده برای ساخت از قطعهٔ خام','مرحله / پیش‌تولید','ضریب','موجودی مونتاژ','آزاد برای این ابلاغ','نیاز این مرحله','پوشش از مونتاژ','ماندهٔ ساخت / وضعیت','پوشش جزئی ← انتقال به مرحلهٔ قبل','تأمین کامل از مونتاژ','بدون نیاز جدید','سایر موجودی‌های هم‌محصول در مونتاژ','بسته بندی سایز 5 دوقلو','ماندرن پلی کربنات سایز 5']){
  assert.ok(html.includes(label),label);
 }
 assert.doesNotMatch(html,/LOT-/);
});

test('monthly views render preproduction collapsed inside details by default and stay empty when omitted',()=>{
 const orderHtml=render({...base,loading:false,error:'',onRefresh(){},summary:{...base.summary,preproduction:samplePreproduction}},'OrderPlanShortage');
 assert.match(orderHtml,/<details class="preproduction-details" data-preproduction-details(?:="true"|"")?>/);
 assert.doesNotMatch(orderHtml,/<details class="preproduction-details"[^>]*\bopen\b/);
 assert.match(orderHtml,/آزاد برای این برنامه/);
 const planHtml=render({...base,summary:{...base.summary,preproduction:samplePreproduction}},'ProductionPlanShortage');
 assert.match(planHtml,/<details class="preproduction-details" data-preproduction-details(?:="true"|"")?>/);
 const omittedHtml=render({...base,loading:false,error:'',onRefresh(){}},'OrderPlanShortage');
 assert.doesNotMatch(omittedHtml,/data-preproduction-details/);
});
