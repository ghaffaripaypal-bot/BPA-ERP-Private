import {formatLocalNumber} from '../app/lib/locale-format.mjs';
import {readAppPageSource} from './helpers/app-page-source.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import XLSX from 'xlsx-js-style';
import * as money from '../app/lib/payroll-money-unit.mjs';
import {createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';

const source=readAppPageSource();
const ast=ts.createSourceFile('page.tsx',source,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
const wanted=new Set(['normalizeWorkbookText','localizedNumber','leaveBreakdown','importPayroll','exportPayroll','jalaliMonths','formatNumber']);
const parts=[];
function visit(node){if(ts.isVariableDeclaration(node)&&ts.isIdentifier(node.name)&&wanted.has(node.name.text))parts.push('const '+node.getText(ast)+';');ts.forEachChild(node,visit);}visit(ast);
assert.equal(parts.length,wanted.size,'extract actual production import and export declarations');
const code=ts.transpileModule(parts.join('\n')+'\nglobalThis.runImport=importPayroll;globalThis.runExport=exportPayroll;',{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText;
const moneyFields={lunchCost:1234567,disciplinaryFine:2000000,performanceFine:300001,performanceReward:410002,advanceDeduction:510003,otherDeductions:610004,serviceDriverCost:710005,netPay:18000001};
function harness({entry:apiEntry,mutate:apiMutate}={}){
 const state={writes:[],error:'',saving:false,bytes:null,period:'1405/07'};
 const entry=apiEntry||{id:'SYNTHETIC',personnelId:'P1',personnelName:'شخص ساختگی',periodLabel:'1405/07',workDays:23,overtimeMinutes:95,undertimeMinutes:17,dailyReportFine:2000000,grossPay:24000000,totalDeductions:5999999,advanceSequence:2,...moneyFields};
 const context={formatLocalNumber,...money,Error,console,payrollComplete:true,periodLabel:'1405/07',visibleEntries:[entry],personnel:[],reconciliationRows:[],recordedWorkDays:row=>row.workDays,loadXlsx:async()=>XLSX,setPeriodLabel(value){state.period=value;},setSaving(value){state.saving=value;},setError(value){state.error=value;},setMessage(){},async mutate(payload){state.writes.push(payload);if(apiMutate)return apiMutate(payload);return {matchedRows:1,totalRows:1};},async writeRtlWorkbook(workbook){state.bytes=XLSX.write(workbook,{type:'buffer',bookType:'xlsx'});}};
 vm.runInNewContext(code,context);
 const importBytes=async bytes=>{await context.runImport({name:'حقوق مهر 1405.xlsx',arrayBuffer:async()=>bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength)});return state;};
 return{state,entry,importBytes,async importMatrix(matrix,sheetName="مهر"){const workbook=XLSX.utils.book_new();XLSX.utils.book_append_sheet(workbook,XLSX.utils.aoa_to_sheet(matrix),sheetName);return importBytes(XLSX.write(workbook,{type:'buffer',bookType:'xlsx'}));},export:context.runExport};
}

for(const unit of ['تومان','IRT','TOMAN','USD','دلار','EUR','درهم','ریال / تومان','IRR / IRT','میلیون ریال'])test(`actual binary import rejects monetary column ${unit} before mutation`,async()=>{
 const h=harness();await h.importMatrix([['نام و نام خانوادگی',`جریمه انضباطی (${unit})`],['شخص ساختگی',200000]]);
 assert.equal(h.state.writes.length,0,'conflicting currency must cause zero payroll POSTs');
 assert.match(h.state.error,/ستون.*جریمه انضباطی.*ریال/);assert.equal(h.state.saving,false);
});

for(const unit of ['', ' (ریال)',' (ريال)',' (IRR)',' (RIAL)',' (ریالی)'])test(`actual binary import preserves raw canonical Rial amounts with legacy/explicit header ${unit}`,async()=>{
 const h=harness();await h.importMatrix([['نام و نام خانوادگی',`هزینه ناهار${unit}`,`جریمه انضباطی${unit}`,`حقوق دریافتی${unit}`],['شخص ساختگی','۱٬۲۳۴٬۵۶۷','۲٬۰۰۰٬۰۰۰','۱۸٬۰۰۰٬۰۰۱']]);
 assert.equal(h.state.error,'');assert.equal(h.state.writes.length,1);
 assert.equal(h.state.writes[0].rows[0].lunchCost,1234567);assert.equal(h.state.writes[0].rows[0].disciplinaryFine,2000000);assert.equal(h.state.writes[0].rows[0].netPay,18000001);
});

test('all mapped monetary columns are checked, including a second conflicting duplicate',async()=>{
 for(const alias of ['هزینه ناهار','جریمه انضباطی','جریمه عملکرد','پاداش عملکرد','پاداش تشویقی','کسر بیمه تکمیلی','کسر مساعده','حقوق دریافتی','ناخالص','کسورات','خالص','جریمه عدم گزارش روزانه','سایر کسورات','هزینه سرویس راننده']){
  const h=harness();await h.importMatrix([['نام و نام خانوادگی',`${alias} (ریال)`,`${alias} (تومان)`],['شخص ساختگی',2000000,200000]]);
  assert.equal(h.state.writes.length,0,alias);assert.match(h.state.error,/ستون.*ریال/);
 }
});

test('nonmonetary names dates days and hours remain unaffected by currency words',async()=>{
 const h=harness();await h.importMatrix([['نام و نام خانوادگی (تومان)','تاریخ استخدام (USD)','روزهای کارکرد (IRT)','ساعات اضافه کاری (تومان)','جریمه انضباطی'],['شخص تومان','1405/07/01',23,1.5,2000000]]);
 assert.equal(h.state.error,'');const row=h.state.writes[0].rows[0];assert.equal(row.personnelName,'شخص تومان');assert.equal(row.employmentStartDate,'1405/07/01');assert.equal(row.workDays,23);assert.equal(row.overtimeMinutes,90);assert.equal(row.disciplinaryFine,2000000);
});

// Reuse the existing real-route/local-SQLite DI support without registering or editing its tests.
async function actualPayrollApi(){
 const file=new URL('./erp-production-regressions.test.mjs',import.meta.url);
 let support=fs.readFileSync(file,'utf8').split("\ntest(")[0];
 support=support.replace('const root = new URL("../", import.meta.url);',`const root = new URL(${JSON.stringify(new URL('../',import.meta.url).href)});`)
  .replace(/from (["'])(\.\.?\/[^"']+)\1/g,(_match,_quote,path)=>'from '+JSON.stringify(new URL(path,file).href))
  .replace('from "typescript"','from '+JSON.stringify(pathToFileURL(createRequire(import.meta.url).resolve('typescript')).href));
 support+='\nexport {setup,route,post}; export const sql=()=>database;';
 return import('data:text/javascript;base64,'+Buffer.from(support).toString('base64'));
}

test('actual export binary report is rejected before POST and preserves all real SQLite payroll inputs',async()=>{
 const apiFixture=await actualPayrollApi();await apiFixture.setup();
 const {sql,post}=apiFixture;try{
  const api=await apiFixture.route('payroll');await api.GET(new Request('http://test.invalid/api/payroll'));
  sql().prepare("INSERT INTO personnel(id,personnel_no,full_name,agreed_salary) VALUES('FIN96','FIN96','شخص ساختگی',0)").run();
  const input={action:'save-payroll',personnelId:'FIN96',periodLabel:'1405/07',workDays:30,baseSalary:20000000,overtimeMinutes:95,overtimeAmount:1000000,undertimeMinutes:17,undertimeAmount:100000,insuranceDeduction:200000,taxDeduction:300000,otherEarnings:400000,performanceReward:500000,lunchCost:10000,disciplinaryFine:20000,performanceFine:30000,advanceDeduction:40000,otherDeductions:50000};
  const saved=await post(api,input);assert.equal(saved.status,200,await saved.clone().text());
  const before={...sql().prepare("SELECT * FROM payroll_entries WHERE personnel_id='FIN96'").get()};
  for(const field of ['base_salary','overtime_amount','undertime_amount','insurance_deduction','tax_deduction','other_earnings'])assert.ok(before[field]>0,field);
  assert.equal(before.gross_pay,21900000);assert.equal(before.total_deductions,750000);assert.equal(before.net_pay,21150000);
  const data=await(await api.GET(new Request('http://test.invalid/api/payroll'))).json();
  const row=data.payrollEntries.find(row=>row.personnelId==='FIN96');assert.ok(row);
  const h=harness({entry:row,mutate:async payload=>{const response=await post(api,payload);assert.equal(response.status,200,await response.clone().text());return response.json();}});
  await h.export();assert.ok(h.state.bytes?.length>1000);
  const workbook=XLSX.read(h.state.bytes,{type:'buffer'}),rows=XLSX.utils.sheet_to_json(workbook.Sheets[workbook.SheetNames[0]],{header:1});
  const monetaryHeaders=rows[0].filter(header=>/هزینه|جریمه|پاداش|کسر_مساعده|سایر_کسورات|ناخالص|^کسورات|^خالص/.test(header));
  assert.ok(monetaryHeaders.length>=11);assert.ok(monetaryHeaders.every(header=>header.includes('ریال')));
  assert.equal(rows[1][rows[0].indexOf('خالص (ریال)')],21150000);assert.equal(rows[1][rows[0].indexOf('جریمه_انضباطی (ریال)')],20000);
  const variants=[['گزارش فعلی',rows],['گزارش قدیمی بدون واحد',[rows[0].map(header=>String(header).replace(' (ریال)','')),...rows.slice(1)]],['گزارش با عنوان نام جایگزین',[rows[0].map(header=>header==='پرسنل'?'نام و نام خانوادگی':header),...rows.slice(1)]]];
  for(const [label,matrix]of variants){
   const check=harness({entry:row,mutate:async payload=>{const response=await post(api,payload);assert.equal(response.status,200,await response.clone().text());return response.json();}});
   if(label==='گزارش فعلی')await check.importBytes(h.state.bytes);
   else await check.importMatrix(matrix,'آبان');
   const after={...sql().prepare("SELECT * FROM payroll_entries WHERE personnel_id='FIN96'").get()};
   assert.deepEqual(after,before,label+': رد گزارش باید تمام ردیف قبلی حقوق را حفظ کند');
   assert.equal(check.state.writes.length,0,label+': گزارش ناقص نباید درخواست ثبت حقوق ایجاد کند');
   assert.match(check.state.error,/گزارش.*قالب ورودی/);assert.equal(check.state.period,'1405/07');
  }
 }finally{sql().close();delete globalThis.__erpRegression;}
});

test('hour aliases convert once while hour/minute ambiguity stops before mutation',async()=>{
 const h=harness();await h.importMatrix([['نام و نام خانوادگی','ساعات اضافه کاری','اضافه کار دقیقه'],['شخص ساختگی',1.5,90]]);
 assert.equal(h.state.writes.length,0);assert.match(h.state.error,/ستون.*اضافه‌کاری.*ساعت.*دقیقه/);
});

test('unit rejection preserves selected period even when filename and sheet infer another month',async()=>{
 for(const unit of ['تومان','ریال / تومان']){
  const h=harness();await h.importMatrix([['نام و نام خانوادگی',`حقوق دریافتی (${unit})`],['شخص ساختگی',1800000]],'آبان');
  assert.equal(h.state.writes.length,0);assert.equal(h.state.period,'1405/07');assert.match(h.state.error,/واحد ستون/);
 }
});
