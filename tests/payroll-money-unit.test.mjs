import {formatLocalNumber} from '../app/lib/locale-format.mjs';
import {refreshWorkPayroll} from '../app/lib/payroll-overtime.mjs';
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

test.after(()=>{delete globalThis.__erpRegression;});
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
  for(const field of ['base_salary','undertime_amount','insurance_deduction','tax_deduction','other_earnings'])assert.ok(before[field]>0,field);
  assert.equal(before.overtime_amount,0);assert.equal(before.gross_pay,20900000);assert.equal(before.total_deductions,750000);assert.equal(before.net_pay,20150000);
  const data=await(await api.GET(new Request('http://test.invalid/api/payroll'))).json();
  const row=data.payrollEntries.find(row=>row.personnelId==='FIN96');assert.ok(row);
  const h=harness({entry:row,mutate:async payload=>{const response=await post(api,payload);assert.equal(response.status,200,await response.clone().text());return response.json();}});
  await h.export();assert.ok(h.state.bytes?.length>1000);
  const workbook=XLSX.read(h.state.bytes,{type:'buffer'}),rows=XLSX.utils.sheet_to_json(workbook.Sheets[workbook.SheetNames[0]],{header:1});
  const monetaryHeaders=rows[0].filter(header=>/هزینه|جریمه|پاداش|کسر_مساعده|سایر_کسورات|ناخالص|^کسورات|^خالص/.test(header));
  assert.ok(monetaryHeaders.length>=11);assert.ok(monetaryHeaders.every(header=>header.includes('ریال')));
  assert.equal(rows[1][rows[0].indexOf('خالص (ریال)')],20150000);assert.equal(rows[1][rows[0].indexOf('جریمه_انضباطی (ریال)')],20000);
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
 }finally{sql().close();}
});

test('hour aliases convert once while hour/minute ambiguity stops before mutation',async()=>{
 const h=harness();await h.importMatrix([['نام و نام خانوادگی','ساعات اضافه کاری','اضافه کار دقیقه'],['شخص ساختگی',1.5,90]]);
 assert.equal(h.state.writes.length,0);assert.match(h.state.error,/ستون.*اضافه‌کاری.*ساعت.*دقیقه/);
});


test('monthly payroll and downloaded Excel use final approved time, frozen salary and scoped leave categories',async()=>{
 const fixture=await actualPayrollApi();await fixture.setup();
 const db=fixture.sql(),api=await fixture.route('payroll');
 const actor=globalThis.__erpRegression.user,oldId=actor.id;actor.id='usr-milad-zamani';
 try{
  await api.GET(new Request('http://local/api/payroll'));
  db.exec("INSERT INTO personnel(id,personnel_no,full_name,agreed_salary) VALUES('RATE','RATE','Synthetic rate',19200000)");
  const input={action:'save-payroll',periodLabel:'1405/07',personnelId:'RATE',workDays:15,overtimeMinutes:120,overtimeAmount:900000,taxDeduction:50000};
  const save=async(payload)=>{const r=await fixture.post(api,payload);assert.equal(r.status,200,await r.clone().text());};
  const read=async()=>{const r=await api.GET(new Request('http://local/api/payroll'));return (await r.json()).payrollEntries.find(p=>p.personnelId==='RATE'&&p.periodLabel==='1405/07');};
  const insertWork=db.prepare(`INSERT INTO personnel_work_records(id,personnel_id,personnel_name,work_type,work_date,start_time,end_time,minutes,notes,request_key,created_by_user_id,created_by_name)
    VALUES(?,'RATE','synthetic','overtime',?,'16:00','18:00',?,'',?,'actor','actor')`);
  function work(id,date,minutes,status,policy){
   insertWork.run(id,date,minutes,id);
   db.prepare('INSERT INTO personnel_work_approvals(work_id,status,final_user_id,final_reviewed_at) VALUES(?,?,?,?)').run(id,status,'decider','2026-11-23');
   db.prepare("INSERT INTO audit_events(id,area,action,entity_type,entity_id,summary,after_data,created_by_user_id,created_by_name) VALUES(?,'personnel','approve_work','personnel_work',?,'',?,'decider','decider')").run(id,id,JSON.stringify({approvalPolicy:policy}));
  }
  work('pending','1405/07/01',180,'pending_manager','factory-manager-v1');
  work('rejected','1405/07/02',90,'rejected','factory-manager-v1');
  work('legacy','1405/07/03',120,'registered','legacy');
  work('next-month','1405/08/01',180,'registered','factory-manager-v1');
  await save(input);
  let entry=await read();
  assert.deepEqual([entry.overtimeMinutes,entry.overtimeAmount,entry.grossPay,entry.netPay],[0,0,9600000,9550000]);
  assert.deepEqual([entry.sourceOvertimeMinutes,entry.sourceOvertimeAmount,entry.overtimeMonthlyBase],[120,900000,19200000]);
  db.exec("UPDATE personnel SET agreed_salary=99000000 WHERE id='RATE'");
  work('approved1','1405/07/04',31,'registered','factory-manager-v1');
  work('approved2','1405/07/05',29,'registered','factory-manager-v1');
  db.exec("INSERT INTO audit_events SELECT 'dup',area,action,entity_type,entity_id,summary,before_data,after_data,created_by_user_id,created_by_name,created_at FROM audit_events WHERE id='approved1'");
  const d1=globalThis.__erpRegression.d1();
  await d1.batch(refreshWorkPayroll(d1,'RATE','1405/07/04',{enroll:true}));
  await save({action:'import-payroll',periodLabel:'1405/07',rows:[{personnelNo:'RATE',notes:'partial'}]});
  const leave=db.prepare(`INSERT INTO personnel_leaves(id,personnel_id,personnel_name,leave_category,leave_type,leave_date,covered_dates,minutes,status,created_by_user_id,created_by_name)
   VALUES(?,'RATE','synthetic',?,?,?,?,?,?,'actor','actor')`);
  leave.run('sick','sick','daily','1405/07/30','["1405/07/30","1405/08/01"]',0,'registered');
  leave.run('bonus','incentive','hourly','1405/07/12','[]',35,'registered');
  leave.run('cancel','sick','hourly','1405/07/09','[]',60,'cancelled');
  leave.run('pendingLeave','sick','hourly','1405/07/21','[]',90,'pending_manager');
  leave.run('annual','annual','daily','1405/07/30','["1405/07/30","1405/08/01"]',0,'registered');
  db.prepare(`INSERT INTO personnel_leave_allocations(leave_id,personnel_id,known_basis,annual_minutes,unpaid_minutes,portions)
    VALUES('annual','RATE',1,240,840,?)`).run(JSON.stringify([{date:'1405/07/30',annualMinutes:240,unpaidMinutes:300},{date:'1405/08/01',annualMinutes:0,unpaidMinutes:540}]));
  entry=await read();
  assert.deepEqual([entry.overtimeMinutes,entry.overtimeAmount,entry.grossPay,entry.netPay,entry.sourceOvertimeMinutes],[60,140000,9740000,9690000,120]);
  assert.deepEqual(entry.approvedLeave,{sickMinutes:540,incentiveMinutes:35,absenceMinutes:0,unpaidMinutes:300});
  assert.deepEqual([entry.leaveDays,entry.leaveMinutes],[0,240]);
  const h=harness({entry});await h.export();
  const wb=XLSX.read(h.state.bytes,{type:'buffer'});
  const [result]=XLSX.utils.sheet_to_json(wb.Sheets['حقوق و دستمزد']);
  for(const [key,value] of Object.entries({'اضافه_کار_دقیقه':60,'اضافه‌کار قابل پرداخت (ریال)':140000,'دقیقه اضافه‌کار منبع':120,'مبلغ اضافه‌کار منبع (ریال)':900000,'خالص (ریال)':9690000,'استعلاجی_دقیقه':540,'تشویقی_دقیقه':35,'مازاد_بدون_حقوق_دقیقه':300,'استحقاقی_ساعتی_دقیقه':240}))assert.equal(result[key],value,key);
  db.exec("UPDATE personnel_work_approvals SET status='pending_manager' WHERE work_id='approved1'");
  await d1.batch(refreshWorkPayroll(d1,'RATE','1405/07/04'));
  entry=await read();assert.equal(entry.overtimeMinutes,29);assert.equal(entry.overtimeAmount,67667);
  db.exec("INSERT INTO payroll_entries(id,personnel_id,personnel_name,period_label,overtime_minutes,overtime_amount,net_pay,created_by_name,created_by_user_id) VALUES('OLD','RATE','synthetic','1404/01',120,777,888,'actor','actor')");
  await read();await d1.batch(refreshWorkPayroll(d1,'RATE','1404/01/01'));
  const legacy=db.prepare("SELECT overtime_minutes,overtime_amount,net_pay FROM payroll_entries WHERE id='OLD'").get();
  assert.deepEqual(Object.values(legacy),[120,777,888]);
  db.exec("UPDATE payroll_entries SET work_days=15,base_salary=9600000,gross_pay=9600777,net_pay=9600777 WHERE id='OLD'");
  work('late','1404/01/03',60,'registered','factory-manager-v1');
  await d1.batch(refreshWorkPayroll(d1,'RATE','1404/01/03',{enroll:true}));
  db.exec("UPDATE personnel SET agreed_salary=0 WHERE id='RATE'");
  work('new-partial','1405/06/01',60,'registered','factory-manager-v1');
  const partial={...input,periodLabel:'1405/06',workDays:15,baseSalary:9600000};
  await save(partial);
  const currentPartial=async()=> (await (await api.GET(new Request('http://local/api/payroll'))).json()).payrollEntries.find(p=>p.periodLabel==='1405/06'&&p.personnelId==='RATE');
  let calculated=await currentPartial();assert.equal(calculated.unratedOvertimeMinutes,60);assert.equal(calculated.overtimeAmount,0);
  assert.equal(calculated.grossPay,9600000);assert.equal(calculated.netPay,9550000);assert.equal(calculated.sourceOvertimeAmount,900000);
  await save({action:'import-payroll',periodLabel:'1405/06',rows:[{personnelNo:'RATE',notes:'unrated partial import'}]});
  assert.equal((await currentPartial()).overtimeAmount,0);
  const hRate=harness({mutate:async payload=>{await save({...payload,periodLabel:'1405/06',filePeriod:'1405/06',selectedPeriod:'1405/06'});return {matchedRows:1,totalRows:1};}});
  await hRate.importMatrix([['شماره پرسنلی','نام و نام خانوادگی','مبنای ماهانه اضافه کار (ریال)'],['RATE','Synthetic rate',19200000]]);
  assert.equal(hRate.state.error,'');assert.equal(hRate.state.writes[0].rows[0].overtimeMonthlyBase,19200000);
  calculated=await currentPartial();assert.equal(calculated.unratedOvertimeMinutes,0);assert.equal(calculated.overtimeAmount,140000);assert.equal(calculated.baseSalary,9600000);
  const historic=async()=> (await (await api.GET(new Request('http://local/api/payroll'))).json()).payrollEntries.find(p=>p.id==='OLD');
  let old=await historic();assert.equal(old.overtimeMonthlyBase,null);assert.equal(old.unratedOvertimeMinutes,60);assert.equal(old.netPay,9600777);
  const pending=harness({entry:old});await pending.export();
  const pendingBook=XLSX.read(pending.state.bytes,{type:'buffer'}),[pendingRow]=XLSX.utils.sheet_to_json(pendingBook.Sheets['حقوق و دستمزد']);
  assert.equal(pendingRow['اضافه‌کار قابل پرداخت (ریال)'],'نیازمند محاسبه');assert.equal(pendingRow['دقیقه تأییدشده در انتظار نرخ'],60);
  const resolve={...input,periodLabel:'1404/01',baseSalary:9600000,overtimeAmount:777,taxDeduction:0};
  assert.equal((await fixture.post(api,resolve)).status,422);
  await save({...resolve,overtimeMonthlyBase:19200000});
  old=await historic();assert.equal(old.overtimeAmount,140000);assert.equal(old.netPay,9740000);assert.equal(old.unratedOvertimeMinutes,0);
 }finally{actor.id=oldId;db.close();}
});

test('unit rejection preserves selected period even when filename and sheet infer another month',async()=>{
 for(const unit of ['تومان','ریال / تومان']){
  const h=harness();await h.importMatrix([['نام و نام خانوادگی',`حقوق دریافتی (${unit})`],['شخص ساختگی',1800000]],'آبان');
  assert.equal(h.state.writes.length,0);assert.equal(h.state.period,'1405/07');assert.match(h.state.error,/واحد ستون/);
 }
});
