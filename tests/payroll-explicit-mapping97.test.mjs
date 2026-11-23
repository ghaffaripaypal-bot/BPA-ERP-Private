import {formatLocalNumber} from '../app/lib/locale-format.mjs';
import {readAppPageSource} from './helpers/app-page-source.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import XLSX from 'xlsx-js-style';
import {createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';
import * as money from '../app/lib/payroll-money-unit.mjs';

const source=readAppPageSource();
const ast=ts.createSourceFile('page.tsx',source,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
const wanted=new Set(['normalizeWorkbookText','localizedNumber','leaveBreakdown','importPayroll','jalaliMonths','formatNumber']),parts=[];
function visit(node){if(ts.isVariableDeclaration(node)&&ts.isIdentifier(node.name)&&wanted.has(node.name.text))parts.push('const '+node.getText(ast)+';');ts.forEachChild(node,visit);}visit(ast);
assert.equal(parts.length,6);
const code=ts.transpileModule(parts.join('\n')+'\nglobalThis.runImport=importPayroll;',{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText;
async function actualPayrollApi(){
 const file=new URL('./erp-production-regressions.test.mjs',import.meta.url);
 let support=fs.readFileSync(file,'utf8').split('\ntest(')[0];
 support=support.replace('const root = new URL("../", import.meta.url);',`const root = new URL(${JSON.stringify(new URL('../',import.meta.url).href)});`)
  .replace(/from (["'])(\.\.?\/[^"']+)\1/g,(_match,_quote,path)=>'from '+JSON.stringify(new URL(path,file).href))
  .replace('from "typescript"','from '+JSON.stringify(pathToFileURL(createRequire(import.meta.url).resolve('typescript')).href));
 return import('data:text/javascript;base64,'+Buffer.from(support+'\nexport {setup,route,post};export const sql=()=>database;').toString('base64'));
}
const four={baseSalary:20000000,overtimeAmount:1000000,undertimeAmount:100000,taxDeduction:300000};
const headers={baseSalary:'حقوق پایه',overtimeAmount:'مبلغ اضافه‌کار',undertimeAmount:'مبلغ کسرکار',taxDeduction:'مالیات'};
const seed={workDays:30,...four,overtimeMinutes:95,undertimeMinutes:17,insuranceDeduction:200000,otherEarnings:400000,lunchCost:10000,disciplinaryFine:20000,performanceFine:30000,performanceReward:500000,advanceDeduction:40000,otherDeductions:50000};
const six=['base_salary','source_amount_rial','undertime_amount','insurance_deduction','tax_deduction','other_earnings'];
const results=[];
async function scenario({name,agreed=0,suffix='',values=four,omit=false,unit,repeat=false}){
 const fixture=await actualPayrollApi();await fixture.setup();const db=fixture.sql();
 try{
  const api=await fixture.route('payroll');assert.equal((await api.GET(new Request('http://test.invalid/api/payroll'))).status,200);
  db.prepare("INSERT INTO personnel(id,personnel_no,full_name,agreed_salary,is_active) VALUES('MAP97','MAP97','شخص ساختگی',?,1)").run(agreed);
  db.exec("INSERT INTO daily_report_penalties(id,user_id,personnel_id,report_date,period_label,ordinal,amount_rial,status,created_at) VALUES('MAP97-FINE','MAP97-USER','MAP97','2026-10-19','1405/07',1,2000000,'posted','synthetic-local-only')");
  const saved=await fixture.post(api,{action:'save-payroll',personnelId:'MAP97',periodLabel:'1405/07',...seed});assert.equal(saved.status,200,await saved.clone().text());
  const read=()=>({...db.prepare("SELECT p.*,s.source_minutes,s.source_amount_rial FROM payroll_entries p JOIN payroll_overtime_sources s ON s.entry_id=p.id WHERE personnel_id='MAP97' AND period_label='1405/07'").get()});const before=read();
  for(const field of six)assert.ok(before[field]>0,field);
  assert.equal(before.source_minutes,95);assert.equal(before.overtime_minutes,0);assert.equal(before.overtime_amount,0);
  assert.equal(before.gross_pay,agreed?30900000:20900000);assert.equal(before.total_deductions,2750000);assert.equal(before.net_pay,agreed?28150000:18150000);
  const columns=[['نام و نام خانوادگی','شخص ساختگی'],['شماره پرسنلی','MAP97'],['روزهای کارکرد',30],['حقوق دریافتی',999],['ساعات اضافه کاری',95/60],['کسر کار دقیقه',17],['کسر بیمه تکمیلی',200000],['پاداش تشویقی',400000],['هزینه ناهار',10000],['جریمه انضباطی',20000],['جریمه عملکرد',30000],['پاداش عملکرد',500000],['کسر مساعده',40000],['سایر کسورات',50000],...omit?[]:Object.entries(values).map(([key,value])=>[headers[key]+(unit?` (${unit})`:suffix),value])];
  const wb=XLSX.utils.book_new();XLSX.utils.book_append_sheet(wb,XLSX.utils.aoa_to_sheet([columns.map(x=>x[0]),columns.map(x=>x[1])]),unit?'آبان':'مهر');const bytes=XLSX.write(wb,{type:'buffer',bookType:'xlsx'});
  const state={payloads:[],error:'',period:'1405/07',status:null};
  const context={formatLocalNumber,...money,Error,console,periodLabel:'1405/07',setPeriodLabel(v){state.period=v;},setSaving(){},setError(v){state.error=v;},setMessage(){},loadXlsx:async()=>XLSX,mutate:async payload=>{state.payloads.push(JSON.parse(JSON.stringify(payload)));const response=await fixture.post(api,payload);state.status=response.status;assert.equal(response.status,200,await response.clone().text());return (await response.json()).operationSummary;}};
  vm.runInNewContext(code,context);const run=()=>context.runImport({name:'حقوق خارجی 1405.xlsx',arrayBuffer:async()=>bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength)});
  await run();const after=read();
  if(unit){assert.equal(state.payloads.length,0);assert.match(state.error,/واحد ستون.*ریال/);assert.equal(state.period,'1405/07');assert.deepEqual(after,before);}
  else{
   assert.equal(state.error,'');assert.equal(state.status,200);assert.equal(state.payloads.length,1);const row=state.payloads[0].rows[0];
   for(const key of Object.keys(four))if(omit)assert.equal(Object.hasOwn(row,key),false,key+' remains absent');else assert.equal(row[key],values[key],key+' explicit numeric value');
   assert.equal(row.overtimeMinutes,95);assert.equal(after.source_minutes,95);assert.equal(after.overtime_minutes,0);assert.equal(after.overtime_amount,0);assert.equal(after.daily_report_fine,2000000);assert.equal(after.disciplinary_fine,20000);
   assert.equal(after.insurance_deduction,200000);assert.equal(after.other_earnings,400000);
   assert.equal(after.base_salary,agreed||(omit?before.base_salary:values.baseSalary));
   for(const [dbKey,key]of [['source_amount_rial','overtimeAmount'],['undertime_amount','undertimeAmount'],['tax_deduction','taxDeduction']])assert.equal(after[dbKey],omit?before[dbKey]:values[key]);
   if(omit||values.baseSalary){for(const field of [...six,'gross_pay','total_deductions','net_pay'])assert.equal(after[field],before[field],field+' retained through real API');}
   else{assert.equal(after.gross_pay,900000);assert.equal(after.total_deductions,2350000);assert.equal(after.net_pay,-1450000);}
   assert.notEqual(after.net_pay,999,'API recalculates rather than trusting file net');
   if(repeat){await run();const repeated=read();for(const field of [...six,'gross_pay','total_deductions','net_pay','daily_report_fine','disciplinary_fine'])assert.equal(repeated[field],after[field]);assert.equal(db.prepare("SELECT COUNT(*) n FROM payroll_entries WHERE personnel_id='MAP97'").get().n,1);}
  }
  results.push({name,agreed,columns,before,after,...state});
 }finally{db.close();}
}
test('explicit plain-header four amounts survive actual binary import and real API with agreed zero',()=>scenario({name:'plain-agreed-zero',repeat:true}));
test('explicit Rial amounts preserve positive agreed salary authority and all six financial inputs',()=>scenario({name:'rial-agreed-positive',agreed:30000000,suffix:' (ریال)'}));
test('present numeric zero is sent and applied rather than omitted',()=>scenario({name:'explicit-zero',values:{baseSalary:0,overtimeAmount:0,undertimeAmount:0,taxDeduction:0}}));
test('absent four columns stay absent and preserve existing same-month inputs',()=>scenario({name:'absent-columns-preserved',omit:true}));
for(const unit of ['تومان','IRT','USD','ریال / تومان'])test(`new four amount headers reject ${unit} before context change and POST`,()=>scenario({name:'reject-'+unit,unit}));
test.after(()=>{delete globalThis.__erpRegression;fs.mkdirSync('output/payroll-mapping97',{recursive:true});fs.writeFileSync('output/payroll-mapping97/results.json',JSON.stringify({base:'9a3b34f9df479735fce329add8b0e935f3884e80',node:process.version,typescript:ts.version,xlsx:XLSX.version,cases:results},null,2)+'\n');});
