import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {payrollImportReceiptDetail,parsePayrollImportReceipt} from '../app/lib/payroll-import-receipt.mjs';

test('payroll import receipt records pending before entries and can mark complete or failed',()=>{
  const pending=payrollImportReceiptDetail({status:'pending',unmatched:['row-1']});
  assert.deepEqual(JSON.parse(pending),{status:'pending',unmatched:['row-1']});
  assert.equal(parsePayrollImportReceipt(payrollImportReceiptDetail({status:'complete',unmatched:[]})).status,'complete');
  assert.equal(parsePayrollImportReceipt(payrollImportReceiptDetail({status:'failed',unmatched:[],error:'chunk'})).status,'failed');
  assert.deepEqual(parsePayrollImportReceipt('["legacy-row"]').unmatched,['legacy-row']);
});

test('payroll import writes the batch receipt before chunked entry statements',()=>{
  const source=readFileSync(new URL('../app/api/payroll/route.ts',import.meta.url),'utf8');
  const payrollInsert=source.indexOf("VALUES (?, 'payroll'");
  const chunkLoop=source.indexOf('for (let index = 0; index < statements.length; index += 60)');
  assert.ok(payrollInsert>0 && chunkLoop>0);
  assert.ok(payrollInsert<chunkLoop,'receipt must be inserted before the chunk loop');
  assert.match(source,/payrollImportReceiptDetail/);
  assert.match(source,/status: 'complete'/);
  assert.match(source,/status: 'failed'/);
});
