import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import XLSX from 'xlsx-js-style';
import {parseAttendanceWorkbook} from '../app/lib/attendance-workbook.mjs';

const source=readFileSync(new URL('../app/components/workspaces/PayrollView.tsx',import.meta.url),'utf8');
const ast=ts.createSourceFile('PayrollView.tsx',source,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
const wanted=new Set(['importAttendance']);
const declarations=[];
function visit(node){if(ts.isVariableDeclaration(node)&&ts.isIdentifier(node.name)&&wanted.has(node.name.text))declarations.push('const '+node.getText(ast)+';');ts.forEachChild(node,visit);}visit(ast);
assert.equal(declarations.length,wanted.size);
const code=ts.transpileModule(declarations.join('\n')+'\nglobalThis.runImport=importAttendance;',{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText;

async function upload(matrix,{rejectLoader=false}={}){
 const state={posts:[],saving:false,error:'',loads:0};
 const context=vm.createContext({Intl,Error,parseAttendanceWorkbook,periodLabel:'1405/07',
  // A cold page has not populated the optional shared XLSX preload.
  XLSX:undefined,loadXlsx:async()=>{state.loads++;await Promise.resolve();if(rejectLoader)throw Error('بارگیری ابزار فایل انجام نشد');return XLSX;},
  setSaving:value=>{state.saving=value;},setError:value=>{state.error=value;},setMessage:()=>{},setPeriodLabel:()=>{},formatNumber:String,
  mutate:async payload=>{state.posts.push(JSON.parse(JSON.stringify(payload)));return {matchedRows:1,totalRows:1};}});
 vm.runInContext(code,context);
 const workbook=XLSX.utils.book_new();XLSX.utils.book_append_sheet(workbook,XLSX.utils.aoa_to_sheet(matrix),'گزارش');
 const bytes=XLSX.write(workbook,{type:'buffer',bookType:'xlsx'});
 await context.runImport({name:'synthetic-attendance.xlsx',arrayBuffer:async()=>bytes});
 return state;
}

test('AUD14 cold attendance upload awaits spreadsheet loading and parses a supported binary flat report',async()=>{
 const state=await upload([['شماره پرسنلی','نام و نام خانوادگی','تاریخ','ورود','خروج','کارکرد'],['TEST-ONLY','پرسنل ساختگی','۱۴۰۵/۰۷/۰۱','07:00','17:00','09:00']]);
 assert.equal(state.error,'');assert.equal(state.loads,1);assert.equal(state.saving,false);
 assert.equal(state.posts.length,1);assert.equal(state.posts[0].action,'import-attendance');
 assert.equal(state.posts[0].rows[0].workedMinutes,540);assert.equal(state.posts[0].rows[0].workDate,'1405/07/01');
});

test('AUD14 cold attendance upload preserves the supported Zaman Pardaz block layout',async()=>{
 const identity=Array(51).fill('');identity[17]='999';identity[22]='کد پرسنلی :';identity[25]='شخص ساختگی';identity[32]='پرسنل :';identity[45]='گزارش فردی';
 const header=Array(51).fill('');header[35]='تاریخ';
 const row=Array(51).fill('');Object.assign(row,{35:'1405/07/02',27:'07:00',23:'17:00',9:'09:00',2:'00:30',29:'حاضر'});
 const state=await upload([identity,header,row]);
 assert.equal(state.error,'');assert.equal(state.posts.length,1);
 assert.equal(state.posts[0].rows[0].deviceCode,'999');assert.equal(state.posts[0].rows[0].personnelName,'شخص ساختگی');
 assert.equal(state.posts[0].rows[0].overtimeMinutes,30);
});

test('each individual report uses its person header rather than the adjacent personnel group number',async()=>{
 const block=(code,name)=>{
  const group=Array(51).fill('');Object.assign(group,{12:'1',14:'کد پرسنلی گروه :',25:'1',32:'گروه پرسنلی :'});
  const person=Array(51).fill('');Object.assign(person,{17:code,22:'کد پرسنلی :',25:name,32:'پرسنل :',45:'گزارش فردی'});
  const header=Array(51).fill('');header[35]='تاریخ';
  const day=Array(51).fill('');day[35]='1405/07/02';day[27]='08:00';
  return [group,person,header,day];
 };
 const state=await upload([...block('101','همکار الف'),...block('102','همکار ب')]);
 assert.equal(state.error,'');
 assert.deepEqual(state.posts[0].rows.map(r=>[r.deviceCode,r.personnelName]),[['101','همکار الف'],['102','همکار ب']]);
});

test('a full 31-day block survives spacer lines and a second employee with an alternate personnel-code label',async()=>{
 const header=Array(51).fill('');header[35]='تاریخ';
 const block=(code,name,label)=>{const group=Array(51).fill('');group[17]='7';group[22]='کد گروه';group[25]='گروه نمونه';group[32]='نام گروه';
  const person=Array(51).fill('');person[12]='9';person[14]='شناسه';person[17]=code;person[22]=label;person[25]=name;person[32]='پرسنل';person[45]='گزارش فردی';
  return [group,person,header];};
 const day=n=>{const row=Array(51).fill('');row[35]='1405/06/'+String(n).padStart(2,'0');row[27]='07:00';row[23]='17:00';row[41]='شنبه';return row;};
 const matrix=[...block('101','همکار الف','کد پرسنلی'),...Array.from({length:30},(_,i)=>day(i+1)),[],day(31),...block('102','همکار ب','شماره پرسنلی'),day(31)];
 const state=await upload(matrix);assert.equal(state.error,'');assert.equal(state.posts.length,1);
 const rows=state.posts[0].rows;assert.equal(rows.length,32);
 assert.deepEqual(rows.slice(-2).map(r=>[r.deviceCode,r.personnelName,r.workDate]),[['101','همکار الف','1405/06/31'],['102','همکار ب','1405/06/31']]);
});

test('AUD14 spreadsheet loader failure is visible, releases saving state and submits no attendance',async()=>{
 const state=await upload([],{rejectLoader:true});assert.match(state.error,/بارگیری ابزار فایل/);
 assert.equal(state.posts.length,0);assert.equal(state.saving,false);
});

test('shift and chart definitions share the base group while payroll and leave stay in payroll',()=>{
 const text=readFileSync(new URL('../app/components/workspaces/WorkspaceShared.tsx',import.meta.url),'utf8');
 const ast=ts.createSourceFile('WorkspaceShared.tsx',text,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
 let initializer;function find(node){if(ts.isVariableDeclaration(node)&&node.name.getText(ast)==='navItems')initializer=node.initializer.getText(ast);ts.forEachChild(node,find);}find(ast);
 const nav=vm.runInNewContext(ts.transpileModule('globalThis.result='+initializer,{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText+';result');
 for(const id of ['org-chart','shift-definitions'])assert.equal(nav.find(item=>item.id===id).group,'تعاریف پایه');
 for(const id of ['payroll','leave'])assert.equal(nav.find(item=>item.id===id).group,'حقوق و دستمزد');
});

test('impossible Mehr 31 in a flat attendance sheet is rejected and submits nothing',async()=>{
 const state=await upload([['شماره پرسنلی','نام و نام خانوادگی','تاریخ','ورود','خروج','کارکرد'],['TEST-ONLY','پرسنل ساختگی','۱۴۰۵/۰۷/۳۱','07:00','17:00','09:00']]);
 assert.match(state.error,/1405\/07\/31/);
 assert.equal(state.posts.length,0);
 assert.equal(state.saving,false);
});

// These two synthetic exports exercise the file-selection handler over real XLSX bytes.
test('named device columns follow each report header, total overtime and ordered punches',async()=>{
 const person=(name,code)=>[code,'کد پرسنلی',name,'پرسنل','گزارش فردی'];
 const header=['تاریخ','اضافه کار آخر وقت','خروج ۳','کارکرد موظفی','ورود ٢','روز','خروج ۲','کارکرد','وضعیت','ورود ۱','مجموع اضافه کار','کسر کار','تأخیر','تعجیل','خروج ۱'];
 const day=['۱۴۰۵/۰۸/۰۱','00:35','01:20','10:00','23:00','جمعه','23:50','۰۸:۱۵','حاضر','۲۰:۰۰','۰۰:۵۹','00:10','00:03','00:07','22:55'];
 const other=['تاریخ','ورود ۱','خروج ۱','کارکرد','وضعیت','مرخصی ساعتی'];
 const state=await upload([person('فرد ساختگی الف','۱۱۱'),header,day,[],person('فرد ساختگی ب','۲۲۲'),other,['١٤٠٥/٠٨/٠٢','07:00','16:00','09:00','حاضر','00:15']]);
 assert.equal(state.error,'');assert.equal(state.posts.length,1);
 assert.deepEqual(state.posts[0].rows,[{personnelName:'فرد ساختگی الف',deviceCode:'111',workDate:'1405/08/01',firstIn:'20:00',lastOut:'01:20',weekday:'جمعه',workedMinutes:495,status:'حاضر',overtimeMinutes:59,undertimeMinutes:10,delayMinutes:3,earlyLeaveMinutes:7},{personnelName:'فرد ساختگی ب',deviceCode:'222',workDate:'1405/08/02',firstIn:'07:00',lastOut:'16:00',workedMinutes:540,status:'حاضر',hourlyLeaveMinutes:15}]);
});

test('ambiguous device labels reject the whole workbook without submitting an earlier valid block',async()=>{
 const identity=['123','کد پرسنلی','همکار آزمایشی','پرسنل','گزارش فردی'];
 for(const header of [['تاریخ','کارکرد','کارکرد'],['تاریخ','ورود ۱','ورود 1'],['تاریخ','وضعیت','تاریخ']]){
  const state=await upload([identity,['تاریخ','کارکرد'],['1405/08/01','09:00'],identity,header,['1405/08/02','12:00','13:00']]);
  assert.ok(state.error);assert.equal(state.posts.length,0);
 }
});

test('flat files omit missing fields and do not confuse required work or end-of-day overtime with totals',async()=>{
 const state=await upload([['نام و نام خانوادگی','تاریخ','کارکرد موظفی','اضافه کار آخر وقت','کارکرد','روز هفته'],['فرد ساختگی','١٤٠٥-٠٨-٠٢','10:00','02:00','09:00','شنبه']]);
 assert.equal(state.error,'');
 assert.deepEqual(state.posts[0].rows,[{personnelName:'فرد ساختگی',deviceCode:'',workDate:'1405/08/02',workedMinutes:540,weekday:'شنبه'}]);
});

test('flat header unit suffixes accept elapsed time and explicitly labelled numeric minutes and hours',async()=>{
 const state=await upload([['نام','تاریخ','کارکرد (ساعت)','اضافه‌کار (ساعت:دقیقه)','تاخیر [دقیقه]','کسر کار به دقیقه','تعجیل (ساعت)','اضافه کار آخر وقت (دقیقه)'],['نام نمونه','۱۴۰۵/۰۸/۰۷','8.5','01:05','۰۷','١٢','00:09','20']]);
 assert.equal(state.error,'');assert.deepEqual(state.posts[0].rows,[{deviceCode:'',personnelName:'نام نمونه',workDate:'1405/08/07',workedMinutes:510,overtimeMinutes:65,delayMinutes:7,undertimeMinutes:12,earlyLeaveMinutes:9}]);
 const unknown=await upload([['نام','تاریخ','کارکرد (ثانیه)','وضعیت'],['نام نمونه','1405/08/07','60','حاضر']]);
 assert.match(unknown.error,/واحد/);assert.equal(unknown.posts.length,0);
});

test('standalone title rows and repeated daily headings do not create or discard individual records',async()=>{
 const identity=['123','کد پرسنلی','نام نمونه','پرسنل','گزارش فردی'];
 const state=await upload([['گزارش فردی'],identity,['تاریخ','کارکرد'],['1405/08/01','08:00'],['وضعیت','کارکرد','تاریخ'],['حاضر','09:00','1405/08/02']]);
 assert.equal(state.error,'');assert.deepEqual(state.posts[0].rows.map(row=>[row.workDate,row.workedMinutes]),[['1405/08/01',480],['1405/08/02',540]]);
});
