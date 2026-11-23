import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';
import {importRowWindow,ATTENDANCE_IMPORT_ROW_LIMIT,PAYROLL_IMPORT_ROW_LIMIT} from '../app/lib/import-row-window.mjs';

test('a partial device report preserves missing daily fields, including approved-access hourly leave, but accepts explicit zero',async()=>{
 const fixture=await actualPayrollApi();await fixture.setup();const db=fixture.sql();
 const originalUser=globalThis.__erpRegression.user;
 globalThis.__erpRegression.user={...originalUser,id:'usr-milad-zamani'};
 try{
  const api=await fixture.route('payroll');await api.GET(new Request('http://test.invalid/api/payroll'));
  db.prepare('INSERT INTO personnel(id,personnel_no,full_name,is_active) VALUES(?,?,?,1)').run('PARTIAL-ATT','T-900','پرسنل آزمون ستونی');
  const key={deviceCode:'T-900',personnelName:'پرسنل آزمون ستونی',workDate:'1405/08/01'};
  const post=fields=>fixture.post(api,{action:'import-attendance',periodLabel:'1405/08',sourceFile:'synthetic.xlsx',rows:[{...key,...fields}]});
  const read=()=>({...db.prepare('SELECT weekday,status,first_in,last_out,worked_minutes,overtime_minutes,undertime_minutes,delay_minutes,early_leave_minutes,hourly_leave_minutes FROM attendance_records WHERE device_code=? AND work_date=?').get(key.deviceCode,key.workDate)});
  assert.equal((await post({weekday:'جمعه',status:'مرخصی ساعتی',firstIn:'07:55',lastOut:'16:25',workedMinutes:450,overtimeMinutes:10,undertimeMinutes:15,delayMinutes:5,earlyLeaveMinutes:8,hourlyLeaveMinutes:35})).status,200);
  const before=read();assert.equal(before.hourly_leave_minutes,35);
  assert.equal((await post({workedMinutes:420,overtimeMinutes:0})).status,200);
  assert.deepEqual(read(),{...before,worked_minutes:420,overtime_minutes:0});
  assert.equal((await post({hourlyLeaveMinutes:0,lastOut:''})).status,200);
  assert.deepEqual(read(),{...before,worked_minutes:420,overtime_minutes:0,hourly_leave_minutes:0,last_out:''});
  globalThis.__erpRegression.user=originalUser;
  db.prepare('UPDATE attendance_records SET hourly_leave_minutes=35 WHERE device_code=?').run(key.deviceCode);
  assert.equal((await post({hourlyLeaveMinutes:0,status:'حاضر',workedMinutes:390})).status,200);
  assert.equal(read().hourly_leave_minutes,35);
  assert.equal(read().status,before.status);
 }finally{globalThis.__erpRegression.user=originalUser;db.close();}
});

async function actualPayrollApi(){
 const file=new URL('./erp-production-regressions.test.mjs',import.meta.url);
 let support=readFileSync(file,'utf8').split('\ntest(')[0];
 support=support.replace('const root = new URL("../", import.meta.url);',`const root = new URL(${JSON.stringify(new URL('../',import.meta.url).href)});`)
  .replace(/from (["'])(\.\.?\/[^"']+)\1/g,(_match,_quote,path)=>'from '+JSON.stringify(new URL(path,file).href))
  .replace('from "typescript"','from '+JSON.stringify(pathToFileURL(createRequire(import.meta.url).resolve('typescript')).href));
 return import('data:text/javascript;base64,'+Buffer.from(support+'\nexport {setup,route,post};export const sql=()=>database;').toString('base64'));
}

test('import caps keep the leading rows and report omitted tails for payroll and attendance',()=>{
 assert.equal(PAYROLL_IMPORT_ROW_LIMIT,5000);
 assert.equal(ATTENDANCE_IMPORT_ROW_LIMIT,10000);
 const payroll=importRowWindow(Array.from({length:5001},(_,i)=>({id:i})),PAYROLL_IMPORT_ROW_LIMIT);
 assert.equal(payroll.rows.length,5000);
 assert.equal(payroll.omittedRows,1);
 assert.equal(payroll.rows[0].id,0);
 assert.equal(payroll.rows[4999].id,4999);
 const attendance=importRowWindow(Array.from({length:10000},(_,i)=>({id:i})),ATTENDANCE_IMPORT_ROW_LIMIT);
 assert.equal(attendance.rows.length,10000);
 assert.equal(attendance.omittedRows,0);
 assert.deepEqual(importRowWindow(null,PAYROLL_IMPORT_ROW_LIMIT),{rows:[],omittedRows:0});
});

test('payroll and attendance import routes record omittedRows instead of silently dropping the file tail',()=>{
 const source=readFileSync(new URL('../app/api/payroll/route.ts',import.meta.url),'utf8');
 assert.match(source,/importRowWindow\(payload\.rows, ATTENDANCE_IMPORT_ROW_LIMIT\)/);
 assert.match(source,/importRowWindow\(payload\.rows, PAYROLL_IMPORT_ROW_LIMIT\)/);
 assert.match(source,/omittedRows/);
 assert.equal((source.match(/type: "attendance-import".*omittedRows/s)||[]).length,1);
 assert.equal((source.match(/type: "payroll-import".*omittedRows/s)||[]).length,1);
});

test('attendance import rejects an impossible Mehr 31 date and writes no attendance',async()=>{
 const fixture=await actualPayrollApi();await fixture.setup();const db=fixture.sql();
 try{
  const api=await fixture.route('payroll');await api.GET(new Request('http://test.invalid/api/payroll'));
  db.exec("INSERT INTO personnel(id,personnel_no,full_name,agreed_salary,is_active) VALUES('ATT-DATE','ATT-DATE','شخص ساختگی',0,1)");
  const before=db.prepare('SELECT count(*) n FROM attendance_records').get().n;
  const response=await fixture.post(api,{
    action:'import-attendance',
    periodLabel:'1405/07',
    sourceFile:'synthetic.xlsx',
    rows:[{deviceCode:'ATT-DATE',personnelName:'شخص ساختگی',workDate:'1405/07/31',weekday:'',status:'حاضر'}],
  });
  assert.equal(response.status,400);
  assert.match((await response.json()).error,/1405\/07\/31/);
  assert.equal(db.prepare('SELECT count(*) n FROM attendance_records').get().n,before);
 }finally{db.close();}
});

test('attendance rejects conflicting exact identities and ambiguous names without changing earlier attendance',async()=>{
 const fixture=await actualPayrollApi();await fixture.setup();const db=fixture.sql();
 try{
  const api=await fixture.route('payroll');await api.GET(new Request('http://test.invalid/api/payroll'));
  const person=db.prepare('INSERT INTO personnel(id,personnel_no,full_name,agreed_salary,is_active) VALUES(?,?,?,0,1)');
  for(const [id,name] of [['101','شخص ساختگی یک'],['102','شخص ساختگی دو'],['103','نام مشترک آزمون'],['104','نام مشترک آزمون']])person.run('TEST-'+id,id,name);
  const run=rows=>fixture.post(api,{action:'import-attendance',periodLabel:'1405/07',sourceFile:'synthetic.xlsx',rows});
  const row={deviceCode:'101',personnelName:'شخص ساختگی یک',workDate:'1405/07/01',firstIn:'07:00'};
  assert.equal((await run([row])).status,200);
  const duplicate=await run([row,{...row,deviceCode:'X101'}]);assert.equal(duplicate.status,422);
  for(const bad of [{...row,personnelName:'شخص ساختگی دو'},{...row,deviceCode:'',personnelName:'نام مشترک آزمون'}]){
   const response=await run([{...row,firstIn:'10:00'}, {...bad,workDate:'1405/07/02'}]);
   assert.equal(response.status,422);
   assert.deepEqual({...db.prepare("SELECT personnel_id,first_in FROM attendance_records WHERE device_code='101' AND work_date='1405/07/01'").get()},{personnel_id:'TEST-101',first_in:'07:00'});
   assert.equal(db.prepare("SELECT count(*) n FROM attendance_records WHERE work_date='1405/07/02'").get().n,0);
  }
 }finally{db.close();}
});

test('attendance rejects collapsed employee identities and duplicate device days before any upsert or receipt',async()=>{
 const fixture=await actualPayrollApi();await fixture.setup();const db=fixture.sql();
 try{
  const api=await fixture.route('payroll');await api.GET(new Request('http://test.invalid/api/payroll'));
  const run=rows=>fixture.post(api,{action:'import-attendance',periodLabel:'1405/07',sourceFile:'synthetic.xlsx',rows});
  const day={deviceCode:'100',personnelName:'همکار نمونه',workDate:'1405/07/01',firstIn:'08:00'};
  assert.equal((await run([day])).status,200);
  const counts=()=>[db.prepare('SELECT count(*) n FROM attendance_records').get().n,db.prepare("SELECT count(*) n FROM payroll_import_batches WHERE import_type='attendance'").get().n];
  const before=counts();
  for(const rows of [
   [{...day,deviceCode:'۱',personnelName:'1'}],
   [{...day,deviceCode:'',personnelName:''}],
   [{...day,firstIn:'10:00'},{...day,firstIn:'11:00'}],
  ]){
   const response=await run(rows);
   assert.equal(response.status,422);
   assert.deepEqual(counts(),before);
   assert.equal(db.prepare("SELECT first_in FROM attendance_records WHERE device_code='100' AND work_date='1405/07/01'").get().first_in,'08:00');
  }
 }finally{db.close();}
});
