import {readAppPageSource} from './helpers/app-page-source.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import XLSX from 'xlsx-js-style';
import * as money from '../app/lib/payroll-money-unit.mjs';

// Exercise the actual importer with header-only workbooks: no personnel or
// private financial records are created, and every attempted POST is observed.
const source=readAppPageSource();
const ast=ts.createSourceFile('page.tsx',source,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
const wanted=new Set(['normalizeWorkbookText','localizedNumber','leaveBreakdown','importPayroll','jalaliMonths','formatNumber']);
const declarations=[];
function visit(node){if(ts.isVariableDeclaration(node)&&ts.isIdentifier(node.name)&&wanted.has(node.name.text))declarations.push('const '+node.getText(ast)+';');ts.forEachChild(node,visit);}visit(ast);
assert.equal(declarations.length,wanted.size);
const code=ts.transpileModule(declarations.join('\n')+'\nglobalThis.runImport=importPayroll;', {compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText;

async function rejectedImport(headers,{rows=[],confirmed=false}={}){
 const state={period:'1405/07',posts:[],error:'',saving:false,confirmations:[]};
 const context=vm.createContext({...money,console,Intl,Error,periodLabel:state.period,
  loadXlsx:async()=>XLSX,setSaving:value=>{state.saving=value;},setError:value=>{state.error=value;},setMessage:()=>{},
  setPeriodLabel:value=>{state.period=value;},mutate:async value=>{state.posts.push(value);},
  openDialog:async value=>{state.confirmations.push(value);return confirmed?{}:null;}});
 vm.runInContext(code,context);
 const workbook=XLSX.utils.book_new();XLSX.utils.book_append_sheet(workbook,XLSX.utils.aoa_to_sheet([headers,...rows]),'آبان');
 const bytes=XLSX.write(workbook,{type:'buffer',bookType:'xlsx'});
 await context.runImport({name:'حقوق 1405.xlsx',arrayBuffer:async()=>bytes});
 return state;
}
test('FIN09 rejected hour/minute ambiguity retains selected period and performs no POST',async()=>{
 const state=await rejectedImport(['نام و نام خانوادگی','ساعات اضافه کاری','اضافه کار دقیقه']);
 assert.match(state.error,/اضافه‌کاری مبهم/);assert.equal(state.period,'1405/07');assert.deepEqual(state.posts,[]);assert.equal(state.saving,false);
});
test('FIN10 empty foreign-period payroll file retains selected period and performs no POST',async()=>{
 const state=await rejectedImport(['نام و نام خانوادگی','حقوق پایه (ریال)']);
 assert.match(state.error,/ردیف پرسنلی معتبری/);assert.equal(state.period,'1405/07');assert.deepEqual(state.posts,[]);assert.equal(state.saving,false);
});
test('FIN10 valid mismatched workbook needs explicit confirmation before POST and preserves period on cancellation',async()=>{
 const state=await rejectedImport(['نام و نام خانوادگی'],{rows:[['پرسنل ساختگی']]});
 assert.equal(state.confirmations.length,1);assert.match(state.confirmations[0].description,/1405\/07.*1405\/08/);
 assert.equal(state.period,'1405/07');assert.deepEqual(state.posts,[]);
});
test('FIN10 confirmed workbook posts original selected period and detected file period explicitly',async()=>{
 const state=await rejectedImport(['نام و نام خانوادگی'],{rows:[['پرسنل ساختگی']],confirmed:true});
 assert.equal(state.confirmations.length,1);assert.equal(state.posts.length,1);
 assert.equal(state.posts[0].selectedPeriod,'1405/07');assert.equal(state.posts[0].filePeriod,'1405/08');assert.equal(state.posts[0].periodConfirmed,true);assert.equal(state.period,'1405/08');
});
