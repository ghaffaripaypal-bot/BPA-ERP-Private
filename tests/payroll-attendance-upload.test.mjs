import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import XLSX from 'xlsx-js-style';
import {extractAttendanceBlockIdentity} from '../app/lib/personnel-identity.mjs';
import {isValidJalaliDate} from '../app/lib/production-period.mjs';

const source=readFileSync(new URL('../app/components/workspaces/PayrollView.tsx',import.meta.url),'utf8');
const ast=ts.createSourceFile('PayrollView.tsx',source,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
const wanted=new Set(['normalizeWorkbookText','timeMinutes','importAttendance']);
const declarations=[];
function visit(node){if(ts.isVariableDeclaration(node)&&ts.isIdentifier(node.name)&&wanted.has(node.name.text))declarations.push('const '+node.getText(ast)+';');ts.forEachChild(node,visit);}visit(ast);
assert.equal(declarations.length,wanted.size);
const code=ts.transpileModule(declarations.join('\n')+'\nglobalThis.runImport=importAttendance;',{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText;

async function upload(matrix,{rejectLoader=false}={}){
 const state={posts:[],saving:false,error:'',loads:0};
 const context=vm.createContext({Intl,Error,extractAttendanceBlockIdentity,isValidJalaliDate,periodLabel:'1405/07',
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
