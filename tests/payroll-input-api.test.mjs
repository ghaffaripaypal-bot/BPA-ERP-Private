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
import {PAYROLL_INPUT_COLUMNS,PAYROLL_REQUIRED_INPUTS} from '../app/lib/payroll-input-template.mjs';
async function actualPayrollApi(){
 const file=new URL('./erp-production-regressions.test.mjs',import.meta.url);
 let support=fs.readFileSync(file,'utf8').split('\ntest(')[0];
 support=support.replace('const root = new URL("../", import.meta.url);',`const root = new URL(${JSON.stringify(new URL('../',import.meta.url).href)});`)
  .replace(/from (["'])(\.\.?\/[^"']+)\1/g,(_match,_quote,path)=>'from '+JSON.stringify(new URL(path,file).href))
  .replace('from "typescript"','from '+JSON.stringify(pathToFileURL(createRequire(import.meta.url).resolve('typescript')).href));
 return import('data:text/javascript;base64,'+Buffer.from(support+'\nexport {setup,route,post};export const sql=()=>database;').toString('base64'));
}
const seed={workDays:30,baseSalary:20000000,overtimeAmount:1000000,undertimeAmount:100000,lunchCost:10000,disciplinaryFine:20000,performanceFine:30000,performanceReward:500000,advanceDeduction:40000,insuranceDeduction:200000,taxDeduction:300000,otherEarnings:400000,otherDeductions:50000,serviceDriverCost:0,overtimeMinutes:95,undertimeMinutes:17,notes:'preserve'};

test('FIN10 server rejects mismatched and invalid file periods before any payroll or personnel mutation',async()=>{
 const fixture=await actualPayrollApi();await fixture.setup();const db=fixture.sql();
 try{
  const api=await fixture.route('payroll');await api.GET(new Request('http://test.invalid/api/payroll'));
  const snapshot=()=>JSON.stringify(['personnel','payroll_entries','payroll_import_batches'].map(t=>db.prepare('SELECT * FROM '+t).all()));
  const before=snapshot(),base={action:'import-payroll',periodLabel:'1405/08',filePeriod:'1405/08',selectedPeriod:'1405/05',sourceFile:'test',rows:[{personnelNo:'UNMATCHED-INPUT'}]};
  for(const extra of [{},{periodConfirmed:false},{periodConfirmed:'true'}]){const r=await fixture.post(api,{...base,...extra});assert.equal(r.status,409);assert.equal((await r.json()).code,'PAYROLL_PERIOD_MISMATCH');assert.equal(snapshot(),before);}
  for(const extra of [{filePeriod:'1405/07',periodConfirmed:true},{periodLabel:'1405/99'},{selectedPeriod:'invalid'}]){const r=await fixture.post(api,{...base,...extra});assert.equal(r.status,422);assert.equal(snapshot(),before);}
  const r=await fixture.post(api,{...base,periodConfirmed:true});assert.equal(r.status,200,await r.clone().text());assert.equal(db.prepare('SELECT count(*) n FROM payroll_entries').get().n,0);
 }finally{db.close();}
});

test('FIN11 new TMP personnel are rejected without creating a master or changing existing records',async()=>{
 const fixture=await actualPayrollApi();await fixture.setup();const db=fixture.sql();
 try{
  const api=await fixture.route('payroll');await api.GET(new Request('http://test.invalid/api/payroll'));
  const before=JSON.stringify(db.prepare('SELECT * FROM personnel').all());
  for(const personnelNo of ['TMP-001','tmp001',' TMP_۰۱ ']){
   const r=await fixture.post(api,{action:'save-personnel',personnelNo,fullName:'پرسنل ساختگی'});assert.equal(r.status,422);assert.equal(JSON.stringify(db.prepare('SELECT * FROM personnel').all()),before);
  }
 }finally{db.close();}
});

test('payroll actual save and import prorate leap Esfand and preserve the monthly cap',async()=>{
 const fixture=await actualPayrollApi();await fixture.setup();const db=fixture.sql();
 try{
  const api=await fixture.route('payroll');await api.GET(new Request('http://test.invalid/api/payroll'));
  db.exec("INSERT INTO personnel(id,personnel_no,full_name,agreed_salary,is_active) VALUES('LEAP-TEST','LEAP-TEST','شخص ساختگی آزمون',30000000,1)");
  for(const action of ['save-payroll','import-payroll']){
   for(const [periodLabel,workDays,expected] of [['1403/12',29,29000000],['1403/12',30,30000000],['1403/12',31,30000000],['1404/12',29,30000000],['1404/12',30,30000000],['1405/01',30,29032258],['1405/07',29,29000000]]){
    const row={personnelId:'LEAP-TEST',personnelNo:'LEAP-TEST',...Object.fromEntries(PAYROLL_REQUIRED_INPUTS.map(key=>[key,0])),workDays};
    const payload=action==='save-payroll'?{action,periodLabel,...row}:{action,periodLabel,rows:[row],sourceFile:'synthetic-local-only'};
    const response=await fixture.post(api,payload);assert.equal(response.status,200,await response.clone().text());
    const actual=db.prepare("SELECT base_salary FROM payroll_entries WHERE personnel_id='LEAP-TEST' AND period_label=?").get(periodLabel);
    assert.equal(actual.base_salary,expected,`${action} ${periodLabel} ${workDays} days`);
   }
  }
 }finally{db.close();}
});

test('payroll actual save and import reject invalid calendar years and months without writes',async()=>{
 const fixture=await actualPayrollApi();await fixture.setup();const db=fixture.sql();
 try{
  const api=await fixture.route('payroll');await api.GET(new Request('http://test.invalid/api/payroll'));
  db.exec("INSERT INTO personnel(id,personnel_no,full_name,agreed_salary,is_active) VALUES('PERIOD-TEST','PERIOD-TEST','شخص ساختگی آزمون',30000000,1)");
  const before=JSON.stringify(db.prepare('SELECT * FROM payroll_entries').all());
  for(const periodLabel of ['invalid','1299/12','1500/01','1403/00','1403/13','1403/1']){
   for(const action of ['save-payroll','import-payroll']){
    const row={personnelId:'PERIOD-TEST',personnelNo:'PERIOD-TEST',...Object.fromEntries(PAYROLL_REQUIRED_INPUTS.map(key=>[key,0])),workDays:29};
    const response=await fixture.post(api,action==='save-payroll'?{action,periodLabel,...row}:{action,periodLabel,rows:[row]});
    assert.ok(response.status===400||response.status===422,`${action} ${periodLabel}: ${response.status}`);
    assert.equal(JSON.stringify(db.prepare('SELECT * FROM payroll_entries').all()),before);
   }
  }
 }finally{db.close();}
});

test('payroll period metadata keeps its existing format and localized period labels reuse the same month',async()=>{
 const fixture=await actualPayrollApi();await fixture.setup();const db=fixture.sql();
 try{
  const api=await fixture.route('payroll');await api.GET(new Request('http://test.invalid/api/payroll'));
  db.exec("INSERT INTO personnel(id,personnel_no,full_name,agreed_salary,is_active) VALUES('DIGITS-TEST','DIGITS-TEST','شخص ساختگی آزمون',30000000,1)");
  const row={personnelId:'DIGITS-TEST',personnelNo:'DIGITS-TEST',...Object.fromEntries(PAYROLL_REQUIRED_INPUTS.map(key=>[key,0])),workDays:29};
  for(const periodLabel of ['1403/12','۱۴۰۳/۱۲','١٤٠٣/١٢']){
   for(const action of ['save-payroll','import-payroll']){
    const response=await fixture.post(api,action==='save-payroll'?{action,periodLabel,...row}:{action,periodLabel,filePeriod:'1403/12',selectedPeriod:'1403/12',rows:[row]});
    assert.equal(response.status,200,await response.clone().text());
    assert.equal(db.prepare("SELECT COUNT(*) count FROM payroll_entries WHERE personnel_id='DIGITS-TEST'").get().count,1);
    assert.equal(db.prepare("SELECT period_label,base_salary FROM payroll_entries WHERE personnel_id='DIGITS-TEST'").get().period_label,'1403/12');
   }
  }
  for(const key of ['filePeriod','selectedPeriod'])for(const value of ['۱۴۰۳/۱۲','١٤٠٣/١٢']){
   const response=await fixture.post(api,{action:'import-payroll',periodLabel:'1403/12',filePeriod:'1403/12',selectedPeriod:'1403/12',rows:[row],[key]:value});
   assert.equal(response.status,422,`${key} ${value}`);
  }
 }finally{db.close();}
});
test('actual API preserves omitted same-month fields, explicit zero overwrites; new month fails whole file before writes',async()=>{
 const fixture=await actualPayrollApi();await fixture.setup();const db=fixture.sql();
 try{
 const api=await fixture.route('payroll');await api.GET(new Request('http://test.invalid/api/payroll'));
 db.exec("INSERT INTO personnel(id,personnel_no,full_name,agreed_salary,is_active) VALUES('INPUT','INPUT','شخص ساختگی',0,1)");
 let res=await fixture.post(api,{action:'save-payroll',periodLabel:'1405/07',personnelId:'INPUT',...seed});assert.equal(res.status,200,await res.clone().text());
 const get=period=>({...db.prepare("SELECT * FROM payroll_entries WHERE personnel_id='INPUT' AND period_label=?").get(period)});
 const before=get('1405/07');
 res=await fixture.post(api,{action:'import-payroll',periodLabel:'1405/07',sourceFile:'test',rows:[{personnelNo:'INPUT',personnelName:'شخص ساختگی'}]});assert.equal(res.status,200,await res.clone().text());
 const after=get('1405/07');for(const key of Object.keys(before).filter(k=>!['updated_at'].includes(k)))assert.equal(after[key],before[key],key);
 res=await fixture.post(api,{action:'import-payroll',periodLabel:'1405/07',sourceFile:'test',rows:[{personnelNo:'INPUT',lunchCost:0,notes:''}]});assert.equal(res.status,200,await res.clone().text());assert.equal(get('1405/07').lunch_cost,0);assert.equal(get('1405/07').notes,'');
 const count=db.prepare('SELECT count(*) n FROM payroll_import_batches').get().n;
 res=await fixture.post(api,{action:'import-payroll',periodLabel:'1405/08',sourceFile:'test',rows:[{personnelNo:'INPUT',...seed,bankName:'must not write'},{personnelNo:'INPUT',baseSalary:0}]});assert.equal(res.status,400);assert.match((await res.json()).error,/ستون.*مالی.*مبلغ اضافه/);
 assert.equal(db.prepare("SELECT count(*) n FROM payroll_entries WHERE period_label='1405/08'").get().n,0);assert.equal(db.prepare("SELECT bank_name FROM personnel WHERE id='INPUT'").get().bank_name,'');assert.equal(db.prepare('SELECT count(*) n FROM payroll_import_batches').get().n,count);
 res=await fixture.post(api,{action:'import-payroll',periodLabel:'1405/08',sourceFile:'test',rows:[{personnelNo:'INPUT',personnelName:'شخص ساختگی',workDays:30,...Object.fromEntries(PAYROLL_REQUIRED_INPUTS.map(key=>[key,0]))}]});assert.equal(res.status,200,await res.clone().text());assert.equal(get('1405/08').lunch_cost,0);assert.equal(get('1405/08').net_pay,0);assert.equal(get('1405/07').disciplinary_fine,20000);
 db.exec("UPDATE personnel SET agreed_salary=30000000 WHERE id='INPUT'");
 res=await fixture.post(api,{action:'import-payroll',periodLabel:'1405/09',sourceFile:'test',rows:[{personnelNo:'INPUT',workDays:15,...Object.fromEntries(PAYROLL_REQUIRED_INPUTS.map(key=>[key,0]))}]});assert.equal(res.status,200,await res.clone().text());assert.equal(get('1405/09').base_salary,15000000);assert.equal(get('1405/09').net_pay,15000000);

 }finally{db.close();}
});

test('actual downloadable template binary to actual importer to real API preserves all raw inputs and calculated snapshot',async()=>{
 const source=readAppPageSource();
 const ast=ts.createSourceFile('page.tsx',source,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
 const wanted=new Set(['normalizeWorkbookText','localizedNumber','leaveBreakdown','importPayroll','jalaliMonths','formatNumber','downloadPayrollInputTemplate']),parts=[];
 function visit(n){if(ts.isVariableDeclaration(n)&&ts.isIdentifier(n.name)&&wanted.has(n.name.text))parts.push('const '+n.getText(ast)+';');ts.forEachChild(n,visit);}visit(ast);assert.equal(parts.length,7);
 const code=ts.transpileModule(parts.join('\n')+'\nglobalThis.download=downloadPayrollInputTemplate;globalThis.runImport=importPayroll;',{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText;
 const fixture=await actualPayrollApi();await fixture.setup();const db=fixture.sql();
 try{
 const api=await fixture.route('payroll');await api.GET(new Request('http://test.invalid/api/payroll'));
 db.exec("INSERT INTO personnel(id,personnel_no,full_name,agreed_salary,service_route,bank_name,is_active) VALUES('TEMPLATE','TEMPLATE','شخص ساختگی',30000000,'route','preserved-bank',1)");
 db.exec("INSERT INTO daily_report_penalties(id,user_id,personnel_id,report_date,period_label,ordinal,amount_rial,status,created_at) VALUES('TEMPLATE-FINE','TEMPLATE-USER','TEMPLATE','2026-10-19','1405/07',1,2000000,'posted','synthetic-local-only')");
 const state={error:'',writes:[],bytes:null};
 const context={formatLocalNumber,...money,PAYROLL_INPUT_COLUMNS,Error,periodLabel:'1405/07',setPeriodLabel(){},setSaving(){},setError(v){state.error=v;},setMessage(){},loadXlsx:async()=>XLSX,writeRtlWorkbook:async workbook=>{state.bytes=XLSX.write(workbook,{type:'buffer',bookType:'xlsx'});},mutate:async payload=>{state.writes.push(payload);const res=await fixture.post(api,payload);assert.equal(res.status,200,await res.clone().text());return (await res.json()).operationSummary;}};
 vm.runInNewContext(code,context);await context.download();assert.ok(state.bytes.length>1000);
 const workbook=XLSX.read(state.bytes,{type:'buffer'}),sheet=workbook.Sheets[workbook.SheetNames[0]];
 assert.equal(XLSX.utils.sheet_to_json(sheet,{header:1}).length,1);
 const values={...seed,personnelNo:'TEMPLATE',personnelName:'شخص ساختگی',serviceDriverCost:70000,advanceSequence:2,reportedLeaveDays:1,reportedLeaveMinutes:30,totalLeaveUsedText:'1 روز',notes:'template roundtrip'};
 XLSX.utils.sheet_add_aoa(sheet,[PAYROLL_INPUT_COLUMNS.map(({key})=>values[key]??'')],{origin:'A2'});
 const bytes=XLSX.write(workbook,{type:'buffer',bookType:'xlsx'}),file={name:'BPA-Payroll-Input-1405-07.xlsx',arrayBuffer:async()=>bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength)};
 await context.runImport(file);assert.equal(state.error,'');assert.equal(state.writes.length,1);
 const get=()=>({...db.prepare("SELECT * FROM payroll_entries WHERE personnel_id='TEMPLATE' AND period_label='1405/07'").get()});const before=get();assert.ok(before.id,JSON.stringify({writes:state.writes,rows:db.prepare('SELECT personnel_id,period_label FROM payroll_entries').all()}));
 for(const key of PAYROLL_REQUIRED_INPUTS.filter(k=>k!=='baseSalary'&&k!=='overtimeAmount'))assert.equal(before[key.replace(/[A-Z]/g,c=>'_'+c.toLowerCase())],values[key],key);
 assert.equal(before.base_salary,30000000);assert.equal(before.gross_pay,30970000);assert.equal(before.daily_report_fine,2000000);assert.equal(before.total_deductions,2750000);assert.equal(before.net_pay,28220000);assert.equal(before.overtime_minutes,0);assert.equal(before.overtime_amount,0);
 const saved=db.prepare("SELECT source_minutes,source_amount_rial FROM payroll_overtime_sources WHERE entry_id=?").get(before.id);assert.equal(saved.source_minutes,95);assert.equal(saved.source_amount_rial,1000000);assert.equal(before.advance_sequence,2);
 assert.equal(db.prepare("SELECT bank_name FROM personnel WHERE id='TEMPLATE'").get().bank_name,'preserved-bank');
 await context.runImport(file);assert.equal(state.error,'');const after=get();for(const key of Object.keys(before).filter(k=>k!=='updated_at'))assert.equal(after[key],before[key],key);
 }finally{db.close();}
});

test.after(()=>{delete globalThis.__erpRegression;});

test('a late payroll import database failure rolls back earlier salaries, bank edits and audits',async()=>{
 const fixture=await actualPayrollApi();await fixture.setup();const db=fixture.sql();
 try {
  const api=await fixture.route('payroll');await api.GET(new Request('http://test.invalid/api/payroll'));
  const rows=Array.from({length:22},(_,i)=>({personnelNo:'IMP-'+i,personnelName:'fixture '+i,bankName:'updated',...seed}));
  const insert=db.prepare("INSERT INTO personnel(id,personnel_no,full_name,bank_name,is_active) VALUES(?,?,?,'original',1)");
  for(const row of rows)insert.run(row.personnelNo,row.personnelNo,row.personnelName);
  db.exec("CREATE TRIGGER reject_last BEFORE INSERT ON payroll_entries WHEN NEW.personnel_id='IMP-21' BEGIN SELECT RAISE(ABORT,'synthetic late error'); END");
  const submit=()=>fixture.post(api,{action:'import-payroll',periodLabel:'1405/07',sourceFile:'fixture',rows});
  const failed=await submit();assert.ok(failed.status>=400);
  assert.equal(db.prepare("SELECT count(*) n FROM payroll_entries WHERE personnel_id LIKE 'IMP-%'").get().n,0);
  assert.equal(db.prepare("SELECT count(*) n FROM personnel WHERE id LIKE 'IMP-%' AND bank_name<>'original'").get().n,0);
  assert.equal(db.prepare("SELECT count(*) n FROM audit_events WHERE action='update_personnel_bank_import'").get().n,0);
  db.exec('DROP TRIGGER reject_last');
  const saved=await submit();assert.equal(saved.status,200,await saved.text());
  assert.equal(db.prepare("SELECT count(*) n FROM payroll_entries WHERE personnel_id LIKE 'IMP-%'").get().n,22);
  assert.equal(db.prepare("SELECT count(*) n FROM audit_events WHERE action='update_personnel_bank_import'").get().n,22);
  assert.equal(db.prepare("SELECT count(*) n FROM payroll_import_batches WHERE json_extract(detail_json,'$.status')='complete'").get().n,1);
 } finally {db.close();}
});
