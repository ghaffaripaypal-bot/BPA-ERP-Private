import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {readAppPageSource} from './helpers/app-page-source.mjs';
import vm from 'node:vm';
import ts from 'typescript';
import XLSX from 'xlsx-js-style';
import * as chart from '../app/lib/report-chart.mjs';
import {erpWorkbookBytes} from '../app/lib/erp-workbook.mjs';

test('inventory chart preserves signed stock only, with zero baseline and invalid nonnegative domains unknown',()=>{
 const groups=chart.chartGroups([{label:'negative',unit:'عدد',values:[-1,3],signed:[true,false]},{label:'zero',unit:'عدد',values:[0,3],signed:[true,false]},{label:'positive',unit:'عدد',values:[2,3],signed:[true,false]},{label:'unknown',unit:'عدد',values:[null,-3],signed:[true,false]}]);
 assert.deepEqual(groups[0].points.map(p=>p.values),[[-1,3],[0,3],[2,3],[null,null]]);
 assert.equal(groups[0].min,-1);assert.equal(groups[0].max,3);
 assert.equal(chart.chartGroups([{label:'production',unit:'عدد',values:[-1]}])[0].points[0].values[0],null);
 for(const value of [-1,null,undefined,'',NaN,Infinity])assert.equal(chart.chartNumber(value),null);
});

test('actual ManagementReports helpers/export retain numeric -1 in real RTL XLSX, unknown and nonnegative domains unchanged',async()=>{
 const page=process.env.BPA_REPORT_PAGE_SOURCE?readFileSync(process.env.BPA_REPORT_PAGE_SOURCE,'utf8'):readAppPageSource();
 const helpers=page.slice(page.indexOf('  const reportNumber='),page.indexOf('  const reportTotal='));
 const start=page.indexOf('  const exportRows = async () => {',page.indexOf('export function ManagementReportsView')),end=page.indexOf('  const card = ',start);
 const code=ts.transpileModule(helpers+page.slice(start,end)+'\nglobalThis.runExport=exportRows;globalThis.showNumber=reportNumber;globalThis.cellValue=reportValue;',{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText;
 let binary;
 const context={...chart,formatNumber:n=>n.toLocaleString('fa-IR'),tab:'inventory',loadXlsx:async()=>XLSX,lowStock:[-1,0,2,null].map((currentQty,i)=>({id:'SYN-'+i,warehouseId:'SYN-WH',itemName:'synthetic '+i,lotNumber:'SYN-LOT-'+i,currentQty,minQty:3,reorderQty:10,unit:'عدد'})),warehouses:[{id:'SYN-WH',name:'synthetic warehouse'}],tabs:[],fromDate:'',toDate:'',product:'',materialPart:'',loadedInstant:new Date('2026-10-30T00:00:00Z'),formatReportInstant:()=>'',toJalaliString:()=> '1405/08/08',writeRtlWorkbook:async book=>{binary=erpWorkbookBytes(XLSX,book);}};
 Object.assign(context,{openPurchases:[],movements:[]});
 vm.runInNewContext(code,context);await context.runExport();
 const book=XLSX.read(binary,{type:'array',cellStyles:true}),sheet=book.Sheets[book.SheetNames[0]];
 assert.equal(sheet.D2.v,-1);assert.equal(sheet.D2.t,'n');assert.equal(sheet.D3.v,0);assert.equal(sheet.D4.v,2);assert.equal(sheet.D5.v,'نامشخص');assert.equal(sheet.D5.t,'s');
 assert.match(context.showNumber(-1,true),/−۱|-۱/);
 assert.equal(context.showNumber(-1),'نامشخص');assert.equal(context.cellValue(-1),'نامشخص');assert.equal(context.cellValue(null,true),'نامشخص');
 assert.equal(book.Workbook.Views[0].RTL,true);
});
