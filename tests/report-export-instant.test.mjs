import test from 'node:test';
import assert from 'node:assert/strict';
import * as time from '../app/lib/report-time.mjs';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import XLSX from 'xlsx-js-style';
import {buildFlowReport,flowReportSheets} from '../app/lib/flow-report.mjs';
import {flowFixture} from './fixtures/flow-report-data.mjs';
import {reportTimestamp} from '../app/lib/report-labels.mjs';

test('actual management workbook uses its captured report instant rather than a skewed device timestamp',async()=>{
 const page=readFileSync(new URL('../app/page.tsx',import.meta.url),'utf8');
 const start=page.indexOf('  const exportRows = async () => {',page.indexOf('export function ManagementReportsView'));
 const end=page.indexOf('  const card = ',start);
 const code=ts.transpileModule(page.slice(start,end)+'\nglobalThis.runExport=exportRows;', {compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText;
 for(const tab of ['quality','inventory']){
 let binary;
 const context={tab,loadXlsx:async()=>XLSX,qualityRows:[],lowStock:[],warehouses:[],movements:[],inRange:()=>true,reportLabel:v=>v,openPurchases:[{requestNo:'PR1',subject:'خرید',status:'approved',createdAt:'2026-10-26 20:30:00'}],tabs:[{id:'quality',label:'کیفیت'}],fromDate:'',toDate:'',product:'',materialPart:'',
  loadedAt:'زمان منحرف دستگاه',loadedInstant:new Date('2026-10-26T20:30:00Z'),formatReportInstant:time.formatReportInstant,reportTimestamp,
  toJalaliString:()=> '1405/08/05',writeRtlWorkbook:async book=>{binary=XLSX.write(book,{type:'buffer',bookType:'xlsx'});}};
 vm.runInNewContext(code,context);await context.runExport();
 const book=XLSX.read(binary,{type:'buffer'}),rows=XLSX.utils.sheet_to_json(book.Sheets['دامنه گزارش'],{header:1});
 assert.equal(rows.find(row=>row[0]==='زمان دریافت')[1],'۱۴۰۵/۰۸/۰۵ ۰۰:۰۰:۰۰');
 if(tab==='inventory')assert.equal(XLSX.utils.sheet_to_json(book.Sheets['خرید باز لحظه‌ای'],{header:1})[1][3],'۱۴۰۵/۰۸/۰۵ ۰۰:۰۰:۰۰');
 }
});

test('flow workbook snapshot time uses the same Tehran formatter without rewriting business dates',()=>{
 const r=buildFlowReport(flowFixture(),{from:'1405/08/01',to:'1405/08/02',product:''});r.observedAt='2026-10-26T20:30:00Z';
 const book=XLSX.utils.book_new();for(const sheet of flowReportSheets(r))XLSX.utils.book_append_sheet(book,XLSX.utils.aoa_to_sheet(sheet.rows),sheet.name);
 const parsed=XLSX.read(XLSX.write(book,{type:'buffer',bookType:'xlsx'}),{type:'buffer'});
 const rows=XLSX.utils.sheet_to_json(parsed.Sheets['دامنه گزارش'],{header:1});
 assert.equal(rows.find(r=>r[0]==='زمان موجودی کنونی')[1],'۱۴۰۵/۰۸/۰۵ ۰۰:۰۰:۰۰');
 assert.equal(rows.find(r=>r[0]==='شروع')[1],'1405/08/01');
});
