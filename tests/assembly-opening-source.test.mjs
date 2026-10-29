import test from 'node:test';
import assert from 'node:assert/strict';
import {extractAssemblySource} from '../scripts/lib/assembly-opening-source.mjs';

const cell=(v,f)=>({v,...(f?{f}:{})});
function book(){return {Sheets:{Report:{A1:cell('Item'),H1:cell('موجودی خط'),A2:cell('ربات پوشر'),H2:cell(-7,'SUM(A1:A3)'),A3:cell('فلز'),H3:cell(12)},BOM:{A1:cell('ParentItemCode'),B1:cell('ComponentItemCode'),C1:cell('QtyPer'),A2:cell('ربات پوشر'),B2:cell('فلز'),C2:cell(2)}}};}
test('opening uses owner supplied cached balance, preserves negative and zero decision, and does not replay production',()=>{
 const r=extractAssemblySource(book(),{family:'stapler',fileName:'source.xlsx',sha256:'a'.repeat(64)});
 assert.equal(r.rows.length,2);assert.equal(r.rows[0].rawQuantity,-7);assert.equal(r.rows[0].quantity,0);assert.equal(r.rows[0].sourceCell,'H2');assert.equal(r.rows[0].sourceFormula,'SUM(A1:A3)');assert.equal(r.rows[1].quantity,12);
 assert.equal(r.recipes.length,1);assert.equal(r.recipes[0].quantity,2);
});
test('missing cached formula is unknown, never silently imported as zero',()=>{
 const b=book();delete b.Sheets.Report.H2.v;
 assert.throws(()=>extractAssemblySource(b,{family:'stapler',fileName:'s.xlsx',sha256:'a'.repeat(64)}),/BALANCE_UNKNOWN/);
});
test('duplicate identities, nonfinite balances and negative BOM consumption are rejected',()=>{
 let b=book();b.Sheets.Report.A3.v='ربات پوشر';assert.throws(()=>extractAssemblySource(b,{family:'stapler',fileName:'s.xlsx',sha256:'a'.repeat(64)}),/DUPLICATE/);
 b=book();b.Sheets.Report.H3.v=Infinity;assert.throws(()=>extractAssemblySource(b,{family:'stapler',fileName:'s.xlsx',sha256:'a'.repeat(64)}),/BALANCE_UNKNOWN/);
 b=book();b.Sheets.BOM.C2.v=-1;assert.throws(()=>extractAssemblySource(b,{family:'stapler',fileName:'s.xlsx',sha256:'a'.repeat(64)}),/RECIPE_QUANTITY/);
});
test('entire BOM is extracted beyond obsolete spreadsheet formula limits',()=>{
 const b=book();Object.assign(b.Sheets.BOM,{A360:cell('مرحله آخر'),B360:cell('فلز'),C360:cell(1)});
 assert.equal(extractAssemblySource(b,{family:'stapler',fileName:'s.xlsx',sha256:'a'.repeat(64)}).recipes.at(-1).sourceRow,360);
});
