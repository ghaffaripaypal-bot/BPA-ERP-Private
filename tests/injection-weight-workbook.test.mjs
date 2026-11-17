import test from 'node:test';
import assert from 'node:assert/strict';
import * as XLSX from 'xlsx';
import {weightManifestFromWorkbook,weightWorkbookPartCodes,weightWorkbookParts} from '../app/lib/injection-weight-workbook.mjs';

function workbook(){
 const rows=[[],[],[],[],[],['کد قطعه','نام قطعه','کد قالب','وزن یک قطعه (گرم)','نام و گرید ماده اصلی','توضیحات (اختیاری)'],...weightWorkbookParts.map(([code,name,mold])=>[code,name,mold,2,'ABS',''])];
 const wb=XLSX.utils.book_new();XLSX.utils.book_append_sheet(wb,XLSX.utils.aoa_to_sheet(rows),'تکمیل وزن قطعات');return wb;
}
const meta={operationId:'OP-1',sourceName:'weights.xlsx',sourceSha256:'a'.repeat(64),effectiveDate:'1405/08/01',reason:'ثبت وزن بررسی شده'};
test('the workbook maps exactly 17 filled unique parts into a preview without inventing values',()=>{
 const wb=workbook(),v=weightManifestFromWorkbook(wb,meta);assert.equal(v.action,'preview');assert.equal(v.rows.length,17);assert.equal(v.rows[0].gramsPerPiece,2);assert.equal(v.rows[0].sourceRow,7);
 wb.Sheets['تکمیل وزن قطعات'].D7={t:'s',v:'۱٫۵'};assert.equal(weightManifestFromWorkbook(wb,meta).rows[0].gramsPerPiece,1.5);
});
test('blank, duplicate, formula, tampered code or ambiguous numeric input is rejected',()=>{
 for(const change of [s=>delete s.D7,s=>s.A8={t:'s',v:weightWorkbookPartCodes[0]},s=>s.D7={t:'n',v:2,f:'1+1'},s=>s.F7={t:'n',v:2,f:'1+1'},s=>s.F7={t:'s',v:'=cmd'},s=>s.A7={t:'s',v:'UNKNOWN'},s=>s.B7={t:'s',v:'نام تغییرکرده'},s=>s.C7={t:'s',v:'TM99'},s=>s.D24={t:'n',v:12},s=>s.D7={t:'s',v:'1,5'},s=>s.E7={t:'s',v:''}]){
  const wb=workbook();change(wb.Sheets['تکمیل وزن قطعات']);assert.throws(()=>weightManifestFromWorkbook(wb,meta),/INJECTION_WEIGHT_WORKBOOK_INVALID/);
 }
});

test('plain owner notes are retained with their source row',()=>{
 const wb=workbook();wb.Sheets['تکمیل وزن قطعات'].F7={t:'s',v:'پیش از تولید مجدداً بررسی شود'};
 assert.equal(weightManifestFromWorkbook(wb,meta).rows[0].note,'پیش از تولید مجدداً بررسی شود');
});
